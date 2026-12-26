-- Encomendas e mototáxi ligando e desligando com o cliente usando o app (bateria de 24/12):
-- aviso certo quando o serviço foi desligado, pedido em andamento continua e pode ser cancelado,
-- e a corrida cancelada por falta de piloto fala "piloto".
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(14);

-- Seguro de acidentes do mototáxi (decisão 8 de 26/12) marcado pela rede: teste próprio no 121
insert into city_insurance (city_id, kind, policy_number, valid_until) select id, 'acidentes_pessoais', 'AP-TESTE', '2030-12-31' from cities;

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
create or replace function pg_temp.quote(k text) returns int language sql as $$
  select (ride_quote(k, 'ad000000-0000-0000-0000-0000000000f1', 'ad000000-0000-0000-0000-0000000000f2')->>'price_cents')::int;
$$;

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location, label)
select 'ad000000-0000-0000-0000-0000000000f1', :cli, :orizona, n.id, 'Rua 1', '10', app.point(-17.0331, -48.2962), 'Casa'
from neighborhoods n where n.city_id = :orizona and n.name = 'Centro';
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location, label)
select 'ad000000-0000-0000-0000-0000000000f2', :cli, :orizona, n.id, 'Rua 8', '200', app.point(-17.0270, -48.2890), 'Casa da Maria'
from neighborhoods n where n.city_id = :orizona and n.name = 'Vila Nova';
update cities set rules = (rules - 'rain_until') || '{"auto_dispatch": 1}' where id = :orizona;

-- 1. Nunca funcionou na cidade: continua "ainda não chegou"
select pg_temp.login(:cli);
select throws_ok($$select pg_temp.quote('moto')$$, 'Mototáxi ainda não chegou na sua cidade', 'cidade que nunca teve mototáxi');

-- 2. Liga encomenda e mototáxi, cliente pede uma encomenda e uma corrida
select pg_temp.login(:rede);
select lives_ok($$select ride_settings_save('c0000000-0000-0000-0000-00000000000a', 'moto', '{"enabled": true, "first_ride_top_rated": false}')$$, 'rede liga o mototáxi');
select pg_temp.login(:franq);
select lives_ok($$select ride_settings_save('c0000000-0000-0000-0000-00000000000a', 'encomenda', '{"enabled": true}')$$, 'gestor liga a encomenda');

select pg_temp.login(:cli);
create temp table t_ids (k text primary key, id uuid);
grant all on t_ids to authenticated;
insert into t_ids select 'enc', ride_request('encomenda', 'enviar', 'ad000000-0000-0000-0000-0000000000f1', 'ad000000-0000-0000-0000-0000000000f2',
  '{"description": "Bolo", "size": "P", "declared_cents": 0, "rules_ok": true}', 'Dona Lúcia', '', 'dinheiro', pg_temp.quote('encomenda'));
insert into t_ids select 'moto', moto_request('ad000000-0000-0000-0000-0000000000f1', 'ad000000-0000-0000-0000-0000000000f2', 'dinheiro', pg_temp.quote('moto'));
select is((select count(*)::int from t_ids), 2, 'pediu encomenda e corrida');

-- 3. Gestor desliga os dois no meio (pico)
select pg_temp.login(:franq);
select lives_ok($$select ride_settings_save('c0000000-0000-0000-0000-00000000000a', 'encomenda', '{"enabled": false}')$$, 'gestor desliga a encomenda');
select lives_ok($$select ride_settings_save('c0000000-0000-0000-0000-00000000000a', 'moto', '{"enabled": false}')$$, 'gestor desliga o mototáxi');
select throws_ok($$select ride_settings_save('c0000000-0000-0000-0000-00000000000a', 'moto', '{"enabled": true}')$$,
  'Só a rede liga o mototáxi numa cidade (precisa da prefeitura, do advogado e do seguro)', 'gestor não liga o mototáxi de novo');

select pg_temp.login(:cli);
select is(ride_services(:orizona), '{}'::jsonb, 'Início não mostra mais os atalhos');
select throws_ok($$select pg_temp.quote('encomenda')$$, 'As encomendas estão desligadas agora na sua cidade', 'aviso de desligado agora (encomenda)');
select throws_ok($$select pg_temp.quote('moto')$$, 'O mototáxi está desligado agora na sua cidade', 'aviso de desligado agora (mototáxi)');
select is((ride_detail((select id from t_ids where k = 'enc'))->>'status'), 'procurando', 'encomenda já pedida continua aparecendo');
select lives_ok($$select ride_cancel((select id from t_ids where k = 'enc'), 'Cliente desistiu')$$, 'cliente cancela com o serviço desligado');

-- 4. Busca esgotada: a corrida fala piloto, a encomenda fala entregador
select pg_temp.logout();
select app.as_server();
update rides set created_at = now() - interval '1 hour' where id = (select id from t_ids where k = 'moto');
select app.run_dispatch();
select is((select cancel_reason from rides where id = (select id from t_ids where k = 'moto')), 'Nenhum piloto disponível agora', 'corrida sem piloto fala piloto');
select is((select status from rides where id = (select id from t_ids where k = 'enc')), 'cancelada', 'encomenda cancelada pelo cliente fica cancelada');

select * from finish();
rollback;
