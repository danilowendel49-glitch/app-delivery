-- Encomendas por moto (etapa 1): preço da cidade, parte do app, despacho pelo mais perto da coleta,
-- código de entrega, carteira do entregador, permissões e cidades separadas.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(72);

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
create or replace function pg_temp.offer(r uuid) returns public.dispatch_offers language sql as $$
  select * from public.dispatch_offers where ride_id = r and responded_at is null limit 1;
$$;
create or replace function pg_temp.code(r uuid) returns text language sql security definer as $$
  select delivery_code::text from public.rides where id = r;
$$;
-- Preço numa terça às 15h (sem noite, feriado nem chuva)
create or replace function pg_temp.price(c uuid, km numeric, size text default 'P', at_time timestamptz default '2026-12-22 15:00-03')
returns jsonb language sql security definer as $$
  select app.ride_price(s, km, size, at_time) from public.ride_settings s where s.city_id = c and s.kind = 'encomenda';
$$;

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set cli_leo '''a0000000-0000-0000-0000-000000000007'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set leo '''a0000000-0000-0000-0000-000000000009'''
\set reuber '''a0000000-0000-0000-0000-000000000011'''
\set carlos '''a0000000-0000-0000-0000-000000000012'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''

-- Endereços do cliente: casa no Centro e a casa da Maria na Vila Nova (com ponto no mapa); um no Campo Formoso sem ponto
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location, label)
select 'ad000000-0000-0000-0000-0000000000e1', :cli, :orizona, n.id, 'Rua 1', '10', app.point(-17.0331, -48.2962), 'Casa'
from neighborhoods n where n.city_id = :orizona and n.name = 'Centro';
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location, label)
select 'ad000000-0000-0000-0000-0000000000e2', :cli, :orizona, n.id, 'Rua 8', '200', app.point(-17.0270, -48.2890), 'Casa da Maria'
from neighborhoods n where n.city_id = :orizona and n.name = 'Vila Nova';
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, label)
select 'ad000000-0000-0000-0000-0000000000e3', :cli, :orizona, n.id, 'Rua 5', '30', 'Trabalho'
from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
update profiles set full_name = 'Karoline Souza' where id = :cli;
update profiles set full_name = 'Gabriel Rocha' where id = :gabriel;
update profiles set full_name = 'Reuber Paiva' where id = :reuber;
update cities set rules = rules || '{"auto_dispatch": 1}' where id = :orizona;

-- ---------------------------------------------------------------------------
-- 1. Começa desligado em todas as cidades; só a rede liga o mototáxi
-- ---------------------------------------------------------------------------
select is((select count(*)::int from ride_settings), (select 2 * count(*)::int from cities), 'cada cidade tem ajuste de encomenda e de mototáxi');
select is((select count(*)::int from ride_settings where enabled), 0, 'tudo começa desligado');
select is((select commission_bp from ride_settings where city_id = :orizona and kind = 'encomenda'), 1500, 'parte do app padrão 15%');
select is(ride_services(:orizona), '{}'::jsonb, 'cliente não vê o serviço desligado');

select pg_temp.login(:cli);
select throws_ok($$select ride_quote('encomenda', 'ad000000-0000-0000-0000-0000000000e1', 'ad000000-0000-0000-0000-0000000000e2')$$,
  'Encomendas ainda não chegaram na sua cidade', 'sem encomenda na cidade, sem cotação');
select throws_ok($$select ride_settings_save('c0000000-0000-0000-0000-00000000000a', 'encomenda', '{"enabled": true}')$$,
  'Só o franqueado da cidade pode mudar isso', 'cliente não liga o serviço');
select throws_ok($$update ride_settings set enabled = true$$, '42501', null, 'ninguém muda o ajuste direto na tabela');

select pg_temp.login(:franq_leo);
select throws_ok($$select ride_settings_save('c0000000-0000-0000-0000-00000000000a', 'encomenda', '{"enabled": true}')$$,
  'Só o franqueado da cidade pode mudar isso', 'franqueado de Leopoldo não mexe em Orizona');
select throws_ok($$select ride_settings_get('c0000000-0000-0000-0000-00000000000a')$$, 'Sem acesso a esta cidade', 'nem vê os ajustes de Orizona');

select pg_temp.login(:franq);
select lives_ok($$select ride_settings_save('c0000000-0000-0000-0000-00000000000a', 'encomenda', '{"enabled": true}')$$, 'franqueado liga encomendas');
select throws_ok($$select ride_settings_save('c0000000-0000-0000-0000-00000000000a', 'moto', '{"enabled": true}')$$,
  'Só a rede liga o mototáxi numa cidade (precisa da prefeitura, do advogado e do seguro)', 'franqueado não liga o mototáxi');
select throws_ok($$select ride_settings_save('c0000000-0000-0000-0000-00000000000a', 'encomenda', '{"city_id": "c0000000-0000-0000-0000-00000000000b"}')$$,
  'Campo desconhecido: city_id', 'não troca a cidade do ajuste');
select throws_ok($$select ride_settings_save('c0000000-0000-0000-0000-00000000000a', 'encomenda', '{"commission_bp": 9000}')$$,
  '23514', null, 'parte do app acima de 50% é recusada');
select is((ride_settings_get(:orizona) -> 'encomenda' ->> 'enabled')::boolean, true, 'franqueado vê o ajuste ligado');
select pg_temp.login(:rede);
select lives_ok($$select ride_settings_save('c0000000-0000-0000-0000-00000000000a', 'moto', '{"enabled": true}')$$, 'a rede liga o mototáxi');
select pg_temp.login(:franq);
select lives_ok($$select ride_settings_save('c0000000-0000-0000-0000-00000000000a', 'moto', '{"enabled": false}')$$, 'o franqueado desliga o mototáxi sozinho');
select is((ride_settings_get(:orizona) -> 'moto' ->> 'enabled')::boolean, false, 'e o mototáxi fica desligado');
select throws_ok($$select ride_settings_save('c0000000-0000-0000-0000-00000000000a', 'moto', '{"enabled": true}')$$,
  'Só a rede liga o mototáxi numa cidade (precisa da prefeitura, do advogado e do seguro)', 'mas não liga de novo: só a rede');
select pg_temp.logout();
select is((select count(*)::int from audit_log where table_name = 'ride_settings' and action = 'update'), 3, 'cada mudança fica registrada');
select is(ride_services(:orizona) -> 'encomenda' ->> 'enabled', 'true', 'cliente vê encomendas ligadas em Orizona');
select is(ride_services(:leopoldo), '{}'::jsonb, 'e nada em Leopoldo');

-- ---------------------------------------------------------------------------
-- 2. Preço (centavos): R$ 4,00 + R$ 1,50/km, mínimo R$ 7,00, + R$ 2,00 de encomenda, 15% do app
-- ---------------------------------------------------------------------------
select is((pg_temp.price(:orizona, 3) ->> 'price_cents')::int, 1050, '3 km: R$ 10,50');
select is((pg_temp.price(:orizona, 3) ->> 'commission_cents')::int, 158, 'parte do app: R$ 1,58 (15%)');
select is((pg_temp.price(:orizona, 3) ->> 'partner_cents')::int, 892, 'entregador: R$ 8,92');
select is((pg_temp.price(:orizona, 0.5) ->> 'price_cents')::int, 900, 'perto: mínimo R$ 7,00 + R$ 2,00');
select is((pg_temp.price(:orizona, 3, 'G') ->> 'price_cents')::int, 1550, 'tamanho G: + R$ 5,00');
select is((pg_temp.price(:orizona, 3, 'P', '2026-12-22 23:00-03') ->> 'price_cents')::int, 1210, 'noite +15%, arredondado de 10 em 10 centavos');
update cities set rules = rules || '{"rain_until": "2030-01-01T00:00:00Z"}' where id = :orizona;
update ride_settings set max_surcharge_bp = 3000 where city_id = :orizona and kind = 'encomenda';
select is((pg_temp.price(:orizona, 3, 'P', '2026-12-22 23:00-03') ->> 'surcharge_bp')::int, 3000,
  'noite + chuva para no teto da cidade');
update cities set rules = rules - 'rain_until' where id = :orizona;
update ride_settings set max_surcharge_bp = 4000, commission_mode = 'fixo', commission_fixed_cents = 150 where city_id = :orizona and kind = 'encomenda';
select is((pg_temp.price(:orizona, 3) ->> 'partner_cents')::int, 900, 'parte fixa do app: R$ 1,50, entregador fica com R$ 9,00');
update ride_settings set commission_mode = 'pct' where city_id = :orizona and kind = 'encomenda';

-- ---------------------------------------------------------------------------
-- 3. Cotar e pedir
-- ---------------------------------------------------------------------------
select pg_temp.login(:cli);
select ride_quote('encomenda', 'ad000000-0000-0000-0000-0000000000e1', 'ad000000-0000-0000-0000-0000000000e2') as q \gset
select is((:'q'::jsonb ->> 'price_cents')::int, (pg_temp.price(:orizona, (:'q'::jsonb ->> 'km')::numeric, 'P', now()) ->> 'price_cents')::int,
  'cotação usa a tabela da cidade');
select throws_ok($$select ride_quote('encomenda', 'ad000000-0000-0000-0000-0000000000e1', 'ad000000-0000-0000-0000-0000000000e1')$$,
  'A coleta e a entrega precisam ser em endereços diferentes', 'mesmo endereço nos dois lados é recusado');
select ok((ride_quote('encomenda', 'ad000000-0000-0000-0000-0000000000e1', 'ad000000-0000-0000-0000-0000000000e3') ->> 'km')::numeric > 0,
  'endereço sem ponto usa o centro do bairro');
select pg_temp.login(:cli_leo);
select throws_ok($$select ride_quote('encomenda', 'ad000000-0000-0000-0000-0000000000e1', 'ad000000-0000-0000-0000-0000000000e2')$$,
  'Escolha os dois endereços', 'ninguém usa o endereço de outra pessoa');

select pg_temp.login(:gabriel);
select partner_set_online(true, -17.0335, -48.2962);   -- em cima da coleta
select pg_temp.login(:reuber);
select partner_set_online(true, -17.0439, -48.2962);   -- 1,2 km
select pg_temp.login(:leo);
select partner_set_online(true, -17.0331, -48.2962);   -- perto, mas é de Leopoldo

select pg_temp.login(:cli);
select throws_ok(format($$select ride_request('encomenda', 'enviar', 'ad000000-0000-0000-0000-0000000000e1', 'ad000000-0000-0000-0000-0000000000e2',
  '{"description": "Bolo de aniversário", "size": "M", "declared_cents": 8000, "rules_ok": true}', 'Maria', '62999990000', 'dinheiro', %s)$$,
  (:'q'::jsonb ->> 'price_cents')::int), 'P0001', null, 'preço de P com tamanho M: pede para conferir');
select ride_quote('encomenda', 'ad000000-0000-0000-0000-0000000000e1', 'ad000000-0000-0000-0000-0000000000e2', 'M') as qm \gset
select throws_ok(format($$select ride_request('encomenda', 'enviar', 'ad000000-0000-0000-0000-0000000000e1', 'ad000000-0000-0000-0000-0000000000e2',
  '{"description": "Bolo de aniversário", "size": "M", "declared_cents": 8000}', 'Maria', '62999990000', 'dinheiro', %s)$$,
  (:'qm'::jsonb ->> 'price_cents')::int), 'Confirme que o item não é proibido e cabe na bag (até 10 kg)', 'precisa confirmar as regras');
select throws_ok(format($$select ride_request('encomenda', 'enviar', 'ad000000-0000-0000-0000-0000000000e1', 'ad000000-0000-0000-0000-0000000000e2',
  '{"description": "Celular", "size": "P", "declared_cents": 90000, "rules_ok": true}', 'Maria', '62999990000', 'dinheiro', %s)$$,
  (:'q'::jsonb ->> 'price_cents')::int), 'O valor declarado passa do limite da cidade (R$ 500,00)', 'valor declarado acima do limite da cidade');
select throws_ok(format($$select ride_request('moto', 'corrida', 'ad000000-0000-0000-0000-0000000000e1', 'ad000000-0000-0000-0000-0000000000e2',
  '{}', 'Eu', null, 'dinheiro', %s)$$, 900), 'Por enquanto só encomendas', 'mototáxi não é pedido por aqui');

select ride_request('encomenda', 'enviar', 'ad000000-0000-0000-0000-0000000000e1', 'ad000000-0000-0000-0000-0000000000e2',
  '{"description": "Bolo de aniversário", "size": "M", "declared_cents": 8000, "rules_ok": true}', 'Maria Souza', '(62) 99999-0000',
  'dinheiro', (:'qm'::jsonb ->> 'price_cents')::int, 5000) as r1 \gset
select pg_temp.logout();
select is((select status from rides where id = :'r1'), 'procurando', 'encomenda criada procurando entregador');
select is((select price_cents from rides where id = :'r1'), (:'qm'::jsonb ->> 'price_cents')::int, 'preço guardado no pedido (cópia)');
select is((select (pg_temp.offer(:'r1')).partner_id), :gabriel::uuid, 'oferta vai para o mais perto da coleta');
select is((select (pg_temp.offer(:'r1')).amount_cents), (select partner_cents from rides where id = :'r1'), 'oferta mostra a parte do entregador');

-- Privacidade e cidades
select pg_temp.login(:cli);
select throws_ok($$select delivery_code from rides$$, '42501', null, 'código de entrega não sai direto da tabela');
select throws_ok($$insert into rides (city_id) values ('c0000000-0000-0000-0000-00000000000a')$$, '42501', null, 'cliente não grava encomenda direto');
select is((ride_detail(:'r1') ->> 'delivery_code'), pg_temp.code(:'r1'), 'quem pediu vê o código para passar a quem recebe');
select pg_temp.login(:leo);
select is((select count(*)::int from rides), 0, 'entregador de Leopoldo não vê encomenda de Orizona');
select throws_ok(format($$select ride_detail(%L)$$, :'r1'), 'Encomenda não encontrada', 'nem pelo detalhe');

-- ---------------------------------------------------------------------------
-- 4. Entregador: recusa, aceita, coleta e entrega com código
-- ---------------------------------------------------------------------------
select pg_temp.login(:gabriel);
select partner_decline_offer((pg_temp.offer(:'r1')).id);
select pg_temp.logout();
select is((select (pg_temp.offer(:'r1')).partner_id), :reuber::uuid, 'recusou: vai para o próximo mais perto');
-- Quem recusou fica 5 minutos sem receber a mesma encomenda (regra decline_cooldown_min da cidade)
update cities set rules = rules || '{"dispatch_start_radius_km": 5}' where id = :orizona;
select app.as_server();
update dispatch_offers set responded_at = now(), response = 'expirou' where ride_id = :'r1' and responded_at is null;
select app.dispatch_ride(:'r1');
select is((select (pg_temp.offer(:'r1')).partner_id), :reuber::uuid, 'rodada nova: não volta na hora para o Gabriel, que recusou');
update dispatch_offers set responded_at = responded_at - interval '6 minutes' where ride_id = :'r1' and response = 'recusou';
update dispatch_offers set responded_at = now(), response = 'expirou' where ride_id = :'r1' and responded_at is null;
select app.dispatch_ride(:'r1');
select is((select (pg_temp.offer(:'r1')).partner_id), :gabriel::uuid, 'passados os 5 minutos, a encomenda volta a ser oferecida a ele');
select pg_temp.login(:gabriel);
select partner_decline_offer((pg_temp.offer(:'r1')).id);
select pg_temp.logout();
update cities set rules = rules - 'dispatch_start_radius_km' where id = :orizona;
select pg_temp.offer(:'r1') as off \gset
select pg_temp.login(:reuber);
select throws_ok(format($$select partner_accept_offer(%L)$$, (:'off'::dispatch_offers).id), 'Esta oferta é de encomenda. Atualize o app.',
  'oferta de encomenda não vira pedido de loja');
select is(partner_accept_ride((:'off'::dispatch_offers).id), :'r1'::uuid, 'Reuber aceita a encomenda');
select pg_temp.logout();
select is(app.partner_active_orders(:reuber), 1, 'encomenda conta como entrega em andamento');
select pg_temp.login(:reuber);
select is(ride_detail(:'r1') ->> 'delivery_code', null, 'entregador não vê o código');
select is(ride_detail(:'r1') ->> 'contact_phone', '(62) 9••••-0000', 'telefone de quem recebe vai mascarado');
select is(ride_detail(:'r1') -> 'customer' ->> 'name', 'Karoline S.', 'entregador vê só o primeiro nome do cliente');
select throws_ok(format($$select partner_ride_step(%L, 'entreguei', '0000')$$, :'r1'), 'Colete a encomenda primeiro', 'não entrega antes de coletar');
select lives_ok(format($$select partner_ride_step(%L, 'coletei')$$, :'r1'), 'coletou');
select pg_temp.login(:cli);
select throws_ok(format($$select ride_cancel(%L)$$, :'r1'), 'Depois que o entregador coletou, só a central cancela. Fale com ela pela ajuda.',
  'cliente não cancela depois da coleta');
select pg_temp.login(:reuber);
select is(partner_ride_step(:'r1', 'entreguei', case when pg_temp.code(:'r1') = '0000' then '1111' else '0000' end) ->> 'ok', 'false', 'código errado não entrega');
select is(partner_ride_step(:'r1', 'entreguei', pg_temp.code(:'r1'), 'Maria') ->> 'ok', 'true', 'código certo entrega');
select pg_temp.logout();
select is((select status from rides where id = :'r1'), 'finalizada', 'encomenda finalizada');
select is((select sum(amount_cents)::int from wallet_entries where ride_id = :'r1'), -(select commission_cents from rides where id = :'r1'),
  'dinheiro ficou com o entregador: a parte do app sai do repasse dele');
select is((select array_agg(status order by status) from ride_events where ride_id = :'r1'),
  array['a_caminho', 'coletado', 'finalizada', 'procurando'], 'cada mudança de status grava um evento');
select pg_temp.login(:cli);
select lives_ok(format($$select ride_rate(%L, 5, 'Chegou inteiro')$$, :'r1'), 'cliente avalia');
select throws_ok(format($$select ride_rate(%L, 4)$$, :'r1'), 'Você já avaliou', 'só uma avaliação');

-- ---------------------------------------------------------------------------
-- 5. Cancelar, tempo esgotado e central
-- ---------------------------------------------------------------------------
select ride_request('encomenda', 'buscar', 'ad000000-0000-0000-0000-0000000000e2', 'ad000000-0000-0000-0000-0000000000e1',
  '{"description": "Chave de casa", "size": "P", "declared_cents": 0, "rules_ok": true}', 'Maria', null, 'pix_direto',
  (ride_quote('encomenda', 'ad000000-0000-0000-0000-0000000000e2', 'ad000000-0000-0000-0000-0000000000e1') ->> 'price_cents')::int) as r2 \gset
select lives_ok(format($$select ride_cancel(%L, 'Achei a chave')$$, :'r2'), 'cliente cancela enquanto procura');
select pg_temp.logout();
select is((select count(*)::int from dispatch_offers where ride_id = :'r2' and responded_at is null), 0, 'oferta aberta é fechada');

select pg_temp.login(:cli);
select ride_request('encomenda', 'enviar', 'ad000000-0000-0000-0000-0000000000e1', 'ad000000-0000-0000-0000-0000000000e3',
  '{"description": "Documento", "size": "P", "declared_cents": 0, "rules_ok": true}', 'João', null, 'dinheiro',
  (ride_quote('encomenda', 'ad000000-0000-0000-0000-0000000000e1', 'ad000000-0000-0000-0000-0000000000e3') ->> 'price_cents')::int) as r3 \gset
select pg_temp.logout();
update rides set created_at = now() - interval '20 minutes' where id = :'r3';
select app.run_dispatch();
select is((select status || '/' || cancelled_by from rides where id = :'r3'), 'cancelada/sistema', 'sem entregador em 15 min: cancela sem custo');

-- Despacho automático desligado: a central passa na mão
update cities set rules = rules || '{"auto_dispatch": 0}' where id = :orizona;
select pg_temp.login(:cli);
select ride_request('encomenda', 'enviar', 'ad000000-0000-0000-0000-0000000000e1', 'ad000000-0000-0000-0000-0000000000e2',
  '{"description": "Marmita", "size": "P", "declared_cents": 2000, "rules_ok": true}', 'Maria', null, 'dinheiro',
  (ride_quote('encomenda', 'ad000000-0000-0000-0000-0000000000e1', 'ad000000-0000-0000-0000-0000000000e2') ->> 'price_cents')::int) as r4 \gset
select pg_temp.logout();
select is((select dispatch_alert from rides where id = :'r4'), true, 'sem despacho automático, alerta a central');
select pg_temp.login(:franq);
select is(jsonb_array_length(city_rides(:orizona)), 4, 'central vê as encomendas da cidade');
select lives_ok(format($$select city_assign_ride(%L, %L)$$, :'r4', :carlos), 'central passa para o Carlos');
select pg_temp.login(:franq_leo);
select throws_ok(format($$select city_cancel_ride(%L, 'teste')$$, :'r4'), 'Encomenda não encontrada', 'central de Leopoldo não mexe em Orizona');

select * from finish();
rollback;
