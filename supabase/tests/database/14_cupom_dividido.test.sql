-- Cupom da operação com divisão do desconto entre loja e app, definida na criação.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(15);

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

\set cli '''a0000000-0000-0000-0000-000000000006'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set commission_bp = 1000, cashback_bp = 0, is_open = true where id = :burger;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select 'ad000000-0000-0000-0000-000000000001', :cli, :orizona, n.id, 'Rua 5', '30'
from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
update profiles set full_name = 'Karoline Souza', cpf = '12345678909' where id = :cli;
-- 2 x R$ 12,00 = R$ 24,00
select format('[{"product_id": "%s", "quantity": 2}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset

select is(app.coupon_store_part(999, 5000), 500, 'parte da loja arredonda igual ao app (999 x 50% = 500)');
select is((select store_share_bp from coupons where code = 'BEMVINDO' and city_id = :orizona), 0, 'cupom antigo da cidade toda segue pago pelo app');

-- A operação cria o cupom já com a divisão: loja paga 40%, app 60%
select pg_temp.login(:franq);
select city_save_coupon(:orizona, '{"code": "DIVIDE10", "type": "valor", "value": 1000, "store_share_bp": 4000, "rules": {"per_customer_limit": 5}}') as cup \gset
select throws_ok(format($$select city_save_coupon('%s', '{"code": "ERRADO", "type": "valor", "value": 500, "store_share_bp": 12000}')$$, :orizona),
  'A parte da loja no desconto precisa ser de 0% a 100%', 'divisão fora de 0 a 100% não salva');
select is((select (c ->> 'store_share_bp')::int from jsonb_array_elements(city_marketing(:orizona) -> 'coupons') c where c ->> 'code' = 'DIVIDE10'),
  4000, 'a lista de cupons mostra a divisão');

-- A loja cria o próprio cupom: sempre 100% dela, mesmo se tentar outra divisão
select pg_temp.login(:loja);
insert into coupons (city_id, store_id, code, type, value, store_share_bp) values (:orizona, :burger, 'DALOJA', 'valor', 300, 0);
select is((select store_share_bp from coupons where code = 'DALOJA'), 10000, 'cupom criado pela loja é pago 100% pela loja');
select throws_ok($$update coupons set store_share_bp = 0 where code = 'DALOJA'$$, 'A divisão do desconto só a cidade altera', 'a loja não muda a divisão');

-- Cliente usa o cupom dividido
select pg_temp.login(:cli);
select quote_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'DIVIDE10') as q \gset
select is((:'q'::jsonb -> 'coupon' ->> 'discount_cents') || ' / ' || (:'q'::jsonb -> 'coupon' ->> 'store_discount_cents') || ' / ' || (:'q'::jsonb -> 'coupon' ->> 'funded_by'),
  '1000 / 400 / dividido', 'prévia do pedido: R$ 10,00 de desconto, R$ 4,00 da loja');
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'dinheiro_entrega', 'DIVIDE10') ->> 'order_id' as o1 \gset
select pg_temp.logout();
select is((select discount_cents || ' / ' || discount_store_cents from orders where id = :'o1'), '1000 / 400', 'a parte da loja fica copiada no pedido');
-- subtotal 2400, comissão 10% = 240, parte da loja no cupom = 400
select is((select (app.order_split(o) ->> 'store_cents')::int from orders o where id = :'o1'), 2400 - 240 - 400, 'a loja recebe subtotal menos comissão menos a parte dela no desconto');
select is((select (app.order_split(o) ->> 'city_cents')::int + (app.order_split(o) ->> 'store_cents')::int from orders o where id = :'o1'),
  (select total_cents from orders where id = :'o1'), 'loja + cidade fecham com o total pago');

-- Mudar a divisão depois não mexe no pedido já feito
select pg_temp.login(:franq);
select city_save_coupon(:orizona, format('{"id": "%s", "code": "DIVIDE10", "type": "valor", "value": 1000, "store_share_bp": 10000, "rules": {"per_customer_limit": 5}}', :'cup')::jsonb);
select pg_temp.logout();
select is((select discount_store_cents from orders where id = :'o1'), 400, 'pedido antigo mantém a divisão da hora da compra');
select pg_temp.login(:loja);
select throws_ok(format($$update orders set discount_store_cents = 0 where id = '%s'$$, :'o1'), 'Valores do pedido só podem ser alterados pelo servidor', 'a loja não mexe na parte dela');

-- Cupom da loja: 100% da loja
select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'dinheiro_entrega', 'DALOJA') ->> 'order_id' as o2 \gset
select pg_temp.logout();
select is((select discount_cents || ' / ' || discount_store_cents from orders where id = :'o2'), '300 / 300', 'cupom da loja: a loja paga os R$ 3,00');

-- Cupom antigo da cidade: app paga tudo
select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'dinheiro_entrega', 'BEMVINDO') ->> 'order_id' as o3 \gset
select pg_temp.logout();
select is((select discount_cents || ' / ' || discount_store_cents from orders where id = :'o3'), '500 / 0', 'cupom sem parte da loja: o app paga tudo');
select is((select (app.order_split(o) ->> 'store_cents')::int from orders o where id = :'o3'), 2400 - 240, 'e a loja recebe sem desconto nenhum');

select * from finish();
rollback;
