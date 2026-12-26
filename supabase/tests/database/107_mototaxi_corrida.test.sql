-- Mototáxi, etapas 6 e 7: pedir corrida, despacho só para mototaxista aprovado no modo passageiros,
-- PIN de embarque, finalizar, carteira, emergência, piloto mulher e 1ª corrida com piloto bem avaliado.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(28);

-- Seguro de acidentes do mototáxi (decisão 8 de 26/12) marcado pela rede: teste próprio no 121
insert into city_insurance (city_id, kind, policy_number, valid_until) select id, 'acidentes_pessoais', 'AP-TESTE', '2030-12-31' from cities;

-- Código de coleta e fotos (lote de 26/12) têm teste próprio (118); aqui seguem desligados
update ride_settings set pickup_code = false, photo_proof = false;
delete from audit_log where table_name = 'ride_settings';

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
update partners set tip_pix_key = '+5562900000008' where id = :gabriel;
select pg_temp.pilot(:gabriel);
select pg_temp.pilot(:reuber);

-- Desligado: nem cotação
select pg_temp.login(:cli);
select throws_ok($$select ride_quote('moto', 'ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2')$$,
  'Mototáxi ainda não chegou na sua cidade', 'mototáxi desligado não cota');
select pg_temp.login(:franq);
select throws_ok($$select ride_settings_save('c0000000-0000-0000-0000-00000000000a', 'moto', '{"enabled": true}')$$,
  'Só a rede liga o mototáxi numa cidade (precisa da prefeitura, do advogado e do seguro)', 'franqueado não liga o mototáxi');
select pg_temp.login(:rede);
select ride_settings_save(:orizona, 'moto', '{"enabled": true, "base_cents": 400, "per_km_cents": 150, "min_cents": 600}');

-- Pilotos: Gabriel no modo passageiros, Reuber nas entregas (não recebe a corrida)
select pg_temp.login(:gabriel);
select partner_set_mode('moto');
select partner_set_online(true, -17.0335, -48.2962);
select pg_temp.login(:reuber);
select partner_set_online(true, -17.0331, -48.2962);

select pg_temp.login(:cli);
select ride_quote('moto', 'ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2') ->> 'price_cents' as price \gset
select throws_ok(format($$select moto_request('ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2', 'dinheiro', %s, women_only => true)$$, :price),
  'A opção de piloto mulher ainda não está ligada na sua cidade', 'piloto mulher desligado por padrão');
select throws_ok(format($$select moto_request('ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2', 'dinheiro', %s, passenger_name => 'Dona Maria')$$, :price),
  'Informe o celular de quem vai viajar', 'para outra pessoa pede o celular dela');
select throws_ok($$select moto_request('ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2', 'dinheiro', 1)$$,
  'O preço mudou para R$ ' || replace(to_char(:price / 100.0, 'FM999990.00'), '.', ',') || '. Confira e peça de novo.', 'confere o preço da tela');
select moto_request('ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2', 'pix_direto', :price) as r1 \gset
select is((select kind || '/' || mode || '/' || status from rides where id = :'r1'), 'moto/corrida/procurando', 'corrida criada');
select ok((select first_ride from rides where id = :'r1'), '1ª corrida marcada');
select throws_ok(format($$select moto_request('ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2', 'dinheiro', %s)$$, :price),
  'Você já tem uma corrida em andamento', 'uma corrida por vez');

-- Despacho: 1ª corrida e Gabriel sem nota boa → ninguém nos 2 primeiros minutos
select pg_temp.logout();
select is((pg_temp.offer(:'r1')).partner_id, null, '1ª corrida não vai para piloto sem nota boa');
update partners set rating = 4.9 where id = :gabriel;
select app.dispatch_ride(:'r1');
select is((pg_temp.offer(:'r1')).partner_id, :gabriel::uuid, 'vai para o mototaxista no modo passageiros (não para o entregador)');

select pg_temp.login(:gabriel);
select partner_accept_ride((pg_temp.offer(:'r1')).id);
select throws_ok($$select partner_ride_step((select id from rides where status = 'a_caminho' and kind = 'moto' limit 1), 'coletei')$$,
  'Passo inválido', 'passos da encomenda não valem na corrida');
select partner_ride_step(:'r1', 'cheguei_coleta');
select is((partner_ride_step(:'r1', 'embarcou', '0000') ->> 'ok')::boolean, pg_temp.pin(:'r1') = '0000', 'PIN errado não embarca');
select is((partner_ride_step(:'r1', 'embarcou', pg_temp.pin(:'r1')) ->> 'ok')::boolean, true, 'PIN certo embarca');
select pg_temp.logout();
select is((select status from rides where id = :'r1'), 'em_viagem', 'em viagem');

-- Pix direto aparece na viagem para os dois
select pg_temp.login(:cli);
select is(ride_detail(:'r1') ->> 'moto_pix_key', '+5562900000008', 'passageiro vê a chave Pix do piloto na viagem');
select is(ride_detail(:'r1') ->> 'delivery_code', pg_temp.pin(:'r1'), 'passageiro vê o PIN');
select pg_temp.login(:gabriel);
select is(ride_detail(:'r1') ->> 'delivery_code', null, 'piloto não vê o PIN');

-- Emergência
select pg_temp.login(:cli);
select ride_sos(:'r1', 'Piloto correndo demais');
select pg_temp.logout();
select ok((select sos_at is not null and sos_by = 'cliente' and dispatch_alert from rides where id = :'r1'), 'emergência marca a corrida e avisa a central');
select pg_temp.login(:franq);
select is((city_rides(:orizona) -> 0 ->> 'id'), :'r1', 'emergência aparece primeiro na central');
select pg_temp.login(:carlos);
select throws_ok(format($$select ride_sos(%L)$$, :'r1'), 'Corrida não encontrada', 'outro não aperta a emergência');

-- Finaliza: carteira desconta a parte do app (Pix direto ficou com o piloto)
select pg_temp.login(:gabriel);
select partner_ride_step(:'r1', 'finalizei');
select pg_temp.logout();
select is((select status from rides where id = :'r1'), 'finalizada', 'corrida finalizada');
select is((select sum(amount_cents)::int from wallet_entries where ride_id = :'r1'), -(select commission_cents from rides where id = :'r1'),
  'na carteira fica só a parte do app a descontar');
select is((select rides_done from moto_pilots where partner_id = :gabriel), 1, 'conta as corridas do piloto');
select is((select first_ride from rides where id = (select id from rides where customer_id = :cli and kind = 'moto' order by created_at desc limit 1)), true, 'a primeira continua marcada');

-- 2ª corrida já não é 1ª; passageiro não apareceu só depois da espera
select pg_temp.login(:cli);
select moto_request('ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2', 'dinheiro', :price) as r2 \gset
select pg_temp.logout();
select ok(not (select first_ride from rides where id = :'r2'), 'segunda corrida sem a regra da 1ª');
select pg_temp.login(:gabriel);
select partner_accept_ride((pg_temp.offer(:'r2')).id);
select partner_ride_step(:'r2', 'cheguei_coleta');
select throws_ok(format($$select partner_ride_problem(%L, 'passageiro_nao_veio')$$, :'r2'), 'Espere pelo menos 3 minutos antes de cancelar', 'espera antes de cancelar');
select pg_temp.logout();
update rides set arrived_pickup_at = now() - interval '4 minutes' where id = :'r2';
select pg_temp.login(:gabriel);
select is(partner_ride_problem(:'r2', 'passageiro_nao_veio') ->> 'status', 'cancelada', 'passageiro não veio: cancela sem custo');

-- A central não passa corrida para entregador sem cadastro de mototaxista
select pg_temp.login(:cli);
select moto_request('ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2', 'dinheiro', :price) as r3 \gset
select pg_temp.login(:franq);
select throws_ok(format($$select city_assign_ride(%L, %L)$$, :'r3', :carlos), 'Corrida de passageiro só vai para mototaxista aprovado', 'central só passa para mototaxista');

select * from finish();
rollback;
