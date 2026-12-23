-- Várias entregas de uma vez (22/12): rota com todos os pedidos, "cheguei na loja" e "peguei" de uma vez,
-- sem telefone do cliente e sem mexer em pedido de outro entregador.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(18);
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
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set leo '''a0000000-0000-0000-0000-000000000009'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set container '''5a000000-0000-0000-0000-000000000006'''

create or replace function pg_temp.mk(store uuid, partner uuid, st public.order_status, pay public.payment_method default 'pix_online') returns uuid language plpgsql as $$
declare oid uuid;
begin
  perform app.as_server();
  insert into public.orders (city_id, store_id, customer_id, address_snapshot, type, status, subtotal_cents, delivery_fee_cents, total_cents,
                             payment_method, partner_id, partner_accepted_at)
  values ('c0000000-0000-0000-0000-00000000000a', store, 'a0000000-0000-0000-0000-000000000006',
          jsonb_build_object('neighborhood', 'Centro', 'street', 'Rua 1', 'number', '10', 'lat', -17.04, 'lng', -48.30),
          'entrega', st, 3000, 500, 3500, pay, partner, now())
  returning id into oid;
  return oid;
end $$;

update profiles set full_name = 'Karoline Souza', phone = '+5562999990000' where id = :cli;
select pg_temp.mk(:burger, :gabriel, 'pronto') as b1 \gset
select pg_temp.mk(:burger, :gabriel, 'em_preparo', 'dinheiro_entrega') as b2 \gset
select pg_temp.mk(:burger, :gabriel, 'aceito') as b3 \gset
select pg_temp.mk(:container, :gabriel, 'pronto') as c1 \gset
select pg_temp.mk(:burger, :leo, 'pronto') as outro \gset

-- ---------------------------------------------------------------- rota com todos os pedidos
select pg_temp.login(:gabriel);
select is(jsonb_array_length(partner_route()->'orders'), 4, 'Gabriel vê os 4 pedidos dele, não o do Leo');
select is((select count(distinct x->>'store_id') from jsonb_array_elements(partner_route()->'orders') x)::int, 2, 'duas lojas na rota');
select is((select x->>'customer_name' from jsonb_array_elements(partner_route()->'orders') x limit 1), 'Karoline S.', 'cliente só com primeiro nome e inicial');
select ok(partner_route()::text not like '%99999%', 'telefone do cliente não sai na rota');
select ok((select (x->'dest_point'->>'lat')::float = -17.04 from jsonb_array_elements(partner_route()->'orders') x limit 1), 'ponto do cliente para o mapa');
select ok((select x->'store_point' is not null from jsonb_array_elements(partner_route()->'orders') x limit 1), 'ponto da loja para o mapa');

-- ---------------------------------------------------------------- cheguei na loja, de uma vez
select is(partner_arrived_store(:burger), 3, 'cheguei no Burger marca os 3 pedidos de lá');
select is(partner_arrived_store(:burger), 0, 'tocar de novo não marca nada');
select pg_temp.logout();
select is((select count(*) from orders where id in (:'b1', :'b2', :'b3') and partner_at_store_at is not null)::int, 3, 'os 3 com hora de chegada');
select is((select partner_at_store_at from orders where id = :'c1'), null, 'Container não foi marcado');
select is((select partner_at_store_at from orders where id = :'outro'), null, 'pedido do Leo no Burger não foi marcado');
select is((select count(*) from order_events where order_id in (:'b1', :'b2', :'b3') and note = 'Entregador chegou na loja')::int, 3, 'evento gravado em cada pedido');

-- ---------------------------------------------------------------- peguei os pedidos, de uma vez
select pg_temp.login(:gabriel);
select is((select count(*) from jsonb_array_elements(partner_pickup_many(array[:'b1', :'b2', :'b3', :'outro']::uuid[])) x where (x->>'ok')::boolean)::int, 2,
  'pega os 2 que dá; o "aceito" e o do Leo ficam de fora');
select pg_temp.logout();
select is((select array_agg(status::text order by number) from orders where id in (:'b1', :'b2')), array['coletado', 'coletado'], 'os 2 coletados');
select is((select status::text from orders where id = :'b3'), 'aceito', 'o que a loja nem começou continua na loja');
select is((select status::text from orders where id = :'outro'), 'pronto', 'pedido de outro entregador não muda');

-- ---------------------------------------------------------------- limite de entregas ao mesmo tempo: 1 a 5
update cities set rules = rules || '{"partner_max_orders": 9}' where id = 'c0000000-0000-0000-0000-00000000000a';
select is(app.partner_max_orders(:gabriel, 'c0000000-0000-0000-0000-00000000000a'), 5, 'a cidade não passa de 5 entregas ao mesmo tempo');
update cities set rules = rules || '{"partner_max_orders": 0}' where id = 'c0000000-0000-0000-0000-00000000000a';
select is(app.partner_max_orders(:gabriel, 'c0000000-0000-0000-0000-00000000000a'), 1, 'no mínimo 1');

select * from finish();
rollback;
