-- Cadastro avançado de produto: código de barras, maiores de 18 e combos.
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

\set loja '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set pizzaria '''5a000000-0000-0000-0000-000000000002'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set lanche '''9c000000-0000-0000-0000-000000000001'''
\set batata '''9c000000-0000-0000-0000-000000000002'''
\set cerveja '''9c000000-0000-0000-0000-000000000003'''
\set combo '''9c000000-0000-0000-0000-000000000004'''
\set combo2 '''9c000000-0000-0000-0000-000000000005'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0 where id = :burger;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select 'ad000000-0000-0000-0000-000000000034', :cli, :orizona, n.id, 'Rua 5', '30' from neighborhoods n where n.city_id = :orizona and n.name = 'Centro';
select id as simples from products where store_id = :burger and name = 'Item simples' \gset
select id as de_outra from products where store_id = :pizzaria and name = 'Item simples' \gset

-- A loja cadastra pelo painel
select pg_temp.login(:loja);
insert into products (id, store_id, name, price_cents) values
  (:lanche, :burger, 'Smash', 1800), (:batata, :burger, 'Batata média', 900), (:combo, :burger, 'Combo smash', 2900), (:combo2, :burger, 'Combo família', 5000);
insert into products (id, store_id, name, price_cents, is_drink, adults_only, barcode) values (:cerveja, :burger, 'Cerveja lata', 700, true, true, '7891234567895');
select is((select name from products where store_id = :burger and barcode = '7891234567895'), 'Cerveja lata', 'a loja acha o produto pelo código de barras');
select throws_ok($$update products set barcode = 'abc' where name = 'Smash'$$, '23514', null, 'código de barras só aceita de 8 a 14 números');

insert into product_components (product_id, component_id, quantity, position) values (:combo, :lanche, 1, 0), (:combo, :batata, 1, 1), (:combo, :cerveja, 2, 2);
select is((select count(*)::int from product_components where product_id = :combo), 3, 'a loja monta o combo com produtos dela');
select throws_ok(format($$insert into product_components (product_id, component_id) values (%L, %L)$$, :combo, :'de_outra'),
  'O combo só pode ter produtos da mesma loja', 'produto de outra loja não entra');
select throws_ok(format($$insert into product_components (product_id, component_id) values (%L, %L)$$, :combo2, :combo),
  'Um combo não pode entrar dentro de outro combo', 'combo dentro de combo não entra');
select throws_ok(format($$insert into product_components (product_id, component_id) values (%L, %L)$$, :lanche, :batata),
  'Este produto já faz parte de um combo, então não pode virar combo', 'produto que está num combo não vira combo');
select throws_ok(format($$insert into product_components (product_id, component_id, quantity) values (%L, %L, 0)$$, :combo2, :batata), '23514', null, 'quantidade tem que ser pelo menos 1');

-- Outra pessoa não mexe no combo da loja
select pg_temp.login(:cli);
select throws_ok(format($$insert into product_components (product_id, component_id) values (%L, %L)$$, :combo2, :batata), '42501', null, 'o cliente não monta combo');
delete from product_components where product_id = :combo;
select is((select count(*)::int from product_components where product_id = :combo), 3, 'nem apaga, mas enxerga o que o combo inclui');

-- O pedido guarda o que o combo inclui e o selo de maiores de 18
select format('[{"product_id": "%s", "quantity": 1}, {"product_id": "%s", "quantity": 1}, {"product_id": "%s", "quantity": 1}]', :combo, :cerveja, :'simples') as itens \gset
select quote_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000034', :'itens') as q \gset
select is((:'q'::jsonb ->> 'subtotal_cents')::int, 2900 + 700 + 1200, 'o combo vale o preço próprio dele, não a soma dos itens');
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000034', :'itens', 'dinheiro_entrega') ->> 'order_id' as o1 \gset
select pg_temp.logout();
select is((select product_snapshot -> 'components' from order_items where order_id = :'o1' and product_snapshot ->> 'name' = 'Combo smash'),
  '[{"name": "Smash", "quantity": 1}, {"name": "Batata média", "quantity": 1}, {"name": "Cerveja lata", "quantity": 2}]'::jsonb, 'o item do pedido leva a lista do combo, na ordem da loja');
select is((select product_snapshot ->> 'adults_only' from order_items where order_id = :'o1' and product_snapshot ->> 'name' = 'Cerveja lata'), 'true', 'a cerveja vai marcada como só para maiores de 18');
select is((select product_snapshot ? 'adults_only' or product_snapshot ? 'components' from order_items where order_id = :'o1' and product_snapshot ->> 'name' = 'Item simples'), false, 'produto comum não ganha nada a mais');

-- Combo acompanha a disponibilidade dos produtos dele
select is(product_available(p), true, 'combo disponível enquanto tudo dele está disponível') from products p where p.id = :combo;
update products set stock = 1 where id = :cerveja;
select is(product_available(p), false, 'faltou cerveja para o combo (precisa de 2): o combo sai do ar') from products p where p.id = :combo;
update products set stock = null, active = false where id = :batata;
select pg_temp.login(:cli);
select throws_ok(format($$select place_order(%L, 'entrega', 'ad000000-0000-0000-0000-000000000034', '[{"product_id": "%s", "quantity": 1}]', 'dinheiro_entrega')$$, :burger, :combo),
  'Combo smash não está disponível agora', 'e o pedido com o combo é barrado');

select * from finish();
rollback;
