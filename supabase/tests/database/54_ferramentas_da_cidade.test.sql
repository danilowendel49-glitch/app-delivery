-- Lote 10: vales em andamento no app do entregador, contas a pagar da cidade e lojas pagas juntas.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(34);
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
\set entregador '''a0000000-0000-0000-0000-000000000008'''
\set entregador_leo '''a0000000-0000-0000-0000-000000000009'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set bella '''5a000000-0000-0000-0000-000000000002'''
\set acai '''5a000000-0000-0000-0000-000000000003'''
\set loja_leo '''5b000000-0000-0000-0000-000000000001'''

-- 1. Vales em andamento
select pg_temp.login(:franq);
select city_add_adjustment(:orizona, :entregador, 'vale', 30000, 3, null, 'Vale do pneu') as vale \gset
select pg_temp.login(:entregador);
select is(jsonb_array_length(partner_open_adjustments()), 1, 'entregador vê o vale em andamento');
select is((partner_open_adjustments() -> 0 ->> 'note'), 'Vale do pneu', 'o vale aparece com o nome');
select is((partner_open_adjustments() -> 0 ->> 'remaining_cents')::int, 30000, 'falta descontar o valor todo');
select is((partner_open_adjustments() -> 0 ->> 'remaining_installments')::int, 3, 'faltam 3 parcelas');
-- primeira semana fechada e paga: sai do "falta"
select pg_temp.logout();
insert into payouts (city_id, owner_type, owner_id, week, period_end, amount_cents, status)
select :orizona, 'parceiro', :entregador, a.first_week, a.first_week + 6, -10000, 'cobranca_enviada' from partner_adjustments a where a.id = :'vale';
select pg_temp.login(:entregador);
select is((partner_open_adjustments() -> 0 ->> 'remaining_installments')::int, 2, 'parcela em repasse fechado não conta mais');
select is((partner_open_adjustments() -> 0 ->> 'remaining_cents')::int, 20000, 'falta descontar R$ 200,00');
select pg_temp.login(:entregador_leo);
select is(jsonb_array_length(partner_open_adjustments()), 0, 'outro entregador não vê o vale');
select pg_temp.login(:dono);
select throws_ok('select partner_open_adjustments()', 'P0001', null, 'quem não é entregador não usa');

-- 2. Contas a pagar
select pg_temp.login(:franq);
select city_save_bill(:orizona, null, 'Aluguel da sala', 'aluguel', 'stone', 120000, '2027-01-31', true, null) as conta \gset
select is((select count(*)::int from city_bills where city_id = :orizona), 1, 'franqueado cadastra a conta e vê na lista');
select lives_ok(format($$ select city_pay_bill(%L, true, 'mercado_pago') $$, :'conta'), 'franqueado marca como paga');
select is((select source from city_bills where id = :'conta'), 'mercado_pago', 'guarda de qual conta saiu o pagamento');
select is((select due_date from city_bills where series_id = :'conta' and id <> :'conta'), '2027-02-28'::date,
  'conta que se repete ganha a do mês seguinte (31 vira 28 em fevereiro)');
select lives_ok(format($$ select city_pay_bill(%L, false) $$, :'conta'), 'desfazer o pagamento');
select lives_ok(format($$ select city_pay_bill(%L, true) $$, :'conta'), 'pagar de novo');
select is((select count(*)::int from city_bills where series_id = :'conta'), 2, 'pagar de novo não duplica o mês seguinte');
select throws_ok(format($$ select city_save_bill(%L, %L, 'x', 'aluguel', 'stone', 100, '2027-01-31') $$, :orizona, :'conta'),
  'P0001', 'Conta paga ou cancelada não muda mais', 'conta paga não muda');
select city_save_bill(:orizona, null, 'Conta de luz', 'luz', 'banco', 25000, (now() at time zone 'America/Sao_Paulo')::date - 2, false) as luz \gset
select is((city_bills_alert(:orizona) ->> 'overdue')::int, 1, 'aviso conta a conta vencida');
select throws_ok(format($$ select city_save_bill(%L, null, 'x', 'aluguel', 'stone', 0, '2027-01-31') $$, :orizona),
  '23514', null, 'valor zero não entra');
select pg_temp.login(:operador);
select is((select count(*)::int from city_bills), 0, 'operador não vê as contas do franqueado');
select is(city_bills_alert(:orizona), null, 'operador não recebe o aviso das contas');
select throws_ok(format($$ select city_pay_bill(%L) $$, :'luz'), 'P0001', 'Só o franqueado da cidade pode fazer isso', 'operador não paga conta');
select pg_temp.login(:franq_leo);
select is((select count(*)::int from city_bills), 0, 'outra cidade não vê as contas');

-- 3. Lojas pagas juntas (mesmo dono: Burger e Açaí)
select pg_temp.login(:franq);
select city_save_pay_group(:orizona, null, 'Lojas do Fulano', 'fulano@exemplo.com', 'Fulano de Tal', array[:burger, :acai]::uuid[]) as grupo \gset
select is(jsonb_array_length(city_pay_groups(:orizona) -> 0 -> 'store_ids'), 2, 'grupo criado com 2 lojas');
select throws_ok(format($$ select city_save_pay_group(%L, null, 'Outro', null, null, array[%L, %L]::uuid[]) $$, :orizona, :bella, :acai),
  'P0001', 'Uma das lojas já está em outro grupo', 'loja não fica em dois grupos');
select throws_ok(format($$ select city_save_pay_group(%L, null, 'Misturado', null, null, array[%L, %L]::uuid[]) $$, :orizona, :bella, :loja_leo),
  'P0001', 'Todas as lojas precisam ser desta cidade', 'não junta loja de outra cidade');
select pg_temp.login(:operador);
select is(city_pay_groups(:orizona) -> 0 ->> 'pix_key', null, 'operador vê o grupo sem a chave Pix');
select throws_ok('select count(*) from store_pay_groups', '42501', null, 'tabela de grupos não é lida direto pelo app');

-- Acerto: Burger recebe 500, Açaí deve 150 -> um Pix de 350
select pg_temp.logout();
insert into payouts (city_id, owner_type, owner_id, week, period_end, amount_cents) values
  (:orizona, 'loja', :burger, '2026-11-02', '2026-11-08', 50000),
  (:orizona, 'loja', :acai, '2026-11-02', '2026-11-08', -15000),
  (:orizona, 'loja', :bella, '2026-11-02', '2026-11-08', 7000);
select array_agg(id) as ids from payouts where owner_type = 'loja' and week = '2026-11-02' and owner_id in (:burger, :acai) \gset
select id as bella_payout from payouts where owner_type = 'loja' and week = '2026-11-02' and owner_id = :bella \gset
select pg_temp.login(:franq);
select throws_ok(format($$ select city_settle_pay_group(%L, array[%L]::uuid[]) $$, :'grupo', :'bella_payout'),
  'P0001', 'Algum repasse não é do grupo, já foi resolvido ou o período ainda não fechou', 'loja de fora do grupo não entra no acerto');
select is(city_settle_pay_group(:'grupo', :'ids'::uuid[]), 35000, 'o saldo do grupo desconta a dívida da Açaí (R$ 350,00)');
select is((select string_agg(status, ',' order by amount_cents) from payouts where id = any(:'ids'::uuid[])), 'recebido,pago',
  'quem devia fica quitado e quem tinha a receber fica pago');
select pg_temp.login(:operador);
select throws_ok(format($$ select city_settle_pay_group(%L, array[%L]::uuid[]) $$, :'grupo', :'bella_payout'),
  'P0001', 'Só o franqueado da cidade pode fazer isso', 'operador não acerta o grupo');

-- Subgerente sem a tela Repasses (nem Relatórios) não abre grupos, repasses nem relatórios detalhados
select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
update user_roles set permissions = array['central', 'mapa'] where profile_id = :operador and role = 'cidade_operador' and city_id = :orizona;
select pg_temp.login(:operador);
select throws_ok(format($$ select city_pay_groups(%L) $$, :orizona), 'P0001', null, 'subgerente sem Repasses não vê os grupos');
select throws_ok(format($$ select city_payouts(%L) $$, :orizona), 'P0001', null, 'nem os repasses');
select throws_ok(format($$ select city_reports_detail(%L, current_date - 7, current_date) $$, :orizona), 'P0001', null, 'sem Relatórios não abre o relatório detalhado');

select * from finish();
rollback;
