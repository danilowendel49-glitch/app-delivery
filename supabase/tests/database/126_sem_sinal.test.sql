-- Entregador sem sinal há 5 minutos sai do ar e volta sozinho no próximo sinal (decisão do Danilo, 27/12).
-- Quem desligou no botão não volta pelo sinal.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(9);
create or replace function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
end $$;
create or replace function pg_temp.logout() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set leo '''a0000000-0000-0000-0000-000000000009'''

update partners set status = 'aprovado', work_mode = 'entregas' where id in (:gabriel, :leo);

-- Os dois ficam online
select pg_temp.login(:gabriel);
select partner_set_online(true, -16.9, -48.9);
select pg_temp.login(:leo);
select partner_set_online(true, -16.9, -48.9);
select pg_temp.logout();

-- 4 minutos sem sinal ainda conta como online
update partners set position_updated_at = now() - interval '4 minutes' where id = :gabriel;
select app.run_dispatch();
select ok((select online from partners where id = :gabriel), '4 min sem sinal: continua no ar');

-- 6 minutos sem sinal: sai do ar, marcado como falta de sinal, e a sessão fecha
update partners set position_updated_at = now() - interval '6 minutes' where id = :gabriel;
select app.run_dispatch();
select ok(not (select online from partners where id = :gabriel), '6 min sem sinal: sai do ar');
select ok((select offline_auto_at is not null from partners where id = :gabriel), 'fica marcado que saiu por falta de sinal');
select ok(not exists (select 1 from partner_sessions where partner_id = :gabriel and ended_at is null), 'a sessão de trabalho fecha');

-- O sinal volta: entra no ar sozinho, com sessão nova
select pg_temp.login(:gabriel);
select partner_ping(-16.91, -48.91);
select pg_temp.logout();
select ok((select online from partners where id = :gabriel), 'sinal voltou: volta ao ar sozinho');
select ok((select offline_auto_at is null from partners where id = :gabriel), 'a marca de falta de sinal some');
select ok(exists (select 1 from partner_sessions where partner_id = :gabriel and ended_at is null), 'abre sessão nova');

-- Leo desliga no botão: o sinal do celular não liga ele de volta
select pg_temp.login(:leo);
select partner_set_online(false);
select partner_ping(-16.91, -48.91);
select pg_temp.logout();
select ok(not (select online from partners where id = :leo), 'desligou no botão: o sinal não liga de volta');

-- Saiu por falta de sinal mas foi suspenso nesse meio tempo: não volta
update partners set position_updated_at = now() - interval '6 minutes' where id = :gabriel;
select app.run_dispatch();
update partners set status = 'suspenso' where id = :gabriel;
select pg_temp.login(:gabriel);
select partner_ping(-16.91, -48.91);
select pg_temp.logout();
select ok(not (select online from partners where id = :gabriel), 'suspenso não volta pelo sinal');

select * from finish();
rollback;
