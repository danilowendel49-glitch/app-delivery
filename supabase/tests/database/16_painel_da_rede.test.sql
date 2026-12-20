-- Painel da rede: só a conta da rede acessa, os números somam todas as cidades e os alertas aparecem por prioridade.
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

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set lanchonete '''5b000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''

-- Todas as lojas abertas o dia todo, para o teste não depender da hora
delete from store_hours;
insert into store_hours (store_id, weekday, opens_at, closes_at) select s.id, d, '00:00', '00:00' from stores s, generate_series(0, 6) d;
update stores set is_open = true, paused_until = null;

-- Quem acessa
select pg_temp.login(:franq);
select throws_ok('select network_overview()', 'Só a conta da rede acessa o painel da rede', 'o franqueado não vê o painel da rede');
select pg_temp.login(:loja);
select throws_ok('select network_overview()', 'Só a conta da rede acessa o painel da rede', 'a loja não vê o painel da rede');
select pg_temp.login(:cli);
select throws_ok('select network_overview()', 'Só a conta da rede acessa o painel da rede', 'o cliente não vê o painel da rede');
select pg_temp.logout();
set local role anon;
select throws_ok('select network_overview()', '42501', null, 'sem login não chama');
reset role;

-- Um pedido em cada cidade (lançados e já aceitos) e um cancelado em Orizona
select pg_temp.login(:franq);
select launch_order(:burger, '62 99999-1111', 'Ana Lima', 'retirada', subtotal_cents => 5000, confirmed => true) ->> 'order_id' as o1 \gset
select launch_order(:burger, '62 99999-2222', 'Beto Dias', 'retirada', subtotal_cents => 3000, confirmed => true) ->> 'order_id' as o2 \gset
select city_cancel_order(:'o2', 'Cliente desistiu');
select pg_temp.login(:franq_leo);
select launch_order(:lanchonete, '62 99999-3333', 'Caio Reis', 'retirada', subtotal_cents => 4000, confirmed => true) ->> 'order_id' as o3 \gset

select pg_temp.login(:rede);
select network_overview() as net \gset
select is((:'net'::jsonb -> 'indicators' ->> 'orders_today')::int, 2, 'pedidos de hoje somam as duas cidades (cancelado não conta)');
select is((:'net'::jsonb -> 'indicators' ->> 'sold_today_cents')::int, 9000, 'faturamento de hoje soma as duas cidades');
select is((:'net'::jsonb -> 'indicators' ->> 'commission_month_cents')::int,
  (select sum(commission_cents)::int from orders where id in (:'o1', :'o3')), 'receita da rede = comissão dos pedidos vendidos');
select is((:'net'::jsonb -> 'indicators' ->> 'cancelled_month')::int, 1, 'um cancelamento no mês');
select is((select (c ->> 'sold_month_cents')::int from jsonb_array_elements(:'net'::jsonb -> 'cities') c where c ->> 'id' = :orizona), 5000, 'Orizona: só o que é dela');
select is((select (c ->> 'sold_month_cents')::int from jsonb_array_elements(:'net'::jsonb -> 'cities') c where c ->> 'id' = :leopoldo), 4000, 'Leopoldo: só o que é dela');
select is((select c -> 'managers' ->> 0 from jsonb_array_elements(:'net'::jsonb -> 'cities') c where c ->> 'id' = :leopoldo), 'Franqueado Leopoldo (teste)', 'responsável local da cidade');
select is(jsonb_array_length(:'net'::jsonb -> 'stores'), (select count(*)::int from stores), 'aba Lojas lista as lojas de todas as cidades');
select is(jsonb_array_length(:'net'::jsonb -> 'alerts'), 0, 'operação normal: nenhum alerta');
select pg_temp.logout();

-- Situações que viram alerta
update stores set is_open = false where id = :lanchonete;
update partners set status = 'em_analise', created_at = now() - interval '45 days' where id = :gabriel;
update stores set status = 'em_analise' where id = '5a000000-0000-0000-0000-000000000002';
select pg_temp.login(:rede);
select network_overview() as net2 \gset
select is((select a ->> 'priority' from jsonb_array_elements(:'net2'::jsonb -> 'alerts') a where a ->> 'kind' = 'loja_fechada' and a ->> 'city_id' = :leopoldo),
  '2', 'loja fechada no horário de funcionamento vira alerta');
select is((select a ->> 'title' from jsonb_array_elements(:'net2'::jsonb -> 'alerts') a where a ->> 'kind' = 'entregador_pendente'),
  'Entregador esperando aprovação há 45 dias', 'entregador pendente há mais de 30 dias vira alerta');
select is((select (:'net2'::jsonb -> 'alerts' -> -1 ->> 'priority')::int), 3, 'os alertas vêm em ordem de prioridade (o de acompanhar por último)');
select pg_temp.logout();

select * from finish();
rollback;
