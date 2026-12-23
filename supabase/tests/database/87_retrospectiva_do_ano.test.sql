-- Retrospectiva do ano do cliente: só os pedidos entregues da própria pessoa, sem dado de mais ninguém.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(16);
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
-- Pedido pronto direto na tabela (o teste é de leitura; as regras de compra têm os testes delas)
create or replace function pg_temp.past_order(uid uuid, store uuid, at timestamptz, st public.order_status, item text, qty int, discount int default 0, cashback int default 0)
returns void language plpgsql as $$
declare oid uuid;
begin
  insert into public.orders (city_id, store_id, customer_id, type, status, subtotal_cents, delivery_fee_cents, discount_cents, total_cents, payment_method, cashback_earn_cents, created_at)
  values ((select city_id from public.stores where id = store), store, uid, 'retirada', st, 1000 * qty, 0, discount, 1000 * qty - discount, 'cartao_entrega', cashback, at)
  returning id into oid;
  insert into public.order_items (order_id, product_snapshot, quantity, unit_price_cents, total_cents)
  values (oid, jsonb_build_object('name', item), qty, 1000, 1000 * qty);
end $$;

\set cli '''a0000000-0000-0000-0000-000000000006'''
\set burger '''5a000000-0000-0000-0000-000000000001'''

-- Gatilhos de compra desligados só para montar o passado
set local session_replication_role = replica;
select store_b.id as outra from stores store_b where store_b.id <> :burger and store_b.city_id = (select city_id from stores where id = :burger) limit 1 \gset
-- Ano de teste longe (2031), para não misturar com dados já carregados. 3 entregues na loja A (domingo à noite), 1 na loja B, 1 cancelado e 1 de 2030
select pg_temp.past_order(:cli, :burger, '2031-03-02 20:00-03', 'entregue', 'Cheeseburger', 2, 300, 50);
select pg_temp.past_order(:cli, :burger, '2031-03-09 21:00-03', 'entregue', 'Cheeseburger', 1);
select pg_temp.past_order(:cli, :burger, '2031-03-16 19:30-03', 'entregue', 'Batata', 1);
select pg_temp.past_order(:cli, :'outra', '2031-07-10 12:00-03', 'entregue', 'Pizza', 1, 0, 100);
select pg_temp.past_order(:cli, :burger, '2031-08-10 12:00-03', 'cancelado_loja', 'Cheeseburger', 9);
select pg_temp.past_order(:cli, :burger, '2030-12-31 22:00-03', 'entregue', 'Suco', 4);
-- virada do ano em Brasília: 01/01/2032 01h UTC ainda é 31/12/2031 às 22h aqui
select pg_temp.past_order(:cli, :burger, '2032-01-01 01:00+00', 'entregue', 'Batata', 1);
-- outros clientes da cidade, para a posição: um pede mais, os outros menos
select pg_temp.past_order('a0000000-0000-0000-0000-000000000007', :burger, timestamptz '2031-02-01 12:00-03' + (n || ' days')::interval, 'entregue', 'Suco', 1) from generate_series(1, 8) n;
select pg_temp.past_order(u, :burger, '2031-04-01 12:00-03', 'entregue', 'Suco', 1)
from unnest(array['a0000000-0000-0000-0000-000000000008', 'a0000000-0000-0000-0000-000000000009', 'a0000000-0000-0000-0000-000000000010']::uuid[]) u;
set local session_replication_role = origin;

select throws_ok($$select my_year_review(2031)$$, 'Faça login primeiro', 'sem login não tem retrospectiva');
select throws_ok($$set local role anon; select public.my_year_review(2031)$$, '42501', null, 'quem não entrou nem chama a função');
select pg_temp.logout();

select pg_temp.login(:cli);
select my_year_review(2031) as r \gset
select is((:'r'::jsonb ->> 'orders')::int, 5, 'conta só os entregues do ano (cancelado e ano passado ficam fora; a virada segue Brasília)');
select is((:'r'::jsonb ->> 'stores')::int, 2, 'lojas diferentes');
select is((:'r'::jsonb ->> 'items')::int, 6, 'itens somados');
select is((:'r'::jsonb ->> 'spent_cents')::int, 5700, 'total pago em centavos');
select is((:'r'::jsonb ->> 'saved_cents')::int, 450, 'economia = descontos + cashback');
select is(:'r'::jsonb -> 'top_store' ->> 'orders', '4', 'loja do ano com a contagem dela');
select is(:'r'::jsonb -> 'top_item', '{"name": "Cheeseburger", "quantity": 3}'::jsonb, 'o que mais pediu');
select is((:'r'::jsonb ->> 'top_weekday')::int, 0, 'dia preferido: domingo');
select is(:'r'::jsonb ->> 'top_period', 'noite', 'período preferido: noite');
select is((:'r'::jsonb ->> 'top_month')::int, 3, 'mês com mais pedidos: março');
select is((:'r'::jsonb ->> 'top_percent')::int, 40, '2º de 5 clientes da cidade: entre os 40% que mais pediram');
select ok(:'r'::jsonb::text !~ 'a0000000-0000-0000-0000-00000000000[789]', 'nenhum dado de outro cliente sai na resposta');
select is((my_year_review(2030) ->> 'orders')::int, 1, 'dá para ver o ano anterior');
select is(my_year_review(2029), '{"year": 2029, "orders": 0}'::jsonb, 'ano sem pedido volta vazio');

select * from finish();
rollback;
