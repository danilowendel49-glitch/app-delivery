-- Quatro melhorias do app do cliente (29/12): moto no mapa só para quem está na corrida, lugar avulso que não vira
-- endereço salvo e oferta que acaba de verdade na hora marcada.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(39);

insert into city_insurance (city_id, kind, policy_number, valid_until) select id, 'acidentes_pessoais', 'AP-TESTE', '2030-12-31' from cities;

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

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set outro '''a0000000-0000-0000-0000-000000000007'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

update profiles set city_id = :orizona where id in (:cli, :outro);
select id as leopoldo from cities where id <> :orizona order by name limit 1 \gset
select id as centro from neighborhoods where city_id = :orizona and name = 'Centro' \gset
select pg_temp.login(:rede);
select ride_settings_save(:orizona, 'moto', '{"enabled": true, "base_cents": 400, "per_km_cents": 150, "min_cents": 600}');
select ride_settings_save(:orizona, 'encomenda', '{"enabled": true}');

-- 1) Moto no mapa --------------------------------------------------------------------------------------------
select pg_temp.logout();
alter table rides disable trigger user;
insert into rides (city_id, kind, mode, customer_id, partner_id, status, pickup, dropoff, pickup_point, dropoff_point, stops, price_cents, commission_cents, partner_cents, payment_method, distance_km)
  values (:orizona, 'moto', 'corrida', :cli, :gabriel, 'a_caminho', '{"neighborhood": "Centro"}', '{"neighborhood": "Vila Nova"}', app.point(-17.033, -48.297), app.point(-17.020, -48.280),
    '[{"lat": -17.030, "lng": -48.290}]', 700, 70, 630, 'dinheiro', 2) returning id as corrida \gset
insert into rides (city_id, kind, mode, customer_id, partner_id, status, pickup, dropoff, pickup_point, dropoff_point, price_cents, commission_cents, partner_cents, payment_method, distance_km)
  values (:orizona, 'encomenda', 'enviar', :cli, :gabriel, 'a_caminho', '{}', '{}', app.point(-17.033, -48.297), app.point(-17.020, -48.280), 700, 70, 630, 'dinheiro', 2) returning id as pacote \gset
alter table rides enable trigger user;
update partners set position = app.point(-17.040, -48.300), position_updated_at = now() where id = :gabriel;

select pg_temp.login(:cli);
select is(ride_pilot_location(:'corrida') ->> 'heading', 'embarque', 'antes de embarcar, a moto vem até o passageiro');
select ok((ride_pilot_location(:'corrida') ->> 'meters')::int between 700 and 1000, 'e diz a que distância está');
select is(ride_pilot_location(:'corrida') ->> 'arrived', 'false', 'ainda não chegou');
select is(ride_pilot_location(:'pacote') ->> 'reason', 'sem_corrida', 'encomenda não abre este mapa');
select pg_temp.login(:outro);
select throws_ok(format('select ride_pilot_location(%L)', :'corrida'), 'Corrida não encontrada', 'outro cliente não vê onde está a moto');
select pg_temp.logout();
select ok(not has_function_privilege('anon', 'public.ride_pilot_location(uuid)', 'execute'), 'sem conta não vê');

alter table rides disable trigger user;
update rides set status = 'em_viagem' where id = :'corrida';
select pg_temp.login(:cli);
select is(ride_pilot_location(:'corrida') ->> 'heading', 'parada', 'em viagem, primeiro a parada que falta');
select is(ride_pilot_location(:'corrida') ->> 'stops_left', '1', 'e conta quantas faltam');
select (ride_pilot_location(:'corrida') ->> 'meters')::int as com_parada \gset
select pg_temp.logout();
update rides set stops = '[{"lat": -17.030, "lng": -48.290, "done_at": "2026-12-29T10:00:00Z"}]' where id = :'corrida';
select pg_temp.login(:cli);
select is(ride_pilot_location(:'corrida') ->> 'heading', 'destino', 'parada feita, vai para o destino');
select ok((ride_pilot_location(:'corrida') ->> 'meters')::int <= :com_parada, 'e a conta não fica maior');
select pg_temp.logout();
update partners set position_updated_at = now() - interval '11 minutes' where id = :gabriel;
select pg_temp.login(:cli);
select is(ride_pilot_location(:'corrida') ->> 'reason', 'sem_sinal', 'posição velha não aparece');
select ok(not (ride_pilot_location(:'corrida') ? 'lat'), 'nem o ponto antigo');
select pg_temp.logout();
update partners set position_updated_at = now() where id = :gabriel;
update rides set status = 'finalizada', finished_at = now() where id in (:'corrida', :'pacote');
select pg_temp.login(:cli);
select is(ride_pilot_location(:'corrida') ->> 'reason', 'sem_corrida', 'terminou a corrida, some do mapa');
select pg_temp.logout();
alter table rides enable trigger user;

-- 2) Lugar avulso ---------------------------------------------------------------------------------------------
select pg_temp.login(:cli);
select count(*) as salvos from addresses \gset
select ride_place(:orizona, 'Rua 1', -17.0331, -48.2962, '10') ->> 'id' as de \gset
select ride_place(:orizona, 'Rodoviária', -17.0270, -48.2890, label => 'Rodoviária') ->> 'id' as para \gset
select is((select count(*) from addresses), :salvos::bigint, 'lugar avulso não entra nos endereços salvos');
select is(jsonb_array_length(my_ride_places(:orizona)), 2, 'mas aparece nos últimos lugares da corrida');
select is(ride_place(:orizona, 'rodoviária', -17.02701, -48.28901, label => 'Rodoviária') ->> 'id', :'para', 'o mesmo lugar de novo não repete na lista');
select isnt(my_ride_places(:orizona) -> 0 ->> 'neighborhood_id', null, 'o bairro vem pelo ponto do mapa ou fica escrito');
select throws_ok(format('select ride_place(%L, %L)', :orizona, 'Rua sem ponto'), 'Marque o ponto no mapa ou escolha o bairro', 'sem ponto e sem bairro não dá para calcular');
select lives_ok(format('select ride_place(%L, %L, neighborhood => %L)', :orizona, 'Praça da Matriz', :'centro'), 'só com o bairro vale');
select throws_ok(format('select ride_place(%L, %L, -17.03, -48.29)', :orizona, 'R'), 'Escreva a rua ou o nome do lugar', 'precisa de um nome');
select throws_ok(format('select ride_place(%L, %L, -17.03, -48.29)', :'leopoldo', 'Rua 1'), 'Escolha a sua cidade primeiro', 'nem em outra cidade');
select throws_ok(format('insert into addresses (profile_id, city_id, street, one_off) values (%L, %L, %L, true)', :cli, :orizona, 'Rua X'),
  '42501', null, 'o app não grava avulso direto na tabela');

select ride_quote('moto', :'de', :'para') ->> 'price_cents' as preco \gset
select ok(:preco >= 600, 'o preço sai com os dois lugares avulsos');
select moto_request(:'de', :'para', 'dinheiro', :preco) as nova \gset
select pg_temp.logout();
select is((select dropoff ->> 'street' from rides where id = :'nova'), 'Rodoviária', 'e a corrida é criada com o lugar escrito');
update rides set status = 'cancelada' where id = :'nova';
select pg_temp.login(:cli);
select is(ride_repeat(:'nova') ->> 'to_address', :'para', 'pedir de novo lembra o lugar avulso');

select pg_temp.login(:outro);
select is(jsonb_array_length(my_ride_places(:orizona)), 0, 'outro cliente não vê os lugares');
select throws_ok(format('select ride_quote(%L, %L, %L)', 'moto', :'de', :'para'), null, null, 'nem usa o lugar de outra pessoa');
select ride_place_forget(:'para');
select pg_temp.login(:cli);
select is(jsonb_array_length(my_ride_places(:orizona)), 3, 'nem apaga');
select ride_place_forget(:'para');
select is(jsonb_array_length(my_ride_places(:orizona)), 2, 'a própria pessoa apaga quando quiser');

select ride_place(:orizona, 'Lugar ' || g, -17.03 + g * 0.001, -48.29) from generate_series(1, 12) g;
select is(jsonb_array_length(my_ride_places(:orizona)), 10, 'guarda só os dez últimos');
select pg_temp.logout();
update addresses set created_at = now() - interval '31 days' where one_off and profile_id = :cli;
select is(app.purge_one_off_places(), 10, 'e some depois de 30 dias');
select is((select count(*) from addresses where profile_id = :cli), :salvos::bigint, 'sem mexer nos endereços salvos');

-- 3) Oferta com hora para acabar --------------------------------------------------------------------------------
select id as loja from stores where city_id = :orizona and status = 'ativa' order by name limit 1 \gset
insert into products (store_id, name, price_cents, original_price_cents, promo_ends_at) values (:'loja', 'Oferta 146', 2000, 3000, now() + interval '2 hours') returning id as oferta \gset
insert into products (store_id, name, price_cents, promo_ends_at) values (:'loja', 'Sem oferta 146', 2000, now() + interval '2 hours') returning id as normal \gset
select is((select promo_ends_at from products where id = :'normal'), null, 'sem preço de antes, a hora não fica guardada');
select throws_ok(format('update products set promo_ends_at = now() - interval ''1 minute'' where id = %L', :'oferta'), 'A hora para a oferta acabar precisa ser no futuro', 'hora que já passou não entra');
select app.end_promos();
select is((select price_cents from products where id = :'oferta'), 2000, 'antes da hora o preço continua o da oferta');
alter table products disable trigger user;
update products set promo_ends_at = now() - interval '1 second' where id = :'oferta';
alter table products enable trigger user;
select is(app.end_promos(), 1, 'na hora marcada a oferta acaba');
select is((select price_cents || '/' || coalesce(original_price_cents::text, '-') || '/' || coalesce(promo_ends_at::text, '-') from products where id = :'oferta'), '3000/-/-', 'e o preço volta sozinho');
select is((select count(*) from cron.job where jobname in ('ofertas-acabam', 'lugares-avulsos-limpa')), 2::bigint, 'os dois relógios estão ligados');
select ok(not has_function_privilege('authenticated', 'app.end_promos()', 'execute'), 'ninguém acaba oferta pelo app');

select * from finish();
rollback;
