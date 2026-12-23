-- Bandeira 2: o acréscimo por horário fica no pedido e vai inteiro para o entregador.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(14);
-- Estes testes olham o despacho mais perto; chamam o entregador logo no aceite (regra "aceite" da cidade).
-- A hora de chamar (pronto, antes, aceite) é testada no 101.
update public.cities set rules = rules || '{"dispatch_when": "aceite"}' where id = 'c0000000-0000-0000-0000-00000000000a';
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
create or replace function pg_temp.offer(o uuid) returns public.dispatch_offers language sql as $$
  select * from public.dispatch_offers where order_id = o and responded_at is null limit 1;
$$;
-- Cliente faz o pedido e a loja aceita; devolve o id
create or replace function pg_temp.new_order(pay public.payment_method, addr uuid) returns uuid language plpgsql as $$
declare
  oid uuid;
  itens jsonb;
begin
  perform pg_temp.logout();
  select jsonb_build_array(jsonb_build_object('product_id', id, 'quantity', 2)) into itens
  from public.products where store_id = '5a000000-0000-0000-0000-000000000001' and name = 'Item simples';
  perform pg_temp.login('a0000000-0000-0000-0000-000000000006');
  oid := (public.place_order('5a000000-0000-0000-0000-000000000001', 'entrega', addr, itens, pay) ->> 'order_id')::uuid;
  perform pg_temp.login('a0000000-0000-0000-0000-000000000004');
  perform public.store_accept_order(oid);
  perform pg_temp.logout();
  return oid;
end $$;

\set dono '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set reuber '''a0000000-0000-0000-0000-000000000011'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set pizza '''5a000000-0000-0000-0000-000000000002'''
\set lanchonete '''5b000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set ad1 '''ad000000-0000-0000-0000-000000000001'''
\set ad2 '''ad000000-0000-0000-0000-000000000002'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0 where id = :burger;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select :ad1, :cli, :orizona, n.id, 'Rua 5', '30' from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select :ad2, :cli, :orizona, n.id, 'Rua 1', '10' from neighborhoods n where n.city_id = :orizona and n.name = 'Centro';
update profiles set full_name = 'Karoline Souza', cpf = '12345678909' where id = :cli;
select pg_temp.login(:gabriel);
select partner_set_online(true, -17.0358, -48.2962);
select pg_temp.logout();

-- ---------------------------------------------------------------- sem faixa: nada muda
delete from delivery_surcharges where city_id = :orizona;
select pg_temp.new_order('cartao_entrega', :ad1) as p0 \gset
select is((select delivery_surcharge_cents from orders where id = :'p0'), 0, 'fora da Bandeira 2 o pedido não guarda acréscimo');
select (pg_temp.offer(:'p0')).amount_cents as base \gset
select pg_temp.login(:operador);
select city_cancel_order(:'p0', 'Teste');
select pg_temp.logout();

-- ---------------------------------------------------------------- com Bandeira 2 de R$ 2,50 o dia inteiro
insert into delivery_surcharges (city_id, weekday, starts_at, ends_at, extra_cents) select :orizona, d, '00:00', '23:59:59.999', 250 from generate_series(0, 6) d;
select pg_temp.new_order('cartao_entrega', :ad1) as p1 \gset
select is((select delivery_surcharge_cents from orders where id = :'p1'), 250, 'o pedido guarda o acréscimo cobrado do cliente');
select is((pg_temp.offer(:'p1')).amount_cents, :base + 250, 'a oferta ao entregador já mostra o ganho com o acréscimo inteiro');
select pg_temp.login(:gabriel);
select partner_accept_offer((select id from dispatch_offers where order_id = :'p1' and responded_at is null));
select pg_temp.logout();
select is((select partner_amount_cents from orders where id = :'p1'), :base + 250, 'ao aceitar, o ganho do pedido inclui o acréscimo inteiro');
select is((select partner_bonus_cents from orders where id = :'p1'), (select partner_bonus_cents from orders where id = :'p0') + 0, 'o acréscimo não entra como bônus da cidade');

-- a faixa muda depois da compra: o pedido continua com o valor da hora da compra
update delivery_surcharges set extra_cents = 900 where city_id = :orizona;
select is((select delivery_surcharge_cents from orders where id = :'p1'), 250, 'mudar a faixa depois não muda o pedido já feito');
update delivery_surcharges set extra_cents = 250 where city_id = :orizona;

-- frete grátis: o cliente não paga o acréscimo, o entregador recebe do mesmo jeito
update stores set free_delivery_above_cents = 1 where id = :burger;
update neighborhoods set free_delivery_eligible = true where city_id = :orizona;
select pg_temp.new_order('cartao_entrega', :ad1) as p4 \gset
select is((select delivery_fee_cents from orders where id = :'p4'), 0, 'com frete grátis o cliente não paga entrega');
select is((select delivery_surcharge_cents from orders where id = :'p4'), 250, 'mas o acréscimo do entregador continua guardado');
select is((pg_temp.offer(:'p4')).amount_cents, :base + 250, 'e entra inteiro na oferta');
select pg_temp.login(:operador);
select city_cancel_order(:'p4', 'Teste');
select pg_temp.logout();
update stores set free_delivery_above_cents = null where id = :burger;

-- a central passa na mão: mesmo ganho
select pg_temp.new_order('cartao_entrega', :ad1) as p2 \gset
select pg_temp.login(:operador);
select city_assign_partner(:'p2', :gabriel);
select pg_temp.logout();
select is((select partner_amount_cents from orders where id = :'p2'), :base + 250, 'passando na mão pela central, o entregador recebe o acréscimo inteiro');

-- retirada não tem acréscimo
select pg_temp.login(:cli);
select (place_order(:burger, 'retirada', null, (select jsonb_build_array(jsonb_build_object('product_id', id, 'quantity', 1)) from products where store_id = :burger and name = 'Item simples'), 'dinheiro_entrega') ->> 'order_id') as p3 \gset
select pg_temp.logout();
select is((select delivery_surcharge_cents from orders where id = :'p3'), 0, 'pedido para retirar não guarda acréscimo');

-- ---------------------------------------------------------------- ninguém muda direto
select pg_temp.login(:gabriel);
select throws_ok(format($$ update orders set delivery_surcharge_cents = 5000 where id = %L $$, :'p1'), 'P0001', 'Valores do pedido só podem ser alterados pelo servidor', 'o entregador não aumenta o próprio acréscimo');
select pg_temp.login(:dono);
select throws_ok(format($$ update orders set delivery_surcharge_cents = 0 where id = %L $$, :'p1'), null, null, 'a loja não zera o acréscimo');
select pg_temp.logout();
select is((select delivery_surcharge_cents from orders where id = :'p1'), 250, 'e o valor segue igual');

select * from finish();
rollback;
