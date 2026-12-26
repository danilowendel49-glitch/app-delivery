-- Foto como prova na entrega de comida (26/12): obrigatória quando o pedido não pede código ou o cliente
-- não atende (central confirma sem código). Regra da cidade delivery_photo: 0 desliga, 1 padrão, 2 todas.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(22);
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
\set cli_leo '''a0000000-0000-0000-0000-000000000007'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set leo '''a0000000-0000-0000-0000-000000000009'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

create or replace function pg_temp.mk(code boolean) returns uuid language plpgsql as $$
declare oid uuid;
begin
  perform app.as_server();
  insert into public.orders (city_id, store_id, customer_id, address_snapshot, type, status, subtotal_cents, delivery_fee_cents, total_cents,
                             payment_method, partner_id, partner_accepted_at)
  values ('c0000000-0000-0000-0000-00000000000a', '5a000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000006',
          jsonb_build_object('neighborhood', 'Centro', 'street', 'Rua 1', 'number', '10'),
          'entrega', 'coletado', 3000, 500, 3500, 'pix_online', 'a0000000-0000-0000-0000-000000000008', now())
  returning id into oid;
  update public.orders set delivery_code_required = code where id = oid;
  return oid;
end $$;

update cities set rules = rules - 'delivery_photo' where id = :orizona;
select pg_temp.mk(false) as sem \gset
select pg_temp.mk(true) as com \gset
select pg_temp.mk(true) as ausente \gset
select pg_temp.logout();

-- ---------------------------------------------------------------- padrão: sem código pede foto
select pg_temp.login(:gabriel);
select is((order_delivery_photo(:'sem') ->> 'required')::boolean, true, 'pedido sem código pede foto');
select is((order_delivery_photo(:'com') ->> 'required')::boolean, false, 'pedido com código não pede foto');
select is((order_delivery_photo(:'com') ->> 'required_if_absent')::boolean, true, 'mas pede se o cliente não atender');
select throws_ok(format($$select complete_order(%L, '')$$, :'sem'), 'Tire a foto do pedido entregue antes de finalizar', 'sem foto não finaliza');

-- quem manda a foto
select pg_temp.login(:leo);
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('delivery-photos', '%s/entrega-x1.jpg')$$, :'sem'),
  '42501', null, 'outro entregador não manda foto do pedido');
select pg_temp.login(:gabriel);
select lives_ok(format($$insert into storage.objects (bucket_id, name) values ('delivery-photos', '%s/entrega-ab12.jpg')$$, :'sem'),
  'o entregador do pedido manda a foto');
select throws_ok(format($$select partner_delivery_photo(%L, %L)$$, :'sem', :'sem' || '/entrega-nao-existe.jpg'), 'Foto inválida', 'nome fora do padrão');
select throws_ok(format($$select partner_delivery_photo(%L, %L)$$, :'sem', :'sem' || '/entrega-zz99.jpg'), 'A foto não chegou. Tente de novo.', 'foto que não subiu');
select throws_ok(format($$select partner_delivery_photo(%L, %L)$$, :'com', :'sem' || '/entrega-ab12.jpg'), 'Foto inválida', 'foto de outro pedido');
select lives_ok(format($$select partner_delivery_photo(%L, %L)$$, :'sem', :'sem' || '/entrega-ab12.jpg'), 'grava a foto');
select pg_temp.login(:leo);
select throws_ok(format($$select partner_delivery_photo(%L, %L)$$, :'sem', :'sem' || '/entrega-ab12.jpg'), 'Pedido não encontrado', 'outro entregador não grava');
select pg_temp.login(:gabriel);
select throws_ok(format($$update orders set dropoff_photo = null where id = %L$$, :'sem'), 'Valores do pedido só podem ser alterados pelo servidor', 'o app não mexe na foto direto');
select is(complete_order(:'sem', ''), true, 'com a foto, finaliza');

-- quem vê
select pg_temp.login(:cli);
select is((select count(*)::int from storage.objects where bucket_id = 'delivery-photos'), 1, 'o cliente vê a foto do pedido dele');
select is(order_delivery_photo(:'sem') ->> 'photo', :'sem' || '/entrega-ab12.jpg', 'e o caminho dela');
select pg_temp.login(:cli_leo);
select is((select count(*)::int from storage.objects where bucket_id = 'delivery-photos'), 0, 'outro cliente não vê');
select throws_ok(format($$select order_delivery_photo(%L)$$, :'sem'), 'Pedido não encontrado', 'nem pela função');

-- ---------------------------------------------------------------- cliente não atende: central só confirma com foto
select pg_temp.login(:franq);
select throws_ok(format($$select city_confirm_delivery(%L, 'cliente não atende')$$, :'ausente'),
  'Peça ao entregador a foto do pedido no local antes de confirmar', 'central não confirma sem a foto');
select pg_temp.login(:gabriel);
insert into storage.objects (bucket_id, name) values ('delivery-photos', :'ausente' || '/entrega-cd34.jpg');
select partner_delivery_photo(:'ausente', :'ausente' || '/entrega-cd34.jpg');
select pg_temp.login(:franq);
select lives_ok(format($$select city_confirm_delivery(%L, 'cliente não atende')$$, :'ausente'), 'com a foto, a central confirma');

-- ---------------------------------------------------------------- regra da cidade
select pg_temp.logout();
update cities set rules = rules || '{"delivery_photo": 2}' where id = :orizona;
select pg_temp.login(:gabriel);
select is((order_delivery_photo(:'com') ->> 'required')::boolean, true, '2: foto em toda entrega');
select pg_temp.logout();
update cities set rules = rules || '{"delivery_photo": 0}' where id = :orizona;
select pg_temp.mk(false) as livre \gset
select pg_temp.login(:gabriel);
select is((order_delivery_photo(:'livre') ->> 'required')::boolean, false, '0: desligado');
select is(complete_order(:'livre', ''), true, 'desligado, finaliza sem foto');

select * from finish();
rollback;
