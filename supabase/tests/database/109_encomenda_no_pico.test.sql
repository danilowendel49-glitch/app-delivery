-- Encomenda no pico só para entregador livre (escolha do Danilo, 24/12): horário de pico ou movimento alto
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(9);
create or replace function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
end $$;
create or replace function pg_temp.logout() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
create or replace function pg_temp.offer_to(r uuid) returns uuid language sql as $$
  select partner_id from public.dispatch_offers where ride_id = r and responded_at is null limit 1;
$$;
create or replace function pg_temp.reset(r uuid) returns void language sql as $$
  delete from public.dispatch_offers where ride_id = r;
  update public.rides set dispatch_round = 0, dispatch_started_at = null, dispatch_alert = false where id = r;
$$;

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set burger '''5a000000-0000-0000-0000-000000000001'''

select extract(dow from now() at time zone 'America/Sao_Paulo')::int as hoje \gset
update cities set rules = rules || '{"auto_dispatch": 1}' where id = :orizona;
update ride_settings set enabled = true where city_id = :orizona and kind = 'encomenda';
update partners set online = false;
update partners set online = true, work_mode = 'entregas', position = app.point(-17.0331, -48.2962), position_updated_at = now() where id = :gabriel;

-- Gabriel já está levando um pedido de comida
select pg_temp.login(:franq);
select launch_order(:burger, '62 99999-1111', 'Ana Teste', 'entrega', neighborhood => (select id from neighborhoods where city_id = :orizona order by name limit 1),
  street => 'Rua 5', number => '30', subtotal_cents => 5000, confirmed => true) ->> 'order_id' as o1 \gset
select pg_temp.logout();
delete from dispatch_offers where order_id = :'o1';
update orders set partner_id = :gabriel where id = :'o1';

-- A encomenda do cliente (Centro -> Vila Nova)
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location, label)
select 'ad000000-0000-0000-0000-0000000009e1', :cli, :orizona, n.id, 'Rua 1', '10', app.point(-17.0331, -48.2962), 'Casa'
from neighborhoods n where n.city_id = :orizona and n.name = 'Centro';
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location, label)
select 'ad000000-0000-0000-0000-0000000009e2', :cli, :orizona, n.id, 'Rua 8', '200', app.point(-17.0270, -48.2890), 'Casa da Maria'
from neighborhoods n where n.city_id = :orizona and n.name = 'Vila Nova';
select pg_temp.login(:cli);
select ride_quote('encomenda', 'ad000000-0000-0000-0000-0000000009e1', 'ad000000-0000-0000-0000-0000000009e2') as q \gset
select ride_request('encomenda', 'enviar', 'ad000000-0000-0000-0000-0000000009e1', 'ad000000-0000-0000-0000-0000000009e2',
  '{"description": "Documentos", "size": "P", "declared_cents": 0, "rules_ok": true}', 'Maria Souza', null,
  'dinheiro', (:'q'::jsonb ->> 'price_cents')::int) as r1 \gset
select pg_temp.logout();

-- Fora do pico: vai junto com a comida, como antes
select is(pg_temp.offer_to(:'r1'), :gabriel::uuid, 'fora do pico a encomenda vai para quem já leva comida');
select is(app.parcel_free_only(:orizona), false, 'fora do pico a regra não liga');

-- Horário de pico agora
insert into peak_windows (city_id, weekday, start_time, end_time) values (:orizona, :hoje, '00:00', '23:59:59');
select pg_temp.reset(:'r1');
select is(app.parcel_free_only(:orizona), true, 'no horário de pico a regra liga');
select is(app.dispatch_ride(:'r1'), null, 'no pico não oferece a quem está levando comida');
select is(pg_temp.offer_to(:'r1'), null, 'nenhuma oferta criada');

-- Entregador livre recebe
update orders set partner_id = null where id = :'o1';
select pg_temp.reset(:'r1');
select ok(app.dispatch_ride(:'r1') is not null and pg_temp.offer_to(:'r1') = :gabriel::uuid, 'no pico vai para o entregador livre');

-- Movimento alto ligado pela central (fora do horário de pico) também liga a regra
delete from peak_windows where city_id = :orizona;
select pg_temp.login(:franq);
select city_set_busy(:orizona, 'ligado', 10);
select pg_temp.logout();
select is(app.parcel_free_only(:orizona), true, 'com movimento alto a regra liga');

-- A cidade pode escolher "junto com a comida"
select pg_temp.login(:franq);
update cities set rules = rules || '{"parcel_peak_mode": "junto"}' where id = :orizona;
select pg_temp.logout();
select is(app.parcel_free_only(:orizona), false, 'a cidade escolhe deixar junto com a comida');
select throws_ok(format($$update cities set rules = rules || '{"parcel_peak_mode": "x"}' where id = %L$$, :orizona), '23514', null, 'valor estranho é recusado');

select * from finish();
rollback;
