-- Loja no celular: resumo do dia (tela "Hoje") e quem pode ver.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(16);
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

\set dono '''a0000000-0000-0000-0000-000000000004'''
\set outro_dono '''a0000000-0000-0000-0000-000000000005'''
\set func '''a0000000-0000-0000-0000-000000000014'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set cidade '''a0000000-0000-0000-0000-000000000002'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

-- Só os pedidos deste teste contam
delete from orders where store_id = :burger;
delete from reviews where store_id = :burger;
delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0 where id = :burger;
select format('[{"product_id": "%s", "quantity": 2}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset
select 2 * price_cents as sub from products where store_id = :burger and name = 'Item simples' \gset

select pg_temp.login(:cli);
select place_order(:burger, 'retirada', null, :'itens', 'dinheiro_entrega') ->> 'order_id' as o1 \gset
select place_order(:burger, 'retirada', null, :'itens', 'dinheiro_entrega') ->> 'order_id' as o2 \gset
select place_order(:burger, 'retirada', null, :'itens', 'dinheiro_entrega') ->> 'order_id' as o3 \gset
select place_order(:burger, 'retirada', null, :'itens', 'dinheiro_entrega') ->> 'order_id' as o4 \gset
select place_order(:burger, 'retirada', null, :'itens', 'dinheiro_entrega') ->> 'order_id' as old \gset
select pg_temp.logout();

-- o1 entregue (aceito 3 min depois, pronto 15 min depois); o2 em preparo; o3 recusado; o4 esperando aceite
update orders set status = 'aceito' where id in (:'o1', :'o2', :'old');
update orders set status = 'em_preparo' where id in (:'o1', :'o2', :'old');
update orders set status = 'pronto' where id in (:'o1', :'old');
update orders set status = 'entregue' where id in (:'o1', :'old');
update orders set status = 'recusado', cancel_reason = 'Loja lotada' where id = :'o3';
update order_events set at = now() - interval '30 minutes' where order_id = :'o1' and status = 'enviado_loja';
update order_events set at = now() - interval '27 minutes' where order_id = :'o1' and status = 'aceito';
update order_events set at = now() - interval '12 minutes' where order_id = :'o1' and status = 'pronto';
-- "old" foi de anteontem: não entra em hoje nem em ontem
update orders set created_at = now() - interval '2 days' where id = :'old';
insert into reviews (city_id, order_id, store_id, customer_id, store_rating) values (:orizona, :'o1', :burger, :cli, 4);
insert into reviews (city_id, order_id, store_id, customer_id, store_rating, created_at) values (:orizona, :'old', :burger, :cli, 1, now() - interval '2 days');

-- ---------------------------------------------------------------------------
-- 1) Quem pode ver
-- ---------------------------------------------------------------------------
select pg_temp.login(:cli);
select throws_ok(format('select store_today(%L)', :burger), 'P0001', 'Sem acesso a esta loja', 'cliente não vê o resumo da loja');
select pg_temp.login(:outro_dono);
select throws_ok(format('select store_today(%L)', :burger), 'P0001', 'Sem acesso a esta loja', 'dono de outra loja não vê');
select pg_temp.login(:dono);
select store_add_staff(:burger, '62900000014');
select pg_temp.login(:func);
select throws_ok(format('select store_today(%L)', :burger), 'P0001', 'Sem acesso a esta loja', 'funcionário sem a tela Dashboard não vê');
select pg_temp.login(:cidade);
select lives_ok(format('select store_today(%L)', :burger), 'a central da cidade vê');

-- ---------------------------------------------------------------------------
-- 2) Números do dia
-- ---------------------------------------------------------------------------
select pg_temp.login(:dono);
select store_today(:burger) as t \gset
select is((:'t'::jsonb ->> 'day')::date, app.sp_day(now()), 'o dia é o de hoje em Brasília');
select is((:'t'::jsonb ->> 'delivered')::int, 1, 'um pedido entregue hoje (o de anteontem fica de fora)');
select is((:'t'::jsonb ->> 'sold_cents')::int, :sub, 'vendido = produtos do pedido entregue');
select is((:'t'::jsonb ->> 'in_progress')::int, 2, 'em andamento: o em preparo e o que espera aceite');
select is((:'t'::jsonb ->> 'cancelled')::int, 1, 'um cancelado');
select is((:'t'::jsonb ->> 'refused')::int, 1, 'e ele foi recusado pela loja');
select is((:'t'::jsonb ->> 'accept_min')::int, 3, 'tempo médio para aceitar');
select is((:'t'::jsonb ->> 'prep_min')::int, 15, 'tempo médio de preparo');
select is((:'t'::jsonb -> 'top_products' -> 0 ->> 'qty')::int, 2, 'produto mais vendido com a quantidade');
select is((:'t'::jsonb ->> 'ratings_today')::int, 1, 'só a nota de hoje conta no dia');
select is((:'t'::jsonb ->> 'low_unanswered')::int, 1, 'nota baixa sem resposta conta de qualquer dia');
select is(jsonb_typeof(:'t'::jsonb -> 'commission_cents'), null, 'o resumo não mostra comissão');

select pg_temp.logout();
select * from finish();
rollback;
