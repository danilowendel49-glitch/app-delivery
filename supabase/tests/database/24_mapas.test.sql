-- Mapas: a equipe da cidade vê os pontos da própria cidade, a rede vê as cidades, e nada do cliente sai junto.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(11);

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

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set leo '''a0000000-0000-0000-0000-000000000009'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''

-- um entregador online em cada cidade, com posição
update partners set online = true, position = app.point(-17.03, -48.29), position_updated_at = now() where id = :gabriel;
update partners set online = true, position = app.point(-16.62, -48.74), position_updated_at = now() where id = :leo;

select pg_temp.login(:loja);
select throws_ok(format('select city_map(%L)', :orizona), 'Sem permissão nesta cidade', 'a loja não vê o mapa da cidade');
select pg_temp.login(:gabriel);
select throws_ok(format('select city_map(%L)', :orizona), 'Sem permissão nesta cidade', 'o entregador não vê o mapa dos outros');
select pg_temp.login(:franq_leo);
select throws_ok(format('select city_map(%L)', :orizona), 'Sem permissão nesta cidade', 'a central de outra cidade não vê');
select throws_ok('select network_map()', 'Só a conta da rede acessa o painel da rede', 'nem o mapa da rede');

select pg_temp.login(:franq);
select city_map(:orizona) as m \gset
select is(jsonb_array_length(:'m'::jsonb -> 'partners'), 1, 'a central vê só o entregador online da própria cidade');
select is(:'m'::jsonb #>> '{partners,0,id}', :gabriel, 'e é o entregador certo');
select is(round((:'m'::jsonb #>> '{partners,0,lat}')::numeric, 2), -17.03, 'com a latitude certa');
select ok(jsonb_array_length(:'m'::jsonb -> 'stores') > 0, 'as lojas ativas com endereço aparecem');
select ok(not (:'m'::text ~* 'phone|cpf|address|customer'), 'nenhum dado de cliente sai no mapa');

select pg_temp.login(:rede);
select is(jsonb_array_length(network_map()), (select count(*)::int from cities), 'a rede vê todas as cidades');
select ok((select bool_and(r ? 'lat' and r ? 'status') from jsonb_array_elements(network_map()) r), 'cada cidade com posição e situação');

select * from finish();
rollback;
