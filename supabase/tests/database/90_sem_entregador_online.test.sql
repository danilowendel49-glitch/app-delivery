-- Sem entregador online: cliente e loja ficam sabendo; quem não tem a ver com o pedido não.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(6);
create or replace function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
end $$;

\set cli '''a0000000-0000-0000-0000-000000000006'''
\set outro '''a0000000-0000-0000-0000-000000000007'''
\set dono '''a0000000-0000-0000-0000-000000000004'''
\set dono_leo '''a0000000-0000-0000-0000-000000000005'''
\set ori '''c0000000-0000-0000-0000-00000000000a'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set ped '''0d000000-0000-0000-0000-000000000090'''

set local session_replication_role = replica;
insert into orders (id, city_id, store_id, customer_id, type, status, subtotal_cents, delivery_fee_cents, total_cents, payment_method)
values (:ped, :ori, :burger, :cli, 'entrega', 'em_preparo', 2000, 500, 2500, 'cartao_entrega');
set local session_replication_role = origin;
update stores set own_delivery = false, accepts_delivery = true where id = :burger;
update partners set online = false where city_id = :ori;

select pg_temp.login(:cli);
select is(order_waiting_courier(:ped), true, 'cliente fica sabendo que não há entregador online');
select pg_temp.login(:outro);
select is(order_waiting_courier(:ped), false, 'outra pessoa não descobre nada sobre o pedido');
select pg_temp.login(:dono);
select is(order_waiting_courier(:ped), true, 'a loja fica sabendo');
select pg_temp.login(:dono_leo);
select is(order_waiting_courier(:ped), false, 'loja de outra cidade não descobre');

reset role;
update partners set online = true where id = (select id from partners where city_id = :ori and status = 'aprovado' limit 1);
select pg_temp.login(:cli);
select is(order_waiting_courier(:ped), false, 'com entregador online, some o aviso do cliente');
reset role;
update partners set online = false where city_id = :ori;
set local session_replication_role = replica;
update orders set status = 'entregue' where id = :ped;
set local session_replication_role = origin;
select pg_temp.login(:cli);
select is(order_waiting_courier(:ped), false, 'pedido entregue não avisa');
reset role;

select * from finish();
rollback;
