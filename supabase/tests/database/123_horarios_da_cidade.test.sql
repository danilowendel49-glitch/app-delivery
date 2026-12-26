-- Horário de funcionamento da cidade, datas especiais, "fechada pela central", fechamento automático
-- por pedidos sem aceite e histórico. Permissões de cada um. (26/12)
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(38);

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

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set dono '''a0000000-0000-0000-0000-000000000004'''
\set dono_leo '''a0000000-0000-0000-0000-000000000005'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set bella '''5a000000-0000-0000-0000-000000000002'''
\set loja_leo '''5b000000-0000-0000-0000-000000000001'''

-- Lojas abertas o dia todo, para só o horário da cidade valer
delete from store_hours where store_id in (:burger, :bella, :loja_leo);
insert into store_hours (store_id, weekday, opens_at, closes_at)
select s, d, '00:00', '00:00' from unnest(array[:burger, :bella, :loja_leo]::uuid[]) s cross join generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', paused_until = null, city_closed_until = null where id in (:burger, :bella, :loja_leo);
update cities set rules = rules - 'auto_close_missed' where id = :orizona;

-- ------------------------------------------------------------------ 1. horário da cidade
select pg_temp.login(:operador);
select throws_ok($$select city_save_hours('c0000000-0000-0000-0000-00000000000a', '[]')$$,
  'Só o franqueado muda o horário da cidade', 'operador da central não muda o horário da cidade');
select pg_temp.login(:franq_leo);
select throws_ok($$select city_save_hours('c0000000-0000-0000-0000-00000000000a', '[]')$$,
  'Só o franqueado muda o horário da cidade', 'franqueado de outra cidade não muda o horário de Orizona');
select pg_temp.login(:franq);
select throws_ok($$select city_save_hours('c0000000-0000-0000-0000-00000000000a', '[{"weekday": 1, "opens_at": "08:00", "closes_at": "08:00"}]')$$,
  'A hora de abrir e a de fechar não podem ser iguais', 'abrir e fechar iguais é recusado');
select lives_ok($$select city_save_hours('c0000000-0000-0000-0000-00000000000a',
  '[{"weekday": 1, "opens_at": "08:00", "closes_at": "23:00"}, {"weekday": 2, "opens_at": "08:00", "closes_at": "23:00"},
    {"weekday": 3, "opens_at": "08:00", "closes_at": "23:00"}, {"weekday": 4, "opens_at": "08:00", "closes_at": "23:00"},
    {"weekday": 5, "opens_at": "08:00", "closes_at": "23:00"}, {"weekday": 6, "opens_at": "08:00", "closes_at": "23:00"},
    {"weekday": 0, "opens_at": "10:00", "closes_at": "23:00"}]')$$, 'franqueado salva o horário de Orizona');
select pg_temp.logout();
select is((select count(*)::int from city_hours where city_id = :orizona), 7, 'sete dias salvos');

-- Segunda 28/12/2026 e domingo 27/12/2026, no horário de Brasília
select is(app.store_open_state(:burger, '2026-12-28 09:00-03'), 'aberta', 'segunda 9h: aberta');
select is(app.store_open_state(:burger, '2026-12-28 07:59-03'), 'cidade_fechada', 'segunda 7h59: app fechado na cidade');
select is(app.store_open_state(:burger, '2026-12-28 23:30-03'), 'cidade_fechada', 'segunda 23h30: app fechado na cidade');
select is(app.store_open_state(:burger, '2026-12-27 09:30-03'), 'cidade_fechada', 'domingo 9h30: ainda não abriu (domingo abre às 10h)');
select is(app.store_open_state(:burger, '2026-12-27 10:00-03'), 'aberta', 'domingo 10h: aberta');
select ok(not app.store_scheduled_open(:burger, '2026-12-27 09:30-03'), 'agendado para domingo 9h30 não é aceito (fora do horário da cidade)');
select ok(not app.store_open_now(:burger, '2026-12-28 23:30-03'), 'pedido novo às 23h30 é recusado');
select is(app.store_open_state(:loja_leo, '2026-12-28 23:30-03'), 'aberta', 'Leopoldo tem horário próprio: segue aberto às 23h30');

-- Dia sem horário, com outros cadastrados: o app fica fechado nesse dia
select pg_temp.login(:franq);
select city_save_hours(:orizona, '[{"weekday": 1, "opens_at": "08:00", "closes_at": "23:00"}]');
select pg_temp.logout();
select is(app.store_open_state(:burger, '2026-12-29 12:00-03'), 'cidade_fechada', 'terça sem horário: app fechado');
select pg_temp.login(:franq);
select city_save_hours(:orizona, (select jsonb_agg(jsonb_build_object('weekday', d, 'opens_at', case when d = 0 then '10:00' else '08:00' end, 'closes_at', '23:00')) from generate_series(0, 6) d));
select pg_temp.logout();

-- ------------------------------------------------------------------ 2. datas especiais
select (app.sp_day(now()) + 20) as dia \gset
select pg_temp.login(:cli);
select throws_ok(format($$select city_save_special('c0000000-0000-0000-0000-00000000000a', %L, true)$$, :'dia'),
  'Só o franqueado muda o horário da cidade', 'cliente não cadastra data especial');
select pg_temp.login(:franq);
select lives_ok(format($$select city_save_special('c0000000-0000-0000-0000-00000000000a', %L, false, '14:00', '18:00', 'Festa da cidade')$$, :'dia'),
  'franqueado põe horário especial num dia');
select pg_temp.logout();
select is(app.store_open_state(:burger, (:'dia'::date + time '12:00') at time zone 'America/Sao_Paulo'), 'cidade_fechada', 'no dia especial, 12h: fechado');
select is(app.store_open_state(:burger, (:'dia'::date + time '15:00') at time zone 'America/Sao_Paulo'), 'aberta', 'no dia especial, 15h: aberto');
select pg_temp.login(:operador);
select lives_ok(format($$select city_save_special('c0000000-0000-0000-0000-00000000000a', %L, true, null, null, 'Reforma', '5a000000-0000-0000-0000-000000000001')$$, :'dia'),
  'central fecha uma loja num dia (data especial da loja)');
select pg_temp.logout();
select is(app.store_open_state(:burger, (:'dia'::date + time '15:00') at time zone 'America/Sao_Paulo'), 'fora_do_horario', 'a loja fica fechada nesse dia');
select is(app.store_open_state(:bella, (:'dia'::date + time '15:00') at time zone 'America/Sao_Paulo'), 'aberta', 'as outras lojas seguem o horário especial da cidade');

-- ------------------------------------------------------------------ 3. fechada pela central
-- Agora: deixa a cidade aberta o dia todo para testar o resto com now()
delete from city_hours where city_id = :orizona;
select pg_temp.login(:dono_leo);
select throws_ok($$select city_close_store('5a000000-0000-0000-0000-000000000001', 30)$$, 'Sem acesso a esta loja', 'loja de outra cidade não fecha a Burger');
select pg_temp.login(:operador);
select lives_ok($$select city_close_store('5a000000-0000-0000-0000-000000000001', 0, 'Loja não está atendendo')$$, 'central fecha a loja até reabrir');
select pg_temp.logout();
select is(app.store_open_state(:burger), 'fechada_central', 'situação: fechada pela central');
select pg_temp.login(:dono);
select throws_ok($$select set_store_open('5a000000-0000-0000-0000-000000000001', true)$$,
  'A central fechou a loja. Fale com a central para reabrir.', 'o botão da loja não reabre');
select throws_ok($$update stores set city_closed_until = null where id = '5a000000-0000-0000-0000-000000000001'$$,
  'Só a central da cidade fecha ou reabre a loja por aqui', 'a loja não tira o fechamento direto na tabela');
select is((select action || '/' || who || '/' || reason from store_open_log where store_id = :burger order by id desc limit 1),
  'central_fechou/central/Loja não está atendendo', 'a loja vê no histórico quem fechou e por quê');
select pg_temp.login(:operador);
select lives_ok($$select city_reopen_store('5a000000-0000-0000-0000-000000000001')$$, 'central reabre');
select pg_temp.logout();
select is(app.store_open_state(:burger), 'aberta', 'reaberta');
select pg_temp.login(:operador);
select lives_ok($$select city_close_store('5a000000-0000-0000-0000-000000000001', null)$$, 'central fecha até o fim do dia');
select pg_temp.logout();
select ok((select city_closed_until > now() and city_closed_until <= now() + interval '25 hours' from stores where id = :burger), 'fim do dia: até as 5h da manhã seguinte');
update stores set city_closed_until = null, city_closed_reason = null where id = :burger;

-- ------------------------------------------------------------------ permissões de leitura
select pg_temp.login(:cli);
select is((select count(*)::int from store_open_log), 0, 'cliente não vê o histórico de abertura');
select throws_ok($$select city_hours_board('c0000000-0000-0000-0000-00000000000a')$$, 'Sem acesso a esta cidade', 'cliente não abre o quadro da central');
select is((select (x->>'state') from jsonb_array_elements(store_open_states(array['5a000000-0000-0000-0000-000000000001'::uuid])) x), 'aberta', 'app do cliente pergunta ao servidor se está aberta');
select pg_temp.login(:operador);
select ok(jsonb_array_length(city_hours_board(:orizona)->'stores') >= 2, 'central vê todas as lojas no quadro');

-- ------------------------------------------------------------------ 4. fechamento automático (2 pedidos seguidos sem aceite)
select pg_temp.logout();
insert into orders (city_id, store_id, customer_id, subtotal_cents, total_cents, payment_method, status)
values (:orizona, :burger, :cli, 1000, 1000, 'dinheiro_entrega', 'enviado_loja'), (:orizona, :burger, :cli, 1000, 1000, 'dinheiro_entrega', 'enviado_loja');
update orders set status = 'cancelado_sistema', cancel_reason = 'A loja não aceitou a tempo'
where id = (select id from orders where store_id = :burger and status = 'enviado_loja' order by created_at limit 1);
select ok((select is_open from stores where id = :burger), 'um pedido perdido: a loja continua aberta');
update orders set status = 'cancelado_sistema', cancel_reason = 'A loja não aceitou a tempo'
where store_id = :burger and status = 'enviado_loja';
select ok(not (select is_open from stores where id = :burger), 'dois pedidos seguidos sem aceite: o botão desliga sozinho');
select is((select action || '/' || who from store_open_log where store_id = :burger order by id desc limit 1), 'fechou_sozinha/sistema', 'histórico: fechou sozinha');

select * from finish();
rollback;
