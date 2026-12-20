-- Escala: a cidade abre vagas, o entregador escolhe e confirma até 2 horas antes; quem não confirma
-- perde a vaga; no horário de um turno, a oferta automática só vai para quem está confirmado.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(29);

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
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set leo '''a0000000-0000-0000-0000-000000000009'''
\set reuber '''a0000000-0000-0000-0000-000000000011'''
\set carlos '''a0000000-0000-0000-0000-000000000012'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''

-- A escala só vale com a regra ligada pela rede
update cities set rules = rules || '{"shifts_enabled": 1}';

-- Quem monta a escala
select pg_temp.login(:loja);
select throws_ok(format($$insert into shift_slots (city_id, starts_at, ends_at, capacity) values (%L, now() + interval '2 days', now() + interval '2 days 4 hours', 2)$$, :orizona),
  '42501', null, 'a loja não cria turno');
select pg_temp.login(:franq_leo);
select throws_ok(format($$insert into shift_slots (city_id, starts_at, ends_at, capacity) values (%L, now() + interval '2 days', now() + interval '2 days 4 hours', 2)$$, :orizona),
  '42501', null, 'a central de outra cidade não cria turno aqui');
select pg_temp.login(:franq);
insert into shift_slots (id, city_id, starts_at, ends_at, capacity) values
  ('5f000000-0000-0000-0000-000000000001', :orizona, now() + interval '2 days', now() + interval '2 days 4 hours', 1),      -- longe: precisa confirmar depois
  ('5f000000-0000-0000-0000-000000000002', :orizona, now() + interval '10 hours', now() + interval '14 hours', 2),          -- dentro das 24 h
  ('5f000000-0000-0000-0000-000000000003', :orizona, now() - interval '1 hour', now() + interval '3 hours', 2);             -- acontecendo agora
select is((select count(*)::int from shift_slots where city_id = :orizona), 3, 'a central da cidade cria os turnos');

-- O entregador escolhe
select pg_temp.login(:leo);
select is((select count(*)::int from shift_slots), 0, 'entregador de outra cidade não vê os turnos');
select throws_ok($$select partner_shift_take('5f000000-0000-0000-0000-000000000001')$$, 'Turno não encontrado', 'nem pega vaga');
select pg_temp.login(:gabriel);
select is(jsonb_array_length(partner_shifts()), 3, 'o entregador da cidade vê os turnos');
select is(partner_shift_take('5f000000-0000-0000-0000-000000000001'), 'reservado', 'pega a vaga: fica reservada até confirmar');
select throws_ok($$select partner_shift_take('5f000000-0000-0000-0000-000000000001')$$, 'Você já está nesse turno', 'não pega duas vezes');
select throws_ok($$select partner_shift_confirm('5f000000-0000-0000-0000-000000000001')$$, 'A confirmação abre 24 horas antes do turno', 'cedo demais para confirmar');
select throws_ok($$update shift_signups set status = 'confirmado'$$, '42501', null, 'e não confirma por fora');
select pg_temp.login(:reuber);
select throws_ok($$select partner_shift_take('5f000000-0000-0000-0000-000000000001')$$, 'As vagas desse turno acabaram', 'turno cheio não aceita mais gente');
select is((select count(*)::int from shift_signups), 0, 'um entregador não vê a escolha do outro');

-- Confirmação dentro do prazo
select pg_temp.login(:gabriel);
select is(partner_shift_take('5f000000-0000-0000-0000-000000000002'), 'reservado', 'turno de hoje à noite: reservado');
select lives_ok($$select partner_shift_confirm('5f000000-0000-0000-0000-000000000002')$$, 'confirma dentro do prazo');
select pg_temp.login(:reuber);
select is(partner_shift_take('5f000000-0000-0000-0000-000000000002'), 'reservado', 'outro entregador reserva e não confirma');
select pg_temp.logout();

-- 2 horas antes: quem não confirmou perde a vaga e ela abre para outro
select is(app.run_shift_release(now() + interval '7 hours'), 0, 'antes do prazo ninguém perde a vaga');
select is(app.run_shift_release(now() + interval '8 hours 1 minute'), 1, 'passou do prazo: a vaga de quem não confirmou é liberada');
select is((select status from shift_signups where slot_id = '5f000000-0000-0000-0000-000000000002' and partner_id = :reuber), 'liberado', 'a vaga dele ficou liberada');
select is((select status from shift_signups where slot_id = '5f000000-0000-0000-0000-000000000002' and partner_id = :gabriel), 'confirmado', 'a de quem confirmou continua');
select is(app.shift_taken('5f000000-0000-0000-0000-000000000002'), 1, 'e sobra uma vaga para outro');

-- Despacho: no horário de um turno, só quem está confirmado nele recebe oferta
select ok(app.partner_on_shift(:leo, :leopoldo), 'cidade sem turno agora: todo mundo pode receber');
select ok(not app.partner_on_shift(:gabriel, :orizona), 'com turno agora, quem não está nele não recebe');
select ok(not app.partner_can_take(:gabriel, :orizona, 1), 'o despacho automático pula esse entregador');
select pg_temp.login(:carlos);
select is(partner_shift_take('5f000000-0000-0000-0000-000000000003'), 'confirmado', 'pegar vaga com menos de 2 horas já entra confirmado');
select pg_temp.logout();
select ok(app.partner_can_take(:carlos, :orizona, 1), 'quem está confirmado no turno recebe oferta');

-- Escala desligada (padrão): o despacho volta a ser como antes, mesmo com turno aberto agora
select pg_temp.login(:franq);
select throws_ok(format($$update cities set rules = rules || '{"shifts_enabled": 0}' where id = %L$$, :orizona),
  'Só a rede liga ou desliga a escala da cidade', 'a central da cidade não liga nem desliga a escala');
select pg_temp.logout();
update cities set rules = rules - 'shifts_enabled' where id = :orizona;
select ok(app.partner_on_shift(:gabriel, :orizona), 'escala desligada: quem não está no turno também recebe');
select ok(app.partner_can_take(:gabriel, :orizona, 1), 'e o despacho automático não pula mais ninguém');

-- A central vê quem está em cada turno
select pg_temp.login(:franq);
select is((select (r->>'confirmed')::int from jsonb_array_elements(city_shifts(:orizona, app.sp_day(now() - interval '1 day'), 5)) r
  where r->>'id' = '5f000000-0000-0000-0000-000000000002'), 1, 'a central vê um confirmado no turno da noite');

select * from finish();
rollback;
