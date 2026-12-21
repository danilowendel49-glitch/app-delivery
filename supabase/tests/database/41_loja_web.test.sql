-- Painel da loja no computador: até quatro segmentos, relatórios e extrato.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(24);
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
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set cidade '''a0000000-0000-0000-0000-000000000002'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''

select id as lanches from segments where city_id = :orizona and name = 'Lanches' \gset
select id as pizza from segments where city_id = :orizona and name = 'Pizza' \gset
select id as acai from segments where city_id = :orizona and name = 'Açaí' \gset
select id as mercado from segments where city_id = :orizona and name = 'Mercado' \gset
select id as farmacia from segments where city_id = :orizona and name = 'Farmácia' \gset
select id as pizza_leo from segments where city_id = :leopoldo and name = 'Pizza' \gset

-- ---------------------------------------------------------------------------
-- 1) Segmentos: o dono escolhe até quatro (o principal e mais três)
-- ---------------------------------------------------------------------------
select pg_temp.login(:dono);
update stores set extra_segment_ids = array[:'pizza', :'acai']::uuid[] where id = :burger;
select is((select cardinality(extra_segment_ids) from stores where id = :burger), 2, 'dono escolhe dois segmentos extras');
select throws_ok(format('update stores set extra_segment_ids = array[%L, %L, %L, %L]::uuid[] where id = %L', :'pizza', :'acai', :'mercado', :'farmacia', :burger),
                 '23514', null, 'mais de quatro segmentos no total não passa');
select throws_ok(format('update stores set extra_segment_ids = array[%L]::uuid[] where id = %L', :'lanches', :burger),
                 'P0001', 'O segmento principal já está escolhido', 'extra igual ao principal não passa');
select throws_ok(format('update stores set extra_segment_ids = array[%L, %L]::uuid[] where id = %L', :'pizza', :'pizza', :burger),
                 'P0001', 'Segmento repetido', 'segmento repetido não passa');
select throws_ok(format('update stores set extra_segment_ids = array[%L]::uuid[] where id = %L', :'pizza_leo', :burger),
                 'P0001', 'Segmento de outra cidade', 'segmento de outra cidade não passa');
select throws_ok(format('update stores set segment_id = null where id = %L', :burger),
                 'P0001', 'Escolha o segmento principal antes dos outros', 'tirar o principal com extras escolhidos não passa');
select pg_temp.logout();
select pg_temp.login(:cli);
select is((select extra_segment_ids from stores where id = :burger), array[:'pizza', :'acai']::uuid[], 'cliente lê os segmentos da loja (filtro do app)');
select pg_temp.logout();

-- ---------------------------------------------------------------------------
-- Pedidos de teste: um entregue com tempos conhecidos, um cancelado com motivo e um com cupom
-- ---------------------------------------------------------------------------
delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0 where id = :burger;
insert into coupons (id, city_id, store_id, code, type, value, store_share_bp) values ('c0c00000-0000-0000-0000-000000000041', :orizona, :burger, 'LOJA41', 'valor', 300, 10000);
select format('[{"product_id": "%s", "quantity": 2}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset

select pg_temp.login(:cli);
select place_order(:burger, 'retirada', null, :'itens', 'dinheiro_entrega') ->> 'order_id' as o1 \gset
select place_order(:burger, 'retirada', null, :'itens', 'dinheiro_entrega') ->> 'order_id' as o2 \gset
select place_order(:burger, 'retirada', null, :'itens', 'dinheiro_entrega', 'LOJA41') ->> 'order_id' as o3 \gset
select pg_temp.logout();

update orders set status = 'aceito' where id in (:'o1', :'o3');
update orders set status = 'em_preparo' where id in (:'o1', :'o3');
update orders set status = 'pronto' where id in (:'o1', :'o3');
update orders set status = 'entregue' where id in (:'o1', :'o3');
update orders set status = 'cancelado_loja', cancel_reason = 'Produto acabou' where id = :'o2';
-- Tempos do pedido 1: aceito 4 min depois de chegar, pronto 20 min depois de aceitar, entregue 6 min depois
update order_events set at = now() - interval '40 minutes' where order_id = :'o1' and status = 'enviado_loja';
update order_events set at = now() - interval '36 minutes' where order_id = :'o1' and status = 'aceito';
update order_events set at = now() - interval '16 minutes' where order_id = :'o1' and status = 'pronto';
insert into order_events (order_id, status, at) values (:'o1', 'coletado', now() - interval '12 minutes');
update order_events set at = now() - interval '6 minutes' where order_id = :'o1' and status = 'entregue';
-- o pedido 3 fica de fora das médias (todos os passos no mesmo instante)
delete from order_events where order_id = :'o3' and status <> 'entregue';
insert into reviews (city_id, order_id, store_id, customer_id, store_rating) values (:orizona, :'o1', :burger, :cli, 2);
insert into reviews (city_id, order_id, store_id, customer_id, store_rating) values (:orizona, :'o3', :burger, :cli, 5);

-- ---------------------------------------------------------------------------
-- 2) Relatórios
-- ---------------------------------------------------------------------------
select pg_temp.login(:cli);
select throws_ok(format('select store_report(%L)', :burger), 'P0001', 'Sem acesso a esta loja', 'cliente não vê os relatórios da loja');
select pg_temp.logout();
select pg_temp.login(:outro_dono);
select throws_ok(format('select store_report(%L)', :burger), 'P0001', 'Sem acesso a esta loja', 'dono de outra loja não vê os relatórios');
select pg_temp.logout();

select sum((app.order_split(o)->>'store_cents')::int) as expected_store from orders o where o.id in (:'o1', :'o3') \gset
select pg_temp.login(:dono);
select store_report(:burger, 30) as rep \gset
select is((:'rep'::jsonb -> 'cancellations' -> 0 ->> 'reason'), 'Produto acabou', 'cancelamento aparece com o motivo');
select is((:'rep'::jsonb -> 'cancellations' -> 0 ->> 'status'), 'cancelado_loja', 'e com quem cancelou');
select is((:'rep'::jsonb -> 'times' ->> 'accept_min')::int, 4, 'tempo para aceitar');
select is((:'rep'::jsonb -> 'times' ->> 'prep_min')::int, 20, 'tempo de preparo (aceite até pronto)');
select is((:'rep'::jsonb -> 'times' ->> 'delivery_min')::int, 6, 'tempo de entrega (coleta até o cliente)');
select is((:'rep'::jsonb -> 'times' ->> 'orders')::int, 2, 'conta os dois pedidos entregues');
select is((:'rep'::jsonb -> 'coupons' -> 0 ->> 'code'), 'LOJA41', 'cupom usado aparece');
select is((:'rep'::jsonb -> 'coupons' -> 0 ->> 'store_cents')::int, 300, 'com o desconto que saiu da loja');
select is((:'rep'::jsonb -> 'ratings' -> 'by_star'), '[0, 1, 0, 0, 1]'::jsonb, 'notas por estrela');
select is((:'rep'::jsonb -> 'ratings' ->> 'low_unanswered')::int, 1, 'nota baixa sem resposta é contada');

-- ---------------------------------------------------------------------------
-- 3) Extrato
-- ---------------------------------------------------------------------------
select store_statement(:burger, app.sp_day(now()) - 1, app.sp_day(now())) as st \gset
select is(jsonb_array_length(:'st'::jsonb -> 'orders'), 2, 'extrato traz os pedidos entregues do período (o cancelado não)');
select is((select sum((x->>'store_cents')::int) from jsonb_array_elements(:'st'::jsonb -> 'orders') x),
          :'expected_store'::bigint,
          'parte da loja no extrato é a mesma conta do repasse');
select is((select x->>'received_by' from jsonb_array_elements(:'st'::jsonb -> 'orders') x where (x->>'id')::uuid = :'o1'), 'loja',
          'retirada: quem recebeu é a loja');
select throws_ok(format('select store_statement(%L, %L, %L)', :burger, '2026-01-01', '2026-12-31'),
                 'P0001', 'Escolha um período de até 62 dias', 'período longo demais não passa');
select pg_temp.logout();
select pg_temp.login(:outro_dono);
select throws_ok(format('select store_statement(%L, %L, %L)', :burger, '2026-12-01', '2026-12-21'),
                 'P0001', 'Sem acesso a esta loja', 'dono de outra loja não vê o extrato');
select pg_temp.logout();

select * from finish();
rollback;
