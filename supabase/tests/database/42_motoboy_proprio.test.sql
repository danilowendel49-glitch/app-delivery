-- Motoboy próprio da loja: o pedido não vai para os entregadores do app e a taxa de entrega fica com a loja.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(21);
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
create or replace function pg_temp.code(o uuid) returns text language sql security definer as $$
  select delivery_code::text from public.orders where id = o;
$$;

\set loja '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set parceiro '''a0000000-0000-0000-0000-000000000008'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

delete from payouts;
delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set commission_bp = 1000, cashback_bp = 0, is_open = true, status = 'ativa', min_order_cents = 0,
  free_delivery_above_cents = null where id = :burger;
update delivery_fee_rules set rain_extra_on = false where city_id = :orizona;
update neighborhoods set delivery_fee_cents = 700 where city_id = :orizona and name = 'Campo Formoso';
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select 'ad000000-0000-0000-0000-000000000042', :cli, :orizona, n.id, 'Rua 4', '42'
from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
update profiles set full_name = 'Karoline Souza', cpf = '12345678909' where id = :cli;
-- 2 x R$ 12,00 = R$ 24,00 de produtos + R$ 7,00 de entrega
select format('[{"product_id": "%s", "quantity": 2}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset

-- 1) A loja liga o motoboy próprio
select pg_temp.login(:loja);
update stores set own_delivery = true where id = :burger;
select is((select own_delivery from stores where id = :burger), true, 'dono liga o motoboy próprio');
select pg_temp.logout();

-- 2) Pedidos novos copiam a escolha
select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000042', :'itens', 'dinheiro_entrega') ->> 'order_id' as oa \gset
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000042', :'itens', 'pix_online') ->> 'order_id' as ob \gset
select place_order(:burger, 'retirada', null, :'itens', 'dinheiro_entrega') ->> 'order_id' as oret \gset
select pg_temp.logout();
select is((select own_delivery from orders where id = :'oa'), true, 'pedido de entrega copia o motoboy próprio da loja');
select is((select own_delivery from orders where id = :'oret'), false, 'retirada não é entrega do motoboy');
select is((select delivery_fee_cents from orders where id = :'oa'), 700, 'o cliente paga a taxa de entrega normal');
select throws_ok(format('update orders set own_delivery = false where id = %L', :'oa'),
                 'P0001', 'Quem entrega o pedido é definido na hora da compra', 'a escolha não muda depois da compra');

-- Pix confirmado no pedido B
update payments set gateway_id = 'pay-42' where order_id = :'ob';
select payment_event('pay-42', 'PAYMENT_RECEIVED');

-- 3) Ninguém do app recebe oferta
select pg_temp.login(:loja);
select store_accept_order(:'oa');
select store_accept_order(:'ob');
select pg_temp.logout();
select is((select count(*)::int from dispatch_offers where order_id in (:'oa', :'ob')), 0, 'nenhuma oferta para entregador do app');
select is((select dispatch_alert from orders where id = :'oa'), false, 'a central não recebe alerta de pedido sem entregador');
select is(app.dispatch_order(:'oa'), null, 'despacho ignora o pedido');
select throws_ok(format('insert into dispatch_offers (city_id, order_id, partner_id, amount_cents, expires_at) values (%L, %L, %L, 500, now() + interval ''1 minute'')',
                        :orizona, :'oa', :parceiro),
                 'P0001', 'Este pedido é entregue pelo motoboy da loja', 'oferta direta também não passa');
select throws_ok(format('update orders set partner_id = %L where id = %L', :parceiro, :'oa'),
                 'P0001', 'Este pedido é entregue pelo motoboy da loja', 'a central não passa o pedido a um entregador do app');

-- 4) A loja leva até o fim: pronto, saiu e entregue com o código do cliente
select pg_temp.login(:loja);
select is((select status::text from orders where id = :'oa'), 'em_preparo', 'aceito entra em preparo');
select store_advance_order(:'oa');
select throws_ok(format('select store_rush_order(%L)', :'oa'), 'P0001', 'Este pedido é entregue pelo motoboy da loja', 'pedir pressa não vale');
select is(store_advance_order(:'oa'), 'coletado', 'loja marca que o motoboy saiu');
select is(complete_order(:'oa', pg_temp.code(:'oa')), true, 'loja confirma a entrega com o código');
select store_advance_order(:'ob'); select store_advance_order(:'ob');
select complete_order(:'ob', pg_temp.code(:'ob'));
select pg_temp.logout();
select is((select status::text from orders where id = :'oa'), 'entregue', 'pedido entregue');
select is((select count(*)::int from wallet_entries where order_id in (:'oa', :'ob') and owner_type = 'parceiro'), 0, 'nenhum entregador recebe por esses pedidos');

-- 5) Dinheiro: a taxa de entrega é da loja; a comissão dos produtos continua
select is((app.order_split(o) ->> 'store_cents')::int, 2400 - 240 + 700, 'parte da loja = produtos - comissão + taxa de entrega')
from orders o where o.id = :'oa';
select app.close_week(:orizona, app.week_of(now()));
-- A (dinheiro com o motoboy): a loja já recebeu 31,00 e fica devendo a comissão de 2,40
-- B (Pix no app): a loja recebe 21,60 dos produtos + 7,00 da entrega = 28,60
select is((select amount_cents from payouts where owner_type = 'loja' and owner_id = :burger), -240 + 2860, 'repasse: dinheiro do motoboy conta como recebido pela loja');
select is((select (details ->> 'partner_collected_cents')::int from payouts where owner_type = 'loja' and owner_id = :burger), 0,
          'nada aparece como recebido por entregador');

-- 6) Frete grátis da loja com motoboy próprio não é cobrado pelo app
update stores set free_delivery_above_cents = 1000, free_delivery_paid_by = 'loja' where id = :burger;
select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000042', :'itens', 'dinheiro_entrega') ->> 'order_id' as ofree \gset
select pg_temp.logout();
select is((select delivery_fee_cents || '/' || free_delivery_store_cents from orders where id = :'ofree'), '0/0', 'frete grátis: cliente não paga e o app não cobra da loja');

-- 7) Desligado, volta tudo como antes
update stores set own_delivery = false, free_delivery_above_cents = null where id = :burger;
select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000042', :'itens', 'dinheiro_entrega') ->> 'order_id' as oc \gset
select pg_temp.logout();
select is((app.order_split(o) ->> 'store_cents')::int, 2400 - 240, 'sem motoboy próprio a taxa de entrega fica com a entrega do app')
from orders o where o.id = :'oc';

select * from finish();
rollback;
