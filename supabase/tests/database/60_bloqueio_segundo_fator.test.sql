-- Bloqueio do segundo fator sem o gancho do Supabase (plano grátis): 3 códigos errados em 15 minutos seguram
-- o acesso da cidade e da rede, e quem só tem telefone consegue cadastrar o aplicativo autenticador.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(21);

-- login(conta, minutos atrás em que passou pelo segundo fator; null = só o código do SMS)
create or replace function pg_temp.login(uid uuid, totp_minutes_ago numeric default null) returns void language plpgsql as $$
declare
  amr jsonb := jsonb_build_array(jsonb_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint - 3600));
begin
  if totp_minutes_ago is not null then
    amr := amr || jsonb_build_array(jsonb_build_object('method', 'totp',
      'timestamp', floor(extract(epoch from now()) - totp_minutes_ago * 60)::bigint));
  end if;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated',
    'aal', case when totp_minutes_ago is null then 'aal1' else 'aal2' end, 'amr', amr)::text, true);
end $$;
create or replace function pg_temp.logout() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
-- tentativa do aplicativo autenticador há N minutos (certa ou errada)
create or replace function pg_temp.attempt(f uuid, minutes_ago numeric, ok boolean) returns void language sql as $$
  insert into auth.mfa_challenges (id, factor_id, created_at, verified_at, ip_address)
  values (gen_random_uuid(), f, now() - minutes_ago * interval '1 minute',
          case when ok then now() - minutes_ago * interval '1 minute' + interval '100 milliseconds' end, '127.0.0.1');
$$;
create or replace function pg_temp.lock() returns jsonb language sql as $$ select public.my_security() -> 'lock' $$;

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set fator '''f0000000-0000-0000-0000-0000000000f1'''

delete from auth.mfa_factors;
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, secret, created_at, updated_at)
values (:fator, :rede, 'teste', 'totp', 'verified', 'x', now() - interval '1 day', now() - interval '1 day');

-- 1. Sem erros
select pg_temp.login(:rede);
select is(pg_temp.lock() ->> 'attempts_left', '3', 'sem erros: 3 tentativas');
select is((public.my_security() ->> 'verified')::boolean, false, 'só com o SMS ainda falta o segundo fator');
select is(app.two_factor_ok(), false, 'só com o SMS a rede fica fechada');

-- 2. Dois erros: ainda entra
select pg_temp.logout();
select pg_temp.attempt(:fator, 3, false);
select pg_temp.attempt(:fator, 2, false);
select pg_temp.login(:rede);
select is(pg_temp.lock() ->> 'attempts_left', '1', 'dois erros: resta 1 tentativa');
select pg_temp.login(:rede, 1);
select is(app.two_factor_ok(), true, 'acertou depois de dois erros: entra');
select is((public.my_security() ->> 'verified')::boolean, true, 'a tela vê a sessão confirmada');

-- 3. Terceiro erro: bloqueia 15 minutos
select pg_temp.logout();
delete from auth.mfa_challenges;
select pg_temp.attempt(:fator, 5, false);
select pg_temp.attempt(:fator, 4, false);
select pg_temp.attempt(:fator, 3, false);
select pg_temp.login(:rede);
select is((pg_temp.lock() ->> 'locked')::boolean, true, 'três erros: bloqueado');
select ok((pg_temp.lock() ->> 'seconds_left')::int between 11 * 60 and 12 * 60, 'o bloqueio conta 15 minutos a partir do terceiro erro');
select pg_temp.login(:rede, 2);
select is(app.two_factor_ok(), false, 'código certo durante o bloqueio não abre a rede');
select is((public.my_security() ->> 'verified')::boolean, false, 'a tela mostra que não foi confirmado');
select is(app.is_network_admin(), false, 'regra de acesso da rede fechada');

-- 4. Quem acertou no chute durante o bloqueio não destrava acertando de novo
select pg_temp.logout();
select pg_temp.attempt(:fator, 2, true);
select pg_temp.login(:rede);
select is((pg_temp.lock() ->> 'locked')::boolean, true, 'acerto durante o bloqueio não zera a conta');
select pg_temp.login(:rede, 1);
select is(app.two_factor_ok(), false, 'segundo acerto durante o bloqueio também não abre');

-- 5. Sessão confirmada antes dos erros continua valendo (ninguém derruba quem já entrou)
select pg_temp.login(:rede, 10);
select is(app.two_factor_ok(), true, 'sessão confirmada antes dos erros continua valendo');

-- 6. Depois de 15 minutos o bloqueio acaba
select pg_temp.logout();
delete from auth.mfa_challenges;
select pg_temp.attempt(:fator, 20, false);
select pg_temp.attempt(:fator, 19, false);
select pg_temp.attempt(:fator, 18, false);
select pg_temp.login(:rede);
select is(pg_temp.lock() ->> 'attempts_left', '3', 'erros com mais de 15 minutos não contam');
select pg_temp.login(:rede, 1);
select is(app.two_factor_ok(), true, 'depois do bloqueio, o código certo abre');

-- 7. Acerto fora do bloqueio zera a conta
select pg_temp.logout();
delete from auth.mfa_challenges;
select pg_temp.attempt(:fator, 6, false);
select pg_temp.attempt(:fator, 5, false);
select pg_temp.attempt(:fator, 4, true);
select pg_temp.attempt(:fator, 3, false);
select pg_temp.login(:rede);
select is(pg_temp.lock() ->> 'attempts_left', '2', 'acerto zera a conta: só o erro depois dele conta');

-- 8. Cadastro para quem só tem telefone
select pg_temp.logout();
update auth.users set email = null where id in (:rede, :franq, :cli);
update auth.users set email = 'franqueado@exemplo.com' where id = :franq;
select pg_temp.login(:rede);
select public.two_factor_prepare();
select pg_temp.logout();
select is((select email from auth.users where id = :rede), '5562900000001@painel.invalid', 'conta da rede sem e-mail recebe o endereço interno');
select pg_temp.login(:franq);
select public.two_factor_prepare();
select pg_temp.logout();
select is((select email from auth.users where id = :franq), 'franqueado@exemplo.com', 'quem já tem e-mail fica com o seu');
select pg_temp.login(:cli);
select public.two_factor_prepare();
select pg_temp.logout();
select is((select email from auth.users where id = :cli), null, 'cliente não muda');
set local role anon;
select throws_ok('select public.two_factor_prepare()', '42501', null, 'sem login não chama');
reset role;

select * from finish();
rollback;
