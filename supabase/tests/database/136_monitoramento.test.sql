-- Monitoramento da cidade (28/12): quem pode ler e agir, o limite de entregas e a pausa com hora para voltar,
-- a troca do entregador sem sinal (dinheiro igual ao do "Passar"), a solução de um clique e o Desfazer.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(106);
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
create or replace function pg_temp.step(res jsonb, k text) returns jsonb language sql as $$
  select x from jsonb_array_elements(res -> 'steps') x where x ->> 'key' = k limit 1;
$$;

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set dono '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set leo '''a0000000-0000-0000-0000-000000000009'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set bulhoes '''c0000000-0000-0000-0000-00000000000b'''
\set ad1 '''ad000000-0000-0000-0000-000000000001'''
\set e1 '''ad000000-0000-0000-0000-0000000009e1'''
\set e2 '''ad000000-0000-0000-0000-0000000009e2'''

-- Cidade sem horário de pico e sem ajuste de limite: 2 entregas por entregador
delete from peak_windows where city_id = :orizona;
delete from delivery_surcharges where city_id = :orizona;
update cities set rules = (coalesce(rules, '{}') - 'partner_max_orders' - 'partner_max_orders_peak' - 'partner_max_orders_now'
  - 'partner_max_orders_now_until' - 'peak_boost_until') || '{"auto_dispatch": 0}' where id = :orizona;
delete from partner_restrictions where partner_id in (:gabriel, :leo);
update ride_settings set enabled = true, paused = false, pause_note = null, pickup_code = false, photo_proof = false
  where city_id = :orizona and kind = 'encomenda';
update ride_settings set enabled = false, paused = false where city_id = :orizona and kind = 'moto';
delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0, free_delivery_above_cents = null,
  prep_minutes = greatest(1, prep_minutes - busy_extra_minutes), busy_extra_minutes = 0, busy_until = null where id = :burger;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select :ad1, :cli, :orizona, n.id, 'Rua 5', '30' from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
update partners set online = false;
update partners set status = 'aprovado', work_mode = 'entregas', moto_only = false, city_id = :orizona where id in (:gabriel, :leo);
update profiles set full_name = 'Gabriel Martins Rocha' where id = :gabriel;
update profiles set full_name = 'Leonardo Alves Pinto' where id = :leo;
select extensions.st_y(location::extensions.geometry) as slat, extensions.st_x(location::extensions.geometry) as slng
from stores where id = :burger \gset
select id as role_op from user_roles where profile_id = :operador and role = 'cidade_operador' \gset

-- ================================================================ 1. quem entra
select pg_temp.login(:cli);
select throws_ok(format('select city_monitor(%L)', :orizona), null, 'Sem acesso a esta cidade', 'cliente não abre o Monitoramento');
select throws_ok(format('select city_set_partner_limit(%L, 4)', :orizona), null, 'Sem acesso a esta cidade', 'cliente não muda o limite de entregas');
select throws_ok(format($$select city_pause_service(%L, 'encomenda', 30)$$, :orizona), null, 'Sem acesso a esta cidade', 'cliente não pausa serviço');
select throws_ok(format($$select city_monitor_apply(%L, 'ajuste', 'ajuste', 'Ajuste', array['limite'])$$, :orizona), null, 'Sem acesso a esta cidade', 'cliente não aplica solução');
select throws_ok(format($$select city_monitor_claim(%L, 'cozinha')$$, :orizona), null, 'Sem acesso a esta cidade', 'cliente não assume causa');
select pg_temp.login(:dono);
select throws_ok(format('select city_monitor(%L)', :orizona), null, 'Sem acesso a esta cidade', 'loja não abre o Monitoramento');
select throws_ok(format($$select city_pause_service(%L, 'encomenda', 30)$$, :orizona), null, 'Sem acesso a esta cidade', 'loja não pausa serviço');
select pg_temp.login(:gabriel);
select throws_ok(format('select city_set_partner_limit(%L, 5)', :orizona), null, 'Sem acesso a esta cidade', 'entregador não aumenta o próprio limite');
select pg_temp.login(:franq_leo);
select throws_ok(format('select city_monitor(%L)', :orizona), null, 'Sem acesso a esta cidade', 'franqueado de outra cidade não abre');
select throws_ok(format('select city_set_partner_limit(%L, 4)', :orizona), null, 'Sem acesso a esta cidade', 'nem muda o limite daqui');
select throws_ok(format($$select city_monitor_apply(%L, 'ajuste', 'ajuste', 'Ajuste', array['limite'])$$, :orizona), null, 'Sem acesso a esta cidade', 'nem aplica solução aqui');
select throws_ok($$select app.city_partner_limit('c0000000-0000-0000-0000-00000000000a')$$, '42501', null, 'as contas internas não ficam abertas para o app');

-- ================================================================ 2. entregas por entregador, por um tempo
select pg_temp.logout();
select is(app.partner_max_orders(:gabriel, :orizona), 2, 'sem ajuste, o limite é o da cidade (2)');
select pg_temp.login(:operador);
select throws_ok(format('select city_set_partner_limit(%L, 6)', :orizona), null, 'O limite de entregas ao mesmo tempo vai de 1 a 5', 'não passa de 5');
select throws_ok(format('select city_set_partner_limit(%L, 4, 5)', :orizona), null, 'Escolha de 15 minutos a 6 horas', 'tempo curto demais não vale');
select city_set_partner_limit(:orizona, 4, 60) as lim \gset
select is((:'lim'::jsonb ->> 'before')::int, 2, 'a resposta diz quanto era');
select is((:'lim'::jsonb ->> 'now')::int, 4, 'e quanto ficou');
select pg_temp.logout();
select is(app.partner_max_orders(:gabriel, :orizona), 4, 'quem está na central sobe o limite para 4 e o despacho passa a usar');
insert into partner_restrictions (partner_id, city_id, max_orders) values (:leo, :orizona, 1);
select is(app.partner_max_orders(:leo, :orizona), 1, 'o limite próprio do entregador continua valendo acima do da cidade');
delete from partner_restrictions where partner_id = :leo;
select is((select count(*)::int from audit_log where action = 'limite_de_entregas_agora' and city_id = :orizona and actor_id = :operador), 1, 'fica registrado quem mudou');
update cities set rules = rules || jsonb_build_object('partner_max_orders_now_until', now() - interval '1 minute') where id = :orizona;
select is(app.partner_max_orders(:gabriel, :orizona), 2, 'passado o tempo, volta sozinho para 2');
select pg_temp.login(:operador);
select city_set_partner_limit(:orizona, 3, 30);
select is((city_set_partner_limit(:orizona, null) ->> 'now')::int, 2, 'dá para voltar ao normal na hora');
select pg_temp.logout();

-- ================================================================ 3. pausa com hora para voltar
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location, label)
select :e1, :cli, :orizona, n.id, 'Rua 1', '10', app.point(-17.0331, -48.2962), 'Casa' from neighborhoods n where n.city_id = :orizona and n.name = 'Centro';
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location, label)
select :e2, :cli, :orizona, n.id, 'Rua 8', '200', app.point(-17.0270, -48.2890), 'Casa da Maria' from neighborhoods n where n.city_id = :orizona and n.name = 'Vila Nova';

select pg_temp.login(:operador);
select throws_ok(format($$select city_pause_service(%L, 'moto', 30)$$, :orizona), null, 'Este serviço está desligado nesta cidade', 'serviço desligado não tem o que pausar');
select throws_ok(format($$select city_pause_service(%L, 'encomenda', 5)$$, :orizona), null, 'Escolha de 10 minutos a 3 horas', 'pausa curta demais não vale');
select throws_ok(format($$select city_pause_service(%L, 'encomenda', 600)$$, :orizona), null, 'Escolha de 10 minutos a 3 horas', 'nem longa demais');
select lives_ok(format($$select city_pause_service(%L, 'encomenda', 30)$$, :orizona), 'quem está na central pausa as encomendas por 30 min');
select pg_temp.logout();
select ok((select paused and paused_until = now() + interval '30 minutes' and enabled from ride_settings where city_id = :orizona and kind = 'encomenda'),
  'fica pausado com a hora de voltar, e o serviço continua ligado');
select pg_temp.login(:cli);
select throws_like(format($$select ride_quote('encomenda', %L, %L)$$, :e1, :e2), 'Muito movimento agora. Voltamos por volta das %', 'o cliente vê o aviso com a hora da volta');
select pg_temp.logout();
update ride_settings set paused_until = now() - interval '1 minute' where city_id = :orizona and kind = 'encomenda';
select app.ride_pauses_end();
select ok((select not paused and paused_until is null and pause_note is null from ride_settings where city_id = :orizona and kind = 'encomenda'),
  'passada a hora, o serviço volta sozinho e o aviso some');
select is((select count(*)::int from cron.job where jobname = 'pausa-de-servico-acaba'), 1, 'a volta está agendada de minuto em minuto');

-- pausa do franqueado (sem hora) não é desfeita nem trocada por quem só opera
select pg_temp.login(:franq);
select ride_settings_save(:orizona, 'encomenda', '{"paused": true}');
select pg_temp.login(:operador);
select throws_ok(format($$select city_pause_service(%L, 'encomenda', 0)$$, :orizona), null, 'Este serviço foi pausado pelo franqueado. Só ele volta.', 'operador não desfaz a pausa do franqueado');
select throws_ok(format($$select city_pause_service(%L, 'encomenda', 30)$$, :orizona), null, 'Este serviço já está pausado pelo franqueado', 'nem troca por uma pausa que acaba sozinha');
select pg_temp.login(:franq);
select lives_ok(format($$select city_pause_service(%L, 'encomenda', 0)$$, :orizona), 'o franqueado volta o serviço');
select pg_temp.login(:operador);
select city_pause_service(:orizona, 'encomenda', 45);
select pg_temp.login(:franq);
select ride_settings_save(:orizona, 'encomenda', '{"paused": false}');
select pg_temp.logout();
select ok((select not paused and paused_until is null from ride_settings where city_id = :orizona and kind = 'encomenda'),
  'se o franqueado tira a pausa nos ajustes, o relógio da pausa some junto');
select ok((select count(*) > 0 from audit_log where table_name = 'ride_settings' and city_id = :orizona and actor_id = :operador), 'a pausa fica no registro de alterações');

-- ================================================================ 4. solução de um clique (limite, pausa, chamado)
insert into push_tokens (token, profile_id, platform, target) values ('ExponentPushToken[teste-monitor-0001]', :gabriel, 'android', 'parceiro') on conflict do nothing;
select city_set_operator_screens(:'role_op', array['central']) from (select pg_temp.login(:franq)) x;
select pg_temp.login(:operador);
select throws_ok(format($$select city_monitor_apply(%L, 'qualquer', 'x', 'X', array['limite'])$$, :orizona), null, 'Causa desconhecida', 'causa inventada não entra');
select throws_ok(format($$select city_monitor_apply(%L, 'ajuste', 'ajuste', 'Ajuste', '{}'::text[])$$, :orizona), null, 'Escolha pelo menos um passo', 'sem passo não aplica');
select city_monitor_apply(:orizona, 'sem_entregador', 'sem_entregador', 'Faltam entregadores',
  array['limite', 'pausar_encomendas', 'chamar_desligados', 'bonus_pico', 'inventado'], '{"limit": 3, "minutes": 20}', 7) as a1 \gset
select ok((pg_temp.step(:'a1', 'limite') ->> 'ok')::boolean, 'passo do limite aplicado');
select ok((pg_temp.step(:'a1', 'pausar_encomendas') ->> 'ok')::boolean, 'passo da pausa aplicado');
select ok((pg_temp.step(:'a1', 'chamar_desligados') ->> 'ok')::boolean, 'passo do chamado aplicado');
select ok(not (pg_temp.step(:'a1', 'bonus_pico') ->> 'ok')::boolean, 'operador sem a tela de pico não liga o bônus: o passo volta recusado');
select is(pg_temp.step(:'a1', 'inventado') ->> 'detail', 'Passo desconhecido', 'passo que não existe volta com o motivo, sem derrubar os outros');
select pg_temp.logout();
select is(app.partner_max_orders(:gabriel, :orizona), 3, 'o limite subiu para 3');
select ok((select paused and paused_until = now() + interval '20 minutes' from ride_settings where city_id = :orizona and kind = 'encomenda'), 'as encomendas pausaram por 20 min');
select is((select count(*)::int from push_outbox where profile_id = :gabriel and kind = 'chamado'), 1, 'o entregador desligado foi chamado');
select is(app.peak_boost_until(:orizona), null, 'e o bônus não ligou');
select is((select row(cause, title, before_count, source, created_by)::text from monitor_actions where id = (:'a1'::jsonb ->> 'id')::uuid),
  row('sem_entregador', 'Faltam entregadores', 7, 'manual', :operador::uuid)::text, 'fica registrado o que foi feito, por quem e quantos atrasos havia');

-- de novo: o chamado não repete antes de 30 min, e isso não derruba o resto
select pg_temp.login(:operador);
select city_monitor_apply(:orizona, 'sem_entregador', 'sem_entregador', 'Faltam entregadores', array['chamar_desligados', 'limite'], '{"limit": 4}', 5) as a2 \gset
select ok(not (pg_temp.step(:'a2', 'chamar_desligados') ->> 'ok')::boolean and (pg_temp.step(:'a2', 'chamar_desligados') ->> 'detail') is not null,
  'chamado repetido volta com o motivo');
select ok((pg_temp.step(:'a2', 'limite') ->> 'ok')::boolean, 'e o passo seguinte roda mesmo assim');
select throws_ok('insert into monitor_actions (city_id, cause, cause_key, title) values (''c0000000-0000-0000-0000-00000000000a'', ''ajuste'', ''x'', ''x'')',
  '42501', null, 'ninguém escreve no registro direto');
select is((select count(*)::int from monitor_actions), 2, 'quem é da central lê o registro da cidade');
select pg_temp.login(:franq_leo);
select is((select count(*)::int from monitor_actions), 0, 'a central de outra cidade não lê');
select throws_ok(format('select city_monitor_undo(%L)', :'a1'::jsonb ->> 'id'), null, 'Registro não encontrado', 'nem desfaz');
select pg_temp.login(:cli);
select is((select count(*)::int from monitor_actions) + (select count(*)::int from monitor_claims), 0, 'cliente não lê registro nem quem assumiu');

-- ================================================================ 5. desfazer
select pg_temp.login(:operador);
select city_monitor_undo((:'a2'::jsonb ->> 'id')::uuid) as u2 \gset
select pg_temp.logout();
select is(app.partner_max_orders(:gabriel, :orizona), 3, 'desfazer a 2ª subida volta para o 3 que valia antes, não para o normal');
select pg_temp.login(:operador);
select city_monitor_undo((:'a1'::jsonb ->> 'id')::uuid) as u1 \gset
select is(:'u1'::jsonb -> 'undone', '["limite de entregas", "pausa das encomendas"]'::jsonb, 'desfaz o limite e a pausa; o chamado não tem volta');
select throws_ok(format('select city_monitor_undo(%L)', :'a1'::jsonb ->> 'id'), null, 'Isso já foi desfeito', 'não desfaz duas vezes');
select pg_temp.logout();
select is(app.partner_max_orders(:gabriel, :orizona), 2, 'o limite voltou para 2');
select ok((select not paused from ride_settings where city_id = :orizona and kind = 'encomenda'), 'e as encomendas voltaram');
select ok((select undone_at is not null and undone_by = :operador from monitor_actions where id = (:'a1'::jsonb ->> 'id')::uuid), 'o registro mostra quem desfez');

-- ================================================================ 6. troca do entregador sem sinal
select pg_temp.login(:cli);
select (place_order(:burger, 'entrega', :ad1,
  (select jsonb_build_array(jsonb_build_object('product_id', id, 'quantity', 1)) from products where store_id = :burger and name = 'Item simples'),
  'cartao_entrega') ->> 'order_id') as o1 \gset
select pg_temp.login(:dono);
select store_accept_order(:'o1');
select pg_temp.logout();
delete from dispatch_offers where order_id = :'o1';
update orders set delivery_surcharge_cents = 150 where id = :'o1';
update partners set online = true, position = app.point(:slat + 0.02, :slng), position_updated_at = now() where id = :leo;
update partners set online = true, position = app.point(:slat, :slng), position_updated_at = now() where id = :gabriel;
select pg_temp.login(:franq);
select city_dispatch_bonus(:'o1', 200);
select city_assign_partner(:'o1', :leo);
select pg_temp.logout();
select partner_amount_cents as amt, partner_bonus_cents as bon, status as st1 from orders where id = :'o1' \gset

select pg_temp.login(:cli);
select throws_ok(format('select city_reassign_order(%L, %L)', :'o1', :gabriel), null, 'Sem acesso a esta cidade', 'cliente não troca entregador');
select pg_temp.login(:franq_leo);
select throws_ok(format('select city_reassign_order(%L, %L)', :'o1', :gabriel), null, 'Sem acesso a esta cidade', 'central de outra cidade não troca');
select pg_temp.login(:operador);
select throws_like(format('select city_reassign_order(%L, %L)', :'o1', :gabriel), 'O entregador deste pedido está com sinal.%', 'com sinal, o pedido não sai da mão do entregador');
select pg_temp.logout();
update partners set position_updated_at = now() - interval '6 minutes' where id = :leo;
select pg_temp.login(:operador);
select throws_ok(format('select city_reassign_order(%L, %L)', :'o1', :leo), null, 'O pedido já está com este entregador', 'não troca por ele mesmo');
select lives_ok(format('select city_reassign_order(%L, %L)', :'o1', :gabriel), '6 min sem sinal antes da coleta: a central troca o entregador');
select pg_temp.logout();
select is((select partner_id from orders where id = :'o1'), :gabriel::uuid, 'o pedido passa para o novo entregador');
select is((select partner_amount_cents from orders where id = :'o1'), :amt, 'o novo recebe a mesma conta do Passar (corrida + bônus + bandeira 2)');
select ok(:amt >= 350, 'e a conta inclui o bônus de R$ 2,00 e a bandeira de R$ 1,50');
select is((select partner_bonus_cents from orders where id = :'o1'), :bon, 'o bônus guardado é o mesmo');
select is((select status::text from orders where id = :'o1'), :'st1', 'o pedido não muda de etapa');
select is((select count(*)::int from order_events where order_id = :'o1' and by_profile = :operador and note = 'Central trocou o entregador: o anterior ficou sem sinal'), 1,
  'a troca fica na linha do tempo do pedido');

-- ================================================================ 7. o que a tela lê
update partners set position_updated_at = now() - interval '6 minutes' where id = :gabriel;
update partners set position_updated_at = now() where id = :leo;
select pg_temp.login(:cli);
select ride_quote('encomenda', :e1, :e2) as q \gset
select ride_request('encomenda', 'enviar', :e1, :e2, '{"description": "Documentos", "size": "P", "declared_cents": 0, "rules_ok": true}', 'Maria Souza', null,
  'dinheiro', (:'q'::jsonb ->> 'price_cents')::int) as r1 \gset
select pg_temp.login(:operador);
select city_monitor_claim(:orizona, 'cozinha');
select city_monitor(:orizona) as m \gset
select ok(:'m'::jsonb ?& array['checked_at', 'rules', 'orders', 'rides', 'swaps', 'partners', 'offline', 'capacity', 'limit', 'services', 'call',
  'late_pending', 'peak_boost_until', 'peak_bonus_cents', 'can_peak', 'actions', 'claims'], 'tudo vem numa chamada só');
select is((select array(select jsonb_object_keys(x) order by 1) from jsonb_array_elements(:'m'::jsonb -> 'orders') x where x ->> 'id' = :'o1'),
  array['accepted_at', 'busy_extra_minutes', 'busy_until', 'dispatch_alert', 'gps_at', 'id', 'neighborhood', 'number', 'own_delivery', 'partner_accepted_at',
        'partner_at_store_at', 'partner_id', 'partner_name', 'picked_at', 'prep_minutes', 'ready_at', 'scheduled_for', 'sent_at', 'status', 'store_id', 'store_name', 'type'],
  'do pedido só sai o que a tela usa (do cliente, só o bairro)');
select is((select x ->> 'partner_name' from jsonb_array_elements(:'m'::jsonb -> 'orders') x where x ->> 'id' = :'o1'), 'Gabriel M.', 'entregador sai com o nome curto');
select pg_temp.logout();
select ok(position('Martins' in :'m') = 0 and position('Leonardo Alves' in :'m') = 0
  and position((select full_name from profiles where id = :cli) in :'m') = 0 and position('Maria Souza' in :'m') = 0,
  'nenhum nome completo de cliente, de quem recebe ou de entregador na resposta');
select ok(not exists (select 1 from profiles p where p.id in (:cli, :gabriel, :leo) and length(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g')) >= 8
    and position(right(regexp_replace(p.phone, '\D', '', 'g'), 11) in regexp_replace(:'m', '[^0-9a-f]', '', 'g')) > 0), 'nenhum telefone na resposta');
select ok((select count(*) from profiles p where p.id in (:cli, :gabriel, :leo) and length(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g')) >= 8) > 0,
  '(a conferência acima olhou telefones de verdade)');
select pg_temp.login(:operador);
select is((select x ->> 'partner_id' from jsonb_array_elements(:'m'::jsonb -> 'swaps') x where x ->> 'order_id' = :'o1'), :leo::text,
  'pedido parado com entregador sem sinal já vem com o livre mais perto');
select is((select array(select jsonb_object_keys(x) order by 1) from jsonb_array_elements(:'m'::jsonb -> 'rides') x where x ->> 'id' = :'r1'),
  array['accepted_at', 'created_at', 'dispatch_alert', 'dropoff', 'gps_at', 'id', 'kind', 'nearest', 'number', 'partner_id', 'partner_name', 'picked_at', 'pickup', 'sos_at', 'status'],
  'da encomenda só saem os bairros, sem nome de quem recebe');
select is((select x #>> '{nearest,id}' from jsonb_array_elements(:'m'::jsonb -> 'rides') x where x ->> 'id' = :'r1'), :leo::text, 'encomenda procurando vem com o entregador livre mais perto');
select is((select (x ->> 'free')::boolean from jsonb_array_elements(:'m'::jsonb -> 'partners') x where x ->> 'id' = :leo::text), true, 'quem está ligado, com sinal e com vaga aparece como livre');
select is((select (x ->> 'free')::boolean from jsonb_array_elements(:'m'::jsonb -> 'partners') x where x ->> 'id' = :gabriel::text), false, 'quem está sem sinal não conta como livre');
select is(:'m'::jsonb -> 'limit', jsonb_build_object('now', 2, 'normal', 2, 'until', null), 'o limite de agora e o normal');
select is(:'m'::jsonb #> '{services,encomenda}', '{"enabled": true, "paused": false, "paused_until": null}'::jsonb, 'como está cada serviço');
select is((:'m'::jsonb ->> 'can_peak')::boolean, false, 'operador sem a tela de pico: a tela nem oferece o bônus');
select is(jsonb_array_length(:'m'::jsonb -> 'actions'), 2, 'as soluções de hoje vêm junto');
select is(:'m'::jsonb #>> '{claims,0,by_me}', 'true', 'quem assumiu vê que é ele');
select pg_temp.login(:franq);
select is((select (city_monitor(:orizona) #>> '{claims,0,by_me}')::boolean), false, 'o colega vê que outra pessoa assumiu');
select is((city_monitor(:orizona) ->> 'can_peak')::boolean, true, 'o franqueado pode ligar o bônus');
select city_monitor_claim(:orizona, 'cozinha', false);
select is(jsonb_array_length(city_monitor(:orizona) -> 'claims'), 0, 'e dá para soltar');

-- ================================================================ 8. solução que passa pedido, encomenda e marca cozinha cheia
select pg_temp.login(:operador);
select city_monitor_apply(:orizona, 'sem_sinal', 'sem_sinal:' || :gabriel, 'Gabriel M. sem sinal', array['passar_pedido'],
  jsonb_build_object('order_ids', jsonb_build_array(:'o1', gen_random_uuid())), 1) as a3 \gset
select ok((pg_temp.step(:'a3', 'passar_pedido') ->> 'ok')::boolean and (pg_temp.step(:'a3', 'passar_pedido') ->> 'detail') like '%com Leonardo A.',
  'a solução troca o entregador sem sinal pelo livre mais perto e diz para quem foi');
select pg_temp.logout();
select is((select partner_id from orders where id = :'o1'), :leo::uuid, 'o pedido foi para o Leonardo');
select is((select partner_amount_cents from orders where id = :'o1'), :amt, 'com a mesma conta');

-- Leonardo já leva 1 pedido e o limite é 2: a encomenda ainda cabe; com o limite cheio, só depois de subir
select pg_temp.login(:franq);
select launch_order(:burger, '62 99999-1111', 'Ana Teste', 'entrega', neighborhood => (select id from neighborhoods where city_id = :orizona order by name limit 1),
  street => 'Rua 5', number => '30', subtotal_cents => 5000, confirmed => true) ->> 'order_id' as o2 \gset
select pg_temp.logout();
delete from dispatch_offers where order_id = :'o2';
select pg_temp.login(:operador);
select city_monitor_apply(:orizona, 'sem_entregador', 'sem_entregador', 'Faltam entregadores', array['passar_pedido'], jsonb_build_object('order_ids', jsonb_build_array(:'o2')), 1) as a4 \gset
select pg_temp.logout();
select is((select partner_id from orders where id = :'o2'), :leo::uuid, 'pedido sem entregador vai para o livre mais perto');
select pg_temp.login(:operador);
select city_monitor_apply(:orizona, 'encomenda_sem_entregador', 'encomenda_sem_entregador', 'Encomenda sem entregador', array['passar_corrida'],
  jsonb_build_object('ride_ids', jsonb_build_array(:'r1')), 1) as a5 \gset
select is(pg_temp.step(:'a5', 'passar_corrida') ->> 'detail', 'Ninguém livre por perto agora', 'com o limite cheio, ninguém recebe a encomenda');
select city_monitor_apply(:orizona, 'encomenda_sem_entregador', 'encomenda_sem_entregador', 'Encomenda sem entregador', array['limite', 'passar_corrida'],
  jsonb_build_object('ride_ids', jsonb_build_array(:'r1'), 'limit', 3), 1) as a6 \gset
select ok((pg_temp.step(:'a6', 'limite') ->> 'ok')::boolean and (pg_temp.step(:'a6', 'passar_corrida') ->> 'ok')::boolean,
  'subindo o limite no mesmo clique, a vaga abre e a encomenda é passada');
select pg_temp.logout();
select is((select row(partner_id, status)::text from rides where id = :'r1'), row(:leo::uuid, 'a_caminho')::text, 'a encomenda fica com o entregador, a caminho da coleta');

-- no horário de pico a encomenda só vai para quem não leva comida, também pela solução
insert into peak_windows (city_id, weekday, start_time, end_time)
values (:orizona, extract(dow from now() at time zone 'America/Sao_Paulo')::int, '00:00', '23:59:59');
select pg_temp.login(:cli);
select ride_request('encomenda', 'enviar', :e1, :e2, '{"description": "Chaves", "size": "P", "declared_cents": 0, "rules_ok": true}', 'Maria Souza', null,
  'dinheiro', (ride_quote('encomenda', :e1, :e2) ->> 'price_cents')::int) as r2 \gset
select pg_temp.logout();
select is((select count(*)::int from app.ride_nearest_free((select x from rides x where x.id = :'r2'))), 0, 'no pico, quem leva comida não é sugerido para a encomenda');
delete from peak_windows where city_id = :orizona;

-- cozinha cheia só nas lojas da cidade
select id as loja_fora from stores where city_id = :bulhoes limit 1 \gset
select pg_temp.login(:operador);
select city_monitor_apply(:orizona, 'cozinha', 'cozinha', 'Cozinhas atrasadas', array['cozinha_cheia', 'avisar_clientes'],
  jsonb_build_object('store_ids', jsonb_build_array(:burger, :'loja_fora')), 3) as a7 \gset
select is(pg_temp.step(:'a7', 'cozinha_cheia') ->> 'detail', '1 loja com + 20 min no prazo', 'marca cozinha cheia só na loja desta cidade');
select ok((pg_temp.step(:'a7', 'avisar_clientes') ->> 'ok')::boolean, 'e o aviso aos clientes roda no mesmo clique');
select pg_temp.logout();
select is((select busy_extra_minutes from stores where id = :burger), 20, 'a loja ficou com + 20 min');
select is((select coalesce(busy_extra_minutes, 0) from stores where id = :'loja_fora'), 0, 'a loja de outra cidade não foi tocada');
select pg_temp.login(:operador);
select is(city_monitor_undo((:'a7'::jsonb ->> 'id')::uuid) -> 'undone', '["cozinha cheia"]'::jsonb, 'desfazer tira a cozinha cheia');
select throws_ok(format('select city_monitor_undo(%L)', :'a3'::jsonb ->> 'id'), null, 'Nada aqui tem como desfazer', 'pedido passado não tem volta');
select pg_temp.logout();
select is((select busy_extra_minutes from stores where id = :burger), 0, 'a loja voltou ao prazo normal');

-- depois da coleta ninguém troca mais
update partners set position_updated_at = now() - interval '6 minutes' where id = :leo;
update partners set position_updated_at = now() where id = :gabriel;
update orders set status = 'pronto' where id = :'o1' and status <> 'pronto';
update orders set status = 'coletado' where id = :'o1';
select pg_temp.login(:operador);
select throws_ok(format('select city_reassign_order(%L, %L)', :'o1', :gabriel), null, 'Só dá para trocar o entregador antes da coleta', 'depois da coleta o pedido não troca de mão');

select * from finish();
rollback;
