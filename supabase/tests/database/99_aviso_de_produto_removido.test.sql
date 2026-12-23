-- Produto que saiu do cardápio (ou de outra loja) na sacola: a função de preço devolve a frase, não quebra.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(4);
\set burger '''5a000000-0000-0000-0000-000000000001'''

select is(app.price_items(:burger, '[{"product_id":"00000000-0000-0000-0000-000000000000","quantity":1,"selection":{}}]') #>> '{errors,0}',
  'Um produto da sacola não existe mais nesta loja', 'produto que não existe vira a frase certa');
select is(app.price_items(:burger, jsonb_build_array(jsonb_build_object(
    'product_id', (select id from products where store_id <> :burger limit 1), 'quantity', 1, 'selection', '{}'::jsonb))) #>> '{errors,0}',
  'Um produto da sacola não existe mais nesta loja', 'produto de outra loja também');
select is(app.price_items(:burger, jsonb_build_array(
    jsonb_build_object('product_id', (select id from products where store_id = :burger and name = 'Item simples'), 'quantity', 2, 'selection', '{}'::jsonb),
    jsonb_build_object('product_id', '00000000-0000-0000-0000-000000000000', 'quantity', 1, 'selection', '{}'::jsonb))) ->> 'subtotal_cents',
  '2400', 'os outros itens continuam com o preço certo');
select is(app.price_items(:burger, jsonb_build_array(
    jsonb_build_object('product_id', (select id from products where store_id = :burger and name = 'Item simples'), 'quantity', 2, 'selection', '{}'::jsonb))) -> 'errors',
  '[]'::jsonb, 'sacola normal segue sem erro');
select * from finish();
rollback;
