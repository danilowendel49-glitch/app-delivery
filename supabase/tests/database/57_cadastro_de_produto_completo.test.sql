-- Lote 5: cadastro de produto completo (estoque nas opções, baixa de estoque, venda por peso, horário do produto,
-- subcategoria, categorias da plataforma, combo com desconto, duplicar, editar em massa e planilha).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(49);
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

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set pizzaria '''5a000000-0000-0000-0000-000000000002'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set end1 '''ad000000-0000-0000-0000-000000000055'''
\set camiseta '''9d000000-0000-0000-0000-000000000001'''
\set tomate '''9d000000-0000-0000-0000-000000000002'''
\set cafe '''9d000000-0000-0000-0000-000000000003'''
\set lanche '''9d000000-0000-0000-0000-000000000004'''
\set batata '''9d000000-0000-0000-0000-000000000005'''
\set combo '''9d000000-0000-0000-0000-000000000006'''
\set grupo '''9e000000-0000-0000-0000-000000000001'''
\set op_p '''9f000000-0000-0000-0000-000000000001'''
\set op_m '''9f000000-0000-0000-0000-000000000002'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0 where id = :burger;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select :end1, :cli, :orizona, n.id, 'Rua 5', '55' from neighborhoods n where n.city_id = :orizona and n.name = 'Centro';
select id as de_outra from products where store_id = :pizzaria and name = 'Item simples' \gset

-- ---------------------------------------------------------------- A loja cadastra
select pg_temp.login(:loja);
insert into products (id, store_id, name, price_cents, stock, stock_min, expires_on, batch, custom_fields, print_description, description) values
  (:camiseta, :burger, 'Camiseta', 5000, 10, 3, '2027-06-30', 'L-01', '[{"label": "Tecido", "type": "text", "value": "Algodão"}]', true, 'Malha fria, não encolhe');
insert into products (id, store_id, name, price_cents, unit, weight_step_grams, weight_min_grams, stock) values (:tomate, :burger, 'Tomate', 899, 'kg', 50, 100, 1000);
insert into products (id, store_id, name, price_cents, available_from, available_to) values (:cafe, :burger, 'Café da manhã', 1500, '06:00', '11:00');
insert into products (id, store_id, name, price_cents) values (:lanche, :burger, 'Smash', 1800), (:batata, :burger, 'Batata média', 995);
insert into option_groups (id, product_id, name, min_choices, max_choices, required) values (:grupo, :camiseta, 'Tamanho', 1, 1, true);
insert into options (id, group_id, name, price_cents, stock, photo_url) values (:op_p, :grupo, 'P', 0, 2, 'https://exemplo.test/p.jpg'), (:op_m, :grupo, 'M', 500, null, null);
select is((select stock from options where id = :op_p), 2, 'a opção (variação) guarda o próprio estoque e a foto');
select throws_ok($$update products set weight_step_grams = 100 where name = 'Smash'$$, '23514', null, 'venda por peso só em produto por quilo');
select throws_ok($$update products set available_from = '06:00' where name = 'Smash'$$, '23514', null, 'horário do produto precisa de começo e fim');
select throws_ok($$update products set custom_fields = '{"a": 1}' where name = 'Smash'$$, '23514', null, 'campos próprios são sempre uma lista');

-- ---------------------------------------------------------------- Venda por peso
select pg_temp.login(:cli);
select format('[{"product_id": "%s", "quantity": 1, "grams": 350}]', :tomate) as itens \gset
select quote_order(:burger, 'entrega', :end1, :'itens') as q \gset
select is((:'q'::jsonb ->> 'subtotal_cents')::int, 315, '350 g de tomate a R$ 8,99 o quilo = R$ 3,15 (3,1465 arredonda para o centavo mais perto)');
select format('[{"product_id": "%s", "quantity": 1, "grams": 330}]', :tomate) as ruim \gset
select is(quote_order(:burger, 'entrega', :end1, :'ruim') -> 'errors' ->> 0, 'Escolha o peso de Tomate', 'peso fora do passo de 50 g não entra');
select format('[{"product_id": "%s", "quantity": 1, "grams": 50}]', :tomate) as ruim \gset
select is(quote_order(:burger, 'entrega', :end1, :'ruim') -> 'errors' ->> 0, 'Escolha o peso de Tomate', 'abaixo do peso mínimo não entra');
select format('[{"product_id": "%s", "quantity": 1}]', :tomate) as ruim \gset
select is(quote_order(:burger, 'entrega', :end1, :'ruim') -> 'errors' ->> 0, 'Escolha o peso de Tomate', 'sem peso não entra');
select format('[{"product_id": "%s", "quantity": 3, "grams": 400}]', :tomate) as ruim \gset
select is(quote_order(:burger, 'entrega', :end1, :'ruim') -> 'errors' ->> 0, 'Só restam 1000 g de Tomate', 'pedir mais peso do que o estoque avisa quanto resta');

-- ---------------------------------------------------------------- Pedido baixa o estoque do produto, da opção e guarda peso e descrição
select format('[{"product_id": "%s", "quantity": 1, "grams": 350}, {"product_id": "%s", "quantity": 2, "selection": {"%s": ["%s"]}}]', :tomate, :camiseta, :grupo, :op_p) as itens \gset
select place_order(:burger, 'entrega', :end1, :'itens', 'dinheiro_entrega') ->> 'order_id' as o1 \gset
select pg_temp.logout();
select is((select subtotal_cents from orders where id = :'o1'), 315 + 10000, 'o pedido soma o peso e as camisetas');
select is((select product_snapshot ->> 'grams' from order_items where order_id = :'o1' and product_snapshot ->> 'name' = 'Tomate'), '350', 'o item guarda o peso escolhido');
select is((select product_snapshot ->> 'description' from order_items where order_id = :'o1' and product_snapshot ->> 'name' = 'Camiseta'), 'Malha fria, não encolhe', 'a descrição vai para a comanda quando a loja pede');
select is((select product_snapshot ? 'description' from order_items where order_id = :'o1' and product_snapshot ->> 'name' = 'Tomate'), false, 'sem pedir, a descrição não vai');
select is((select stock from products where id = :tomate), 650, 'estoque do tomate baixa em gramas');
select is((select stock from products where id = :camiseta), 8, 'estoque da camiseta baixa 2');
select is((select stock from options where id = :op_p), 0, 'estoque do tamanho P baixa 2 e zera');
select is((select stock from options where id = :op_m), null, 'opção sem controle continua sem controle');

select pg_temp.login(:cli);
select format('[{"product_id": "%s", "quantity": 1, "selection": {"%s": ["%s"]}}]', :camiseta, :grupo, :op_p) as itens \gset
select is(quote_order(:burger, 'entrega', :end1, :'itens') -> 'errors' ->> 0, 'Opção indisponível em "Tamanho"', 'variação sem estoque não pode mais ser escolhida');
select throws_ok(format($$select place_order(%L, 'entrega', %L, %L, 'dinheiro_entrega')$$, :burger, :end1, :'itens'), null, null, 'e o pedido com ela não entra');
select format('[{"product_id": "%s", "quantity": 9, "selection": {"%s": ["%s"]}}]', :camiseta, :grupo, :op_m) as itens \gset
select is(quote_order(:burger, 'entrega', :end1, :'itens') -> 'errors' ->> 0, 'Só restam 8 de Camiseta', 'pedir mais do que o estoque avisa quanto resta');

-- Cancelou antes da coleta: o estoque volta
select cancel_my_order(:'o1', 'Mudei de ideia');
select pg_temp.logout();
select is((select stock from products where id = :tomate), 1000, 'cancelou: o tomate volta para o estoque');
select is((select stock from products where id = :camiseta), 10, 'cancelou: as camisetas voltam');
select is((select stock from options where id = :op_p), 2, 'cancelou: o tamanho P volta');

-- ---------------------------------------------------------------- Horário do produto
select format('[{"product_id": "%s", "quantity": 1}]', :cafe) as itens \gset
select is(app.price_items(:burger, :'itens', '2026-12-22 12:00:00+00') -> 'errors', '[]'::jsonb, '9h de Brasília: o café da manhã está à venda');
select is(app.price_items(:burger, :'itens', '2026-12-22 18:00:00+00') -> 'errors' ->> 0, 'Café da manhã só é vendido das 06:00 às 11:00', '15h de Brasília: fora do horário do produto');

-- ---------------------------------------------------------------- Combo com desconto sobre a soma
select pg_temp.login(:loja);
insert into products (id, store_id, name, price_cents, combo_discount_bp) values (:combo, :burger, 'Combo smash', 100, 1000);
select is((select price_cents from products where id = :combo), 100, 'combo sem produtos ainda fica com o preço digitado');
insert into product_components (product_id, component_id, quantity) values (:combo, :lanche, 1), (:combo, :batata, 2);
select is((select price_cents from products where id = :combo), 3411, 'combo com 10% de desconto: (18,00 + 2 x 9,95) x 0,9 = 34,11');
update products set price_cents = 2000 where id = :lanche;
select is((select price_cents from products where id = :combo), 3591, 'mudou o preço do lanche: o combo acompanha');
update products set price_cents = 1 where id = :combo;
select is((select price_cents from products where id = :combo), 3591, 'com desconto sobre a soma, o preço do combo não é digitado');
delete from product_components where product_id = :combo and component_id = :batata;
select is((select price_cents from products where id = :combo), 1800, 'tirou a batata: o combo é refeito');
update products set combo_discount_bp = null, price_cents = 2500 where id = :combo;
update products set price_cents = 1800 where id = :lanche;
select is((select price_cents from products where id = :combo), 2500, 'sem desconto sobre a soma, o combo volta a ter preço próprio');

-- ---------------------------------------------------------------- Duplicar
select store_duplicate_product(:camiseta) as copia \gset
select is((select row(name, active, price_cents, stock_min, batch)::text from products where id = :'copia'), '("Camiseta (cópia)",f,5000,3,L-01)', 'a cópia leva os dados e nasce escondida do app');
select is((select count(*)::int from options o join option_groups g on g.id = o.group_id where g.product_id = :'copia'), 2, 'a cópia leva os tamanhos');
select throws_ok(format($$select store_duplicate_product(%L)$$, :'de_outra'), 'Produto não encontrado', 'não duplica produto de outra loja');

-- ---------------------------------------------------------------- Editar em massa
select is(store_bulk_edit_products(:burger, array[:lanche, :batata, :'de_outra']::uuid[], '{"price_percent": 10}'), 2, 'muda só os produtos da própria loja');
select is((select array_agg(price_cents order by name) from products where id in (:lanche, :batata)), array[1095, 1980], '10% a mais, arredondado no centavo (9,95 vira 10,95; 18,00 vira 19,80)');
select is((select price_cents from products where id = :'de_outra'), 1200, 'o produto da outra loja não mudou');
select store_bulk_edit_products(:burger, array[:lanche, :batata]::uuid[], '{"stock": 5, "active": false}');
select is((select array_agg(row(stock, active)::text) from products where id in (:lanche, :batata)), array['(5,f)', '(5,f)'], 'estoque e mostrar no app mudam juntos');
select throws_ok(format($$select store_bulk_edit_products(%L, array[%L]::uuid[], '{"commission_bp": 0}')$$, :burger, :lanche), 'Mudança não aceita', 'só muda o que é do cardápio');
select pg_temp.login(:cli);
select throws_ok(format($$select store_bulk_edit_products(%L, array[%L]::uuid[], '{"price_cents": 1}')$$, :burger, :lanche), 'Você não pode mudar o cardápio desta loja', 'cliente não edita em massa');

-- ---------------------------------------------------------------- Planilha
select throws_ok(format($$select store_import_sheet(%L, '[{"name": "X", "price_cents": 100}]')$$, :burger), 'Você não pode mudar o cardápio desta loja', 'cliente não importa planilha');
select pg_temp.login(:loja);
select is(store_import_sheet(:burger, '[
  {"name": "smash", "price_cents": 2100, "stock": "7"},
  {"name": "Refrigerante lata", "price_cents": 600, "category": "Bebidas da planilha", "barcode": "7891234567895", "unit": "unidade"},
  {"name": "Suco natural", "price_cents": 900, "category": "bebidas da planilha", "description": "Laranja ou limão"}]'),
  '{"created": 2, "updated": 1, "categories_created": 1}'::jsonb, 'a planilha atualiza quem já existe pelo nome, cria o resto e cria a categoria uma vez só');
select is((select row(price_cents, stock)::text from products where id = :lanche), '(2100,7)', 'o produto que já existia ficou com o preço e o estoque da planilha');
select throws_ok(format($$select store_import_sheet(%L, '[{"name": "Bom", "price_cents": 100}, {"name": "Ruim", "price_cents": "abc"}]')$$, :burger),
  'Linha 2 (Ruim): confira o preço', 'linha com erro diz qual é');
select is((select count(*)::int from products where store_id = :burger and name = 'Bom'), 0, 'com erro numa linha, nada da planilha é gravado');

-- ---------------------------------------------------------------- Subcategoria e categorias da plataforma
insert into menu_categories (id, store_id, name) values ('9a000000-0000-0000-0000-000000000001', :burger, 'Bebidas'), ('9a000000-0000-0000-0000-000000000002', :burger, 'Sucos'), ('9a000000-0000-0000-0000-000000000003', :burger, 'Naturais');
update menu_categories set parent_id = '9a000000-0000-0000-0000-000000000001' where id = '9a000000-0000-0000-0000-000000000002';
select throws_ok($$update menu_categories set parent_id = '9a000000-0000-0000-0000-000000000002' where id = '9a000000-0000-0000-0000-000000000003'$$,
  'Subcategoria só tem um nível: escolha uma categoria principal', 'subcategoria dentro de subcategoria não entra');
select ok((select count(*) from platform_categories where segment = 'Lanches') >= 5, 'a loja enxerga a lista de categorias da plataforma');
select throws_ok($$insert into platform_categories (segment, name) values ('Lanches', 'Minha')$$, '42501', null, 'a loja não muda a lista da plataforma');
select pg_temp.login(:rede);
select lives_ok($$insert into platform_categories (segment, name) values ('Lanches', 'Pastéis')$$, 'a rede acrescenta categoria na lista');
select pg_temp.logout();

select * from finish();
rollback;
