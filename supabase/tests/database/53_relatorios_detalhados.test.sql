-- Lote 8: relatórios detalhados da cidade e da loja (opções e sabores, horários, clientes fiéis,
-- cupom x período anterior, 12 meses). Quem pode ler e se os números batem.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(12);
create or replace function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
end $$;

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set dono '''a0000000-0000-0000-0000-000000000004'''
\set dono_leo '''a0000000-0000-0000-0000-000000000005'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set bella '''5a000000-0000-0000-0000-000000000002'''

-- Um pedido vendido hoje com uma opção, feito direto no banco (o relatório só lê)
insert into orders (id, city_id, store_id, customer_id, status, type, payment_method, subtotal_cents, delivery_fee_cents, total_cents)
values ('0d000000-0000-0000-0000-0000000000a1', :orizona, :burger, :cli, 'entregue', 'retirada', 'dinheiro_entrega', 3300, 0, 3300);
insert into order_items (order_id, product_id, quantity, unit_price_cents, total_cents, product_snapshot, options_snapshot)
select '0d000000-0000-0000-0000-0000000000a1', p.id, 2, 1650, 3300, '{"name": "Pizza teste"}',
  '[{"name": "Calabresa", "group": "Sabores", "price_cents": 150}]'
from products p where p.store_id = :burger limit 1;

select pg_temp.login(:operador);
select city_reports_detail(:orizona, current_date - 1, current_date + 1) as r \gset
select ok((select (x ->> 'quantity')::int >= 2 from jsonb_array_elements(:'r'::jsonb -> 'options') x
           where x ->> 'option' = 'Calabresa' and x ->> 'group' = 'Sabores'), 'sabor vendido aparece com a quantidade');
select ok((select (x ->> 'extra_cents')::int >= 300 from jsonb_array_elements(:'r'::jsonb -> 'options') x where x ->> 'option' = 'Calabresa'),
  'valor cobrado pela opção vezes a quantidade');
select is(jsonb_array_length(:'r'::jsonb -> 'months'), 12, '12 meses no gráfico');
select ok(jsonb_array_length(:'r'::jsonb -> 'hours') > 0, 'pedidos por hora');
select ok(jsonb_array_length(:'r'::jsonb -> 'customers') > 0, 'clientes fiéis');
select ok(not exists (select 1 from jsonb_array_elements(:'r'::jsonb -> 'customers') x where x ? 'phone' or x ? 'customer_id'),
  'sem telefone nem id do cliente');
select throws_ok(format($$ select city_reports_detail(%L, current_date - 200, current_date) $$, :orizona), 'P0001',
  'Escolha um período de até 3 meses', 'período longo demais é recusado');

select pg_temp.login(:franq_leo);
select throws_ok(format($$ select city_reports_detail(%L, current_date, current_date) $$, :orizona), 'P0001',
  'Sem permissão nesta cidade', 'outra cidade não lê');

-- O dono do Burger também é dono da Açaí (como na demonstração), para conferir que as lojas não se misturam
select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
insert into user_roles (profile_id, role, store_id, city_id) values (:dono, 'loja_dono', '5a000000-0000-0000-0000-000000000003', :orizona) on conflict do nothing;
select pg_temp.login(:dono);
select ok((select (x ->> 'quantity')::int >= 2 from jsonb_array_elements(store_reports_detail(:burger, current_date - 1, current_date + 1) -> 'options') x
           where x ->> 'option' = 'Calabresa'), 'a loja vê os próprios sabores');
select throws_ok(format($$ select store_reports_detail(%L, current_date, current_date) $$, :bella), 'P0001',
  'Sem permissão nesta loja', 'dono não lê loja dos outros');
select is((select count(*) from jsonb_array_elements(store_reports_detail('5a000000-0000-0000-0000-000000000003', current_date - 1, current_date + 1) -> 'options') x
           where x ->> 'option' = 'Calabresa')::int, 0, 'outra loja do mesmo dono não mistura os números');

select pg_temp.login(:franq);
select lives_ok(format($$ select store_reports_detail(%L, current_date, current_date) $$, :burger), 'a cidade lê o relatório da loja');

select * from finish();
rollback;
