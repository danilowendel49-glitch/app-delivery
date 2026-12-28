-- Metas da cidade por valor e por horário de pico: nascem desligadas, teto de R$ 100, a de valor conta
-- só o ganho das entregas (sem bônus), a de pico conta só entregas dentro do horário, e pagam uma vez só.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(20);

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
-- Entrega do Gabriel que paga R$ 7,00 no total: R$ 6,00 da entrega + R$ 1,00 de bônus
create or replace function pg_temp.deliver_one() returns void language plpgsql as $$
declare o uuid;
begin
  perform app.as_server();
  insert into public.orders (city_id, store_id, customer_id, partner_id, type, status, subtotal_cents, delivery_fee_cents,
                             total_cents, payment_method, address_snapshot, partner_amount_cents, partner_bonus_cents)
  values ('c0000000-0000-0000-0000-00000000000a', '5a000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000006',
          'a0000000-0000-0000-0000-000000000008', 'entrega', 'coletado', 3490, 500, 3990, 'cartao_entrega', '{"neighborhood": "Centro"}', 700, 100)
  returning id into o;
  update public.orders set status = 'entregue' where id = o;
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

-- Só as metas deste teste valem
update partner_goals set active = false;
-- O que o Gabriel já tinha de entregas hoje no banco de teste não entra na conta do teste
delete from wallet_entries where owner_id = :gabriel and kind in ('entrega', 'meta');

-- Regras do cadastro
select throws_ok($$ insert into partner_goals (city_id, title, kind, period, target, bonus_cents)
  values ('c0000000-0000-0000-0000-00000000000a', 'x', 'ganhos', 'dia', 5000, 10001) $$, '23514', null, 'bônus acima de R$ 100 é recusado na meta por valor');
select throws_ok($$ insert into partner_goals (city_id, title, kind, period, target, bonus_cents, from_time, until_time)
  values ('c0000000-0000-0000-0000-00000000000a', 'x', 'pico', 'dia', 3, 10001, '18:00', '22:00') $$, '23514', null, 'bônus acima de R$ 100 é recusado na meta de pico');
select throws_ok($$ insert into partner_goals (city_id, title, kind, period, target, bonus_cents)
  values ('c0000000-0000-0000-0000-00000000000a', 'x', 'ganhos', 'dia', 500, 1000) $$, '23514', null, 'meta por valor abaixo de R$ 10 é recusada');
select throws_ok($$ insert into partner_goals (city_id, title, kind, period, target, bonus_cents, until_time)
  values ('c0000000-0000-0000-0000-00000000000a', 'x', 'pico', 'dia', 3, 1000, '22:00') $$, '23514', null, 'meta de pico sem começo do horário é recusada');
select throws_ok($$ insert into partner_goals (city_id, title, kind, period, target, bonus_cents, from_time, until_time)
  values ('c0000000-0000-0000-0000-00000000000a', 'x', 'pico', 'semana', 3, 1000, '18:00', '22:00') $$, '23514', null, 'meta de pico é sempre do dia');
select throws_ok($$ insert into partner_goals (city_id, title, kind, period, target, bonus_cents)
  values ('c0000000-0000-0000-0000-00000000000a', 'x', 'horas', 'dia', 3, 1000) $$, '23514', null, 'tipo desconhecido é recusado');
select lives_ok($$ insert into partner_goals (city_id, title, period, target, bonus_cents)
  values ('c0000000-0000-0000-0000-00000000000a', 'antiga', 'dia', 500, 20000) $$, 'meta de entregas antiga segue sem teto novo');
select is((select active from partner_goals where title = 'antiga'), true, 'meta de entregas antiga segue nascendo ligada');
update partner_goals set active = false where title = 'antiga';

-- Valor: R$ 12,00 em entregas no dia paga R$ 100,00. Pico dentro do horário e pico fora do horário.
insert into partner_goals (id, city_id, title, kind, period, target, bonus_cents, active) values
  ('90000000-0000-0000-0000-000000000001', :orizona, 'R$ 12,00 em entregas no dia', 'ganhos', 'dia', 1200, 10000, true);
insert into partner_goals (id, city_id, title, kind, period, target, bonus_cents, from_time, until_time, active) values
  ('90000000-0000-0000-0000-000000000002', :orizona, '2 entregas no pico', 'pico', 'dia', 2, 1500, '00:00', '23:59:59', true),
  ('90000000-0000-0000-0000-000000000003', :orizona, '1 entrega fora de hora', 'pico', 'dia', 1, 1500,
   case when (now() at time zone 'America/Sao_Paulo')::time < '12:00' then '12:00'::time else '00:00'::time end,
   case when (now() at time zone 'America/Sao_Paulo')::time < '12:00' then '23:59:59'::time else '11:59:59'::time end, true);
select is((select count(*)::int from partner_goals where id::text like '90000000-%' and active), 0, 'os tipos novos nascem desligados, mesmo pedindo ligado');

-- Desligada não paga
select pg_temp.deliver_one();
select is((select count(*)::int from wallet_entries where owner_id = :gabriel and kind = 'meta'), 0, 'meta desligada não paga');

-- Quem não é o franqueado não liga a meta
select pg_temp.login(:gabriel);
update partner_goals set active = true where id::text like '90000000-%';
select pg_temp.logout();
select is((select count(*)::int from partner_goals where id::text like '90000000-%' and active), 0, 'entregador não liga meta da cidade');

update partner_goals set active = true where id::text like '90000000-%';

-- 2ª entrega: R$ 12,00 de entregas (os R$ 2,00 de bônus não contam) e 2 entregas no pico
select pg_temp.login(:gabriel);
select is((select (g ->> 'done')::int from jsonb_array_elements(partner_goals_progress() -> 'goals') g where g ->> 'kind' = 'ganhos'), 600,
  'meta por valor conta só o ganho da entrega, sem o bônus');
select pg_temp.logout();
select pg_temp.deliver_one();
select is((select amount_cents from wallet_entries where owner_id = :gabriel and ref like 'meta:90000000-0000-0000-0000-000000000001:%'), 10000,
  'meta por valor paga o bônus ao bater');
select is((select amount_cents from wallet_entries where owner_id = :gabriel and ref like 'meta:90000000-0000-0000-0000-000000000002:%'), 1500,
  'meta de pico paga com as entregas dentro do horário');
select is((select count(*)::int from wallet_entries where owner_id = :gabriel and ref like 'meta:90000000-0000-0000-0000-000000000003:%'), 0,
  'entrega fora do horário não conta para a meta de pico');

-- O bônus da meta não entra na conta da meta por valor, e nada paga duas vezes
select pg_temp.deliver_one();
select is((select count(*)::int from wallet_entries where owner_id = :gabriel and kind = 'meta'), 2, 'cada meta paga uma vez só no dia');
select is((select coalesce(sum(amount_cents), 0)::int from wallet_entries where owner_id = :gabriel and kind = 'meta'), 11500,
  'total pago em metas não passa do combinado');

select pg_temp.login(:gabriel);
select is((select (g ->> 'done')::int from jsonb_array_elements(partner_goals_progress() -> 'goals') g where g ->> 'kind' = 'ganhos'), 1800,
  'progresso da meta por valor não soma bônus nem meta paga');
select is((select (g ->> 'paid')::boolean from jsonb_array_elements(partner_goals_progress() -> 'goals') g where g ->> 'kind' = 'ganhos'), true,
  'app mostra a meta por valor como paga');
select is((select (g ->> 'done')::int from jsonb_array_elements(partner_goals_progress() -> 'goals') g where g ->> 'title' = '1 entrega fora de hora'), 0,
  'app mostra zero na meta de pico fora do horário');
select pg_temp.logout();

select * from finish();
rollback;
