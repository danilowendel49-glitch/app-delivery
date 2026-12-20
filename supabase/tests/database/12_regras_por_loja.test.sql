-- Regras negociadas por loja: comissão por origem, taxa "Não atendido" e prazo de repasse.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(19);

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
-- Comissão por origem
-- ---------------------------------------------------------------------------
select is((select app.commission_bp_for(s, 'comanda') from stores s where id = :burger), 1200, 'comanda sem regra própria usa a comissão do app');
update stores set launched_commission_bp = 500, comanda_commission_bp = 300 where id = :burger;
select is((select app.commission_bp_for(s, 'app') from stores s where id = :burger), 1200, 'app: 12%');
select is((select app.commission_bp_for(s, 'lancado_loja') from stores s where id = :burger), 500, 'lançado: 5%');
select is((select app.commission_bp_for(s, 'comanda') from stores s where id = :burger), 300, 'comanda: 3%');

-- ---------------------------------------------------------------------------
-- Quem altera o quê
-- ---------------------------------------------------------------------------
select pg_temp.login(:loja);
select throws_ok(format($$update stores set comanda_commission_bp = 0 where id = '%s'$$, :burger),
  'Comissão, situação e conta de pagamento da loja só a cidade altera', 'loja não muda a comissão da comanda');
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

-- A taxa entra como desconto no repasse da semana
select city_payouts(:orizona, app.week_of(now())) as pay \gset
select pg_temp.logout();
select is((select (s -> 'details' ->> 'unattended_fee_cents')::int from jsonb_array_elements(:'pay'::jsonb -> 'stores') s where s ->> 'name' like 'Burger%'),
  150, 'extrato da semana mostra a taxa');
select is((select (s ->> 'amount_cents')::int || ' / ' || (s ->> 'payout_frequency') from jsonb_array_elements(:'pay'::jsonb -> 'stores') s where s ->> 'name' like 'Burger%'),
  '-150 / quinzenal', 'sem vendas na semana, a loja deve só a taxa; a tela mostra o prazo escolhido');

select * from finish();
rollback;
