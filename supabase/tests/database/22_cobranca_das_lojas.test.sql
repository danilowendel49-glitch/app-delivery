-- Cobrança das lojas: vencimento pelo prazo da loja, aviso no vencimento, bloqueio automático no dia
-- seguinte, sem multa nem juros, e a loja volta sozinha quando a central recebe.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(23);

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

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set lanchonete '''5b000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''

delete from payouts;
update stores set status = 'ativa' where id in (:burger, :lanchonete);

-- Vencimento: semanal na segunda seguinte; quinzenal e mensal no último dia do período
insert into payouts (id, city_id, owner_type, owner_id, week, period_end, amount_cents) values
  ('9a000000-0000-0000-0000-000000000001', :orizona, 'loja', :burger, '2030-01-07', '2030-01-13', -5000),
  ('9a000000-0000-0000-0000-000000000002', :orizona, 'loja', :burger, '2030-02-01', '2030-02-15', -3000),
  ('9a000000-0000-0000-0000-000000000003', :orizona, 'loja', :burger, '2030-03-01', '2030-03-31', 4000);
select is((select due_date from payouts where id = '9a000000-0000-0000-0000-000000000001'), '2030-01-14'::date, 'semanal vence na segunda-feira seguinte');
select is((select due_date from payouts where id = '9a000000-0000-0000-0000-000000000002'), '2030-02-15'::date, 'quinzenal vence no dia 15');
select is((select due_date from payouts where id = '9a000000-0000-0000-0000-000000000003'), '2030-03-31'::date, 'mensal vence no fim do mês');
insert into payouts (id, city_id, owner_type, owner_id, week, period_end, amount_cents) values
  ('9a000000-0000-0000-0000-000000000004', :leopoldo, 'loja', :lanchonete, '2020-01-06', '2020-01-12', -2000);
select is((select due_date from payouts where id = '9a000000-0000-0000-0000-000000000004'), app.sp_day(now()),
  'cobrança gerada depois do prazo vence no dia em que foi gerada, nunca antes');
delete from payouts where id = '9a000000-0000-0000-0000-000000000004';

-- Antes do vencimento nada acontece
select is(app.run_store_billing('2030-01-13'), 0, 'antes do vencimento ninguém é bloqueado');
select is((select warned_at from payouts where id = '9a000000-0000-0000-0000-000000000001'), null, 'nem avisado');

-- No vencimento: aviso, sem bloqueio
select is(app.run_store_billing('2030-01-14'), 0, 'no dia do vencimento a loja não é bloqueada');
select ok((select warned_at is not null from payouts where id = '9a000000-0000-0000-0000-000000000001'), 'mas recebe o aviso');
select is((select status::text from stores where id = :burger), 'ativa', 'e continua ativa');
select is((select warned_at from payouts where id = '9a000000-0000-0000-0000-000000000003'), null, 'saldo a favor da loja não é cobrança');

-- No dia seguinte: bloqueio automático (o aviso precisa ter saído em um dia anterior)
select is(app.run_store_billing('2030-01-14'), 0, 'rodar de novo no mesmo dia não bloqueia');
update payouts set warned_at = '2030-01-14 12:00-03' where id = '9a000000-0000-0000-0000-000000000001';
select is(app.run_store_billing('2030-01-15'), 1, 'no dia seguinte ao vencimento a loja é bloqueada');
select is((select status::text || '/' || (billing_blocked_at is not null)::text from stores where id = :burger), 'bloqueada/true', 'bloqueio marcado como automático');
select is((select amount_cents from payouts where id = '9a000000-0000-0000-0000-000000000001'), -5000, 'sem multa e sem juros: o valor não muda');
select is((select status::text from stores where id = :lanchonete), 'ativa', 'loja que não deve nada segue ativa');

-- A loja não tira o próprio bloqueio
select pg_temp.login(:loja);
select throws_ok(format('update stores set billing_blocked_at = null where id = %L', :burger),
  'O bloqueio por cobrança é automático', 'a loja não apaga a marca do bloqueio');
select pg_temp.logout();
select is((select status::text from stores where id = :burger), 'bloqueada', 'e continua bloqueada');

-- A central recebe: a loja volta sozinha
select pg_temp.login(:franq_leo);
select throws_ok('select city_store_charges(''c0000000-0000-0000-0000-00000000000a'')', 'Sem permissão nesta cidade', 'central de outra cidade não vê as cobranças');
select pg_temp.login(:franq);
select is((select count(*)::int from jsonb_array_elements(city_store_charges(:orizona)) r where r->>'state' = 'em_aberto'), 2,
  'a central vê as cobranças da cidade (as duas com vencimento no futuro)');
select city_mark_payouts(array['9a000000-0000-0000-0000-000000000001']::uuid[], 'recebido');
select pg_temp.logout();
select is((select status::text || '/' || (billing_blocked_at is null)::text from stores where id = :burger), 'ativa/true', 'recebida a cobrança, a loja volta sozinha');

-- Fechamento refeito e a dívida sumiu: a loja também volta
update payouts set warned_at = '2030-02-15 12:00-03' where id = '9a000000-0000-0000-0000-000000000002';
select is(app.run_store_billing('2030-02-16'), 1, 'outra cobrança vencida bloqueia de novo');
update payouts set amount_cents = 1500 where id = '9a000000-0000-0000-0000-000000000002';
select is((select status::text from stores where id = :burger), 'ativa', 'o fechamento foi refeito sem dívida e a loja volta');
update payouts set amount_cents = -3000 where id = '9a000000-0000-0000-0000-000000000002';

-- A rede vê por cidade
select pg_temp.login(:rede);
select is((select (r->>'open')::int from jsonb_array_elements(network_charges()) r where r->>'city_id' = :orizona), 1, 'a rede vê a cobrança em aberto que sobrou em Orizona');

select * from finish();
rollback;
