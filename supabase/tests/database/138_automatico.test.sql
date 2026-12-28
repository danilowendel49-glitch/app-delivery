-- Automático do pico (28/12): quem liga e muda os limites, quando o sistema age (e quando não), o teto das
-- entregas por entregador, a espera entre uma subida e outra, o registro com a marca "automático", o Desfazer
-- pela central e uma cidade não mexer na outra.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(74);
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
create or replace function pg_temp.plan_step(city uuid, k text) returns jsonb language sql as $$
  select x from jsonb_array_elements(public.city_peak_tools(city) #> '{autopilot,plan,steps}') x where x ->> 'key' = k limit 1;
$$;

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set dono '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set leo '''a0000000-0000-0000-0000-000000000009'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set bulhoes '''c0000000-0000-0000-0000-00000000000b'''
\set burger '''5a000000-0000-0000-0000-000000000001'''

-- Lança um pedido de entrega pela loja e devolve o id. `ready_min`: pronto há tantos minutos, esperando entregador.
-- `courier`: já com esse entregador (ocupa uma vaga dele).
create or replace function pg_temp.new_order(ready_min int default null, courier uuid default null) returns uuid language plpgsql as $$
declare
  o uuid;
begin
  perform pg_temp.login('a0000000-0000-0000-0000-000000000002');
  o := (public.launch_order('5a000000-0000-0000-0000-000000000001', '62 99999-1111', 'Ana Teste', 'entrega',
    neighborhood => (select id from public.neighborhoods where city_id = 'c0000000-0000-0000-0000-00000000000a' order by name limit 1),
    street => 'Rua 5', number => '30', subtotal_cents => 5000, confirmed => true) ->> 'order_id')::uuid;
  perform pg_temp.logout();
  perform app.as_server();
  delete from public.dispatch_offers where order_id = o;
  if courier is not null then
    update public.orders set partner_id = courier where id = o;
  end if;
  if ready_min is not null then
    update public.orders set status = 'pronto' where id = o;
    update public.order_events set at = now() - make_interval(mins => ready_min) where order_id = o and status = 'pronto';
  end if;
  return o;
end $$;

-- Cidade no normal: 2 entregas por entregador, sem horário de pico, encomendas ligadas, nada pausado
delete from peak_windows where city_id = :orizona;
update cities set rules = (coalesce(rules, '{}') - 'partner_max_orders' - 'partner_max_orders_peak' - 'partner_max_orders_now'
  - 'partner_max_orders_now_until' - 'peak_boost_until' - 'rain_until') || '{"auto_dispatch": 0}' where id = :orizona;
delete from city_busy where city_id = :orizona;
delete from monitor_actions;
delete from partner_calls;
delete from city_autopilot;
select app.as_server();
update orders set status = 'cancelado_sistema' where city_id = :orizona and status in ('criado', 'enviado_loja', 'aceito', 'em_preparo', 'pronto', 'coletado');
update ride_settings set enabled = true, paused = false, pause_note = null, paused_until = null where city_id = :orizona and kind = 'encomenda';
update ride_settings set enabled = false, paused = false, pause_note = null, paused_until = null where city_id = :orizona and kind = 'moto';
update rides set status = 'cancelada', cancelled_at = now(), cancelled_by = 'sistema' where status = 'procurando';
update partners set online = false;
update partners set status = 'aprovado', work_mode = 'entregas', moto_only = false, city_id = :orizona where id in (:gabriel, :leo);
select count(*) as audit0 from audit_log where table_name = 'city_autopilot' and action = 'automatico_do_pico' and city_id = :orizona \gset
select count(*) as off_couriers from partners where city_id = :orizona and status = 'aprovado' and not online and not moto_only and id not in (:gabriel, :leo) \gset

-- ------------------------------------------------------------------------------------------------ quem pode
select pg_temp.login(:cli);
select throws_ok(format('select city_autopilot_save(%L, %L)', :orizona, '{"enabled": true}'), null, 'Só o franqueado muda o que o sistema faz sozinho', 'cliente não liga o automático');
select pg_temp.login(:dono);
select throws_ok(format('select city_autopilot_save(%L, %L)', :orizona, '{"enabled": true}'), null, 'Só o franqueado muda o que o sistema faz sozinho', 'dono de loja não liga o automático');
select pg_temp.login(:gabriel);
select throws_ok(format('select city_autopilot_save(%L, %L)', :orizona, '{"enabled": true}'), null, 'Só o franqueado muda o que o sistema faz sozinho', 'entregador não liga o automático');
select pg_temp.login(:franq_leo);
select throws_ok(format('select city_autopilot_save(%L, %L)', :orizona, '{"enabled": true}'), null, 'Só o franqueado muda o que o sistema faz sozinho', 'franqueado de outra cidade não liga o daqui');
select pg_temp.login(:operador);
select throws_ok(format('select city_autopilot_save(%L, %L)', :orizona, '{"enabled": true}'), null, 'Só o franqueado muda o que o sistema faz sozinho', 'operador da central vê, mas não muda o automático');
select throws_ok(format('select app.autopilot_plan(%L)', :orizona), '42501', null, 'a conta do automático é interna');
select throws_ok(format('select app.autopilot_run(%L)', :orizona), '42501', null, 'o operador não roda o automático na mão');
select throws_ok('select app.autopilot_tick()', '42501', null, 'nem o relógio');
select throws_ok(format('select app.set_partner_limit(%L, 5, 60, null)', :orizona), '42501', null, 'núcleo do limite fechado para o app');
select throws_ok(format('select app.pause_service(%L, %L, 30, null, true)', :orizona, 'encomenda'), '42501', null, 'núcleo da pausa fechado para o app');
select throws_ok(format('select app.call_partners(%L, null)', :orizona), '42501', null, 'núcleo do chamado fechado para o app');
select throws_ok(format('select app.call_pilots(%L, null)', :orizona), '42501', null, 'núcleo do chamado de pilotos fechado para o app');
select throws_ok(format('insert into city_autopilot (city_id, enabled) values (%L, true)', :orizona), '42501', null, 'ninguém escreve direto na tabela');

-- ------------------------------------------------------------------------------------------------ começa desligado
select is(city_peak_tools(:orizona) #> '{autopilot,enabled}', 'false'::jsonb, 'o automático começa desligado');
select is((city_peak_tools(:orizona) -> 'autopilot') - 'plan'::text - 'today'::text,
  '{"enabled": false, "tools": ["limite", "chamar"], "min_waiting": 5, "wait_minutes": 3, "max_limit": 4}'::jsonb,
  'sugestão de partida: 5 pedidos há 3 min, teto de 4, e o sistema só sobe o limite e chama quem está desligado');

-- ------------------------------------------------------------------------------------------------ o franqueado escolhe
select pg_temp.login(:franq);
select throws_ok(format('select city_autopilot_save(%L, %L)', :orizona, '{"min_waiting": 1}'), null, 'Escolha de 2 a 30 pedidos esperando', 'menos de 2 pedidos não vale');
select throws_ok(format('select city_autopilot_save(%L, %L)', :orizona, '{"wait_minutes": 21}'), null, 'Escolha de 1 a 20 minutos de espera', 'espera fora da faixa não vale');
select throws_ok(format('select city_autopilot_save(%L, %L)', :orizona, '{"max_limit": 6}'), null, 'O teto de entregas por entregador vai de 2 a 5', 'o teto nunca passa de 5');
select throws_ok(format('select city_autopilot_save(%L, %L)', :orizona, '{"tools": ["limite", "bonus"]}'), null, 'Ferramenta desconhecida', 'bônus não entra no automático (custa dinheiro)');
select is(city_autopilot_save(:orizona, '{"min_waiting": 2}'), '{"enabled": false, "tools": ["limite", "chamar"], "min_waiting": 2, "wait_minutes": 3, "max_limit": 4}'::jsonb,
  'salvar só um número não liga o automático');
select is((select count(*)::int from audit_log where table_name = 'city_autopilot' and action = 'automatico_do_pico' and city_id = :orizona), :audit0 + 1, 'a mudança fica na auditoria');
select pg_temp.login(:operador);
select is((select min_waiting from city_autopilot where city_id = :orizona), 2, 'a equipe da cidade lê a escolha');
select pg_temp.login(:franq_leo);
select is((select count(*)::int from city_autopilot where city_id = :orizona), 0, 'franqueado de outra cidade não lê a escolha daqui');
select pg_temp.logout();

-- ------------------------------------------------------------------------------------------------ o aperto
-- Gabriel e Leonardo ligados, com sinal, cada um com 2 pedidos (cheios no limite 2) e 6 prontos esperando há 4 min ou mais
update partners set online = true, position = app.point(-17.0331, -48.2962), position_updated_at = now() where id in (:gabriel, :leo);
select pg_temp.new_order(null, :gabriel), pg_temp.new_order(null, :gabriel), pg_temp.new_order(null, :leo);
select pg_temp.new_order(9) as w1 \gset
select pg_temp.new_order(8) as w2 \gset
select pg_temp.new_order(7) as w3 \gset
select pg_temp.new_order(6) as w4 \gset
select pg_temp.new_order(5) as w5 \gset
select pg_temp.new_order(4) as w6 \gset
select pg_temp.new_order(1) as fresh \gset

-- Leonardo ainda tem 1 vaga, mas são 6 esperando: quem tem vaga não dá conta, e isso também é aperto
select pg_temp.login(:operador);
select is(pg_temp.plan_step(:orizona, 'limite') - 'subject'::text, '{"key": "limite", "due": true, "reason": "6 prontos esperando entregador há 9 min e só 1 com vaga"}'::jsonb,
  'entregador com vaga que não dá conta dos que esperam também conta');
select pg_temp.logout();
select pg_temp.new_order(null, :leo);

-- desligado: o relógio não mexe em nada, mas a página já mostra o que o sistema faria
select is(app.autopilot_tick(), 0, 'com o automático desligado o relógio não faz nada');
select is(app.city_partner_limit(:orizona), 2, 'e o limite continua 2');
select pg_temp.login(:operador);
select is((city_peak_tools(:orizona) #> '{autopilot,plan}') - 'steps'::text, '{"tight": true, "late": 6, "free": 0, "online": 2}'::jsonb,
  'a conta do aperto: só os prontos há 3 min ou mais entram (o de 1 min não)');
select is(pg_temp.plan_step(:orizona, 'limite') - 'subject'::text, '{"key": "limite", "due": true, "reason": "6 prontos esperando entregador há 9 min e nenhum com vaga"}'::jsonb,
  'subir o limite está na hora, com o motivo');
select is(pg_temp.plan_step(:orizona, 'limite') -> 'subject', '{"limit": 3, "limit_minutes": 60}'::jsonb, 'sobe 1 por vez, por 1 hora');
select is(pg_temp.plan_step(:orizona, 'encomendas') ->> 'reason', 'antes o sistema sobe as entregas por entregador', 'pausar encomendas é o último degrau');
select is((pg_temp.plan_step(:orizona, 'pilotos') ->> 'due')::boolean, false, 'sem corrida esperando, não chama piloto');

-- ligado: sobe 1 e chama quem está desligado
select pg_temp.login(:franq);
select city_autopilot_save(:orizona, '{"enabled": true}');
select pg_temp.logout();
select is(app.autopilot_tick(), case when :off_couriers > 0 then 2 else 1 end, 'ligado e com aperto, o relógio age');
select is(app.city_partner_limit(:orizona), 3, 'entregas por entregador: de 2 para 3');
select ok((select (rules->>'partner_max_orders_now_until')::timestamptz from cities where id = :orizona) between now() + interval '59 minutes' and now() + interval '61 minutes',
  'por 1 hora (volta sozinho)');
select is((select jsonb_build_object('source', source, 'cause', cause, 'by', created_by, 'step', steps #>> '{0,key}', 'ok', steps #> '{0,ok}', 'detail', left(steps #>> '{0,detail}', 38),
                                     'title', title, 'before', subject -> 'limit_before')
           from monitor_actions where city_id = :orizona and cause_key = 'ajuste:limite'),
  jsonb_build_object('source', 'automatico', 'cause', 'ajuste', 'by', null, 'step', 'limite', 'ok', true, 'detail', 'Entregas por entregador: 2 para 3, até',
                     'title', 'Porque havia 6 prontos esperando entregador há 9 min e nenhum com vaga', 'before', 2),
  'fica no registro com a marca de automático, o motivo e o que precisa para desfazer');
select is((select count(*)::int from partner_calls where city_id = :orizona and created_by is null and kind = 'entregas'),
  case when :off_couriers > 0 then 1 else 0 end, 'quem está desligado é chamado uma vez, sem nome de pessoa');
select is(app.autopilot_tick(), 0, 'logo em seguida não faz nada: espera 5 min para ver o efeito, e o chamado tem intervalo de 30 min');

-- os dois enchem de novo (3 cada). Antes de 5 min da última subida o sistema espera o efeito
select app.as_server();
update orders set partner_id = :gabriel where id = :'w1';
update orders set partner_id = :leo where id = :'w2';
select is(app.autopilot_tick(), 0, 'cheios de novo, mas subiu há menos de 5 min: espera o efeito');
select pg_temp.login(:operador);
select is(pg_temp.plan_step(:orizona, 'limite') ->> 'reason', 'subiu há pouco, esperando o efeito', 'e a página diz por quê');
select pg_temp.logout();
update monitor_actions set created_at = now() - interval '6 minutes' where city_id = :orizona and cause_key = 'ajuste:limite';
select is(app.autopilot_tick(), 1, 'passados 5 min com o aperto de pé, sobe mais 1');
select is(app.city_partner_limit(:orizona), 4, 'de 3 para 4');

-- teto: no 4 o sistema para de subir
select app.as_server();
update orders set partner_id = :gabriel where id = :'w3';
update orders set partner_id = :leo where id = :'w4';
update monitor_actions set created_at = created_at - interval '6 minutes' where city_id = :orizona and cause_key = 'ajuste:limite';
select is(app.autopilot_tick(), 0, 'no teto (4) o sistema não sobe mais, mesmo com 2 esperando e todos cheios');
select is(app.city_partner_limit(:orizona), 4, 'o limite fica em 4');
select pg_temp.login(:operador);
select is(pg_temp.plan_step(:orizona, 'limite') ->> 'reason', 'já está no teto de 4', 'a página mostra que bateu no teto');
select is((pg_temp.plan_step(:orizona, 'encomendas') ->> 'due')::boolean, true, 'e que pausar as encomendas seria o próximo passo');
select is((select paused from ride_settings where city_id = :orizona and kind = 'encomenda'), false, 'mas as encomendas ficaram com a pessoa: nada foi pausado');
select is((city_peak_tools(:orizona) #>> '{autopilot,today}')::int, case when :off_couriers > 0 then 3 else 2 end, 'a página conta o que o sistema fez hoje');

-- o franqueado deixa as encomendas com o sistema: último degrau
select pg_temp.login(:franq);
select city_autopilot_save(:orizona, '{"tools": ["limite", "chamar", "encomendas"]}');
select pg_temp.logout();
select is(app.autopilot_tick(), 1, 'com as encomendas no automático, o sistema pausa');
select ok((select paused and paused_until between now() + interval '29 minutes' and now() + interval '31 minutes' from ride_settings where city_id = :orizona and kind = 'encomenda'),
  'encomendas novas em pausa por 30 min (voltam sozinhas)');
select is((select source || '|' || (steps #>> '{0,key}') from monitor_actions where city_id = :orizona and cause_key = 'ajuste:encomenda'), 'automatico|pausar_encomendas', 'a pausa também fica no registro');
select is(app.autopilot_tick(), 0, 'e não repete enquanto a pausa vale');

-- a pausa do franqueado (sem hora) o sistema não toca
select pg_temp.login(:franq);
select ride_settings_save(:orizona, 'encomenda', '{"paused": false}');
select ride_settings_save(:orizona, 'encomenda', '{"paused": true}');
select pg_temp.logout();
select is((select paused_until from ride_settings where city_id = :orizona and kind = 'encomenda'), null, 'pausa do franqueado, sem hora');
select is(app.autopilot_tick(), 0, 'o sistema não mexe na pausa do franqueado');
select is((select paused::text || '|' || coalesce(paused_until::text, 'sem hora') from ride_settings where city_id = :orizona and kind = 'encomenda'), 'true|sem hora', 'que continua como ele deixou');
select pg_temp.login(:franq);
select ride_settings_save(:orizona, 'encomenda', '{"paused": false}');

-- ------------------------------------------------------------------------------------------------ desfazer
select pg_temp.login(:operador);
select id as last_raise from monitor_actions where city_id = :orizona and cause_key = 'ajuste:limite' order by created_at desc limit 1 \gset
select lives_ok(format('select city_monitor_undo(%L)', :'last_raise'), 'quem está na central desfaz o que o sistema fez');
select is(city_monitor(:orizona) #>> '{limit,now}', '3', 'o limite volta para o que era antes daquela subida');
select is((select x ->> 'source' from jsonb_array_elements(city_monitor(:orizona) -> 'actions') x where x ->> 'id' = :'last_raise'), 'automatico', 'o Monitoramento mostra a marca de automático');
select is((select x -> 'by' from jsonb_array_elements(city_monitor(:orizona) -> 'actions') x where x ->> 'id' = :'last_raise'), 'null'::jsonb, 'sem nome de pessoa');

-- a pessoa manda: desfez, o sistema não refaz no minuto seguinte (espera 30 min)
select pg_temp.logout();
select is(app.autopilot_tick(), 0, 'depois de alguém desfazer, o sistema não sobe de novo logo em seguida');
select pg_temp.login(:operador);
select is(pg_temp.plan_step(:orizona, 'limite') ->> 'reason', 'alguém da central mexeu há pouco, o sistema espera 30 min', 'e a página diz por quê');
select pg_temp.logout();
update monitor_actions set undone_at = now() - interval '31 minutes' where id = :'last_raise';
select is(app.autopilot_tick(), 1, 'passados 30 min, com o aperto de pé, volta a agir');
select pg_temp.login(:operador);
select throws_ok(format('select app.autopilot_held(%L, %L)', :orizona, 'ajuste:limite'), '42501', null, 'a conta da espera é interna');

-- as ferramentas à mão continuam iguais depois de virarem "confere e repassa"
select is(city_set_partner_limit(:orizona, 5, 30) ->> 'now', '5', 'o operador ainda sobe o limite à mão');
select throws_ok(format('select city_set_partner_limit(%L, 6, 30)', :orizona), null, 'O limite de entregas ao mesmo tempo vai de 1 a 5', 'com a mesma faixa');
select is((city_pause_service(:orizona, 'encomenda', 15) ->> 'paused')::boolean, true, 'e pausa as encomendas à mão');
select is((select updated_by from ride_settings where city_id = :orizona and kind = 'encomenda'), :operador::uuid, 'com o nome de quem pausou');
select city_pause_service(:orizona, 'encomenda', 0);
select city_set_partner_limit(:orizona, null);

-- ------------------------------------------------------------------------------------------------ outra cidade e desligar
select pg_temp.logout();
select is((select count(*)::int from monitor_actions where city_id = :bulhoes), 0, 'nada foi feito na outra cidade');
select is(app.city_partner_limit(:bulhoes), (select coalesce((rules->>'partner_max_orders')::int, 2) from cities where id = :bulhoes), 'o limite da outra cidade não mudou');
select pg_temp.login(:franq);
select city_autopilot_save(:orizona, '{"enabled": false}');
select pg_temp.logout();
update monitor_actions set created_at = created_at - interval '10 minutes' where city_id = :orizona;
-- sobram 2 esperando e os dois entregadores têm vaga (limite 4, cada um com 4... e depois 2 de volta): com o automático desligado nada acontece
select is(app.autopilot_tick(), 0, 'desligado de novo, o relógio para de agir mesmo com pedido esperando');
select is(app.city_partner_limit(:orizona), 2, 'e o limite fica como a pessoa deixou');

-- ------------------------------------------------------------------------------------------------ mototáxi
insert into city_insurance (city_id, kind, policy_number, valid_until) select id, 'acidentes_pessoais', 'AP-TESTE', '2030-12-31' from cities
on conflict do nothing;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location, label)
select 'ad000000-0000-0000-0000-0000000008e1', :cli, :orizona, n.id, 'Rua 1', '10', app.point(-17.0331, -48.2962), 'Casa'
from neighborhoods n where n.city_id = :orizona and n.name = 'Centro';
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location, label)
select 'ad000000-0000-0000-0000-0000000008e2', :cli, :orizona, n.id, 'Rua 8', '200', app.point(-17.0270, -48.2890), 'Trabalho'
from neighborhoods n where n.city_id = :orizona and n.name = 'Vila Nova';
insert into moto_pilots (partner_id, city_id, status, birth_date, cnh_category, cnh_first_date, cnh_ear, course_done, plate, extra_helmet, is_woman)
select :leo, :orizona, 'aprovado', '1990-01-01', 'A', '2012-01-01', true, true, 'MOT1A23', true, false
on conflict (partner_id) do update set status = 'aprovado';
update partners set online = false where id = :leo;
select pg_temp.login(:rede);
select ride_settings_save(:orizona, 'moto', '{"enabled": true, "base_cents": 1500, "per_km_cents": 300, "min_cents": 2000}');
select pg_temp.login(:cli);
select ride_quote('moto', 'ad000000-0000-0000-0000-0000000008e1', 'ad000000-0000-0000-0000-0000000008e2') ->> 'price_cents' as price \gset
select moto_request('ad000000-0000-0000-0000-0000000008e1', 'ad000000-0000-0000-0000-0000000008e2', 'dinheiro', :price) as r1 \gset
select pg_temp.login(:franq);
select city_autopilot_save(:orizona, '{"enabled": true, "tools": ["pilotos"]}');
select pg_temp.logout();
delete from dispatch_offers where ride_id is not null;
select is(app.autopilot_tick(), 0, 'corrida pedida agora: ainda não chama piloto');
update rides set created_at = now() - interval '3 minutes' where status = 'procurando' and kind = 'moto' and city_id = :orizona;
select is(app.autopilot_tick(), 1, 'corrida esperando piloto há 2 min ou mais: chama os pilotos desligados');
select is((select source || '|' || (steps #>> '{0,key}') || '|' || title from monitor_actions where city_id = :orizona and cause_key = 'ajuste:pilotos'),
  'automatico|chamar_pilotos|Porque havia 1 corrida esperando piloto há 2 min ou mais', 'com o motivo no registro');
select is(app.autopilot_tick(), 0, 'e só uma vez a cada 30 min');

select * from finish();
rollback;
