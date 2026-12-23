-- Ordem das lojas no app: destaques da cidade, distância até o cliente e modo da cidade. Permissões.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(12);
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

\set operador '''a0000000-0000-0000-0000-000000000010'''
\set dono '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set bella '''5a000000-0000-0000-0000-000000000002'''
\set acai '''5a000000-0000-0000-0000-000000000003'''
\set loja_leo '''5b000000-0000-0000-0000-000000000001'''

-- Pontos conhecidos: Burger no centro, Bella a ~1 km
update stores set location = 'SRID=4326;POINT(-48.30 -17.03)'::extensions.geography where id = :burger;
update stores set location = 'SRID=4326;POINT(-48.30 -17.039)'::extensions.geography where id = :bella;

-- Destaques
select pg_temp.login(:dono);
select throws_ok(format($$ update stores set app_featured = true where id = %L $$, :burger), 'P0001',
  'A ordem da loja no app e as colunas do kanban só a cidade altera', 'loja não se coloca em destaque');
select throws_ok(format($$ select city_set_featured_stores(%L, array[%L]::uuid[]) $$, :orizona, :burger), 'P0001',
  'Só a central da cidade escolhe os destaques', 'dono de loja não escolhe destaques');

select pg_temp.login(:operador);
select lives_ok(format($$ select city_set_featured_stores(%L, array[%L]::uuid[]) $$, :orizona, :bella), 'central fixa um destaque');
select pg_temp.logout();
select ok((select app_featured from stores where id = :bella), 'Bella virou destaque');
select is((select app_position from stores where id = :bella), 1, 'destaque fica na posição 1');
select ok((select app_position from stores where id = :burger) > 1, 'as outras vão para depois do destaque');

select pg_temp.login(:operador);
select throws_ok(format($$ select city_set_featured_stores(%L, array[%L]::uuid[]) $$, :orizona, :loja_leo), 'P0001',
  'Loja de outra cidade na lista', 'não fixa loja de outra cidade');
select throws_ok(format($$ select city_set_featured_stores(%L, array[%L, %L, %L, %L, %L, %L]::uuid[]) $$,
  :orizona, :bella, :burger, :acai, gen_random_uuid(), gen_random_uuid(), gen_random_uuid()), 'P0001',
  'No máximo 5 lojas em destaque', 'no máximo 5 destaques');

-- Loja copiada ou nova não nasce destaque
select pg_temp.logout();
insert into stores (id, city_id, name, app_featured)
select gen_random_uuid(), :orizona, 'Nova destaque?', true;
select ok(not (select app_featured from stores where name = 'Nova destaque?'), 'loja nova nunca nasce destaque');

-- Distância até o endereço do cliente
select pg_temp.login(:cli);
select is((select meters from store_distances(-17.03, -48.30) where store_id = :burger), 0, 'loja no mesmo ponto fica a 0 m');
select ok((select meters from store_distances(-17.03, -48.30) where store_id = :bella) between 900 and 1100, 'Bella a cerca de 1 km');

-- Modo da cidade: vazio vira misturada
select pg_temp.logout();
update cities set rules = rules - 'store_order_mode' where id = :orizona;
select is(city_app_info(:orizona) ->> 'store_order_mode', 'misturada', 'sem escolha, o app usa a ordem misturada');

select * from finish();
rollback;
