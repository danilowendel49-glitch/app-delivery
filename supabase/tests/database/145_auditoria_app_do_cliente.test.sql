-- Cupom de primeiro pedido só aparece para quem ainda não recebeu nenhum pedido (a mesma regra do pagamento),
-- e o link da corrida mostra onde está a moto durante a viagem.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(9);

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
create or replace function pg_temp.has(wanted text) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(my_wallet()->'coupons') c where c->>'code' = wanted);
$$;

\set cliente '''a0000000-0000-0000-0000-000000000006'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

delete from coupons where code in ('PRIMEIRA145', 'SEMPRE145');
insert into coupons (city_id, code, type, value, rules, title) values
  (:orizona, 'PRIMEIRA145', 'valor', 500, '{"show_in_app": true, "first_order_only": true}', 'Primeiro pedido'),
  (:orizona, 'SEMPRE145', 'valor', 300, '{"show_in_app": true}', 'Para todos');
select id as burger from stores where city_id = :orizona and status = 'ativa' order by name limit 1 \gset
alter table orders disable trigger user;
update orders set customer_id = 'a0000000-0000-0000-0000-000000000007' where customer_id = :cliente;
alter table orders enable trigger user;

select pg_temp.login(:cliente);
select ok(pg_temp.has('PRIMEIRA145'), 'quem nunca pediu vê o cupom de primeiro pedido');
select pg_temp.logout();

alter table orders disable trigger user;
insert into orders (city_id, store_id, customer_id, status, type, payment_method, subtotal_cents, total_cents)
  values (:orizona, :'burger', :cliente, 'enviado_loja', 'retirada', 'dinheiro_entrega', 3000, 3000) returning id as pedido \gset
alter table orders enable trigger user;
select pg_temp.login(:cliente);
select ok(pg_temp.has('PRIMEIRA145'), 'com o pedido ainda em andamento o cupom continua (o pagamento também aceita)');
select pg_temp.logout();

alter table orders disable trigger user;
update orders set status = 'entregue' where id = :'pedido';
alter table orders enable trigger user;
select pg_temp.login(:cliente);
select ok(not pg_temp.has('PRIMEIRA145'), 'depois do primeiro pedido entregue o cupom some da lista');
select ok(pg_temp.has('SEMPRE145'), 'os outros cupons continuam aparecendo');
select pg_temp.logout();

-- Link da corrida de mototáxi
alter table rides disable trigger user;
insert into rides (city_id, kind, mode, customer_id, partner_id, status, pickup, dropoff, pickup_point, dropoff_point, price_cents, commission_cents, partner_cents, payment_method, distance_km)
  values (:orizona, 'moto', 'corrida', :cliente, 'a0000000-0000-0000-0000-000000000008', 'em_viagem', '{"neighborhood": "Centro"}', '{"neighborhood": "Vila Nova"}', 'SRID=4326;POINT(-48.297 -17.033)', 'SRID=4326;POINT(-48.28 -17.02)', 700, 70, 630, 'dinheiro', 2)
  returning id as corrida \gset
insert into ride_track_links (ride_id, token) values (:'corrida', repeat('a', 64));
update partners set position = 'SRID=4326;POINT(-48.29 -17.03)' where id = 'a0000000-0000-0000-0000-000000000008';
select ok(track_ride(repeat('a', 64)) #>> '{partner,lat}' is not null, 'durante a viagem o contato de confiança vê onde está a moto');
select is(track_ride(repeat('a', 64)) ->> 'kind', 'moto', 'o link diz que é corrida, e não encomenda');
select pg_temp.login(:cliente);
select is((select r ->> 'city_id' from jsonb_array_elements(my_rides()) r where r ->> 'id' = :'corrida'), :orizona::text, 'a lista de corridas diz de que cidade é cada uma');
select is((select r ->> 'arrived' from jsonb_array_elements(my_rides()) r where r ->> 'id' = :'corrida'), 'false', 'e se o piloto já chegou para buscar');
select pg_temp.logout();
update rides set status = 'finalizada', finished_at = now() where id = :'corrida';
select ok(track_ride(repeat('a', 64)) #>> '{partner,lat}' is null, 'terminou a corrida, o lugar some');

select * from finish();
rollback;
