-- Pedir de novo e favoritos: só o dono do pedido refaz, com cardápio e preço de hoje; favoritos são de cada um.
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

\set loja '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select 'ad000000-0000-0000-0000-000000000001', :cli, :orizona, n.id, 'Rua 5, Qd. 12', '30'
from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
update profiles set full_name = 'Karoline Souza', cpf = '12345678909' where id = :cli;

select id as simples from products where store_id = :burger and name = 'Item simples' \gset
select p.id as combo, g.id as grupo, o.id as suco from products p join option_groups g on g.product_id = p.id join options o on o.group_id = g.id
  where p.store_id = :burger and p.name = 'Combo clássico' and o.name = 'Suco natural' \gset
select format('[{"product_id": "%s", "quantity": 2}, {"product_id": "%s", "quantity": 1, "selection": {"%s": ["%s"]}, "notes": "sem cebola"}]',
  :'simples', :'combo', :'grupo', :'suco') as itens \gset

select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'dinheiro_entrega') ->> 'order_id' as pa \gset

-- Favoritos
select is(toggle_favorite_store(:burger), true, 'o cliente marca a loja como favorita');
select is((select count(*)::int from favorite_stores), 1, 'e vê a favorita dele');
select throws_ok($$insert into favorite_stores (profile_id, store_id, city_id) values (auth.uid(), '5b000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-00000000000b')$$, '42501', null, 'direto na tabela não grava');
select throws_ok($$select toggle_favorite_store('00000000-0000-0000-0000-000000000000')$$, 'Loja não encontrada', 'loja que não existe não vira favorita');
select pg_temp.login(:gabriel);
select is((select count(*)::int from favorite_stores), 0, 'outra pessoa não vê as favoritas do cliente');
select pg_temp.login(:loja);
select is((select count(*)::int from favorite_stores), 0, 'nem a loja sabe quem a favoritou');
select pg_temp.login(:cli);
select is(toggle_favorite_store(:burger), false, 'tocar de novo tira dos favoritos');
select is((select count(*)::int from favorite_stores), 0, 'e a lista fica vazia');

-- Pedir de novo
select pg_temp.login(:gabriel);
select throws_ok(format('select reorder_items(%L)', :'pa'), 'Pedido não encontrado', 'ninguém refaz o pedido de outra pessoa');
select pg_temp.login(:cli);
select reorder_items(:'pa') as r \gset
select e as c from jsonb_array_elements(:'r'::jsonb -> 'items') e where e->>'name' = 'Combo clássico' \gset
select is(jsonb_array_length(:'r'::jsonb -> 'items'), 2, 'os dois itens voltam para a sacola');
select is(:'c'::jsonb ->> 'options_text', 'Suco natural', 'com a mesma opção escolhida');
select is(:'c'::jsonb -> 'selection', jsonb_build_object(:'grupo', jsonb_build_array(:'suco')), 'a escolha aponta para a opção de hoje');
select is(:'c'::jsonb ->> 'notes', 'sem cebola', 'e a observação do item');
select pg_temp.logout();

-- O cardápio mudou: preço novo vale, opção desligada e produto parado ficam de fora
update products set price_cents = 1500 where id = :'simples';
update options set active = false where id = :'suco';
select pg_temp.login(:cli);
select reorder_items(:'pa') as r2 \gset
select is((:'r2'::jsonb #>> '{items,0,unit_cents}')::int, 1500, 'o preço é o de hoje, não o do pedido antigo');
select is(:'r2'::jsonb -> 'missing', '["Combo clássico"]'::jsonb, 'item com opção que saiu do cardápio fica de fora e é avisado');
select pg_temp.logout();
update products set active = false where id = :'simples';
select pg_temp.login(:cli);
select is(jsonb_array_length(reorder_items(:'pa') -> 'items'), 0, 'produto desligado não volta para a sacola');
select pg_temp.logout();
update stores set status = 'bloqueada' where id = :burger;
select pg_temp.login(:cli);
select throws_ok(format('select reorder_items(%L)', :'pa'), 'Esta loja não está mais atendendo pelo app', 'loja fora do app não aceita pedir de novo');

select * from finish();
rollback;
