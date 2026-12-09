-- Cardápio: quem pode mexer, fotos por loja, esgotado e regras dos complementos.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(14);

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

\set loja_ori '''a0000000-0000-0000-0000-000000000004'''
\set cli_ori '''a0000000-0000-0000-0000-000000000006'''

-- Produto escondido e produto esgotado para o teste do cliente
update products set active = false where store_id = '5a000000-0000-0000-0000-000000000001' and name = 'Item simples';
update products set sold_out_until = now() + interval '1 hour'
  where store_id = '5a000000-0000-0000-0000-000000000002' and name = 'Item simples';

select pg_temp.login(:loja_ori);
select lives_ok(
  $$insert into menu_categories (id, store_id, name, position)
    values ('ca000000-0000-0000-0000-000000000001', '5a000000-0000-0000-0000-000000000001', 'Bebidas', 2)$$,
  'dono cria categoria na própria loja');
select lives_ok(
  $$insert into products (id, store_id, category_id, name, price_cents)
    values ('9a000000-0000-0000-0000-000000000001', '5a000000-0000-0000-0000-000000000001', 'ca000000-0000-0000-0000-000000000001', 'Suco', 800)$$,
  'dono cria produto na própria loja');
select throws_ok(
  $$insert into products (store_id, name, price_cents) values ('5b000000-0000-0000-0000-000000000001', 'Intruso', 100)$$,
  '42501', null, 'dono de Orizona não cria produto em loja de Leopoldo');
select throws_ok(
  $$insert into products (store_id, name, price_cents) values ('5a000000-0000-0000-0000-000000000002', 'Intruso', 100)$$,
  '42501', null, 'dono não cria produto em outra loja da mesma cidade');
select throws_ok(
  $$insert into products (store_id, category_id, name, price_cents)
    select '5a000000-0000-0000-0000-000000000001', id, 'Categoria errada', 100 from menu_categories
    where store_id = '5a000000-0000-0000-0000-000000000002' limit 1$$,
  null, null, 'produto não pode usar categoria de outra loja');
select throws_ok(
  $$insert into option_groups (product_id, name, min_choices, max_choices, required)
    values ('9a000000-0000-0000-0000-000000000001', 'Gelo', 0, 1, true)$$,
  '23514', null, 'grupo obrigatório precisa de mínimo 1');
select throws_ok(
  $$insert into products (store_id, name, price_cents) values ('5a000000-0000-0000-0000-000000000001', 'Negativo', -1)$$,
  '23514', null, 'preço negativo é recusado');
select is((select count(*) from products where store_id = '5a000000-0000-0000-0000-000000000001' and not active)::int, 1,
  'dono vê o produto escondido da própria loja');

-- Fotos: cada loja só envia na própria pasta
select lives_ok(
  $$insert into storage.objects (bucket_id, name) values ('menu-photos', '5a000000-0000-0000-0000-000000000001/foto.jpg')$$,
  'dono envia foto na pasta da própria loja');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('menu-photos', '5b000000-0000-0000-0000-000000000001/foto.jpg')$$,
  '42501', null, 'dono não envia foto na pasta de loja de Leopoldo');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('menu-photos', 'sem-pasta.jpg')$$,
  '42501', null, 'foto fora da pasta de uma loja é recusada');
select pg_temp.logout();

-- Cliente
select pg_temp.login(:cli_ori);
select is((select count(*) from products where store_id = '5a000000-0000-0000-0000-000000000001' and name = 'Item simples')::int, 0,
  'cliente não vê produto escondido');
select is((select bool_and(not product_available(p)) from products p
           where store_id = '5a000000-0000-0000-0000-000000000002' and name = 'Item simples'), true,
  'produto esgotado aparece como indisponível para o cliente');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('menu-photos', '5a000000-0000-0000-0000-000000000001/x.jpg')$$,
  '42501', null, 'cliente não envia foto de cardápio');
select pg_temp.logout();

select * from finish();
rollback;
