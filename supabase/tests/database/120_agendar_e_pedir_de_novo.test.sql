-- Lote 3 (26/12): agendar encomenda e corrida (30 min a 7 dias, sai 15 min antes pelas funções normais)
-- e pedir de novo com os mesmos endereços.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(24);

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

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set kar2 '''a0000000-0000-0000-0000-000000000007'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location, label)
select 'ad000000-0000-0000-0000-0000000001e1', :cli, :orizona, n.id, 'Rua 1', '10', app.point(-17.0331, -48.2962), 'Casa'
from neighborhoods n where n.city_id = :orizona and n.name = 'Centro';
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location, label)
select 'ad000000-0000-0000-0000-0000000001e2', :cli, :orizona, n.id, 'Rua 8', '200', app.point(-17.0270, -48.2890), 'Trabalho'
from neighborhoods n where n.city_id = :orizona and n.name = 'Vila Nova';
update ride_settings set enabled = true where city_id = :orizona and kind = 'encomenda';
insert into push_tokens (token, profile_id, platform, target) values ('ExponentPushToken[teste-120-cli]', :cli, 'android', 'cliente')
on conflict (token) do update set profile_id = excluded.profile_id, target = excluded.target;

create or replace function pg_temp.args() returns jsonb language sql as $$
  select '{"mode": "enviar", "from_address": "ad000000-0000-0000-0000-0000000001e1", "to_address": "ad000000-0000-0000-0000-0000000001e2",
           "package": {"description": "Bolo de aniversário", "size": "M", "category": "comida", "rules_ok": true},
           "contact_name": "Maria Souza", "contact_phone": "62999990001", "payment_method": "dinheiro"}'::jsonb;
$$;

-- 1. Regras do horário
select pg_temp.login(:cli);
select throws_ok($$select ride_schedule('encomenda', pg_temp.args(), now() + interval '10 minutes')$$,
  'Agende com pelo menos 30 minutos de antecedência', 'menos de 30 min recusado');
select throws_ok($$select ride_schedule('encomenda', pg_temp.args(), now() + interval '8 days')$$,
  'Dá para agendar até 7 dias antes', 'mais de 7 dias recusado');
select throws_ok($$select ride_schedule('encomenda', pg_temp.args() || '{"payment_method": "cartao"}', now() + interval '1 hour')$$,
  'Forma de pagamento inválida', 'pagamento conferido');
select throws_ok($$select ride_schedule('moto', '{"from_address": "ad000000-0000-0000-0000-0000000001e1", "to_address": "ad000000-0000-0000-0000-0000000001e2", "payment_method": "dinheiro"}', now() + interval '1 hour')$$,
  'Mototáxi ainda não chegou na sua cidade', 'mototáxi desligado não agenda');
select throws_ok($$select ride_schedule('encomenda', pg_temp.args() - 'package' || '{"package": {"description": "x"}}', now() + interval '1 hour')$$,
  'Diga o que vai ser levado', 'item conferido');

select ride_schedule('encomenda', pg_temp.args(), now() + interval '2 hours') as s1 \gset
select is((select status from ride_schedules where id = :'s1'), 'agendada', 'agendou');
select ok((select estimate_cents > 0 and dropoff_neighborhood = 'Vila Nova' from ride_schedules where id = :'s1'), 'guarda a estimativa e o bairro');
select is(jsonb_array_length(my_ride_schedules()), 1, 'cliente vê o agendamento');
select throws_ok($$select args from ride_schedules$$, '42501', null, 'dados do pedido não saem direto da tabela');
select throws_ok($$select ride_schedule('encomenda', pg_temp.args(), now() + interval '2 hours 10 minutes')$$,
  'Você já tem um agendamento perto desse horário', 'não repete no mesmo horário');
select pg_temp.login(:kar2);
select is((select count(*)::int from ride_schedules), 0, 'outra pessoa não vê');
select throws_ok(format($$select ride_schedule_cancel(%L)$$, :'s1'), 'Agendamento não encontrado', 'outra pessoa não cancela');
select pg_temp.login(:franq);
select is(jsonb_array_length(city_ride_schedules(:orizona)), 1, 'central vê o agendado da cidade');
select is(city_ride_schedules(:orizona) -> 0 ->> 'customer', 'Cliente', 'só o primeiro nome do cliente');

-- 2. Ainda longe: não chama
select pg_temp.logout();
select is(app.run_ride_schedules(), 0, 'faltando 2 h não chama');

-- 3. Chegou a hora (15 min antes): pede pela função normal, com o preço de agora
update ride_schedules set scheduled_for = now() + interval '14 minutes' where id = :'s1';
update ride_settings set base_cents = base_cents + 100, min_cents = min_cents + 100, per_km_cents = per_km_cents + 50 where city_id = :orizona and kind = 'encomenda';
select is(app.run_ride_schedules(), 1, 'chamou 15 min antes');
select is((select status from ride_schedules where id = :'s1'), 'chamada', 'agendamento marcado como chamado');
select ok((select r.kind = 'encomenda' and r.customer_id = :cli and r.status = 'procurando' and r.package ->> 'category' = 'comida'
           and r.contact_name = 'Maria Souza'
           from rides r join ride_schedules s on s.ride_id = r.id where s.id = :'s1'), 'encomenda criada em nome do cliente');
select ok((select r.price_cents > s.estimate_cents from rides r join ride_schedules s on s.ride_id = r.id where s.id = :'s1'), 'preço é o da tabela na hora de chamar');
select is((select count(*)::int from push_outbox where profile_id = :cli and ref = 'agendada:' || :'s1'), 1, 'cliente recebe aviso no celular');
select is(current_setting('request.jwt.claims', true), '', 'não deixa o login do cliente preso no robô');

-- 4. Quando não dá: avisa o motivo
select pg_temp.login(:cli);
select ride_schedule('encomenda', pg_temp.args(), now() + interval '3 hours') as s2 \gset
select pg_temp.logout();
update ride_settings set enabled = false where city_id = :orizona and kind = 'encomenda';
update ride_schedules set scheduled_for = now() + interval '5 minutes' where id = :'s2';
select app.run_ride_schedules();
select is((select status || ' / ' || fail_reason from ride_schedules where id = :'s2'), 'falhou / As encomendas estão desligadas agora na sua cidade', 'falha guarda o motivo');

-- 5. Pedir de novo
select pg_temp.login(:cli);
select is(ride_repeat((select ride_id from ride_schedules where id = :'s1')) ->> 'to_address', 'ad000000-0000-0000-0000-0000000001e2', 'pedir de novo acha o mesmo destino');
select is(ride_repeat((select ride_id from ride_schedules where id = :'s1')) -> 'package' ->> 'description', 'Bolo de aniversário', 'e o mesmo item');

select * from finish();
rollback;
