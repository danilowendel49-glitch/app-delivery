-- Link de loja: diz a cidade só de loja ativa em cidade ativa, também para o visitante sem login.
-- Entregador no cartão da loja: primeiro nome e chegada, só para a loja dona do pedido.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(10);
\set burger '''5a000000-0000-0000-0000-000000000001'''
select city_id as burger_city from public.stores where id = :burger \gset

set local role anon;
select is((select count(*) from public.store_link_city(:burger))::int, 1, 'visitante sem login descobre a cidade da loja');
select is((select id from public.store_link_city(:burger)), :'burger_city'::uuid,
  'a cidade devolvida é a da loja');
select is((select count(*) from public.store_link_city('00000000-0000-0000-0000-000000000000'))::int, 0, 'loja que não existe não devolve nada');
reset role;

update public.stores set status = 'pausada' where id = :burger;
set local role anon;
select is((select count(*) from public.store_link_city(:burger))::int, 0, 'loja que não está ativa não aparece');
reset role;

set local role authenticated;
select throws_ok($$ insert into public.cities(name, state) values ('X', 'GO') $$, null, null, 'a função não abre escrita em cidades');
reset role;

-- Entregador no cartão do pedido da loja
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
\set dono '''a0000000-0000-0000-0000-000000000004'''
\set outro_dono '''a0000000-0000-0000-0000-000000000005'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set moto '''a0000000-0000-0000-0000-000000000008'''
update public.stores set status = 'ativa' where id = :burger;
update public.profiles set full_name = 'Carlos Henrique Dias' where id = :moto;
select id as pedido from public.orders where store_id = :burger order by created_at desc limit 1 \gset
-- Coloca o pedido direto em "pronto" com entregador (sem passar pelas etapas, que outros testes já cobrem)
set local session_replication_role = replica;
update public.orders set partner_id = :moto, status = 'pronto', partner_at_store_at = now() where id = :'pedido';

select pg_temp.login(:dono);
select is((select partner_name from public.store_order_couriers(:burger) where order_id = :'pedido'), 'Carlos',
  'a loja vê só o primeiro nome do entregador');
select ok((select at_store_at from public.store_order_couriers(:burger) where order_id = :'pedido') is not null,
  'a loja vê que o entregador chegou');
select pg_temp.logout();

select pg_temp.login(:outro_dono);
select throws_ok(format('select * from public.store_order_couriers(%L)', :burger), '42501', null, 'dono de outra loja não vê');
select pg_temp.logout();
select pg_temp.login(:cli);
select throws_ok(format('select * from public.store_order_couriers(%L)', :burger), '42501', null, 'cliente não vê');
select pg_temp.logout();

update public.orders set status = 'entregue' where id = :'pedido';
set local session_replication_role = origin;
select pg_temp.login(:dono);
select is((select count(*) from public.store_order_couriers(:burger) where order_id = :'pedido')::int, 0, 'pedido entregue sai da lista');
select pg_temp.logout();
select * from finish();
rollback;
