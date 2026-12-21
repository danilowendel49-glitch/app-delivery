-- Item que faltou: a loja escolhe devolver o valor (estorno) ou mandar de novo, e a loja paga.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(27);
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
create or replace function pg_temp.item(o uuid, n text) returns uuid language sql security definer as $$
  select id from public.order_items where order_id = o and product_snapshot->>'name' = n;
$$;
create or replace function pg_temp.to_collected(o uuid) returns void language plpgsql as $$
begin
  perform pg_temp.login('a0000000-0000-0000-0000-000000000004');
  perform public.store_accept_order(o);
  for i in 1..4 loop
    exit when public.store_advance_order(o) = 'coletado';
  end loop;
  perform pg_temp.logout();
end $$;
create or replace function pg_temp.deliver(o uuid) returns void language plpgsql as $$
begin
  perform pg_temp.to_collected(o);
  perform pg_temp.login('a0000000-0000-0000-0000-000000000002');
  perform public.complete_order(o, pg_temp.code(o));
  perform pg_temp.logout();
end $$;

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set outro '''a0000000-0000-0000-0000-000000000008'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

delete from payouts;
delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set commission_bp = 1000, cashback_bp = 0, is_open = true, status = 'ativa', free_delivery_above_cents = null where id = :burger;
update neighborhoods set delivery_fee_cents = 700 where city_id = :orizona and name = 'Campo Formoso';
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select 'ad000000-0000-0000-0000-000000000033', :cli, :orizona, n.id, 'Rua 5', '30'
from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
update profiles set full_name = 'Karoline Souza', cpf = '12345678909' where id = :cli;
insert into products (store_id, category_id, name, price_cents)
select store_id, category_id, 'Batata grande', 3490 from products where store_id = :burger and name = 'Item simples';
-- 2 x R$ 12,00 + R$ 34,90 = R$ 58,90; com a entrega de R$ 7,00, R$ 65,90
select format('[{"product_id": "%s", "quantity": 2}, {"product_id": "%s", "quantity": 1}]',
  (select id from products where store_id = :burger and name = 'Item simples'),
  (select id from products where store_id = :burger and name = 'Batata grande')) as itens \gset

select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000033', :'itens', 'pix_online') ->> 'order_id' as o1 \gset
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000033', :'itens', 'dinheiro_entrega') ->> 'order_id' as o2 \gset
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000033', :'itens', 'dinheiro_entrega') ->> 'order_id' as o3 \gset
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000033', :'itens', 'pix_online') ->> 'order_id' as o4 \gset
select pg_temp.logout();
update payments set gateway_id = 'pay_33_a' where order_id = :'o1';
update payments set gateway_id = 'pay_33_b' where order_id = :'o4';
select payment_event('pay_33_a', 'PAYMENT_RECEIVED', 6590) as ev1 \gset
select payment_event('pay_33_b', 'PAYMENT_RECEIVED', 6590) as ev4 \gset
select pg_temp.deliver(:'o1');
select pg_temp.deliver(:'o2');
select pg_temp.to_collected(:'o4');
select pg_temp.item(:'o1', 'Batata grande') as c1, pg_temp.item(:'o1', 'Item simples') as s1,
       pg_temp.item(:'o2', 'Batata grande') as c2, pg_temp.item(:'o2', 'Item simples') as s2,
       pg_temp.item(:'o3', 'Batata grande') as c3, pg_temp.item(:'o4', 'Batata grande') as c4 \gset
select is((select status::text from orders where id = :'o1'), 'entregue', 'preparo: pedido pago pelo app e entregue');

-- Quem pode avisar e quando
select pg_temp.login(:cli);
select throws_ok(format($$select store_missing_item(%L, array[%L]::uuid[], 'estorno')$$, :'o1', :'c1'),
  'Pedido não encontrado', 'o cliente não registra item que faltou');
select pg_temp.login(:loja);
select throws_ok(format($$select store_missing_item(%L, array[%L]::uuid[], 'estorno')$$, :'o3', :'c3'),
  'Só dá para avisar item que faltou depois que o pedido saiu da loja', 'pedido que ainda está na loja não entra');
select throws_ok(format($$select store_missing_item(%L, array[%L]::uuid[], 'estorno')$$, :'o1', :'c2'),
  'Item não encontrado neste pedido', 'item de outro pedido não entra');
select throws_ok(format($$select store_missing_item(%L, array[%L]::uuid[], 'saldo')$$, :'o1', :'c1'),
  'Escolha devolver o valor ou mandar de novo', 'só existem as duas saídas');

-- Devolver o valor: estorno no Pix ou cartão, por conta da loja
select store_missing_item(:'o1', array[:'c1']::uuid[], 'estorno') as r1 \gset
select is((:'r1'::jsonb ->> 'refund_cents')::int, 3490, 'a batata de R$ 34,90 volta para o cliente');
select is((:'r1'::jsonb ->> 'store_charge_cents')::int, 3490, 'e a loja paga esse valor');
select throws_ok(format($$select store_missing_item(%L, array[%L]::uuid[], 'reenvio')$$, :'o1', :'c1'),
  'Este item já foi resolvido neste pedido', 'o mesmo item não é resolvido duas vezes');
select pg_temp.logout();
select is((select amount_cents || '/' || status::text || '/' || reason from refunds where issue_id = (:'r1'::jsonb ->> 'issue_id')::uuid),
  '3490/pendente/Item que faltou', 'o estorno do item entra na fila do gateway sem esperar aprovação');
select is((select status::text from payments where order_id = :'o1'), 'confirmado', 'o pagamento do pedido continua valendo');
select is((select status::text from orders where id = :'o1'), 'entregue', 'e o pedido continua entregue');
select ok(exists (select 1 from order_events where order_id = :'o1' and note like 'Faltou item:%'), 'o histórico do pedido registra');

-- O gateway avisa que devolveu uma parte
update refunds set gateway_id = 'pay_33_a' where issue_id = (:'r1'::jsonb ->> 'issue_id')::uuid;
select is(payment_event('pay_33_a', 'PAYMENT_PARTIALLY_REFUNDED'), 'estornado_parcial', 'aviso de devolução parcial');
select is((select r.status::text || '/' || p.status::text from refunds r join payments p on p.id = r.payment_id where r.issue_id = (:'r1'::jsonb ->> 'issue_id')::uuid),
  'feito/confirmado', 'o estorno fecha e o pagamento não vira estornado');

-- Pago na entrega: o app não tem o que estornar
select pg_temp.login(:loja);
select store_missing_item(:'o2', array[:'s2']::uuid[], 'estorno') as r2 \gset
select is((:'r2'::jsonb ->> 'refund_cents')::int || '/' || (:'r2'::jsonb ->> 'store_charge_cents')::int || '/' || (:'r2'::jsonb ->> 'amount_cents')::int,
  '0/0/2400', 'pedido pago em dinheiro: a loja devolve R$ 24,00 direto ao cliente, sem estorno e sem desconto');

-- Mandar de novo: pedido novo sem valor, a loja paga a entrega
select store_missing_item(:'o2', array[:'c2']::uuid[], 'reenvio') as r3 \gset
select pg_temp.logout();
select is((:'r3'::jsonb ->> 'store_charge_cents')::int, 700, 'a loja paga a entrega do bairro (R$ 7,00)');
select is((select status::text || '/' || source || '/' || total_cents || '/' || type::text from orders where id = (:'r3'::jsonb ->> 'resend_order_id')::uuid),
  'em_preparo/reenvio/0/entrega', 'o reenvio entra direto em preparo e não cobra nada do cliente');
select is((select customer_id from orders where id = (:'r3'::jsonb ->> 'resend_order_id')::uuid), :cli::uuid, 'vai para o mesmo cliente');
select is((select count(*)::int || '/' || sum(total_cents)::int || '/' || min(product_snapshot->>'name') from order_items where order_id = (:'r3'::jsonb ->> 'resend_order_id')::uuid),
  '1/0/Batata grande', 'leva só o item que faltou, sem preço');
select ok(exists (select 1 from print_jobs where order_id = (:'r3'::jsonb ->> 'resend_order_id')::uuid), 'e imprime na loja');
select pg_temp.login(:loja);
select throws_ok(format($$select store_missing_item(%L, array[%L]::uuid[], 'reenvio')$$, :'r3'::jsonb ->> 'resend_order_id',
  pg_temp.item((:'r3'::jsonb ->> 'resend_order_id')::uuid, 'Batata grande')),
  'Este pedido já é um reenvio. Se faltou de novo, fale com a central.', 'reenvio não gera outro reenvio');

-- Quem enxerga
select pg_temp.login(:cli);
select is((select count(*)::int from order_issues where order_id in (:'o1', :'o2')), 3, 'o cliente vê o que foi resolvido nos pedidos dele');
select pg_temp.login(:outro);
select is((select count(*)::int from order_issues), 0, 'outra pessoa não vê');
select pg_temp.logout();

-- Fechamento: o que a loja paga sai do repasse
select app.close_week(:orizona, app.week_of(now()));
select is((select (details ->> 'missing_item_cents')::int || '/' || (details ->> 'missing_items')::int from payouts where owner_type = 'loja' and owner_id = :burger),
  '4190/3', 'o fechamento mostra R$ 41,90 de itens que faltaram');
select amount_cents as com from payouts where owner_type = 'loja' and owner_id = :burger \gset
delete from refunds where issue_id is not null;
delete from order_issues;
select app.close_week(:orizona, app.week_of(now()));
select is((select amount_cents from payouts where owner_type = 'loja' and owner_id = :burger) - :com, 4190, 'e o saldo da loja cai exatamente esse valor');

-- Pedido cancelado depois de um estorno de item: só o resto volta
select pg_temp.login(:loja);
select store_missing_item(:'o4', array[:'c4']::uuid[], 'estorno') as r4 \gset
select pg_temp.logout();
select set_config('app.server', '1', true);
update orders set status = 'cancelado_loja', cancel_reason = 'Teste' where id = :'o4';
select is((select r.amount_cents from refunds r join payments p on p.id = r.payment_id where p.order_id = :'o4' and r.issue_id is null),
  3100, 'o estorno do pedido inteiro desconta o que já voltou pelo item (R$ 65,90 - R$ 34,90)');
select is((select sum(r.amount_cents)::int from refunds r join payments p on p.id = r.payment_id where p.order_id = :'o4'),
  6590, 'no total o cliente recebe de volta o que pagou, nem mais nem menos');

select * from finish();
rollback;
