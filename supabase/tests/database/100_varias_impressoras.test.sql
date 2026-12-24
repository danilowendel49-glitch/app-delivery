-- Várias impressoras na loja: caixa com a comanda inteira, cozinha e bar só com os seus itens,
-- cópias, só retirada, reimpressão por impressora, aviso de cancelado e quem pode mexer.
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

\set cli '''a0000000-0000-0000-0000-000000000006'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set loja_leo '''a0000000-0000-0000-0000-000000000005'''
\set burger '''5a000000-0000-0000-0000-000000000001'''

-- Preparação: Burger aberto, uma categoria "Bebidas" com um refrigerante
delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select 'ad000000-0000-0000-0000-000000000009', :cli, 'c0000000-0000-0000-0000-00000000000a', n.id, 'Rua 1', '10'
from neighborhoods n where n.city_id = 'c0000000-0000-0000-0000-00000000000a' and n.name = 'Centro';
update profiles set full_name = 'Cliente Teste', cpf = '12345678909' where id = :cli;
insert into menu_categories (id, store_id, name, position) values ('ca000000-0000-0000-0000-0000000000b1', :burger, 'Bebidas', 9);
insert into products (id, store_id, category_id, name, price_cents) values ('9d000000-0000-0000-0000-0000000000b1', :burger, 'ca000000-0000-0000-0000-0000000000b1', 'Refri lata', 600);
select id as cat_lanches from menu_categories where store_id = :burger and name <> 'Bebidas' order by position limit 1 \gset
select format('[{"product_id": "%s", "quantity": 1}, {"product_id": "9d000000-0000-0000-0000-0000000000b1", "quantity": 2}]', id) as misto,
       format('[{"product_id": "%s", "quantity": 2}]', id) as so_lanche
from products where store_id = :burger and name = 'Item simples' \gset

-- ---------------------------------------------------------------------------
-- Sem impressoras cadastradas: tudo como antes
-- ---------------------------------------------------------------------------
select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000009', :'misto', 'dinheiro_entrega') ->> 'order_id' as p0 \gset
select pg_temp.login(:loja);
select store_accept_order(:'p0');
select is((select count(*)::int from print_jobs where order_id = :'p0'), 1, 'loja sem impressoras cadastradas: um trabalho só');
select is((select printer_id from print_jobs where order_id = :'p0'), null, 'vai para a impressora de sempre');

-- ---------------------------------------------------------------------------
-- Cadastro das impressoras
-- ---------------------------------------------------------------------------
insert into store_printers (id, store_id, name, mode, position) values ('e1000000-0000-0000-0000-000000000001', :burger, 'Caixa', 'completa', 1);
insert into store_printers (id, store_id, name, mode, category_ids, copies, position)
  values ('e1000000-0000-0000-0000-000000000002', :burger, 'Cozinha', 'producao', array[:'cat_lanches']::uuid[], 2, 2);
insert into store_printers (id, store_id, name, mode, category_ids, order_types, position)
  values ('e1000000-0000-0000-0000-000000000003', :burger, 'Bar', 'producao', array['ca000000-0000-0000-0000-0000000000b1']::uuid[], '{retirada}', 3);
select is((select count(*)::int from store_printers where store_id = :burger), 3, 'dono cadastra caixa, cozinha e bar');
select is((select city_id::text from store_printers where id = 'e1000000-0000-0000-0000-000000000001'), 'c0000000-0000-0000-0000-00000000000a', 'cidade vem da loja');
select throws_ok($$insert into store_printers (store_id, name, mode, category_ids) values ('5a000000-0000-0000-0000-000000000001', 'Errada', 'producao',
    array[(select id from menu_categories where store_id <> '5a000000-0000-0000-0000-000000000001' limit 1)])$$,
  'Escolha só categorias do cardápio desta loja', 'não aceita categoria de outra loja');
select throws_ok($$insert into store_printers (store_id, name) values ('5a000000-0000-0000-0000-000000000001', 'Caixa')$$,
  '23505', null, 'nome repetido na mesma loja não entra');
update store_printers set category_ids = array[:'cat_lanches']::uuid[] where id = 'e1000000-0000-0000-0000-000000000001';
select is((select cardinality(category_ids) from store_printers where id = 'e1000000-0000-0000-0000-000000000001'), 0, 'comanda completa ignora categorias');

-- ---------------------------------------------------------------------------
-- Pedido de entrega com lanche e refri
-- ---------------------------------------------------------------------------
select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000009', :'misto', 'dinheiro_entrega') ->> 'order_id' as p1 \gset
select pg_temp.login(:loja);
select store_accept_order(:'p1');
select is((select array_agg(p.name order by p.position) from print_jobs j join store_printers p on p.id = j.printer_id where j.order_id = :'p1'),
  array['Caixa', 'Cozinha'], 'entrega vai para o caixa e a cozinha (o bar só pega retirada)');
select is((select count(*)::int from print_jobs where order_id = :'p1' and printer_id is null), 0, 'nada sobra para a impressora de sempre');
select is((select item_ids from print_jobs where order_id = :'p1' and printer_id = 'e1000000-0000-0000-0000-000000000001'), null, 'caixa leva o pedido inteiro');
select is((select cardinality(item_ids) from print_jobs where order_id = :'p1' and printer_id = 'e1000000-0000-0000-0000-000000000002'), 1, 'cozinha leva só o lanche');
select is((select copies from print_jobs where order_id = :'p1' and printer_id = 'e1000000-0000-0000-0000-000000000002')::int, 2, 'cozinha sai em 2 vias');

-- Retirada: o bar entra, com o refri
select pg_temp.login(:cli);
select place_order(:burger, 'retirada', null, :'misto', 'cartao_entrega') ->> 'order_id' as p2 \gset
select pg_temp.login(:loja);
select store_accept_order(:'p2');
select is((select count(*)::int from print_jobs where order_id = :'p2'), 3, 'retirada sai nas três');
select is((select (select p.name from order_items oi join products p on p.id = oi.product_id where oi.id = j.item_ids[1])
           from print_jobs j where j.order_id = :'p2' and j.printer_id = 'e1000000-0000-0000-0000-000000000003'), 'Refri lata', 'bar leva só o refri');

-- Pedido só com lanche: o bar fica de fora mesmo na retirada
select pg_temp.login(:cli);
select place_order(:burger, 'retirada', null, :'so_lanche', 'cartao_entrega') ->> 'order_id' as p3 \gset
select pg_temp.login(:loja);
select store_accept_order(:'p3');
select is((select count(*)::int from print_jobs where order_id = :'p3' and printer_id = 'e1000000-0000-0000-0000-000000000003'), 0, 'bar não recebe papel em branco');

-- ---------------------------------------------------------------------------
-- Reimpressão
-- ---------------------------------------------------------------------------
insert into print_jobs (city_id, store_id, order_id, reason) values ('c0000000-0000-0000-0000-00000000000a', :burger, :'p1', 'reimpressao');
select is((select count(*)::int from print_jobs where order_id = :'p1' and reason = 'reimpressao'), 2, 'reimprimir sem escolher manda para todas as do pedido');
insert into print_jobs (city_id, store_id, order_id, reason, printer_id)
  values ('c0000000-0000-0000-0000-00000000000a', :burger, :'p1', 'reimpressao', 'e1000000-0000-0000-0000-000000000002');
select is((select cardinality(item_ids) from print_jobs where order_id = :'p1' and reason = 'reimpressao' and printer_id = 'e1000000-0000-0000-0000-000000000002' order by created_at desc limit 1), 1,
  'reimprimir só na cozinha leva só os itens dela');
select throws_ok(format($$insert into print_jobs (city_id, store_id, order_id, reason, printer_id)
    values ('c0000000-0000-0000-0000-00000000000a', '5a000000-0000-0000-0000-000000000001', '%s', 'reimpressao', 'e1000000-0000-0000-0000-000000000003')$$, :'p3'),
  'Este pedido não tem itens para a impressora Bar', 'reimprimir no bar um pedido sem bebida avisa');
select throws_ok(format($$insert into print_jobs (city_id, store_id, order_id, reason) values ('c0000000-0000-0000-0000-00000000000a', '5a000000-0000-0000-0000-000000000001', '%s', 'aceito')$$, :'p1'),
  '42501', null, 'loja não cria trabalho fingindo aceite');

-- A impressora marca como impresso, mas não muda para onde vai
select throws_ok(format($$update print_jobs set printer_id = 'e1000000-0000-0000-0000-000000000001' where order_id = '%s' and printer_id = 'e1000000-0000-0000-0000-000000000002'$$, :'p1'),
  'Só dá para marcar como impresso', 'não troca a impressora de um trabalho');
select printer_heartbeat(array['e1000000-0000-0000-0000-000000000002']::uuid[]);
select isnt((select last_seen_at from store_printers where id = 'e1000000-0000-0000-0000-000000000002'), null, 'aparelho avisa que está ligado');

-- ---------------------------------------------------------------------------
-- Cancelado depois de aceito: cozinha recebe o aviso
-- ---------------------------------------------------------------------------
select store_cancel_order(:'p1', 'Acabou o pão');
select is((select array_agg(p.name order by p.position) from print_jobs j join store_printers p on p.id = j.printer_id where j.order_id = :'p1' and j.reason = 'cancelado'),
  array['Caixa', 'Cozinha'], 'caixa e cozinha recebem o CANCELADO');
update store_printers set print_cancel = false where id = 'e1000000-0000-0000-0000-000000000001';
select store_cancel_order(:'p2', 'Cliente desistiu');
select is((select array_agg(p.name order by p.position) from print_jobs j join store_printers p on p.id = j.printer_id where j.order_id = :'p2' and j.reason = 'cancelado'),
  array['Cozinha', 'Bar'], 'quem desligou o aviso de cancelado não recebe');

-- ---------------------------------------------------------------------------
-- Outra loja não vê nem mexe
-- ---------------------------------------------------------------------------
select pg_temp.login(:loja_leo);
select is_empty($$select * from store_printers where store_id = '5a000000-0000-0000-0000-000000000001'$$, 'loja de Leopoldo não vê as impressoras do Burger');
select throws_ok($$insert into store_printers (store_id, name) values ('5a000000-0000-0000-0000-000000000001', 'Intrusa')$$,
  '42501', null, 'nem cadastra impressora lá');
select printer_heartbeat(array['e1000000-0000-0000-0000-000000000001']::uuid[]);
select pg_temp.logout();
select is((select last_seen_at from store_printers where id = 'e1000000-0000-0000-0000-000000000001'), null, 'nem finge ser a impressora de lá');
select is((select count(*)::int from store_printers where store_id = :burger), 3, 'cadastro do Burger intacto');

select * from finish();
rollback;
