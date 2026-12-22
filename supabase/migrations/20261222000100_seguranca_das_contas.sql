-- Segurança das contas (lote 1 da conferência final, briefing seções 10 e 22):
--   1. Bloqueio de 15 minutos depois de 3 códigos errados (login e segundo fator).
--   2. Dois fatores para as contas da cidade e da rede, exigido nas regras de acesso do banco.
--   3. Trocar de telefone: com o código no número antigo ou pela central, sempre com registro.
--   4. Telefone, CPF e e-mail de outra pessoa saem mascarados; ver o dado inteiro fica registrado.
--   5. Toda mudança de cupom fica no registro de auditoria.

-- ---------------------------------------------------------------------------
-- 1. Tentativas erradas e bloqueio
-- ---------------------------------------------------------------------------
-- kind 'otp' = código de login (subject = telefone sem o 55); kind 'mfa' = segundo fator (subject = id da conta)
create table app.auth_attempts (
  kind text not null check (kind in ('otp', 'mfa')),
  subject text not null,
  failures integer not null default 0 check (failures >= 0),
  window_start timestamptz not null default now(),
  locked_until timestamptz,
  primary key (kind, subject)
);
create index on app.auth_attempts (window_start);
alter table app.auth_attempts enable row level security;
revoke all on app.auth_attempts from public, anon, authenticated;

create function app.attempt_state(k text, s text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  a app.auth_attempts;
  fresh boolean;
begin
  select * into a from app.auth_attempts where kind = k and subject = s;
  if a.locked_until > now() then
    return jsonb_build_object('locked', true, 'attempts_left', 0,
      'seconds_left', ceil(extract(epoch from a.locked_until - now()))::int);
  end if;
  -- bloqueio já vencido ou janela antiga: a contagem recomeça
  fresh := a.subject is not null and a.locked_until is null and a.window_start > now() - interval '15 minutes';
  return jsonb_build_object('locked', false, 'seconds_left', 0,
    'attempts_left', case when fresh then greatest(3 - a.failures, 0) else 3 end);
end $$;

create function app.attempt_fail(k text, s text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  a app.auth_attempts;
begin
  delete from app.auth_attempts where window_start < now() - interval '1 day';
  insert into app.auth_attempts (kind, subject) values (k, s) on conflict do nothing;
  select * into a from app.auth_attempts where kind = k and subject = s for update;
  if a.locked_until > now() then return app.attempt_state(k, s); end if;
  if a.locked_until is not null or a.window_start < now() - interval '15 minutes' then
    a.failures := 0; a.window_start := now(); a.locked_until := null;
  end if;
  a.failures := a.failures + 1;
  if a.failures >= 3 then a.locked_until := now() + interval '15 minutes'; end if;
  update app.auth_attempts set failures = a.failures, window_start = a.window_start, locked_until = a.locked_until
  where kind = k and subject = s;
  return app.attempt_state(k, s);
end $$;
revoke execute on function app.attempt_state(text, text), app.attempt_fail(text, text) from public, anon, authenticated;

-- A tela de login pergunta antes de pedir o código
create function public.login_status(phone text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  k text := app.phone_key(phone);
begin
  if k is null then return jsonb_build_object('locked', false, 'seconds_left', 0, 'attempts_left', 3); end if;
  return app.attempt_state('otp', k);
end $$;

-- A tela de login avisa cada código errado. No terceiro, o código que estava valendo é apagado.
-- Só conta quando um código foi pedido para o número nos últimos 10 minutos: sem isso, qualquer um
-- trancaria o telefone de outra pessoa só chamando esta função.
create function public.login_failed(phone text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  k text := app.phone_key(phone);
  st jsonb;
begin
  if k is null then return jsonb_build_object('locked', false, 'seconds_left', 0, 'attempts_left', 3); end if;
  if not exists (
    select 1 from auth.users u
    where u.phone in ('55' || k, k, '+55' || k)
      and greatest(u.confirmation_sent_at, u.recovery_sent_at, u.phone_change_sent_at, u.reauthentication_sent_at, u.updated_at, u.created_at)
          > now() - interval '10 minutes'
  ) then
    return app.attempt_state('otp', k);
  end if;
  st := app.attempt_fail('otp', k);
  if (st ->> 'locked')::boolean then
    update auth.users u set confirmation_token = '', recovery_token = ''
    where u.phone in ('55' || k, k, '+55' || k) and (u.confirmation_token <> '' or u.recovery_token <> '');
  end if;
  return st;
end $$;

-- Entrou com o código certo: zera a contagem
create function public.login_ok()
returns void language plpgsql security definer set search_path = '' as $$
declare
  k text := app.phone_key((select u.phone from auth.users u where u.id = (select auth.uid())));
begin
  if k is not null then delete from app.auth_attempts where kind = 'otp' and subject = k and coalesce(locked_until, now()) <= now(); end if;
end $$;
revoke execute on function public.login_status(text), public.login_failed(text), public.login_ok() from public;
grant execute on function public.login_status(text), public.login_failed(text) to anon, authenticated;
revoke execute on function public.login_ok() from anon;
grant execute on function public.login_ok() to authenticated;

-- Gancho do Supabase Auth: roda a cada tentativa do segundo fator (ligado em supabase/config.jsonc e,
-- na nuvem, em Authentication > Hooks). Três erros bloqueiam o segundo fator por 15 minutos.
create function public.hook_mfa_verification_attempt(event jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid text := event ->> 'user_id';
  st jsonb;
  blocked constant jsonb := jsonb_build_object('decision', 'reject',
    'message', 'Muitas tentativas. Espere 15 minutos e tente de novo.');
begin
  if uid is null then return jsonb_build_object('decision', 'continue'); end if;
  if (app.attempt_state('mfa', uid) ->> 'locked')::boolean then return blocked; end if;
  if coalesce((event ->> 'valid')::boolean, false) then
    delete from app.auth_attempts where kind = 'mfa' and subject = uid;
    return jsonb_build_object('decision', 'continue');
  end if;
  st := app.attempt_fail('mfa', uid);
  if (st ->> 'locked')::boolean then return blocked; end if;
  return jsonb_build_object('decision', 'continue');
end $$;
revoke execute on function public.hook_mfa_verification_attempt(jsonb) from public, anon, authenticated;
grant execute on function public.hook_mfa_verification_attempt(jsonb) to supabase_auth_admin;

-- ---------------------------------------------------------------------------
-- 2. Dois fatores para as contas da cidade e da rede
-- ---------------------------------------------------------------------------
-- A rede liga a exigência para todos. Quem já cadastrou o segundo fator é cobrado sempre, mesmo com a exigência desligada.
alter table public.network_settings add column require_two_factor boolean not null default false;

create function app.two_factor_ok()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2'
      or not (
        coalesce((select s.require_two_factor from public.network_settings s limit 1), false)
        or exists (select 1 from auth.mfa_factors f where f.user_id = (select auth.uid()) and f.status = 'verified'));
$$;
revoke execute on function app.two_factor_ok() from public, anon;
grant execute on function app.two_factor_ok() to authenticated;

-- As três regras de acesso da equipe passam a pedir o segundo fator. Todo o resto do banco usa estas funções.
create or replace function app.is_network_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select app.has_role('rede_admin') and app.two_factor_ok();
$$;

create or replace function app.is_city_staff(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_network_admin() or (exists (
    select 1 from public.user_roles
    where profile_id = (select auth.uid()) and city_id = c and role in ('cidade_admin', 'cidade_operador')
  ) and app.two_factor_ok());
$$;

create or replace function app.is_city_admin(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_network_admin() or (exists (
    select 1 from public.user_roles
    where profile_id = (select auth.uid()) and city_id = c and role = 'cidade_admin'
  ) and app.two_factor_ok());
$$;

-- O que a tela precisa saber para pedir (ou não) o segundo fator
create function public.my_security()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'team', exists (select 1 from public.user_roles r where r.profile_id = (select auth.uid())
                    and r.role in ('rede_admin', 'cidade_admin', 'cidade_operador')),
    'required', coalesce((select s.require_two_factor from public.network_settings s limit 1), false),
    'has_factor', exists (select 1 from auth.mfa_factors f where f.user_id = (select auth.uid()) and f.status = 'verified'),
    'verified', coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2');
$$;
revoke execute on function public.my_security() from public, anon;
grant execute on function public.my_security() to authenticated;

-- Só liga quem já passou pelo segundo fator nesta sessão (para ninguém se trancar do lado de fora)
create function public.network_set_two_factor(required boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  was boolean;
begin
  if not app.is_network_admin() then raise exception 'Só a conta da rede muda esta regra'; end if;
  if required and coalesce((select auth.jwt()) ->> 'aal', 'aal1') <> 'aal2' then
    raise exception 'Cadastre e confirme o segundo fator na sua conta antes de exigir de todos';
  end if;
  select s.require_two_factor into was from public.network_settings s limit 1;
  update public.network_settings set require_two_factor = required, updated_at = now(), updated_by = (select auth.uid()) where true;
  insert into public.audit_log (actor_id, table_name, record_id, action, before, after)
  values ((select auth.uid()), 'network_settings', 'require_two_factor', 'dois_fatores',
          jsonb_build_object('required', was), jsonb_build_object('required', required));
end $$;

-- Quem da equipe já tem o segundo fator (painel da rede)
create function public.network_two_factor()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_network_admin() then raise exception 'Só a conta da rede acessa o painel da rede'; end if;
  return jsonb_build_object(
    'required', coalesce((select s.require_two_factor from public.network_settings s limit 1), false),
    'me', (select auth.uid()),
    'people', (select coalesce(jsonb_agg(x order by x.role_order, x.city, x.name), '[]') from (
      select p.id, coalesce(p.full_name, 'Sem nome') as name, r.role::text as role, c.name as city,
             case r.role when 'rede_admin' then 0 when 'cidade_admin' then 1 else 2 end as role_order,
             exists (select 1 from auth.mfa_factors f where f.user_id = p.id and f.status = 'verified') as has_factor
      from public.user_roles r join public.profiles p on p.id = r.profile_id
      left join public.cities c on c.id = r.city_id
      where r.role in ('rede_admin', 'cidade_admin', 'cidade_operador')) x));
end $$;

-- Perdeu o celular do segundo fator: a rede apaga o fator e a pessoa cadastra de novo no próximo acesso.
create function public.network_reset_two_factor(person uuid, reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  why text := nullif(trim(coalesce(reason, '')), '');
  n int;
begin
  if not app.is_network_admin() then raise exception 'Só a conta da rede zera o segundo fator'; end if;
  if person = (select auth.uid()) then raise exception 'Para a sua conta, use Remover na tela de segurança'; end if;
  if why is null or length(why) < 5 then raise exception 'Escreva o motivo'; end if;
  delete from auth.mfa_factors f where f.user_id = person;
  get diagnostics n = row_count;
  delete from auth.sessions s where s.user_id = person;
  delete from app.auth_attempts where kind = 'mfa' and subject = person::text;
  insert into public.audit_log (actor_id, table_name, record_id, action, before, after)
  values ((select auth.uid()), 'profiles', person::text, 'zerar_dois_fatores',
          jsonb_build_object('factors', n), jsonb_build_object('reason', why));
end $$;
revoke execute on function public.network_set_two_factor(boolean), public.network_two_factor(), public.network_reset_two_factor(uuid, text) from public, anon;
grant execute on function public.network_set_two_factor(boolean), public.network_two_factor(), public.network_reset_two_factor(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Trocar de telefone
-- ---------------------------------------------------------------------------
create table public.phone_changes (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  old_phone text,
  new_phone text not null,
  method text not null check (method in ('codigo', 'central')),
  reason text,
  approved_by uuid references public.profiles (id),
  requested_at timestamptz not null default now(),
  done_at timestamptz,
  check (method <> 'central' or (approved_by is not null and reason is not null))
);
create index on public.phone_changes (profile_id, requested_at desc);
alter table public.phone_changes enable row level security;
-- Só funções do banco mexem aqui. A pessoa vê os próprios pedidos de troca.
revoke all on public.phone_changes from anon, authenticated;
grant select on public.phone_changes to authenticated;
create policy phone_changes_select on public.phone_changes for select to authenticated
  using (profile_id = (select auth.uid()));

-- Passo 1 (pelo app): a pessoa acabou de digitar o código que chegou no número antigo e diz qual é o novo.
create function public.phone_change_start(new_phone text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  cur text;
  d text;
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;
  -- o login com código precisa ter no máximo 10 minutos: é a prova de que o número antigo está na mão
  if not exists (
    select 1 from jsonb_array_elements(coalesce((select auth.jwt()) -> 'amr', '[]'::jsonb)) e
    where e ->> 'method' = 'otp' and (e ->> 'timestamp')::bigint > extract(epoch from now()) - 600
  ) then
    raise exception 'Confirme primeiro o código enviado ao seu número atual';
  end if;
  d := app.normalize_phone(new_phone);
  select u.phone into cur from auth.users u where u.id = uid;
  if cur is null then raise exception 'Esta conta não entra por telefone'; end if;
  if cur = d then raise exception 'Este já é o seu número'; end if;
  if exists (select 1 from auth.users u where u.phone = d and u.id <> uid)
     or exists (select 1 from public.profiles p where p.phone = d and p.id <> uid) then
    raise exception 'Este número já tem uma conta. Fale com a central.';
  end if;
  if (select count(*) from public.phone_changes c where c.profile_id = uid and c.requested_at > now() - interval '1 day') >= 5 then
    raise exception 'Muitas tentativas de troca hoje. Tente amanhã ou fale com a central.';
  end if;
  insert into public.phone_changes (profile_id, old_phone, new_phone, method) values (uid, cur, d, 'codigo');
  return jsonb_build_object('phone', d, 'minutes', 15);
end $$;
revoke execute on function public.phone_change_start(text) from public, anon;
grant execute on function public.phone_change_start(text) to authenticated;

-- Trava no cadastro de login: o telefone só muda com um pedido de troca válido (passo 1) ou pela central.
create function app.auth_phone_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.phone is null or new.phone is null then return new; end if; -- primeiro telefone ou conta excluída
  if coalesce(current_setting('app.phone_change_ok', true), '') = new.id::text then return new; end if;
  if exists (select 1 from public.phone_changes c
             where c.profile_id = new.id and c.method = 'codigo' and c.done_at is null
               and c.new_phone = app.normalize_phone(new.phone) and c.requested_at > now() - interval '15 minutes') then
    return new;
  end if;
  raise exception 'Para trocar o telefone, confirme primeiro o código enviado ao número atual';
end $$;
create trigger auth_phone_guard before update on auth.users
  for each row when (old.phone is distinct from new.phone) execute function app.auth_phone_guard();

-- Depois da troca: o perfil acompanha, o pedido de troca fecha e fica o registro (com os números mascarados).
create function app.auth_phone_sync()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  c public.phone_changes;
begin
  if new.phone is null then return new; end if;
  perform app.as_server();
  update public.profiles set phone = new.phone, updated_at = now() where id = new.id;
  select * into c from public.phone_changes x
  where x.profile_id = new.id and x.done_at is null and x.new_phone = new.phone
  order by x.requested_at desc limit 1;
  if c.id is null then return new; end if;
  update public.phone_changes set done_at = now() where id = c.id;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values ((select p.city_id from public.profiles p where p.id = new.id), coalesce(c.approved_by, new.id), 'profiles', new.id::text,
          'trocar_telefone', jsonb_build_object('phone', app.mask_phone(old.phone)),
          jsonb_build_object('phone', app.mask_phone(new.phone), 'method', c.method, 'reason', c.reason));
  return new;
end $$;
create trigger auth_phone_sync after update on auth.users
  for each row when (old.phone is distinct from new.phone) execute function app.auth_phone_sync();
revoke execute on function app.auth_phone_guard(), app.auth_phone_sync() from public, anon, authenticated;

-- Cidades com que a pessoa tem relação (mora, trabalha ou já pediu)
create function app.person_cities(person uuid)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select p.city_id from public.profiles p where p.id = person and p.city_id is not null
  union select r.city_id from public.user_roles r where r.profile_id = person and r.city_id is not null
  union select s.city_id from public.user_roles r join public.stores s on s.id = r.store_id where r.profile_id = person
  union select pa.city_id from public.partners pa where pa.id = person
  union select o.city_id from public.orders o where o.customer_id = person;
$$;
revoke execute on function app.person_cities(uuid) from public, anon, authenticated;

-- Pela central: a pessoa perdeu o número antigo. O franqueado troca para clientes, lojas e entregadores da cidade;
-- contas da cidade e da rede, só a rede. Todas as sessões caem e a pessoa entra de novo com o número novo.
create function public.staff_change_phone(person uuid, new_phone text, reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  why text := nullif(trim(coalesce(reason, '')), '');
  cur text;
  d text;
begin
  if actor is null then raise exception 'Faça login primeiro'; end if;
  if person = actor then raise exception 'Para o seu número, use Trocar telefone no seu perfil'; end if;
  if not app.is_network_admin() then
    if exists (select 1 from public.user_roles r where r.profile_id = person and r.role in ('rede_admin', 'cidade_admin', 'cidade_operador')) then
      raise exception 'Só a rede troca o telefone de contas da cidade e da rede';
    end if;
    if not exists (select 1 from app.person_cities(person) c where app.is_city_admin(c)) then
      raise exception 'Só o franqueado da cidade pode fazer isso';
    end if;
    -- quem trabalha em loja ou entrega de outra cidade não pode ter a conta tomada por um pedido feito aqui
    if exists (select 1 from public.user_roles r left join public.stores s on s.id = r.store_id
               where r.profile_id = person and r.role in ('loja_dono', 'loja_funcionario', 'parceiro')
                 and not app.is_city_admin(coalesce(r.city_id, s.city_id))) then
      raise exception 'Esta conta também trabalha em outra cidade. Só a rede troca o telefone.';
    end if;
  end if;
  if why is null or length(why) < 5 then raise exception 'Escreva o motivo da troca'; end if;
  d := app.normalize_phone(new_phone);
  select u.phone into cur from auth.users u where u.id = person;
  if not found then raise exception 'Conta não encontrada'; end if;
  if cur is null then raise exception 'Esta conta não entra por telefone'; end if;
  if cur = d then raise exception 'Este já é o número da conta'; end if;
  if exists (select 1 from auth.users u where u.phone = d and u.id <> person)
     or exists (select 1 from public.profiles p where p.phone = d and p.id <> person) then
    raise exception 'Este número já tem outra conta';
  end if;

  insert into public.phone_changes (profile_id, old_phone, new_phone, method, reason, approved_by)
  values (person, cur, d, 'central', why, actor);
  perform set_config('app.phone_change_ok', person::text, true);
  update auth.users set phone = d, phone_change = '', phone_change_token = '', confirmation_token = '', recovery_token = '',
    updated_at = now() where id = person;
  perform set_config('app.phone_change_ok', '', true);
  update auth.identities set identity_data = identity_data || jsonb_build_object('phone', d), updated_at = now()
  where user_id = person and provider = 'phone';
  delete from auth.sessions where user_id = person;
  delete from app.auth_attempts where kind = 'otp' and subject in (app.phone_key(cur), app.phone_key(d));
end $$;
revoke execute on function public.staff_change_phone(uuid, text, text) from public, anon;
grant execute on function public.staff_change_phone(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Dados pessoais mascarados, com registro de quem viu
-- ---------------------------------------------------------------------------
create function app.mask_phone(p text)
returns text language sql immutable set search_path = '' as $$
  select case
    when d = '' then null
    when length(k) = 11 then '(' || left(k, 2) || ') ' || substr(k, 3, 1) || '••••-' || right(k, 4)
    when length(k) = 10 then '(' || left(k, 2) || ') ••••-' || right(k, 4)
    else '••••' || right(d, 2) end
  from (select d, case when d like '55%' and length(d) >= 12 then substr(d, 3) else d end as k
        from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) a) b;
$$;

create function app.mask_cpf(p text)
returns text language sql immutable set search_path = '' as $$
  select case when d = '' then null when length(d) = 11 then '•••.' || substr(d, 4, 3) || '.•••-' || right(d, 2) else '•••' || right(d, 2) end
  from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) a;
$$;

create function app.mask_email(p text)
returns text language sql immutable set search_path = '' as $$
  select case when coalesce(trim(p), '') = '' then null
              when position('@' in p) < 2 then '•••'
              else left(p, 1) || '•••' || substr(p, position('@' in p)) end;
$$;

create table public.personal_data_access (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid not null references public.profiles (id),
  subject_id uuid not null references public.profiles (id) on delete cascade,
  field text not null check (field in ('phone', 'cpf', 'email')),
  city_id uuid not null references public.cities (id),
  order_id uuid references public.orders (id) on delete set null
);
create index on public.personal_data_access (city_id, at desc);
create index on public.personal_data_access (actor_id, at desc);
alter table public.personal_data_access enable row level security;
revoke all on public.personal_data_access from anon, authenticated;
grant select on public.personal_data_access to authenticated;
create policy personal_data_access_select on public.personal_data_access for select to authenticated
  using (app.is_city_admin(city_id));

-- Ver o dado inteiro: só a equipe da cidade da pessoa, e cada consulta fica registrada.
create function public.reveal_contact(person uuid, field text default 'phone', order_id uuid default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  c uuid;
  val text;
begin
  if actor is null then raise exception 'Faça login primeiro'; end if;
  if field not in ('phone', 'cpf', 'email') then raise exception 'Dado desconhecido'; end if;
  if reveal_contact.order_id is not null then
    select o.city_id into c from public.orders o
    where o.id = reveal_contact.order_id
      and (person in (o.customer_id, o.partner_id)
           or exists (select 1 from public.user_roles r where r.store_id = o.store_id and r.profile_id = person));
  else
    select x into c from app.person_cities(person) x where app.is_city_staff(x) limit 1;
  end if;
  if c is null or not app.is_city_staff(c) then raise exception 'Sem acesso a este contato'; end if;
  if (select count(*) from public.personal_data_access a where a.actor_id = actor and a.at > now() - interval '1 hour') >= 120 then
    raise exception 'Muitas consultas na última hora. Fale com o franqueado.';
  end if;
  select case field when 'phone' then p.phone when 'cpf' then p.cpf else p.email end into val
  from public.profiles p where p.id = person;
  insert into public.personal_data_access (actor_id, subject_id, field, city_id, order_id)
  values (actor, person, field, c, reveal_contact.order_id);
  return val;
end $$;
revoke execute on function public.reveal_contact(uuid, text, uuid) from public, anon;
grant execute on function public.reveal_contact(uuid, text, uuid) to authenticated;

-- A equipe não lê mais a tabela de perfis direto: os dados de outra pessoa só saem pelas funções (mascarados).
drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 5. Registro de mudança de cupom
-- ---------------------------------------------------------------------------
create trigger audit_coupons after insert or update or delete on public.coupons
  for each row execute function app.audit();

-- Tela de Segurança do painel da cidade: mudanças em cupons, trocas de telefone e quem viu dados pessoais.
create function public.city_security_log(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if city is null or not app.is_city_admin(city) then raise exception 'Só o franqueado da cidade pode fazer isso'; end if;
  return jsonb_build_object(
    'coupons', (select coalesce(jsonb_agg(x order by x.at desc, x.id desc), '[]') from (
      select a.id, a.at, a.action, coalesce(p.full_name, 'Sistema') as actor,
             coalesce(a.after ->> 'code', a.before ->> 'code') as code,
             coalesce(a.after ->> 'type', a.before ->> 'type') as type,
             case when a.action = 'update' then (
               select coalesce(jsonb_object_agg(e.key, jsonb_build_object('from', a.before -> e.key, 'to', e.value)), '{}')
               from jsonb_each(a.after) e where a.before -> e.key is distinct from e.value) end as changes,
             case when a.action = 'insert' then a.after when a.action = 'delete' then a.before end as snapshot
      from public.audit_log a left join public.profiles p on p.id = a.actor_id
      where a.city_id = city and a.table_name = 'coupons'
      order by a.at desc, a.id desc limit 100) x),
    'phones', (select coalesce(jsonb_agg(x order by x.at desc, x.id desc), '[]') from (
      select a.id, a.at, coalesce(s.full_name, 'Sem nome') as person, coalesce(p.full_name, 'Sistema') as actor,
             a.before ->> 'phone' as old_phone, a.after ->> 'phone' as new_phone,
             a.after ->> 'method' as method, a.after ->> 'reason' as reason
      from public.audit_log a
      left join public.profiles s on s.id::text = a.record_id
      left join public.profiles p on p.id = a.actor_id
      where a.table_name = 'profiles' and a.action = 'trocar_telefone'
        and (a.city_id = city or exists (select 1 from app.person_cities(a.record_id::uuid) c where c = city))
      order by a.at desc, a.id desc limit 100) x),
    'views', (select coalesce(jsonb_agg(x order by x.at desc, x.id desc), '[]') from (
      select v.id, v.at, v.field, coalesce(p.full_name, 'Sem nome') as actor, coalesce(s.full_name, 'Sem nome') as person,
             (select o.number from public.orders o where o.id = v.order_id) as order_number
      from public.personal_data_access v
      join public.profiles p on p.id = v.actor_id
      join public.profiles s on s.id = v.subject_id
      where v.city_id = city
      order by v.at desc, v.id desc limit 200) x));
end $$;
revoke execute on function public.city_security_log(uuid) from public, anon;
grant execute on function public.city_security_log(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Funções dos painéis que devolviam telefone: agora devolvem mascarado, com o id da pessoa para "Ver número"
-- ---------------------------------------------------------------------------
create or replace function public.city_alerts(city uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  accept_min int := app.city_rule(city, 'accept_minutes', 3);
begin
  perform app.require_city_staff(city);
  return coalesce((select jsonb_agg(a order by a.priority, a.since) from (
    -- Sem entregador depois de várias rodadas (ou ninguém online)
    select 1 as priority, 'sem_entregador' as kind, o.id as order_id, null::uuid as refund_id, o.number,
           s.name as store_name, coalesce(app.status_at(o.id, 'em_preparo'), o.updated_at) as since,
           o.dispatch_round as rounds, o.dispatch_bonus_cents as bonus_cents, null::text as phone, null::uuid as person_id, null::int as amount_cents
    from public.orders o join public.stores s on s.id = o.store_id
    where o.city_id = city and o.dispatch_alert and o.partner_id is null and o.status in ('aceito', 'em_preparo', 'pronto')
    union all
    -- Loja não aceitou no tempo da cidade
    select 2, 'loja_parada', o.id, null, o.number, s.name, app.status_at(o.id, 'enviado_loja'), null, null,
           (select app.mask_phone(p.phone) from public.user_roles r join public.profiles p on p.id = r.profile_id
            where r.store_id = s.id and r.role = 'loja_dono' order by r.created_at, r.id limit 1),
           (select r.profile_id from public.user_roles r
            where r.store_id = s.id and r.role = 'loja_dono' order by r.created_at, r.id limit 1), null
    from public.orders o join public.stores s on s.id = o.store_id
    where o.city_id = city and o.status = 'enviado_loja'
      and app.status_at(o.id, 'enviado_loja') < now() - make_interval(mins => accept_min)
    union all
    -- Reembolso de pedido já aceito: a cidade decide
    select 3, 'reembolso', o.id, r.id, o.number, s.name, r.created_at, null, null, null, null, r.amount_cents
    from public.refunds r join public.payments p on p.id = r.payment_id
    join public.orders o on o.id = p.order_id join public.stores s on s.id = o.store_id
    where o.city_id = city and r.status = 'aguardando_aprovacao'
    union all
    -- Em rota há mais de 40 minutos
    select 4, 'atraso', o.id, null, o.number, s.name, app.status_at(o.id, 'coletado'), null, null, null, null, null
    from public.orders o join public.stores s on s.id = o.store_id
    where o.city_id = city and o.status = 'coletado' and app.status_at(o.id, 'coletado') < now() - interval '40 minutes'
  ) a), '[]');
end $$
;

create or replace function public.city_cash_day(city uuid, day date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  d date := coalesce(day, app.sp_day(now()));
begin
  perform app.require_city_staff(city);
  return jsonb_build_object(
    'day', d,
    'today', app.sp_day(now()),
    'can_adjust', app.is_city_admin(city),
    'pix_key', (select s.pix_key from public.city_cash_settings s where s.city_id = city),
    'pix_holder', (select s.pix_holder from public.city_cash_settings s where s.city_id = city),
    'note', (select n.note from public.cash_day_notes n where n.city_id = city and n.day = d),
    'older_open', (select jsonb_build_object('orders', count(*), 'cents', coalesce(sum(-w.amount_cents - coalesce(c.returned_cents, 0)), 0),
                          'last_day', max(app.sp_day(w.created_at)))
      from public.wallet_entries w left join public.cash_checks c on c.order_id = w.order_id
      where w.city_id = city and w.owner_type = 'parceiro' and w.kind = 'dinheiro_recebido'
        and app.sp_day(w.created_at) < d and w.created_at > now() - interval '30 days'
        and coalesce(c.status, 'aguardando') in ('aguardando', 'problema')
        and not app.partner_week_locked(w.owner_id, w.week)),
    'partners', (select coalesce(jsonb_agg(x order by x.name), '[]') from (
      select pa.id, coalesce(pf.full_name, 'Entregador') as name, app.mask_phone(pf.phone) as phone,
             sum(-w.amount_cents)::int as received_cents,
             sum(coalesce(c.returned_cents, 0))::int as returned_cents,
             bool_or(app.partner_week_locked(pa.id, w.week)) as locked,
             max(c.messaged_at) as messaged_at,
             jsonb_agg(jsonb_build_object('id', w.order_id, 'number', o.number, 'store_name', s.name, 'total_cents', -w.amount_cents,
                       'change_for_cents', o.change_for_cents, 'at', w.created_at, 'status', coalesce(c.status, 'aguardando'),
                       'returned_cents', coalesce(c.returned_cents, 0), 'note', c.note) order by w.created_at) as orders
      from public.wallet_entries w
      join public.partners pa on pa.id = w.owner_id
      join public.profiles pf on pf.id = pa.id
      left join public.orders o on o.id = w.order_id
      left join public.stores s on s.id = o.store_id
      left join public.cash_checks c on c.order_id = w.order_id
      where w.city_id = city and w.owner_type = 'parceiro' and w.kind = 'dinheiro_recebido' and app.sp_day(w.created_at) = d
      group by pa.id, pf.full_name, pf.phone) x));
end $$
;

create or replace function public.city_customers(city uuid, search text DEFAULT NULL::text, filter text DEFAULT 'todos'::text, page integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  result jsonb;
  q text := nullif(trim(coalesce(search, '')), '');
begin
  if not app.is_city_staff(city) then raise exception 'Sem acesso a esta cidade'; end if;
  with base as (
    select p.id, p.full_name, p.phone, p.created_at,
           count(o.id) filter (where o.status = 'entregue')::int as orders,
           coalesce(sum(o.total_cents) filter (where o.status = 'entregue'), 0)::int as spent_cents,
           max(o.created_at) filter (where o.status = 'entregue') as last_order_at,
           count(o.id) filter (where o.status::text like 'cancelado%')::int as cancelled
    from public.profiles p
    left join public.orders o on o.customer_id = p.id and o.city_id = city
    -- Quem já pediu na cidade entra sempre; quem só se cadastrou entra se não for da equipe (loja, entregador, cidade)
    where o.id is not null
       or (p.city_id = city and not exists (select 1 from public.user_roles r where r.profile_id = p.id and r.role <> 'cliente'))
    group by p.id
  ), filtered as (
    select * from base b
    where (q is null or b.full_name ilike '%' || q || '%' or b.phone ilike '%' || regexp_replace(q, '\D', '', 'g') || '%' and regexp_replace(q, '\D', '', 'g') <> '')
      and case filter
        when 'sem_pedido' then b.orders = 0
        when 'novos' then b.created_at >= now() - interval '30 days'
        when 'sumidos' then b.orders > 0 and b.last_order_at < now() - interval '30 days'
        when 'fieis' then b.orders >= 5
        else true end
  )
  select jsonb_build_object(
    'total', (select count(*) from filtered),
    'counts', (select jsonb_build_object(
        'todos', count(*), 'sem_pedido', count(*) filter (where orders = 0),
        'novos', count(*) filter (where created_at >= now() - interval '30 days'),
        'sumidos', count(*) filter (where orders > 0 and last_order_at < now() - interval '30 days'),
        'fieis', count(*) filter (where orders >= 5)) from base),
    'rows', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from (
        select f.id, f.full_name, app.mask_phone(f.phone) as phone, f.created_at, f.orders, f.spent_cents, f.last_order_at, f.cancelled
        from filtered f order by f.last_order_at desc nulls last, f.created_at desc
        limit 50 offset greatest(page, 0) * 50) t)
  ) into result;
  return result;
end $$
;

create or replace function public.city_orders_search(city uuid, date_from date DEFAULT NULL::date, date_to date DEFAULT NULL::date, statuses text[] DEFAULT NULL::text[], q text DEFAULT NULL::text, page integer DEFAULT 1, page_size integer DEFAULT 25, store uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  d_from date := coalesce(date_from, app.sp_day(now()));
  d_to date := coalesce(date_to, d_from);
  size int := least(greatest(coalesce(page_size, 25), 1), 5000);
  pg int := greatest(coalesce(page, 1), 1);
  term text := nullif(trim(coalesce(q, '')), '');
  digits text := regexp_replace(coalesce(q, ''), '\D', '', 'g');
  result jsonb;
begin
  perform app.require_city_staff(city);
  if d_to < d_from then raise exception 'A data final é antes da inicial'; end if;
  if d_to - d_from > 92 then raise exception 'Escolha um período de até 3 meses'; end if;

  with base as (
    select o.*, s.name as store_name, cp.full_name as customer_name, cp.phone as customer_phone,
           pp.full_name as partner_name, pay.status as payment_status,
           exists (select 1 from public.refunds r where r.payment_id = pay.id and r.status = 'feito' and r.issue_id is null) as refunded
    from public.orders o
    join public.stores s on s.id = o.store_id
    left join public.profiles cp on cp.id = o.customer_id
    left join public.profiles pp on pp.id = o.partner_id
    left join public.payments pay on pay.order_id = o.id
    where o.city_id = city
      and app.sp_day(o.created_at) between d_from and d_to
      and (store is null or o.store_id = store)
      and (statuses is null or cardinality(statuses) = 0 or o.status::text = any (statuses))
      and (term is null
           or o.number::text = digits
           or s.name ilike '%' || term || '%'
           or cp.full_name ilike '%' || term || '%'
           or pp.full_name ilike '%' || term || '%'
           or (length(digits) >= 4 and cp.phone like '%' || digits || '%')
           or o.address_snapshot->>'neighborhood' ilike '%' || term || '%')
  ), counted as (
    select count(*) as total, coalesce(sum(total_cents) filter (where app.is_sale(status)), 0) as sold_cents from base
  ), paged as (
    select * from base order by created_at desc offset (pg - 1) * size limit size
  )
  select jsonb_build_object(
    'total', (select total from counted),
    'sold_cents', (select sold_cents from counted),
    'page', pg, 'page_size', size,
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'number', p.number, 'status', p.status, 'type', p.type, 'source', p.source,
      'store_id', p.store_id, 'store_name', p.store_name,
      'customer_name', coalesce(p.customer_name, 'Cliente'), 'customer_phone', app.mask_phone(p.customer_phone), 'customer_id', p.customer_id,
      'partner_id', p.partner_id, 'partner_name', p.partner_name,
      'neighborhood', p.address_snapshot->>'neighborhood',
      'payment_method', p.payment_method, 'payment_status', p.payment_status,
      'subtotal_cents', p.subtotal_cents, 'delivery_fee_cents', p.delivery_fee_cents,
      'discount_cents', p.discount_cents + p.cashback_used_cents, 'total_cents', p.total_cents,
      'change_for_cents', p.change_for_cents, 'notes', p.notes, 'cancel_reason', p.cancel_reason,
      'created_at', p.created_at, 'updated_at', p.updated_at,
      'has_drink', (select app.order_has_drink(x) from public.orders x where x.id = p.id),
      'first_order', (select app.order_is_first(x) from public.orders x where x.id = p.id),
      'refunded', p.refunded
    ) order by p.created_at desc) from paged p), '[]'::jsonb)
  ) into result;
  return result;
end $$
;

create or replace function public.order_customer(order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  o public.orders;
  p public.profiles;
  staff boolean;
  city boolean;
begin
  select * into o from public.orders where id = order_id;
  if o.id is null then raise exception 'Pedido não encontrado'; end if;
  city := app.is_city_staff(o.city_id);
  staff := city or app.is_store_staff(o.store_id);
  if not (staff or coalesce(o.partner_id = (select auth.uid()), false)) then
    raise exception 'Pedido não encontrado';
  end if;
  select * into p from public.profiles where id = o.customer_id;
  return jsonb_build_object(
    'name', case when staff then coalesce(p.full_name, 'Cliente')
                 else split_part(coalesce(p.full_name, 'Cliente'), ' ', 1)
                      || coalesce(' ' || left(nullif(split_part(p.full_name, ' ', 2), ''), 1) || '.', '') end,
    'phone', case when city then app.mask_phone(p.phone)
                  when staff then null
                  when p.phone is null then null
                  else (select '(' || substr(d, 3, 2) || ') ' || substr(d, 5, 1) || '****-' || right(d, 4)
                        from (select regexp_replace(p.phone, '\D', '', 'g') as d) x) end,
    'orders_here', case when staff then (select count(*) from public.orders x where x.customer_id = o.customer_id and x.store_id = o.store_id
                    and x.created_at <= o.created_at
                    and x.status not in ('criado', 'aguardando_pagamento', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado')) end);
end $$
;

create or replace function public.order_full(order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  o public.orders;
  city_staff boolean;
begin
  select * into o from public.orders where id = order_id;
  if o.id is null then raise exception 'Pedido não encontrado'; end if;
  city_staff := app.is_city_staff(o.city_id);
  if not (city_staff or app.is_store_staff(o.store_id)) then raise exception 'Pedido não encontrado'; end if;

  return jsonb_build_object(
    'id', o.id, 'number', o.number, 'status', o.status, 'type', o.type, 'source', o.source,
    'created_at', o.created_at, 'updated_at', o.updated_at,
    'address', o.address_snapshot,
    'subtotal_cents', o.subtotal_cents, 'delivery_fee_cents', o.delivery_fee_cents, 'service_fee_cents', o.service_fee_cents,
    'discount_cents', o.discount_cents, 'cashback_used_cents', o.cashback_used_cents, 'total_cents', o.total_cents,
    'commission_cents', case when city_staff then o.commission_cents end,
    'payment_method', o.payment_method, 'change_for_cents', o.change_for_cents,
    'notes', o.notes, 'cancel_reason', o.cancel_reason,
    'has_drink', app.order_has_drink(o), 'first_order', app.order_is_first(o),
    'coupon_code', (select c.code from public.coupons c where c.id = o.coupon_id),
    'store', (select jsonb_build_object('id', s.id, 'name', s.name, 'address', s.address,
                'phone', (select app.mask_phone(p.phone) from public.user_roles r join public.profiles p on p.id = r.profile_id
                          where r.store_id = s.id and r.role = 'loja_dono' order by r.created_at, r.id limit 1),
                'owner_id', (select r.profile_id from public.user_roles r
                             where r.store_id = s.id and r.role = 'loja_dono' order by r.created_at, r.id limit 1))
              from public.stores s where s.id = o.store_id),
    'customer', (select jsonb_build_object('name', coalesce(p.full_name, 'Cliente'), 'id', case when city_staff then p.id end,
                   'phone', case when city_staff then app.mask_phone(p.phone) end,
                   'orders_in_city', (select count(*) from public.orders x where x.customer_id = o.customer_id and x.city_id = o.city_id
                                       and x.status = 'entregue'))
                 from public.profiles p where p.id = o.customer_id),
    'partner', (select jsonb_build_object('id', p.id, 'name', p.full_name, 'phone', app.mask_phone(p.phone))
                from public.profiles p where p.id = o.partner_id),
    'launched_by', (select p.full_name from public.profiles p where p.id = o.launched_by),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
                'name', i.product_snapshot->>'name', 'notes', i.product_snapshot->>'notes', 'quantity', i.quantity,
                'unit_price_cents', i.unit_price_cents, 'total_cents', i.total_cents, 'options', i.options_snapshot,
                'is_drink', coalesce(pr.is_drink, false)) order by i.id)
              from public.order_items i left join public.products pr on pr.id = i.product_id where i.order_id = o.id), '[]'::jsonb),
    'payment', (select jsonb_build_object('method', p.method, 'status', p.status, 'gateway', p.gateway, 'gateway_id', p.gateway_id,
                  'amount_cents', p.amount_cents, 'invoice_url', p.invoice_url,
                  'refund', (select jsonb_build_object('status', r.status, 'amount_cents', r.amount_cents, 'reason', r.reason, 'at', r.created_at)
                             from public.refunds r where r.payment_id = p.id
                             order by (r.issue_id is null) desc, r.created_at desc limit 1))
                from public.payments p where p.order_id = o.id),
    'events', coalesce((select jsonb_agg(jsonb_build_object('status', e.status, 'at', e.at, 'note', e.note,
                 'by', coalesce(p.full_name, 'Sistema'),
                 'by_role', case when e.by_profile is null then 'sistema'
                                 when e.by_profile = o.customer_id then 'cliente'
                                 when e.by_profile = o.partner_id then 'entregador'
                                 when exists (select 1 from public.user_roles r where r.profile_id = e.by_profile and r.store_id = o.store_id) then 'loja'
                                 else 'central' end) order by e.at, e.id)
               from public.order_events e left join public.profiles p on p.id = e.by_profile where e.order_id = o.id), '[]'::jsonb)
  );
end $$
;

create or replace function public.store_team(store uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
begin
  if not (app.is_store_owner(store) or app.is_city_staff(app.store_city(store))) then
    raise exception 'Só o dono da loja vê a equipe';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('role_id', r.id, 'profile_id', p.id, 'name', p.full_name, 'phone', app.mask_phone(p.phone),
                                                       'role', r.role, 'since', r.created_at, 'screens', to_jsonb(r.permissions)) order by r.role, p.full_name), '[]')
          from public.user_roles r join public.profiles p on p.id = r.profile_id
          where r.store_id = store and r.role in ('loja_dono', 'loja_funcionario'));
end $$
;
