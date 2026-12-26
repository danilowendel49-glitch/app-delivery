-- Central do pico (bateria de 24/12): mototaxista não entra na conta de entregadores, "99" não aparece,
-- quadro "Agora na cidade" (city_pulse) e encomenda/corrida fora do limite de dinheiro e do Caixa.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(16);

-- Seguro de acidentes do mototáxi (decisão 8 de 26/12) marcado pela rede: teste próprio no 121
insert into city_insurance (city_id, kind, policy_number, valid_until) select id, 'acidentes_pessoais', 'AP-TESTE', '2030-12-31' from cities;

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

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set ent '''a0000000-0000-0000-0000-000000000171'''
\set moto '''a0000000-0000-0000-0000-000000000172'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

-- Um entregador e um mototaxista online, cada um com uma corrida/encomenda em andamento
insert into auth.users (id, phone) values (:ent, '5562900000171'), (:moto, '5562900000172');
insert into profiles (id, full_name, city_id, phone) values (:ent, 'Ênio Entregas', :orizona, '5562900000171'), (:moto, 'Mauro Moto', :orizona, '5562900000172')
  on conflict (id) do update set full_name = excluded.full_name, phone = excluded.phone;
select app.as_server();
insert into partners (id, city_id, vehicle, status, online, position, position_updated_at, work_mode, moto_only, contract_accepted_at)
values (:ent, :orizona, 'moto', 'aprovado', true, app.point(-17.033, -48.296), now(), 'entregas', false, now()),
       (:moto, :orizona, 'moto', 'aprovado', true, app.point(-17.034, -48.295), now(), 'moto', true, now());
insert into partner_sessions (partner_id, city_id, started_at) values (:ent, :orizona, now()), (:moto, :orizona, now());
insert into ride_settings (city_id, kind, enabled) values (:orizona, 'encomenda', true), (:orizona, 'moto', true)
  on conflict (city_id, kind) do update set enabled = true, paused = false;
insert into rides (id, city_id, kind, mode, customer_id, partner_id, status, pickup, dropoff, pickup_point, dropoff_point, distance_km, price_cents, commission_cents, partner_cents, payment_method, delivery_code, created_at)
values ('e0000000-0000-0000-0000-000000000171', :orizona, 'encomenda', 'enviar', :cli, :ent, 'a_caminho', '{}', '{}', app.point(-17.03, -48.29), app.point(-17.02, -48.28), 1.5, 900, 135, 765, 'dinheiro', '1234', now()),
       ('e0000000-0000-0000-0000-000000000172', :orizona, 'moto', 'corrida', :cli, :moto, 'em_viagem', '{}', '{}', app.point(-17.03, -48.29), app.point(-17.02, -48.28), 1.5, 700, 105, 595, 'pix_direto', '1234', now()),
       ('e0000000-0000-0000-0000-000000000173', :orizona, 'moto', 'corrida', :cli, null, 'procurando', '{}', '{}', app.point(-17.03, -48.29), app.point(-17.02, -48.28), 1.5, 700, 105, 595, 'dinheiro', '1234', now() - interval '4 minutes');

-- Encomenda e corrida já feitas, recebidas direto (dinheiro e Pix): ficam com o entregador
insert into wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, ride_id, week, ref)
values (:orizona, 'parceiro', :ent, 'dinheiro_recebido', -29000, 'e0000000-0000-0000-0000-000000000171', app.week_of(now()), 'teste-enc'),
       (:orizona, 'parceiro', :moto, 'dinheiro_recebido', -700, 'e0000000-0000-0000-0000-000000000172', app.week_of(now()), 'teste-moto');
select pg_temp.logout();

select is(app.partner_cash_in_hand(:ent), 0, 'dinheiro de encomenda não conta no limite de dinheiro na mão');
select is(app.partner_cash_in_hand(:moto), 0, 'Pix direto da corrida não conta no limite');

select pg_temp.login(:franq);
select is((city_capacity(:orizona) ->> 'online_partners')::int,
  (select count(*)::int from partners where city_id = :orizona and status = 'aprovado' and online and work_mode = 'entregas' and position_updated_at > now() - interval '5 minutes'),
  '"Faltam entregadores": online conta só quem faz entregas');
select ok((city_capacity(:orizona) ->> 'online_partners')::int < (select count(*)::int from partners where city_id = :orizona and online),
  'o mototaxista online fica de fora da conta');

-- Horários de pico: sem o 99 do mototaxista, com o modo de cada um
select is((select (x ->> 'active_orders')::int from jsonb_array_elements(city_peak(:orizona) -> 'online') x where x ->> 'id' = 'a0000000-0000-0000-0000-000000000172'),
  1, 'mototaxista em corrida aparece com 1 (não 99)');
select is((select x ->> 'work_mode' from jsonb_array_elements(city_peak(:orizona) -> 'online') x where x ->> 'id' = 'a0000000-0000-0000-0000-000000000172'),
  'moto', 'lista diz quem é mototaxista');

-- Mapa: corrida e encomenda aparecem, sem 99
select ok(jsonb_array_length(city_map(:orizona) -> 'rides') >= 3, 'mapa mostra encomendas e corridas em andamento');
select is((select (x ->> 'active_orders')::int from jsonb_array_elements(city_map(:orizona) -> 'partners') x where x ->> 'id' = 'a0000000-0000-0000-0000-000000000172'),
  1, 'mapa conta a corrida do mototaxista como 1');

-- Agora na cidade
select is((city_pulse(:orizona) #>> '{rides,moto,searching}')::int, 1, 'quadro mostra a corrida procurando piloto');
select ok((city_pulse(:orizona) #>> '{rides,moto,oldest_since}')::timestamptz <= now() - interval '3 minutes', 'e há quanto tempo procura');
select is((city_pulse(:orizona) #>> '{rides,encomenda,active}')::int, 1, 'encomenda em andamento contada');
select is((city_pulse(:orizona) #>> '{pilots,online}')::int, 1, 'mototaxistas online contados à parte');
select is((city_pulse(:orizona) ->> 'cash_at_limit')::int, 0, 'ninguém no limite só por causa de encomenda');

-- Caixa: encomenda e corrida não aparecem para devolver
select is((select count(*)::int from jsonb_array_elements(city_cash_day(:orizona) -> 'partners') x
           where x ->> 'id' in ('a0000000-0000-0000-0000-000000000171', 'a0000000-0000-0000-0000-000000000172')), 0,
  'Caixa não lista dinheiro de encomenda e corrida');
select lives_ok(format($$select city_check_cash_all(%L, %L, app.sp_day(now()))$$, :orizona, :ent), '"Tudo entregue" não quebra com encomenda do dia');

select pg_temp.login(:franq_leo);
select throws_ok(format($$select city_pulse(%L)$$, :orizona), null, 'outra cidade não vê o quadro');

select * from finish();
rollback;
