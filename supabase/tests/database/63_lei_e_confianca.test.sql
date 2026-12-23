-- Lote C: "para onde vai seu dinheiro" (só o dono do pedido vê, e a conta fecha) e "Meus dados".
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(20);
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
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set ad1 '''ad000000-0000-0000-0000-000000000001'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0, free_delivery_above_cents = null where id = :burger;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, reference, label)
select :ad1, :cli, :orizona, n.id, 'Rua 5', '30', 'Portão azul', 'Casa da vó' from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
update profiles set full_name = 'Karoline Souza', cpf = '12345678909', email = 'karoline@exemplo.com' where id = :cli;
delete from delivery_surcharges where city_id = :orizona;
select pg_temp.login(:gabriel);
select partner_set_online(true, -17.0358, -48.2962);
select pg_temp.logout();

-- ---------------------------------------------------------------- para onde vai o dinheiro
select pg_temp.new_order('cartao_entrega', :ad1) as p1 \gset
select total_cents as total, commission_cents as com, subtotal_cents as sub from orders where id = :'p1' \gset

select pg_temp.login(:cli);
select ok((my_order_split(:'p1')->>'courier_pending')::boolean, 'antes de um entregador aceitar, a parte dele aparece como "a definir"');
select is((my_order_split(:'p1')->>'store_cents')::int, :sub - :com, 'a loja fica com os produtos menos a comissão');
select pg_temp.login(:gabriel);
select partner_accept_offer((select id from dispatch_offers where order_id = :'p1' and responded_at is null));
select pg_temp.logout();
select partner_amount_cents as ganho from orders where id = :'p1' \gset

select pg_temp.login(:cli);
select is((my_order_split(:'p1')->>'courier_cents')::int, :ganho, 'depois do aceite, mostra o ganho do entregador');
select ok(not (my_order_split(:'p1')->>'courier_pending')::boolean, 'e deixa de aparecer "a definir"');
select is((select (x->>'store_cents')::int + (x->>'courier_cents')::int + (x->>'platform_cents')::int - (x->>'platform_paid_cents')::int
           from my_order_split(:'p1') x), :total, 'loja + entregador + plataforma fecha com o total pago');
select ok((my_order_split(:'p1')->>'platform_cents')::int >= 0 and (my_order_split(:'p1')->>'platform_paid_cents')::int >= 0, 'nenhuma parte fica negativa');

-- só o dono do pedido vê
select pg_temp.login(:gabriel);
select throws_ok(format('select my_order_split(%L)', :'p1'), null, 'Pedido não encontrado', 'o entregador não vê a divisão pelo app do cliente');
select pg_temp.login(:dono);
select throws_ok(format('select my_order_split(%L)', :'p1'), null, 'Pedido não encontrado', 'a loja não vê por esta função');
select pg_temp.logout();
select set_config('role', 'anon', true);
select throws_ok(format('select my_order_split(%L)', :'p1'), '42501', null, 'sem login não chama a função');
select pg_temp.logout();

-- retirada: não tem entregador
select pg_temp.login(:cli);
select (place_order(:burger, 'retirada', null, (select jsonb_build_array(jsonb_build_object('product_id', id, 'quantity', 1)) from products where store_id = :burger and name = 'Item simples'), 'dinheiro_entrega') ->> 'order_id') as p2 \gset
select ok(not (my_order_split(:'p2')->>'has_courier')::boolean, 'retirada não tem parte do entregador');
select is((select (x->>'store_cents')::int + (x->>'platform_cents')::int - (x->>'platform_paid_cents')::int from my_order_split(:'p2') x),
          (select total_cents from orders where id = :'p2'), 'na retirada, loja + plataforma fecha com o total');

-- motoboy da loja: a entrega fica com a loja
select pg_temp.logout();
update stores set own_delivery = true where id = :burger;
select pg_temp.new_order('dinheiro_entrega', :ad1) as p3 \gset
update stores set own_delivery = false where id = :burger;
select pg_temp.login(:cli);
select ok((my_order_split(:'p3')->>'own_delivery')::boolean and not (my_order_split(:'p3')->>'has_courier')::boolean, 'com motoboy da loja não há parte de entregador do app');
select is((my_order_split(:'p3')->>'store_cents')::int,
          (select subtotal_cents - commission_cents + delivery_fee_cents from orders where id = :'p3'), 'e a taxa de entrega entra na parte da loja');

-- ---------------------------------------------------------------- meus dados
select my_data_export() as dados \gset
select is(:'dados'::jsonb->'cadastro'->>'cpf', '12345678909', 'a cópia traz o CPF inteiro do próprio cliente');
select is(:'dados'::jsonb->'enderecos'->0->>'apelido', 'Casa da vó', 'traz os endereços com apelido');
select is(jsonb_array_length(:'dados'::jsonb->'pedidos'), (select count(*)::int from orders where customer_id = :cli), 'traz todos os pedidos dele');
select ok(:'dados'::text not like '%delivery_code%' and :'dados'::text not like '%commission%', 'não leva código de entrega nem comissão');
select pg_temp.logout();
select is((select count(*)::int from audit_log where actor_id = :cli and action = 'baixar_meus_dados'), 1, 'baixar os dados fica registrado');
select pg_temp.login(:gabriel);
select is(jsonb_array_length(my_data_export()->'pedidos'), 0, 'outra pessoa só recebe os próprios dados (nenhum pedido do cliente)');
select pg_temp.logout();
select set_config('role', 'anon', true);
select throws_ok('select my_data_export()', '42501', null, 'sem login não baixa nada');
select pg_temp.logout();

select * from finish();
rollback;
