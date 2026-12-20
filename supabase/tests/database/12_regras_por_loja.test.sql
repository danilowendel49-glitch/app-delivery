-- Regras negociadas por loja: comissão por origem, taxa "Não atendido" e prazo de repasse.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(26);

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
-- Pedido de entrega lançado pela central, já com o entregador a caminho do cliente
create or replace function pg_temp.collected(partner uuid) returns uuid language plpgsql as $$
declare o uuid;
begin
  perform pg_temp.login('a0000000-0000-0000-0000-000000000002');
  o := (public.launch_order('5a000000-0000-0000-0000-000000000001', '62 99999-1111', 'Ana Souza', 'entrega',
        neighborhood => (select id from public.neighborhoods where city_id = 'c0000000-0000-0000-0000-00000000000a' order by name limit 1),
        street => 'Rua 5', number => '30', subtotal_cents => 10000, confirmed => true) ->> 'order_id')::uuid;
  perform public.city_assign_partner(o, partner);
  perform pg_temp.login(partner);
  perform public.partner_pickup_order(o);
  perform pg_temp.logout();
  return o;
end $$;

\set loja '''a0000000-0000-0000-0000-000000000004'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set commission_bp = 1200, is_open = true where id = :burger;

-- ---------------------------------------------------------------------------
-- Padrões
-- ---------------------------------------------------------------------------
select is((select unattended_fee_cents from stores where id = :burger), 50, 'taxa "Não atendido" começa em R$ 0,50');
select is((select payout_frequency from stores where id = :burger), 'semanal', 'repasse começa semanal');

-- ---------------------------------------------------------------------------
-- Comissão por origem (app e lançado)
-- ---------------------------------------------------------------------------
update stores set launched_commission_bp = 500 where id = :burger;
select is((select app.commission_bp_for(s, 'app') from stores s where id = :burger), 1200, 'app: 12%');
select is((select app.commission_bp_for(s, 'lancado_loja') from stores s where id = :burger), 500, 'lançado: 5%');
select hasnt_column('public', 'stores', 'comanda_commission_bp', 'comanda ficou fora do app novo');

-- ---------------------------------------------------------------------------
-- Quem altera o quê
-- ---------------------------------------------------------------------------
select pg_temp.login(:loja);
select throws_ok(format($$update stores set unattended_fee_cents = 0 where id = '%s'$$, :burger),
  'Comissão, situação e conta de pagamento da loja só a cidade altera', 'loja não muda a taxa "Não atendido"');
select lives_ok(format($$update stores set payout_frequency = 'quinzenal' where id = '%s'$$, :burger), 'loja escolhe o prazo de repasse');
select throws_ok(format($$update stores set payout_frequency = 'diario' where id = '%s'$$, :burger), '23514', null, 'prazo só semanal, quinzenal ou mensal');
select pg_temp.login(:franq);
select lives_ok(format($$update stores set unattended_fee_cents = 150 where id = '%s'$$, :burger), 'a cidade negocia a taxa com a loja');
select pg_temp.login(:franq_leo);
update stores set unattended_fee_cents = 999 where id = :burger;
select pg_temp.logout();
select is((select unattended_fee_cents from stores where id = :burger), 150, 'outra cidade não mexe na taxa');

-- ---------------------------------------------------------------------------
-- Taxa "Não atendido": entregador já buscou e a loja cancela
-- ---------------------------------------------------------------------------
select pg_temp.collected(:gabriel) as o1 \gset
select pg_temp.login(:loja);
select throws_ok(format($$update orders set status = 'cancelado_loja' where id = '%s'$$, :'o1'),
  'Depois que o entregador buscou o pedido, só a central cancela', 'a loja não cancela sozinha depois da coleta');
select pg_temp.login(:franq);
select city_cancel_order(:'o1', 'Loja avisou que errou o pedido', true);
select pg_temp.logout();
select is((select status::text || ' / ' || unattended_fee_cents from orders where id = :'o1'), 'cancelado_loja / 150',
  'cancelado a pedido da loja depois da coleta: cobra a taxa da loja (valor copiado no pedido)');
select is((select sum(amount_cents)::int from wallet_entries where order_id = :'o1' and owner_id = :gabriel and kind in ('entrega', 'bonus')),
  (select partner_amount_cents from orders where id = :'o1'), 'o entregador já tinha coletado: recebe a corrida');
select is((select count(*)::int from wallet_entries where order_id = :'o1' and kind = 'dinheiro_recebido'), 0, 'e não fica devendo dinheiro que não recebeu');
update stores set unattended_fee_cents = 50 where id = :burger;
select is((select unattended_fee_cents from orders where id = :'o1'), 150, 'mudar a taxa depois não mexe no pedido já cancelado');

-- Cancelado pela central sem ser a pedido da loja: sem taxa
select pg_temp.collected(:gabriel) as o2 \gset
select pg_temp.login(:franq);
select city_cancel_order(:'o2', 'Cliente não estava em casa');
select pg_temp.logout();
select is((select status::text || ' / ' || unattended_fee_cents from orders where id = :'o2'), 'cancelado_sistema / 0', 'cancelamento que não é da loja não cobra taxa');

-- Loja cancela antes da coleta: sem taxa
select pg_temp.login(:franq);
select launch_order(:burger, '62 99999-2222', 'Bia Lima', 'retirada', subtotal_cents => 4000, confirmed => true) ->> 'order_id' as o3 \gset
select city_cancel_order(:'o3', 'Acabou o ingrediente', true);
select is((select status::text || ' / ' || unattended_fee_cents from orders where id = :'o3'), 'cancelado_loja / 0', 'antes da coleta a loja cancela sem taxa');

select pg_temp.logout();
select is((select count(*)::int from wallet_entries where order_id = :'o3'), 0, 'sem coleta, ninguém recebe corrida');

-- ---------------------------------------------------------------------------
-- Períodos de fechamento
-- ---------------------------------------------------------------------------
select is((select p_start || ' a ' || p_end from app.payout_period_closing('semanal', '2026-12-14')), '2026-12-14 a 2026-12-20', 'semanal: segunda a domingo');
select is((select p_start || ' a ' || p_end from app.payout_period_closing('quinzenal', '2026-12-14')), '2026-12-01 a 2026-12-15', 'quinzenal: dias 1 a 15 fecham na semana do dia 15');
select is((select p_start || ' a ' || p_end from app.payout_period_closing('quinzenal', '2026-12-28')), '2026-12-16 a 2026-12-31', 'quinzenal: 16 ao fim do mês');
select is((select count(*)::int from app.payout_period_closing('quinzenal', '2026-12-21')), 0, 'quinzenal: semana sem fechamento');
select is((select p_start || ' a ' || p_end from app.payout_period_closing('mensal', '2027-02-22')), '2027-02-01 a 2027-02-28', 'mensal: mês cheio (fevereiro)');
select is((select count(*)::int from app.payout_period_closing('mensal', '2026-12-14')), 0, 'mensal: só fecha na semana do último dia');

-- A loja escolheu quinzenal: a taxa entra no fechamento da quinzena de hoje
select case when extract(day from app.sp_day(now())) <= 15 then date_trunc('month', app.sp_day(now()))::date + 14
            else (date_trunc('month', app.sp_day(now())) + interval '1 month - 1 day')::date end as fim \gset
select pg_temp.login(:franq);
select city_payouts(:orizona, :'fim') as pay \gset
select pg_temp.logout();
select is((select (s ->> 'amount_cents')::int || ' / ' || (s -> 'details' ->> 'unattended_fee_cents') || ' / ' || (s ->> 'payout_frequency') || ' / ' || (s ->> 'period_end')
           from jsonb_array_elements(:'pay'::jsonb -> 'stores') s where s ->> 'name' like 'Burger%'),
  '-150 / 150 / quinzenal / ' || :'fim', 'sem vendas no período, a loja deve só a taxa; fecha no fim da quinzena');

-- Trocar de prazo não cobra duas vezes o mesmo dia
update stores set payout_frequency = 'semanal' where id = :burger;
select pg_temp.login(:franq);
select city_payouts(:orizona, app.week_of(now()));
select pg_temp.logout();
select is((select coalesce(sum((details ->> 'unattended_fee_cents')::int), 0)::int from payouts where owner_type = 'loja' and owner_id = :burger),
  150, 'depois de trocar o prazo, a taxa continua cobrada uma vez só');

select * from finish();
rollback;
