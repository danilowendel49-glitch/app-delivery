-- Oferta depois da recusa: quem recusou espera alguns minutos para receber o mesmo pedido e não ganha nele o aumento
-- por falta de aceite; o aumento segue valendo para os outros entregadores.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(16);
update public.cities set rules = rules || '{"dispatch_when": "aceite", "auto_dispatch": 1, "dispatch_bonus_rounds": 1, "dispatch_start_radius_km": 5, "dispatch_radius_km": 5}' where id = 'c0000000-0000-0000-0000-00000000000a';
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
-- Recusa a oferta aberta do pedido como o entregador dado
create or replace function pg_temp.decline(o uuid, who uuid) returns void language plpgsql as $$
begin
  perform pg_temp.login(who);
  perform public.partner_decline_offer((select id from public.dispatch_offers where order_id = o and partner_id = who and responded_at is null));
  perform pg_temp.logout();
end $$;
-- Faz o tempo passar para as recusas do pedido (a espera é contada pela hora da resposta)
create or replace function pg_temp.age_declines(o uuid, mins int) returns void language plpgsql as $$
begin
  perform app.as_server();
  update public.dispatch_offers set responded_at = responded_at - make_interval(mins => mins) where order_id = o and response = 'recusou';
end $$;

\set cli '''a0000000-0000-0000-0000-000000000006'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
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

-- ---------------------------------------------------------------- um entregador sozinho
select pg_temp.login(:gabriel);
select partner_set_online(true, -17.0358, -48.2962);
select pg_temp.new_order(:ad1) as p1 \gset
select is((pg_temp.offer(:'p1')).partner_id, :gabriel::uuid, 'sozinho na cidade, recebe a oferta');
select (pg_temp.offer(:'p1')).amount_cents as base \gset
select pg_temp.decline(:'p1', :gabriel);
select is(pg_temp.offer(:'p1') is null, true, 'recusou: o mesmo pedido não volta para ele na hora');
select app.dispatch_order(:'p1');
select app.dispatch_order(:'p1');
select is(pg_temp.offer(:'p1') is null, true, 'nem nas voltas seguintes do despacho, dentro dos 5 minutos');
select pg_temp.age_declines(:'p1', 4);
select app.dispatch_order(:'p1');
select is(pg_temp.offer(:'p1') is null, true, 'com 4 minutos ainda espera');
select pg_temp.age_declines(:'p1', 2);
select app.dispatch_order(:'p1');
select is((pg_temp.offer(:'p1')).partner_id, :gabriel::uuid, 'passados os 5 minutos, o pedido volta a ser oferecido');
select ok((select dispatch_bonus_cents from orders where id = :'p1') > 0, 'o pedido ganhou o aumento por falta de aceite');
select is((pg_temp.offer(:'p1')).amount_cents, :base, 'mas quem recusou recebe a oferta sem o aumento');
select pg_temp.login(:gabriel);
select partner_accept_offer((pg_temp.offer(:'p1')).id);
select pg_temp.logout();
select is((select partner_amount_cents from orders where id = :'p1'), :base, 'ao aceitar, recebe o valor sem o aumento');
select is((select partner_bonus_cents from orders where id = :'p1'), app.rain_bonus(:orizona) + app.peak_bonus(:orizona), 'e o aumento não entra como bônus dele');

-- ---------------------------------------------------------------- dois entregadores: o aumento vale para o outro
select pg_temp.login(:reuber);
select partner_set_online(true, -17.0439, -48.2962);
select pg_temp.logout();
select pg_temp.new_order(:ad1) as p2 \gset
-- Gabriel já está com uma entrega; os dois têm vaga (máximo 2). Quem receber primeiro recusa.
select (pg_temp.offer(:'p2')).partner_id as primeiro \gset
select (pg_temp.offer(:'p2')).amount_cents as base2 \gset
select pg_temp.decline(:'p2', :'primeiro');
select isnt((pg_temp.offer(:'p2')).partner_id, :'primeiro'::uuid, 'recusou: a oferta passa para o outro entregador');
select (pg_temp.offer(:'p2')).partner_id as segundo \gset
select pg_temp.decline(:'p2', :'segundo');
select is(pg_temp.offer(:'p2') is null, true, 'os dois recusaram: ninguém recebe de novo na hora');
-- Só o primeiro termina a espera: recebe sem o aumento
select app.as_server();
update dispatch_offers set responded_at = responded_at - interval '6 minutes' where order_id = :'p2' and partner_id = :'primeiro';
select app.dispatch_order(:'p2');
select ok((select dispatch_bonus_cents from orders where id = :'p2') > 0, 'o pedido subiu de valor');
select is((pg_temp.offer(:'p2')).amount_cents, :base2, 'quem recusou vê o valor de antes');

-- ---------------------------------------------------------------- quem nunca recusou recebe com o aumento
select pg_temp.login(:franq);
select city_cancel_order(:'p2', 'Teste');
select pg_temp.logout();
select pg_temp.new_order(:ad1) as p3 \gset
select (pg_temp.offer(:'p3')).partner_id as a \gset
select (pg_temp.offer(:'p3')).amount_cents as base3 \gset
select pg_temp.decline(:'p3', :'a');
select app.as_server();
update orders set dispatch_bonus_cents = 200 where id = :'p3';
update dispatch_offers set responded_at = now(), response = 'cancelado' where order_id = :'p3' and responded_at is null;
select app.dispatch_order(:'p3');
select isnt((pg_temp.offer(:'p3')).partner_id, :'a'::uuid, 'o pedido segue para quem ainda não recusou');
select is((pg_temp.offer(:'p3')).amount_cents,
  (select amount_cents from dispatch_offers where order_id = :'p3' and response = 'cancelado' limit 1)
    + (select dispatch_bonus_cents from orders where id = :'p3'),
  'e para ele a oferta leva o aumento');

-- ---------------------------------------------------------------- a cidade muda os minutos
select throws_ok($$ update public.cities set rules = rules || '{"decline_cooldown_min": 90}' where id = 'c0000000-0000-0000-0000-00000000000a' $$,
  '23514', null, 'a espera vai de 0 a 60 minutos');

select * from finish();
rollback;
