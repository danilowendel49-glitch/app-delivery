-- Código de entrega por cidade: valor da cidade e cliente marcado pela central. Padrão: código em todos.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(17);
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
create or replace function pg_temp.order_for(uid uuid, items text) returns uuid language plpgsql as $$
begin
  perform pg_temp.login(uid);
  return (place_order('5a000000-0000-0000-0000-000000000001', 'retirada', null, items::jsonb, 'cartao_entrega') ->> 'order_id')::uuid;
end $$;

\set cli '''a0000000-0000-0000-0000-000000000006'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true where id = :burger;
update profiles set full_name = 'Cliente Teste', cpf = '12345678909' where id = :cli;
select format('[{"product_id": "%s", "quantity": 2}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset

-- padrão: código em todos
select pg_temp.order_for(:cli, :'itens') as a \gset
select pg_temp.logout();
select is((select delivery_code_required from orders where id = :'a'), true, 'sem regra da cidade, o pedido pede código');

-- cidade dispensa até R$ 30
update cities set rules = rules || '{"code_free_up_to_cents": 3000}' where id = :orizona;
select pg_temp.order_for(:cli, :'itens') as b \gset
select pg_temp.logout();
select is((select delivery_code_required from orders where id = :'b'), false, 'pedido de até R$ 30 sai sem código');
select format('[{"product_id": "%s", "quantity": 4}]', id) as itens4 from products where store_id = :burger and name = 'Item simples' \gset
select pg_temp.order_for(:cli, :'itens4') as c \gset
select pg_temp.logout();
select is((select delivery_code_required from orders where id = :'c'), true, 'acima do valor continua pedindo código');

-- o cliente não vê o código quando não precisa, e a loja finaliza sem ele
select pg_temp.login(:cli);
select is(my_order_code(:'b'), null, 'o cliente não vê código no pedido que não pede');
select ok(my_order_code(:'c') ~ '^\d{4}$', 'e vê no pedido que pede');
update orders set delivery_code_required = false where id = :'c';
select pg_temp.login(:loja);
select throws_ok(format($$update orders set delivery_code_required = false where id = %L$$, :'c'), 'Valores do pedido só podem ser alterados pelo servidor', 'nem a loja muda a regra do pedido');
select pg_temp.logout();
select is((select delivery_code_required from orders where id = :'c'), true, 'o cliente não muda a regra do pedido');
select pg_temp.login(:loja);
select lives_ok(format($$select store_accept_order(%L)$$, :'b'), 'loja aceita');
select is(store_advance_order(:'b'), 'pronto', 'pronto');
select is(complete_order(:'b', ''), true, 'sem código exigido, finaliza direto');
select lives_ok(format($$select store_accept_order(%L)$$, :'c'), 'loja aceita o outro');
select is(store_advance_order(:'c'), 'pronto', 'pronto também');
select is(complete_order(:'c', ''), false, 'com código exigido, sem código não finaliza');

-- a central marca o cliente
select pg_temp.login(:cli);
select throws_ok(format($$select city_set_customer_code_rule(%L, %L, 'dispensar')$$, :orizona, :cli), 'Sem acesso a esta cidade', 'cliente não se marca');
select pg_temp.login(:franq);
select city_set_customer_code_rule(:orizona, :cli, 'sempre', 'reclamou de pedido não recebido');
select is(city_customer_code_rule(:orizona, :cli) ->> 'mode', 'sempre', 'central marcou: sempre pedir');
select pg_temp.order_for(:cli, :'itens') as d \gset
select pg_temp.logout();
select is((select delivery_code_required from orders where id = :'d'), true, '"sempre pedir" vence o valor da cidade');
select pg_temp.login(:franq);
select city_set_customer_code_rule(:orizona, :cli, 'dispensar');
select pg_temp.order_for(:cli, :'itens4') as e \gset
select pg_temp.logout();
select is((select delivery_code_required from orders where id = :'e'), false, '"dispensar" não pede código nem acima do valor');

select * from finish();
rollback;
