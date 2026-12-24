-- Chamar entregadores desligados (decisão do Danilo, 24/12): só convida, no máximo 1 vez a cada 30 min,
-- só para entregadores aprovados e desligados da cidade, sem telefone no aviso.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(14);

create or replace function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
end $$;
create or replace function pg_temp.logout() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

-- Gabriel desligado e com o app instalado
update partners set online = false, status = 'aprovado', moto_only = false, work_mode = 'entregas' where id = :gabriel;
insert into push_tokens (token, profile_id, platform, target) values ('ExponentPushToken[teste-chamado-0001]', :gabriel, 'android', 'parceiro')
  on conflict do nothing;
select count(*)::int as offline from partners where city_id = :orizona and status = 'aprovado' and not online and not moto_only \gset

-- Quem pode chamar
select pg_temp.login(:loja);
select throws_ok(format('select city_call_partners(%L)', :orizona), null, 'a loja não chama entregadores');
select pg_temp.login(:gabriel);
select throws_ok(format('select city_call_partners(%L)', :orizona), null, 'o entregador não chama');
select pg_temp.login(:franq_leo);
select throws_ok(format('select city_call_partners(%L)', :orizona), null, 'a central de outra cidade não chama aqui');

select pg_temp.login(:franq);
select is(city_last_call(:orizona), null, 'antes de chamar, nenhum chamado recente');
select is((city_call_partners(:orizona) ->> 'called')::int, :offline, 'chama todos os aprovados que estão desligados');
select ok((city_last_call(:orizona) ->> 'at') is not null, 'a Central mostra que já chamou');
select throws_ok(format('select city_call_partners(%L)', :orizona), null, 'não deixa chamar de novo antes de 30 minutos');
select pg_temp.logout();

select is((select count(*)::int from push_outbox where profile_id = :gabriel and kind = 'chamado'), 1, 'o entregador recebe um aviso no celular');
select ok((select body from push_outbox where profile_id = :gabriel and kind = 'chamado') like '%Sem obrigação%', 'o aviso diz que não é obrigatório');
select ok((select body || title from push_outbox where profile_id = :gabriel and kind = 'chamado') !~ '[0-9]{8,}', 'sem telefone no aviso');
select is((select count(*)::int from push_outbox o join partners p on p.id = o.profile_id where o.kind = 'chamado' and p.online), 0, 'quem já está online não é chamado');
select is((select count(*)::int from audit_log where action = 'chamar_entregadores' and city_id = :orizona), 1, 'fica registrado quem chamou');

select pg_temp.login(:gabriel);
select ok((partner_peak() -> 'call') is not null, 'o app do entregador mostra o convite');

-- Passados 30 minutos, pode chamar de novo
select pg_temp.logout();
update partner_calls set created_at = now() - interval '31 minutes' where city_id = :orizona;
select pg_temp.login(:franq);
select lives_ok(format('select city_call_partners(%L)', :orizona), 'depois de 30 minutos dá para chamar de novo');

select * from finish();
rollback;
