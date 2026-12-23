-- Cadastro manual do cardápio mais fácil: complementos prontos, assistente de pizzaria e "peça também".
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(45);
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
\set outro '''a0000000-0000-0000-0000-000000000005'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set leopoldo '''5b000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set end1 '''ad000000-0000-0000-0000-000000000066'''
\set smash '''9d000000-0000-0000-0000-000000000661'''
\set duplo '''9d000000-0000-0000-0000-000000000662'''
\set coca '''9d000000-0000-0000-0000-000000000663'''
\set cat_pizza '''9c000000-0000-0000-0000-000000000661'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0 where id = :burger;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select :end1, :cli, :orizona, n.id, 'Rua 6', '66' from neighborhoods n where n.city_id = :orizona and n.name = 'Centro';
-- um produto da outra loja que já tem bloco de opções (sem ordem, o banco podia trazer um sem bloco)
select p.id as de_outra from products p where p.store_id = :leopoldo
  order by exists (select 1 from option_groups g where g.product_id = p.id) desc, p.name limit 1 \gset

-- ---------------------------------------------------------------- Complementos prontos
select pg_temp.login(:loja);
insert into products (id, store_id, name, price_cents) values (:smash, :burger, 'Smash', 1800), (:duplo, :burger, 'Duplo', 2600), (:coca, :burger, 'Coca lata', 600);
select store_save_option_set(jsonb_build_object('store_id', :burger, 'name', 'Adicionais', 'min_choices', 0, 'max_choices', 3, 'pricing', 'soma',
  'items', jsonb_build_array(jsonb_build_object('name', 'Bacon', 'price_cents', 400), jsonb_build_object('name', 'Queijo extra', 'price_cents', 300)))) as adic \gset
select is((select count(*)::int from option_set_items where set_id = :'adic'), 2, 'o complemento pronto guarda as opções');
select is(store_apply_option_set(:'adic', array[:smash, :duplo]::uuid[]), 2, 'coloca o complemento pronto em dois lanches de uma vez');
select is(store_apply_option_set(:'adic', array[:smash, :duplo]::uuid[]), 0, 'aplicar de novo não duplica');
select is((select count(*)::int from option_groups where set_id = :'adic'), 2, 'cada lanche ganhou a sua cópia');
select is((select count(*)::int from options o join option_groups g on g.id = o.group_id where g.product_id = :duplo), 2, 'com as duas opções');

select id as bacon from option_set_items where set_id = :'adic' and name = 'Bacon' \gset
select id as queijo from option_set_items where set_id = :'adic' and name = 'Queijo extra' \gset
select o.id as bacon_smash, g.id as g_smash from options o join option_groups g on g.id = o.group_id where g.product_id = :smash and o.name = 'Bacon' \gset

-- Mudou o preço do bacon, tirou o queijo, entrou cheddar: muda nos dois lanches
select store_save_option_set(jsonb_build_object('id', :'adic', 'store_id', :burger, 'name', 'Turbine seu lanche', 'min_choices', 0, 'max_choices', 3, 'pricing', 'soma',
  'items', jsonb_build_array(jsonb_build_object('id', :'bacon', 'name', 'Bacon', 'price_cents', 500), jsonb_build_object('name', 'Cheddar', 'price_cents', 350, 'description', 'Cremoso'))));
select is((select array_agg(o.price_cents order by o.price_cents) from options o join option_groups g on g.id = o.group_id where g.set_id = :'adic' and o.name = 'Bacon'),
  array[500, 500], 'o novo preço do bacon vale nos dois lanches');
select is((select count(*)::int from options o join option_groups g on g.id = o.group_id where g.set_id = :'adic' and o.name = 'Queijo extra'), 0, 'opção que saiu do pronto sai dos lanches');
select is((select count(*)::int from options o join option_groups g on g.id = o.group_id where g.set_id = :'adic' and o.name = 'Cheddar' and o.description = 'Cremoso'), 2, 'opção nova entra nos lanches com a descrição');
select is((select name from option_groups where id = :'g_smash'), 'Turbine seu lanche', 'o nome do bloco também acompanha');
select is((select id from options where group_id = :'g_smash' and name = 'Bacon'), :'bacon_smash'::uuid, 'a opção do lanche continua a mesma (sacolas abertas não quebram)');

-- Preço do pedido usa a cópia
select pg_temp.login(:cli);
select format('[{"product_id": "%s", "quantity": 1, "selection": {"%s": ["%s"]}}]', :smash, :'g_smash', :'bacon_smash') as itens \gset
select is((quote_order(:burger, 'entrega', :end1, :'itens') ->> 'subtotal_cents')::int, 2300, 'Smash R$ 18 + bacon R$ 5 = R$ 23');
select is((select count(*)::int from option_sets), 0, 'o cliente não vê os complementos prontos da loja');
select is((select count(*)::int from options where id = :'bacon_smash'), 1, 'mas vê a opção dentro do produto');

-- Outra loja não mexe
select pg_temp.login(:outro);
select throws_ok(format($$select store_save_option_set('{"id": "%s", "store_id": "%s", "name": "X", "items": [{"name": "a"}]}')$$, :'adic', :burger),
  'P0001', 'Sem permissão para mudar o cardápio desta loja', 'dono de outra loja não muda o complemento');
select throws_ok(format($$select store_save_option_set('{"id": "%s", "store_id": "%s", "name": "X", "items": [{"name": "a"}]}')$$, :'adic', :leopoldo),
  'P0001', 'Complemento não encontrado', 'nem fingindo que é da loja dele');
select throws_ok(format($$select store_apply_option_set('%s', array['%s']::uuid[])$$, :'adic', :'de_outra'), 'P0001', 'Complemento não encontrado', 'nem coloca no produto dele');
select is((select count(*)::int from option_sets where id = :'adic'), 0, 'e nem vê');
select throws_ok(format($$update option_groups set set_id = '%s' where product_id = '%s'$$, :'adic', :'de_outra'), 'P0001', 'Complemento pronto não encontrado', 'nem liga um bloco dele ao complemento desta loja');

select pg_temp.login(:loja);
select throws_ok(format($$select store_save_option_set('{"store_id": "%s", "name": "Vazio", "items": []}')$$, :burger), 'P0001', 'Coloque pelo menos uma opção no complemento', 'complemento sem opção não salva');
select throws_ok(format($$select store_save_option_set('{"store_id": "%s", "name": "Ruim", "min_choices": 3, "max_choices": 1, "items": [{"name": "a"}]}')$$, :burger),
  '23514', null, 'mínimo maior que o máximo não salva');
select throws_ok($$insert into option_sets (store_id, name) values ('5a000000-0000-0000-0000-000000000001', 'Direto')$$, '42501', null, 'tabela só muda pela função');
select store_duplicate_product(:smash) as copia \gset
select is((select count(*)::int from option_groups where product_id = :'copia' and set_id = :'adic'), 1, 'duplicar o lanche leva o complemento pronto junto');
select is(store_remove_option_set(:'adic', array[:duplo]::uuid[]), 1, 'tira o complemento de um lanche');
select is((select count(*)::int from option_groups where product_id = :duplo), 0, 'o Duplo ficou sem o bloco');
delete from option_sets where id = :'adic';
select is((select count(*)::int from option_groups where id = :'g_smash' and set_id is null), 1, 'apagar o pronto deixa a cópia no lanche, solta');

-- ---------------------------------------------------------------- Assistente de pizzaria
insert into menu_categories (id, store_id, name) values (:cat_pizza, :burger, 'Pizzas');
\set cfg '''{"pricing": "maior", "sizes": [{"key": "broto", "name": "Broto", "slices": 4, "max_flavors": 1}, {"key": "grande", "name": "Grande", "slices": 8, "max_flavors": 2}], "flavors": [{"key": "calabresa", "name": "Calabresa", "description": "Calabresa, cebola e azeitona", "prices": {"broto": 2990, "grande": 4990}}, {"key": "portuguesa", "name": "Portuguesa", "prices": {"grande": 5490}}, {"key": "frango", "name": "Frango com catupiry", "active": false, "prices": {"broto": 3190, "grande": 5290}}], "crusts": [{"key": "catupiry", "name": "Catupiry", "prices": {"broto": 500, "grande": 800}}, {"key": "choc", "name": "Chocolate", "prices": {"grande": 1000}}], "doughs": [{"key": "trad", "name": "Tradicional", "price_cents": 0}, {"key": "fina", "name": "Fina", "price_cents": 0}]}'''
select is(store_save_pizza_menu(:cat_pizza, :cfg), 2, 'o assistente monta uma pizza por tamanho');
select id as grande from products where category_id = :cat_pizza and pizza_size = 'grande' \gset
select is((select name || ' / ' || description from products where id = :'grande'), 'Pizza Grande / 8 pedaços · até 2 sabores', 'nome e descrição da pizza');
select is((select max_choices from option_groups where product_id = :'grande' and source_key = 'pizza:sabores'), 2, 'grande aceita 2 sabores');
select is((select pricing::text from option_groups where product_id = :'grande' and source_key = 'pizza:sabores'), 'maior', 'com a regra da loja (pelo mais caro)');
select is((select count(*)::int from options o join option_groups g on g.id = o.group_id join products p on p.id = g.product_id
           where p.pizza_size = 'broto' and g.source_key = 'pizza:sabores'), 2, 'sabor sem preço no broto não aparece no broto');
select is((select active from options o join option_groups g on g.id = o.group_id where g.product_id = :'grande' and o.name = 'Frango com catupiry'), false, 'sabor desligado fica indisponível');
select is((select required from option_groups where product_id = :'grande' and source_key = 'pizza:massa'), true, 'massa é obrigatória');
select is((select required from option_groups where product_id = :'grande' and source_key = 'pizza:borda'), false, 'borda é opcional');
select is((select count(*)::int from options o join option_groups g on g.id = o.group_id join products p on p.id = g.product_id
           where p.pizza_size = 'broto' and g.source_key = 'pizza:borda'), 1, 'borda sem preço no broto não aparece no broto');

select g.id as g_sab, (select o.id from options o where o.group_id = g.id and o.name = 'Calabresa') as calab,
       (select o.id from options o where o.group_id = g.id and o.name = 'Portuguesa') as port
  from option_groups g where g.product_id = :'grande' and g.source_key = 'pizza:sabores' \gset
select g.id as g_massa, (select o.id from options o where o.group_id = g.id and o.name = 'Fina') as fina from option_groups g where g.product_id = :'grande' and g.source_key = 'pizza:massa' \gset
select g.id as g_borda, (select o.id from options o where o.group_id = g.id and o.name = 'Catupiry') as catu from option_groups g where g.product_id = :'grande' and g.source_key = 'pizza:borda' \gset

select pg_temp.login(:cli);
select format('[{"product_id": "%s", "quantity": 1, "selection": {"%s": ["%s", "%s"], "%s": ["%s"], "%s": ["%s"]}}]',
  :'grande', :'g_sab', :'calab', :'port', :'g_massa', :'fina', :'g_borda', :'catu') as itens \gset
select is((quote_order(:burger, 'entrega', :end1, :'itens') ->> 'subtotal_cents')::int, 5490 + 800, 'meia calabresa e meia portuguesa pelo mais caro + borda = R$ 62,90');

-- Loja muda para média e sobe o preço: as opções continuam as mesmas
select pg_temp.login(:loja);
select store_save_pizza_menu(:cat_pizza, jsonb_set(jsonb_set(:cfg::jsonb, '{pricing}', '"media"'), '{flavors,0,prices,grande}', '5190'));
select is((select id from options where group_id = :'g_sab' and name = 'Calabresa'), :'calab'::uuid, 'o sabor continua o mesmo depois de salvar de novo');
select pg_temp.login(:cli);
select is((quote_order(:burger, 'entrega', :end1, :'itens') ->> 'subtotal_cents')::int, (5190 + 5490) / 2 + 800, 'pela média: (51,90 + 54,90) / 2 + borda = R$ 61,40');

select pg_temp.login(:loja);
select store_save_pizza_menu(:cat_pizza, jsonb_set(:cfg::jsonb, '{sizes}', (:cfg::jsonb -> 'sizes') - 0));
select is((select count(*)::int from products where category_id = :cat_pizza), 1, 'tamanho que saiu do assistente sai do cardápio');
select throws_ok(format($$select store_save_pizza_menu('%s', jsonb_set('%s'::jsonb, '{pricing}', '"soma"'))$$, :cat_pizza, :cfg),
  'P0001', 'Escolha como cobrar a pizza de mais de um sabor: pelo mais caro ou pela média', 'regra de preço só pelo mais caro ou pela média');
select throws_ok(format($$select store_save_pizza_menu('%s', jsonb_set('%s'::jsonb, '{sizes,0,max_flavors}', '5'))$$, :cat_pizza, :cfg),
  'P0001', 'Confira os tamanhos: nome, pedaços (1 a 32) e sabores por pizza (1 a 4)', 'até 4 sabores por pizza');
select throws_ok(format($$select store_save_pizza_menu('%s', jsonb_set('%s'::jsonb, '{flavors,0,prices,broto}', '29.9'))$$, :cat_pizza, :cfg),
  'P0001', 'Preço inválido em algum sabor ou borda', 'preço só em centavos inteiros');
select pg_temp.login(:outro);
select throws_ok(format($$select store_save_pizza_menu('%s', '%s')$$, :cat_pizza, :cfg), 'P0001', 'Categoria não encontrada', 'outra loja não mexe nas pizzas');

-- ---------------------------------------------------------------- Peça também
select pg_temp.login(:loja);
update products set suggested_ids = array[:coca]::uuid[] where id = :smash;
select is((select suggested_ids from products where id = :smash), array[:coca]::uuid[], 'o Smash sugere a Coca');
select throws_ok(format($$update products set suggested_ids = array['%s']::uuid[] where id = '%s'$$, :'de_outra', :smash), 'P0001', 'Só dá para sugerir produtos desta loja', 'não sugere produto de outra loja');
select throws_ok(format($$update products set suggested_ids = array['%s']::uuid[] where id = '%s'$$, :smash, :smash), 'P0001', 'O produto não pode sugerir ele mesmo', 'nem ele mesmo');

select * from finish();
rollback;
