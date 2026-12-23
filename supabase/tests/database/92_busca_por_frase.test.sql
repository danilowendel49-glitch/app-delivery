-- Busca por frase: sem acento, preço máximo, só a cidade pedida, só produto ativo de loja ativa.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(8);
create or replace function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
end $$;
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set ori '''c0000000-0000-0000-0000-00000000000a'''
\set leo '''c0000000-0000-0000-0000-00000000000b'''
\set burger '''5a000000-0000-0000-0000-000000000001'''

insert into products (id, store_id, name, description, price_cents, active) values
  ('9b000000-0000-0000-0000-000000000001', :burger, 'Açaí Zeta 500 ml', 'Com granola', 1800, true),
  ('9b000000-0000-0000-0000-000000000002', :burger, 'Pudim Zeta', 'Sobremesa da casa', 900, true),
  ('9b000000-0000-0000-0000-000000000003', :burger, 'Açaí Zeta escondido', null, 1000, false);

select pg_temp.login(:cli);
select is((select count(*)::int from search_products(:ori, '{acai,zeta}', '{}')), 1, 'acha sem acento e não mostra produto desativado');
select is((select count(*)::int from search_products(:ori, '{zeta}', '{}', 1000)), 1, 'respeita o preço máximo');
select is((select name from search_products(:ori, '{zeta}', '{}', null, true) limit 1), 'Pudim Zeta', 'barato primeiro');
select is((select count(*)::int from search_products(:ori, '{zeta}', '{pudim,sorvete}')), 1, 'tipo de comida: basta uma palavra');
select is((select count(*)::int from search_products(:ori, '{zeta,granola}', '{}')), 1, 'olha a descrição também');
select is((select count(*)::int from search_products(:leo, '{zeta}', '{}')), 0, 'nada de uma cidade aparece em outra');
select is((select count(*)::int from search_products(:ori, '{}', '{}')), 0, 'busca vazia não devolve o cardápio inteiro');
reset role;
set local session_replication_role = replica;
update stores set status = 'pausada' where id = :burger;
set local session_replication_role = origin;
select pg_temp.login(:cli);
select is((select count(*)::int from search_products(:ori, '{zeta}', '{}')), 0, 'loja que não está ativa não aparece');
reset role;

select * from finish();
rollback;
