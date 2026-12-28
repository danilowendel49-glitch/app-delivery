-- Decisões do Danilo sobre a bateria de testes (28/12):
--   1. Pix direto usa a chave de gorjeta e, sem ela, a chave do cadastro do entregador.
--   2. Royalties nunca nascem vencidos: dia 10 ou 5 dias depois de gerados, o que vier por último.
--   3. Despacho: o entregador livre até 500 m da loja recebe antes de quem já está com entrega.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(13);
update public.cities set rules = rules || '{"dispatch_when": "aceite", "auto_dispatch": 1, "dispatch_start_radius_km": 5, "dispatch_radius_km": 5, "partner_max_orders": 2}' where id = 'c0000000-0000-0000-0000-00000000000a';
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
create or replace function pg_temp.offer(o uuid) returns public.dispatch_offers language sql as $$
  select * from public.dispatch_offers where order_id = o and responded_at is null limit 1;
$$;
create or replace function pg_temp.new_order(addr uuid) returns uuid language plpgsql as $$
declare
  oid uuid;
  itens jsonb;
begin
  perform pg_temp.logout();
  select jsonb_build_array(jsonb_build_object('product_id', id, 'quantity', 2)) into itens
  from public.products where store_id = '5a000000-0000-0000-0000-000000000001' and name = 'Item simples';
  perform pg_temp.login('a0000000-0000-0000-0000-000000000006');
  oid := (public.place_order('5a000000-0000-0000-0000-000000000001', 'entrega', addr, itens, 'dinheiro_entrega') ->> 'order_id')::uuid;
  perform pg_temp.login('a0000000-0000-0000-0000-000000000004');
  perform public.store_accept_order(oid);
  perform pg_temp.logout();
  return oid;
end $$;

\set cli '''a0000000-0000-0000-0000-000000000006'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set reuber '''a0000000-0000-0000-0000-000000000011'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set ad1 '''ad000000-0000-0000-0000-000000000001'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0 where id = :burger;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select :ad1, :cli, :orizona, n.id, 'Rua 5', '30' from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
update profiles set full_name = 'Karoline Souza', cpf = '12345678909' where id = :cli;
select st_y(location::geometry) as slat, st_x(location::geometry) as slng from stores where id = :burger \gset

-- ---------------------------------------------------------------- 1. Chave do Pix direto
update partners set tip_pix_key = null, pix_key = 'gabriel@exemplo.com' where id = :gabriel;
select is(app.partner_direct_pix_key(:gabriel), 'gabriel@exemplo.com', 'sem chave de gorjeta, vale a chave do cadastro');
update partners set tip_pix_key = '12345678909' where id = :gabriel;
select is(app.partner_direct_pix_key(:gabriel), '12345678909', 'com chave de gorjeta, ela vem primeiro');
update partners set tip_pix_key = null, pix_key = '  ' where id = :gabriel;
select is(app.partner_direct_pix_key(:gabriel), null, 'sem nenhuma chave: não recebe Pix direto');
select ok(pg_get_functiondef('app.dispatch_ride(uuid)'::regprocedure) like '%app.partner_direct_pix_key(p.id) is not null%',
  'o despacho de corridas e encomendas usa a chave de reserva');
select ok(pg_get_functiondef('app.ride_detail_extra(public.rides)'::regprocedure) like '%app.partner_direct_pix_key(r.partner_id)%',
  'o passageiro vê a chave de reserva no mototáxi');
select ok(pg_get_functiondef('public.ride_quote(text, uuid, uuid, text, uuid[], boolean)'::regprocedure) like '%pix_direto_ok%',
  'a cotação diz se há alguém online com chave');

-- ---------------------------------------------------------------- 3. Livre até 500 m primeiro
-- Gabriel está na porta da loja e já leva um pedido; Reuber está livre a uns 400 m.
select pg_temp.login(:gabriel);
select partner_set_online(true, :slat, :slng);
select pg_temp.logout();
select pg_temp.new_order(:ad1) as p1 \gset
select is((pg_temp.offer(:'p1')).partner_id, :gabriel::uuid, 'sozinho, Gabriel recebe o primeiro pedido');
select pg_temp.login(:gabriel);
select partner_accept_offer((pg_temp.offer(:'p1')).id);
select pg_temp.login(:reuber);
select partner_set_online(true, :slat + 0.0036, :slng);
select pg_temp.logout();
select pg_temp.new_order(:ad1) as p2 \gset
select is((pg_temp.offer(:'p2')).partner_id, :reuber::uuid, 'o livre a 400 m recebe antes de quem já está com entrega na loja');

-- Com a regra desligada volta o mais perto primeiro
select app.as_server();
update dispatch_offers set responded_at = now(), response = 'cancelado' where order_id = :'p2' and responded_at is null;
update orders set dispatch_round = 0 where id = :'p2';
update cities set rules = rules || '{"dispatch_free_first_m": 0}' where id = :orizona;
select app.dispatch_order(:'p2');
select is((pg_temp.offer(:'p2')).partner_id, :gabriel::uuid, 'com 0 m a cidade volta ao mais perto primeiro');

-- Livre longe (mais de 500 m) não passa na frente
update dispatch_offers set responded_at = now(), response = 'cancelado' where order_id = :'p2' and responded_at is null;
update orders set dispatch_round = 0 where id = :'p2';
update cities set rules = rules || '{"dispatch_free_first_m": 300}' where id = :orizona;
select app.dispatch_order(:'p2');
select is((pg_temp.offer(:'p2')).partner_id, :gabriel::uuid, 'livre fora da distância da cidade não passa na frente');
select throws_ok($$ update public.cities set rules = rules || '{"dispatch_free_first_m": 5000}' where id = 'c0000000-0000-0000-0000-00000000000a' $$,
  '23514', null, 'a distância vai de 0 a 3 km');

-- ---------------------------------------------------------------- 2. Royalties nunca nascem vencidos
select pg_temp.logout();
delete from city_royalties;
select app.close_royalties((date_trunc('month', app.sp_today()) - interval '1 month')::date);
select is((select due_date from city_royalties where city_id = :orizona),
  greatest((date_trunc('month', app.sp_today()))::date + 9, app.sp_today() + 5),
  'vence no dia 10 ou 5 dias depois de gerada, o que vier por último');
select app.run_city_royalties();
select is((select blocked_reason from city_controls where city_id = :orizona), null, 'cobrança nova não trava a cidade');

select * from finish();
rollback;
