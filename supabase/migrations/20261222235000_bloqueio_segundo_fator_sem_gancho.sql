-- Bloqueio do segundo fator sem o gancho do Supabase.
--
-- O gancho "MFA Verification Attempt" (public.hook_mfa_verification_attempt) só existe no plano Team do
-- Supabase. No plano grátis o Supabase aceita quantos códigos errados vierem. Por isso o banco passa a
-- contar sozinho:
--   * Cada tentativa do aplicativo autenticador cria um "desafio" em auth.mfa_challenges. Desafio sem
--     verified_at é um código errado.
--   * 3 códigos errados em 15 minutos = o segundo fator fica bloqueado por 15 minutos a partir do terceiro. Um código certo digitado durante
--     o bloqueio até passa no Supabase, mas o banco não libera nenhum dado da cidade ou da rede para essa
--     sessão (app.two_factor_ok). A pessoa precisa esperar e entrar de novo.
--   * Sessões que já tinham passado pelo segundo fator antes dos erros continuam valendo.
--
-- Também conserta o cadastro do segundo fator para quem entra só pelo telefone: o Supabase precisa de um
-- e-mail para montar o QR code ("AccountName must be set"). Quem não tem e-mail recebe um endereço que
-- não recebe mensagens (<telefone>@painel.invalid), só para o nome aparecer no aplicativo autenticador.
--
-- O gancho antigo continua no banco: se um dia o plano mudar, é só ligar no painel.

-- Momento em que esta sessão passou pelo segundo fator (vem no token, campo amr)
create function app.session_totp_at()
returns timestamptz language sql stable set search_path = '' as $$
  select to_timestamp(max((m ->> 'timestamp')::bigint))
  from jsonb_array_elements(coalesce((select auth.jwt()) -> 'amr', '[]'::jsonb)) m
  where m ->> 'method' = 'totp';
$$;

-- Situação do segundo fator de uma conta num momento `at`. Percorre as tentativas em ordem: o terceiro erro
-- em 15 minutos bloqueia por 15 minutos a partir dele; durante o bloqueio nada conta, nem acerto (assim,
-- quem acertou no chute não destrava digitando o mesmo código de novo); fora do bloqueio, acerto zera a conta.
create function app.mfa_state_at(uid uuid, at timestamptz, out failures integer, out locked_until timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  ev record;
  fails timestamptz[] := '{}';
begin
  locked_until := null;
  for ev in
    select coalesce(c.verified_at, c.created_at) as t, c.verified_at is not null as ok
    from auth.mfa_challenges c join auth.mfa_factors f on f.id = c.factor_id
    where f.user_id = uid and coalesce(c.verified_at, c.created_at) < at
      and c.created_at > at - interval '1 day'
    order by 1
  loop
    if locked_until is not null and ev.t >= locked_until then
      locked_until := null; fails := '{}';
    end if;
    continue when locked_until is not null;
    fails := array(select x from unnest(fails) x where x > ev.t - interval '15 minutes' order by x);
    if ev.ok then
      fails := '{}';
    else
      fails := fails || ev.t;
      if array_length(fails, 1) >= 3 then locked_until := ev.t + interval '15 minutes'; end if;
    end if;
  end loop;
  if locked_until is not null and locked_until <= at then
    locked_until := null; fails := '{}';
  end if;
  failures := case when locked_until is not null then 3
    else (select count(*)::int from unnest(fails) x where x > at - interval '15 minutes') end;
end $$;

-- Situação agora: quantas tentativas restam e, se bloqueado, quantos segundos faltam
create function app.mfa_lock_state(uid uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  st record;
begin
  select * into st from app.mfa_state_at(uid, now() + interval '1 second');
  if st.locked_until is null then
    return jsonb_build_object('locked', false, 'seconds_left', 0, 'attempts_left', greatest(3 - st.failures, 0));
  end if;
  return jsonb_build_object('locked', true, 'attempts_left', 0,
    'seconds_left', greatest(ceil(extract(epoch from st.locked_until - now()))::int, 1));
end $$;
revoke execute on function app.mfa_state_at(uuid, timestamptz), app.mfa_lock_state(uuid) from public, anon, authenticated;

-- Esta sessão passou pelo segundo fator durante um bloqueio?
create function app.totp_during_lock()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select (app.mfa_state_at((select auth.uid()), t)).locked_until is not null
    from app.session_totp_at() t
    where t is not null), false);
$$;
revoke execute on function app.totp_during_lock() from public, anon;
grant execute on function app.totp_during_lock() to authenticated;

create or replace function app.two_factor_ok()
returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2' then not app.totp_during_lock()
    else not (
      coalesce((select s.require_two_factor from public.network_settings s limit 1), false)
      or exists (select 1 from auth.mfa_factors f where f.user_id = (select auth.uid()) and f.status = 'verified'))
  end;
$$;

-- A tela passa a saber se o segundo fator está bloqueado e quantas tentativas restam
create or replace function public.my_security()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'team', exists (select 1 from public.user_roles r where r.profile_id = (select auth.uid())
                    and r.role in ('rede_admin', 'cidade_admin', 'cidade_operador')),
    'required', coalesce((select s.require_two_factor from public.network_settings s limit 1), false),
    'has_factor', exists (select 1 from auth.mfa_factors f where f.user_id = (select auth.uid()) and f.status = 'verified'),
    'verified', coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2' and not app.totp_during_lock(),
    'lock', app.mfa_lock_state((select auth.uid())));
$$;

-- Antes de cadastrar o segundo fator: quem não tem e-mail recebe um endereço só para o QR code
create function public.two_factor_prepare()
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  digits text;
begin
  if uid is null then raise exception 'Entre de novo para continuar.'; end if;
  if not exists (select 1 from public.user_roles r where r.profile_id = uid
                 and r.role in ('rede_admin', 'cidade_admin', 'cidade_operador')) then
    return;
  end if;
  select regexp_replace(coalesce(u.phone, ''), '\D', '', 'g') into digits
  from auth.users u where u.id = uid and coalesce(u.email, '') = '';
  if digits is null then return; end if; -- já tem e-mail
  if digits = '' then digits := replace(uid::text, '-', ''); end if;
  update auth.users set email = digits || '@painel.invalid', updated_at = now()
  where id = uid and coalesce(email, '') = '';
end $$;
revoke execute on function public.two_factor_prepare() from public, anon;
grant execute on function public.two_factor_prepare() to authenticated;
