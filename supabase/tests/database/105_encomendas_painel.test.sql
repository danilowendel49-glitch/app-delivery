-- Encomendas, etapa 3: relatório da cidade só para a equipe da cidade.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(5);

create or replace function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
end $$;

\set orizona '''c0000000-0000-0000-0000-00000000000a'''
insert into rides (city_id, kind, mode, customer_id, partner_id, status, pickup, dropoff, pickup_point, dropoff_point, distance_km,
  price_cents, commission_cents, partner_cents, payment_method, finished_at, problem, return_cents, extra_cents)
values
  (:orizona, 'encomenda', 'enviar', 'a0000000-0000-0000-0000-000000000006', 'a0000000-0000-0000-0000-000000000008', 'finalizada',
   '{"neighborhood": "Centro"}', '{"neighborhood": "Vila Nova"}', app.point(-17.03, -48.29), app.point(-17.02, -48.28), 1.5,
   1050, 158, 892, 'dinheiro', now(), null, 0, 0),
  (:orizona, 'encomenda', 'enviar', 'a0000000-0000-0000-0000-000000000006', 'a0000000-0000-0000-0000-000000000008', 'devolvida',
   '{"neighborhood": "Centro"}', '{"neighborhood": "Vila Nova"}', app.point(-17.03, -48.29), app.point(-17.02, -48.28), 1.5,
   1050, 158, 892, 'dinheiro', now(), 'ninguem_na_entrega', 525, 525),
  (:orizona, 'encomenda', 'buscar', 'a0000000-0000-0000-0000-000000000006', null, 'cancelada',
   '{"neighborhood": "Centro"}', '{"neighborhood": "Centro"}', app.point(-17.03, -48.29), app.point(-17.03, -48.28), 1,
   900, 135, 765, 'dinheiro', null, null, 0, 0);
update rides set cancelled_by = 'sistema' where status = 'cancelada';

select pg_temp.login('a0000000-0000-0000-0000-000000000002');
select is((city_ride_report(:orizona) ->> 'total')::int, 3, 'conta as encomendas da cidade');
select is((city_ride_report(:orizona) ->> 'commission_cents')::int, 316, 'parte do app só das entregues e devolvidas');
select is((city_ride_report(:orizona) ->> 'gross_cents')::int, 2625, 'giro com a volta');
select is((city_ride_report(:orizona) ->> 'no_partner')::int, 1, 'cancelada por falta de entregador');
select pg_temp.login('a0000000-0000-0000-0000-000000000003');
select throws_ok($$select city_ride_report('c0000000-0000-0000-0000-00000000000a')$$, 'Sem acesso a esta cidade', 'outra cidade não vê');

select * from finish();
rollback;
