-- Relatórios da cidade: só a central da própria cidade lê; números batem com pedidos conhecidos.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;


select plan(17);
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
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''
\set burger '''5a000000-0000-0000-0000-000000000001'''

select (now() at time zone 'America/Sao_Paulo')::date as hoje \gset

select pg_temp.login(:loja);
select throws_ok(format('select city_reports(%L, %L, %L)', :orizona, :'hoje', :'hoje'), 'Sem permissão nesta cidade', 'a loja não vê os relatórios da cidade');
select pg_temp.login(:cli);
select throws_ok(format('select city_reports(%L, %L, %L)', :orizona, :'hoje', :'hoje'), 'Sem permissão nesta cidade', 'o cliente não vê');
select pg_temp.login(:franq_leo);
select throws_ok(format('select city_reports(%L, %L, %L)', :orizona, :'hoje', :'hoje'), 'Sem permissão nesta cidade', 'a central de outra cidade não vê');
select pg_temp.logout();
set local role anon;
select throws_ok(format('select city_reports(%L, %L, %L)', :orizona, :'hoje', :'hoje'), '42501', null, 'sem login não chama');
reset role;

-- Base conhecida: pedidos antigos saem do período; dois vendidos e um cancelado hoje em Orizona
update orders set created_at = now() - interval '6 months';
select pg_temp.login(:franq);
select launch_order(:burger, '62 99999-1111', 'Ana Lima', 'retirada', subtotal_cents => 5000, confirmed => true) ->> 'order_id' as o1 \gset
select launch_order(:burger, '62 99999-1111', 'Ana Lima', 'retirada', subtotal_cents => 3000, confirmed => true) ->> 'order_id' as o2 \gset
select launch_order(:burger, '62 99999-2222', 'Beto Dias', 'retirada', subtotal_cents => 2000, confirmed => true) ->> 'order_id' as o3 \gset
select city_cancel_order(:'o3', 'Cliente desistiu');

select throws_ok(format('select city_reports(%L, %L, %L)', :orizona, :'hoje', (:'hoje'::date - 1)), 'Período inválido', 'data final antes da inicial é recusada');
select throws_ok(format('select city_reports(%L, %L, %L)', :orizona, (:'hoje'::date - 200), :'hoje'), 'Escolha um período de até 3 meses', 'período longo demais é recusado');

select city_reports(:orizona, :'hoje', :'hoje') as r \gset
select is((:'r'::jsonb #>> '{totals,orders}')::int, 2, 'dois pedidos vendidos no período');
select is((:'r'::jsonb #>> '{totals,sold_cents}')::int,
  (select sum(total_cents)::int from orders where id in (:'o1', :'o2')), 'o valor vendido é a soma dos dois');
select is((:'r'::jsonb #>> '{totals,commission_cents}')::int,
  (select sum(commission_cents)::int from orders where id in (:'o1', :'o2')), 'a comissão é a soma dos dois');
select is((:'r'::jsonb #>> '{totals,lost}')::int, 1, 'um pedido cancelado');
select is((:'r'::jsonb #>> '{totals,lost_cents}')::int, (select total_cents from orders where id = :'o3'), 'com o valor perdido certo');
select is(jsonb_array_length(:'r'::jsonb -> 'days'), 1, 'um dia só no período');
select is((:'r'::jsonb #>> '{stores,0,orders}')::int, 2, 'a loja aparece com os dois pedidos');
select is((:'r'::jsonb #>> '{cancellations,0,reason}'), 'Central: Cliente desistiu', 'o motivo do cancelamento aparece');
select is((select sum((p->>'orders')::int)::int from jsonb_array_elements(:'r'::jsonb -> 'payments') p), 2, 'formas de pagamento somam os pedidos vendidos');
select ok(:'r'::text !~ '99999-1111' and :'r'::text !~ 'Ana Lima', 'nome e telefone do cliente não saem no relatório');

select pg_temp.login(:franq_leo);
select city_reports(:leopoldo, :'hoje', :'hoje') as l \gset
select is((:'l'::jsonb #>> '{totals,orders}')::int, 0, 'nada de uma cidade aparece na outra');

select * from finish();
rollback;
