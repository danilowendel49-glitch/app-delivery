-- Lote 4b (26/12): paradas a mais, ida e volta na encomenda e mudar o destino do mototáxi.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(28);

update ride_settings set pickup_code = false, photo_proof = false;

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
create or replace function pg_temp.offer(r uuid) returns public.dispatch_offers language sql security definer as $$
  select * from public.dispatch_offers where ride_id = r and responded_at is null limit 1;
$$;
create or replace function pg_temp.pin(r uuid) returns text language sql security definer as $$
  select delivery_code::text from public.rides where id = r;
$$;
create or replace function pg_temp.pilot(uid uuid, woman boolean default false) returns void language plpgsql security definer as $$
begin
  insert into public.moto_pilots (partner_id, city_id, status, birth_date, cnh_category, cnh_first_date, cnh_ear, course_done, plate, extra_helmet, is_woman)
  select uid, p.city_id, 'aprovado', '1990-01-01', 'A', '2012-01-01', true, true, 'MOT1A23', true, woman from public.partners p where p.id = uid;
end $$;

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set reuber '''a0000000-0000-0000-0000-000000000011'''
\set carlos '''a0000000-0000-0000-0000-000000000012'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location, label)
select 'ad000000-0000-0000-0000-0000000001e1', :cli, :orizona, n.id, 'Rua 1', '10', app.point(-17.0331, -48.2962), 'Casa'
from neighborhoods n where n.city_id = :orizona and n.name = 'Centro';
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location, label)
select 'ad000000-0000-0000-0000-0000000001e2', :cli, :orizona, n.id, 'Rua 8', '200', app.point(-17.0270, -48.2890), 'Trabalho'
from neighborhoods n where n.city_id = :orizona and n.name = 'Vila Nova';
update cities set rules = rules || '{"auto_dispatch": 1}' where id = :orizona;
update partners set tip_pix_key = '+5562900000008', rating = 4.9 where id = :gabriel;
select pg_temp.pilot(:gabriel);
select pg_temp.pilot(:reuber);
update partners set rating = 4.9 where id = :reuber;


-- Endereços a mais da cliente para as paradas
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location, label)
select 'ad000000-0000-0000-0000-0000000001e3', :cli, :orizona, n.id, 'Rua 3', '30', app.point(-17.0420, -48.3010), 'Farmácia'
from neighborhoods n where n.city_id = :orizona and n.name = 'Centro';
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location, label)
select 'ad000000-0000-0000-0000-0000000001e4', :cli, :orizona, n.id, 'Rua 9', '90', app.point(-17.0250, -48.2850), 'Escola'
from neighborhoods n where n.city_id = :orizona and n.name = 'Vila Nova';
insert into city_insurance (city_id, kind, policy_number, valid_until) values (:orizona, 'acidentes_pessoais', 'AP-1', '2030-12-31');
update ride_settings set enabled = true where city_id = :orizona;
update ride_settings set night_bp = 0, holiday_bp = 0, rain_bp = 0 where city_id = :orizona;

\set A '''ad000000-0000-0000-0000-0000000001e1'''
\set B '''ad000000-0000-0000-0000-0000000001e2'''
\set S1 '''ad000000-0000-0000-0000-0000000001e3'''
\set S2 '''ad000000-0000-0000-0000-0000000001e4'''

-- D1: parada a mais = fixo da cidade + km a mais
select pg_temp.login(:cli);
select ride_quote('encomenda', :A, :B) as q0 \gset
select ride_quote('encomenda', :A, :B, 'P', array[:S1]::uuid[]) as q1 \gset
select is((:'q1'::jsonb ->> 'stops_cents')::int, 200, 'uma parada soma R$ 2,00 da cidade');
select ok((:'q1'::jsonb ->> 'km')::numeric > (:'q0'::jsonb ->> 'km')::numeric, 'e os km a mais do caminho');
select is((:'q1'::jsonb ->> 'price_cents')::int, (:'q1'::jsonb ->> 'trip_cents')::int + 200, 'preço = corrida pelo caminho + paradas');
select throws_ok(format($$select ride_quote('encomenda', %L, %L, 'P', array[%L, %L, %L, %L]::uuid[])$$, :A, :B, :S1, :S2, :S1, :S2),
  'No máximo 3 paradas', 'até 3 paradas');
select throws_ok(format($$select ride_quote('encomenda', %L, %L, 'P', array[%L]::uuid[])$$, :A, :B, :B),
  'A última parada é igual ao destino', 'parada igual ao destino não');
select throws_ok(format($$select ride_quote('moto', %L, %L, 'P', null, true)$$, :A, :B), 'Ida e volta é só na encomenda', 'ida e volta só na encomenda');

-- D2: ida e volta = volta por 50% da ida
select ride_quote('encomenda', :A, :B, 'P', null, true) as q2 \gset
select is((:'q2'::jsonb ->> 'round_trip_cents')::int, (round((:'q0'::jsonb ->> 'price_cents')::int * 0.5 / 10) * 10)::int, 'volta custa metade da ida');
select is((:'q2'::jsonb ->> 'price_cents')::int, (:'q0'::jsonb ->> 'price_cents')::int + (:'q2'::jsonb ->> 'round_trip_cents')::int, 'total = ida + volta');
select pg_temp.login(:franq);
select ride_settings_save(:orizona, 'encomenda', '{"round_trip_bp": 8000}');
select throws_ok(format($$select ride_settings_save(%L, 'moto', '{"round_trip_bp": 8000}')$$, :orizona), 'Ida e volta é só na encomenda', 'só na encomenda');
select pg_temp.login(:cli);
select is((ride_quote('encomenda', :A, :B, 'P', null, true) ->> 'round_trip_cents')::int,
  (round((:'q0'::jsonb ->> 'price_cents')::int * 0.8 / 10) * 10)::int, 'a cidade muda a % da volta');

-- Pedido de ida e volta com parada
select ride_quote('encomenda', :A, :B, 'P', array[:S1]::uuid[], true) as q3 \gset
select ride_request('encomenda', 'enviar', :A, :B,
  '{"description": "Documento para assinar", "size": "P", "category": "documento", "rules_ok": true}', 'Maria', null,
  'dinheiro', (:'q3'::jsonb ->> 'price_cents')::int, null, null, array[:S1]::uuid[], true) as e1 \gset
select pg_temp.logout();
select is((select jsonb_array_length(stops) || '/' || (stops->1->>'kind') || '/' || (dropoff->>'address_id') from rides where id = :'e1'),
  '2/ida/' || 'ad000000-0000-0000-0000-0000000001e1', 'destino da ida vira parada e termina na coleta');
select is((select price_cents from rides where id = :'e1'), (:'q3'::jsonb ->> 'price_cents')::int, 'preço guardado no pedido');
select is((select stops_cents + round_trip_cents from rides where id = :'e1'), (:'q3'::jsonb ->> 'stops_cents')::int + (:'q3'::jsonb ->> 'round_trip_cents')::int, 'parada e volta guardadas');

-- Entregador passa nas paradas antes de fechar
select pg_temp.login(:gabriel);
select partner_set_mode('entregas');
select partner_set_online(true, -17.0335, -48.2962);
select pg_temp.logout();
select app.dispatch_ride(:'e1');
select pg_temp.login(:gabriel);
select partner_accept_ride((pg_temp.offer(:'e1')).id);
select partner_ride_step(:'e1', 'cheguei_coleta');
select partner_ride_step(:'e1', 'coletei');
select throws_ok(format($$select partner_ride_step(%L, 'cheguei_entrega')$$, :'e1'), 'Marque antes as paradas do caminho', 'não fecha com parada pendente');
select is((partner_ride_stop(:'e1') ->> 'left')::int, 1, 'passou na parada 1');
select partner_ride_stop(:'e1');
select throws_ok(format($$select partner_ride_stop(%L)$$, :'e1'), 'Não há parada pendente', 'sem parada sobrando');
select partner_ride_step(:'e1', 'cheguei_entrega');
select is((partner_ride_step(:'e1', 'entreguei', pg_temp.pin(:'e1')) ->> 'ok')::boolean, true, 'fecha na volta com o código');
select pg_temp.logout();
select is((select count(*)::int from ride_events where ride_id = :'e1' and note like 'Chegou no destino da ida%'), 1, 'linha do tempo mostra a volta');
select is((select -amount_cents from wallet_entries where ride_id = :'e1' and kind = 'dinheiro_recebido'), (:'q3'::jsonb ->> 'price_cents')::int, 'repasse conta o preço com parada e volta');

-- D3: mudar o destino no mototáxi
select pg_temp.login(:gabriel);
select partner_set_online(false, null, null);
select pg_temp.login(:reuber);
select partner_set_mode('moto');
select partner_set_online(true, -17.0335, -48.2962);
select pg_temp.login(:cli);
select (ride_quote('moto', :A, :B) ->> 'price_cents')::int as mp \gset
select moto_request(:A, :B, 'dinheiro', :mp) as m1 \gset
select throws_ok(format($$select ride_destination_quote(%L, %L)$$, :'m1', :S2), 'Esta corrida não pode mais mudar de destino', 'sem piloto ainda não muda');
select pg_temp.login(:reuber);
select partner_accept_ride((pg_temp.offer(:'m1')).id);
select partner_ride_step(:'m1', 'cheguei_coleta');
select partner_ride_step(:'m1', 'embarcou', pg_temp.pin(:'m1'));
select pg_temp.login(:cli);
select throws_ok(format($$select ride_destination_quote(%L, %L)$$, :'m1', :B), 'Esse já é o destino da corrida', 'mesmo destino não');
select ride_destination_quote(:'m1', :S2) as dq \gset
select is((:'dq'::jsonb ->> 'old_price_cents')::int, :mp, 'mostra o preço antigo');
select throws_ok(format($$select ride_change_destination(%L, %L, %s)$$, :'m1', :S2, (:'dq'::jsonb ->> 'price_cents')::int + 10),
  format('O preço mudou para R$ %s. Confira de novo.', replace(to_char((:'dq'::jsonb ->> 'price_cents')::int / 100.0, 'FM999990.00'), '.', ',')), 'confirma o preço que viu');
select ride_change_destination(:'m1', :S2, (:'dq'::jsonb ->> 'price_cents')::int);
select is((ride_detail(:'m1') ->> 'price_cents')::int, (:'dq'::jsonb ->> 'price_cents')::int, 'novo preço vale');
select pg_temp.logout();
select is((select dropoff->>'address_id' from rides where id = :'m1'), 'ad000000-0000-0000-0000-0000000001e4', 'novo destino gravado');
select is((select count(*)::int from ride_events where ride_id = :'m1' and note like 'Destino mudou para%'), 1, 'mudança na linha do tempo');
select pg_temp.login(:reuber);
select throws_ok(format($$select ride_change_destination(%L, %L, 100)$$, :'m1', :B), 'Corrida não encontrada', 'piloto não muda o destino');
select partner_ride_step(:'m1', 'finalizei');
select pg_temp.logout();
select is((select -amount_cents from wallet_entries where ride_id = :'m1' and kind = 'dinheiro_recebido'), (:'dq'::jsonb ->> 'price_cents')::int, 'repasse usa o preço novo');

select * from finish();
rollback;
