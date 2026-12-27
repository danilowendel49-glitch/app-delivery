-- Lote 4 parte 1 (26/12): regras de dinheiro do Danilo para encomenda e mototáxi.
-- D8 seguro de acidentes trava o mototáxi; D7 item até R$ 500 sem seguro de carga; D6 preço único curto;
-- D4 taxa de cancelamento depois de 2 min, cobrada no próximo pedido e passada a quem estava indo; D5 gorjeta no mototáxi.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(31);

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

-- D8: seguro de acidentes
select pg_temp.login(:franq);
select throws_ok($$select network_set_insurance('c0000000-0000-0000-0000-00000000000a', 'acidentes_pessoais', 'AP-123', '2030-01-01')$$,
  'Só a rede marca a apólice de seguro', 'franqueado não marca seguro');
select pg_temp.login(:rede);
select throws_ok(format($$select ride_settings_save(%L, 'moto', '{"enabled": true}')$$, :orizona),
  'Marque antes a apólice de seguro de acidentes pessoais da cidade (número e validade)', 'sem apólice a rede não liga o mototáxi');
select throws_ok(format($$select network_set_insurance(%L, 'acidentes_pessoais', 'AP-123', '2020-01-01')$$, :orizona),
  'A apólice precisa estar na validade', 'apólice vencida recusada');
select network_set_insurance(:orizona, 'acidentes_pessoais', 'AP-123', '2030-01-01', 'Seguradora Teste');
select lives_ok(format($$select ride_settings_save(%L, 'moto', '{"enabled": true}')$$, :orizona), 'com apólice a rede liga');
select is((city_insurance_get(:orizona) -> 'acidentes_pessoais' ->> 'ok')::boolean, true, 'painel vê a apólice válida');
select pg_temp.login(:cli);
select lives_ok($$select ride_quote('moto', 'ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2')$$, 'cota com o seguro em dia');
select pg_temp.logout();
-- o banco confere a validade pela data de Brasília: das 21h à meia-noite o current_date (UTC) já é amanhã
update city_insurance set valid_until = (now() at time zone 'America/Sao_Paulo')::date - 1 where city_id = :orizona;
select pg_temp.login(:cli);
select throws_ok($$select ride_quote('moto', 'ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2')$$,
  'O mototáxi está parado na sua cidade por enquanto', 'seguro vencido para as corridas novas');
select pg_temp.login(:rede);
select network_set_insurance(:orizona, 'acidentes_pessoais', null, null);
select is((select enabled from ride_settings where city_id = :orizona and kind = 'moto'), false, 'tirar a apólice desliga o mototáxi');
select network_set_insurance(:orizona, 'acidentes_pessoais', 'AP-124', '2030-01-01');
select ride_settings_save(:orizona, 'moto', '{"enabled": true}');

-- D7: valor do item
select pg_temp.login(:franq);
select throws_ok(format($$select ride_settings_save(%L, 'encomenda', '{"max_declared_cents": 60000}')$$, :orizona),
  'Até ter apólice de seguro de carga, o valor do item vai até R$ 500,00', 'sem seguro de carga o item fica em R$ 500');
select pg_temp.login(:rede);
select network_set_insurance(:orizona, 'carga', 'CG-1', '2030-01-01');
select pg_temp.login(:franq);
select lives_ok(format($$select ride_settings_save(%L, 'encomenda', '{"max_declared_cents": 60000}')$$, :orizona), 'com seguro de carga pode mais');

-- D6: preço único
select pg_temp.login(:cli);
select (ride_quote('moto', 'ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2') ->> 'price_cents')::int as normal \gset
select pg_temp.login(:franq);
select throws_ok(format($$select ride_settings_save(%L, 'encomenda', '{"flat_enabled": true}')$$, :orizona), 'Preço único é só no mototáxi', 'preço único só no mototáxi');
select is((select flat_enabled from ride_settings where city_id = :orizona and kind = 'moto'), false, 'preço único começa desligado');
select ride_settings_save(:orizona, 'moto', '{"flat_enabled": true, "flat_cents": 500, "flat_km": 3}');
select pg_temp.login(:cli);
select is((ride_quote('moto', 'ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2') ->> 'price_cents')::int, 500, 'corrida curta sai pelo preço único');
select pg_temp.login(:franq);
select ride_settings_save(:orizona, 'moto', '{"flat_km": 0.5}');
select pg_temp.login(:cli);
select is((ride_quote('moto', 'ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2') ->> 'price_cents')::int, :normal, 'acima da distância volta à tabela');
select pg_temp.login(:franq);
select ride_settings_save(:orizona, 'moto', '{"flat_enabled": false}');

-- D4: taxa de cancelamento
select pg_temp.login(:gabriel);
select partner_set_mode('moto');
select partner_set_online(true, -17.0335, -48.2962);
select pg_temp.login(:cli);
select moto_request('ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2', 'dinheiro', :normal) as r1 \gset
select pg_temp.login(:gabriel);
select partner_accept_ride((pg_temp.offer(:'r1')).id);
select pg_temp.login(:cli);
select is((ride_detail(:'r1') ->> 'cancel_fee_cents')::int, 0, 'nos 2 primeiros minutos cancelar é grátis');
select ride_cancel(:'r1');
select pg_temp.logout();
select is((select count(*)::int from ride_fees), 0, 'cancelou cedo: sem taxa');

select pg_temp.login(:cli);
select moto_request('ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2', 'dinheiro', :normal) as r2 \gset
select pg_temp.login(:gabriel);
select partner_accept_ride((pg_temp.offer(:'r2')).id);
select pg_temp.logout();
update rides set accepted_at = now() - interval '3 minutes' where id = :'r2';
select pg_temp.login(:cli);
select is((ride_detail(:'r2') ->> 'cancel_fee_cents')::int, 300, 'depois de 2 min a tela avisa a taxa de R$ 3,00');
select ride_cancel(:'r2');
select is((select status || '/' || amount_cents from ride_fees where ride_id = :'r2'), 'pendente/300', 'taxa fica pendente');
select is((ride_quote('moto', 'ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2') ->> 'prior_fee_cents')::int, 300, 'cotação mostra a taxa que vem junto');

select moto_request('ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2', 'dinheiro', :normal) as r3 \gset
select is((ride_detail(:'r3') ->> 'total_cents')::int, :normal + 300, 'próximo pedido leva a taxa no total');
select ride_cancel(:'r3');
select is((select status from ride_fees where ride_id = :'r2'), 'pendente', 'pedido com a taxa cancelado: ela volta a ficar pendente');

select moto_request('ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2', 'dinheiro', :normal) as r4 \gset
select pg_temp.logout();
select is(((pg_temp.offer(:'r4')).details ->> 'collect_cents')::int, :normal + 300, 'oferta mostra quanto receber com a taxa');
select pg_temp.login(:gabriel);
select partner_accept_ride((pg_temp.offer(:'r4')).id);
select partner_ride_step(:'r4', 'cheguei_coleta');
select partner_ride_step(:'r4', 'embarcou', pg_temp.pin(:'r4'));
select partner_ride_step(:'r4', 'finalizei');
select pg_temp.logout();
select is((select amount_cents from wallet_entries where ride_id = :'r4' and kind = 'dinheiro_recebido'), -(:normal + 300), 'quem recebeu o dinheiro deve a taxa também');
select is((select amount_cents from wallet_entries where kind = 'taxa_cancelamento' and owner_id = :gabriel), 300, 'quem estava indo recebe a taxa inteira');
select is((select status from ride_fees where ride_id = :'r2'), 'paga', 'taxa paga');

-- Piloto sem capacete para o passageiro: cancela sem taxa mesmo depois de 2 min
select pg_temp.login(:cli);
select moto_request('ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2', 'dinheiro', :normal) as r5 \gset
select pg_temp.login(:gabriel);
select partner_accept_ride((pg_temp.offer(:'r5')).id);
select pg_temp.logout();
update rides set accepted_at = now() - interval '5 minutes' where id = :'r5';
select pg_temp.login(:cli);
select ride_cancel(:'r5', 'sem_capacete');
select pg_temp.logout();
select is((select count(*)::int from ride_fees where ride_id = :'r5'), 0, 'sem capacete: sem taxa');
select is((select cancel_reason from rides where id = :'r5'), 'Piloto sem capacete para o passageiro', 'motivo fica registrado para a central');

-- D5: gorjeta no mototáxi
select pg_temp.login(:cli);
select is((ride_tip_info(:'r4') ->> 'pix_key'), '+5562900000008', 'passageiro vê a chave Pix da gorjeta');
select throws_ok(format($$select ride_tip_declare(%L, 50)$$, :'r4'), 'A gorjeta vai de R$ 1,00 a R$ 200,00', 'valor mínimo');
select ride_tip_declare(:'r4', 500);
select is((ride_tip_info(:'r4') ->> 'tipped_cents')::int, 500, 'gorjeta avisada');
select pg_temp.login(:gabriel);
select is((select amount_cents from ride_tips where ride_id = :'r4'), 500, 'piloto vê a gorjeta avisada');

select * from finish();
rollback;
