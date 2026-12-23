-- Dashboard da cidade e da rede refeitos (22/12): quem pode ver, formato da série, números que somam certo
-- e nenhum dado pessoal na resposta.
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

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set leo '''c0000000-0000-0000-0000-00000000000b'''
\set lanche '''5b000000-0000-0000-0000-000000000001'''

create or replace function pg_temp.mk(st public.order_status, cents int, reason text default null) returns uuid language plpgsql as $$
declare oid uuid;
begin
  perform app.as_server();
  insert into public.orders (city_id, store_id, customer_id, address_snapshot, type, status, subtotal_cents, delivery_fee_cents, total_cents,
                             payment_method, cancel_reason)
  values ('c0000000-0000-0000-0000-00000000000b', '5b000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000006',
          jsonb_build_object('neighborhood', 'Bairro Teste 76'), 'entrega', st, cents - 500, 500, cents, 'pix_online', reason)
  returning id into oid;
  return oid;
end $$;

-- Quem pode ver
select pg_temp.login(:franq);
select throws_ok(format($$select city_dashboard_more('%s', '7d')$$, :leo), 'Sem acesso a esta cidade', 'franqueado de Orizona não vê o dashboard de Leopoldo');
select throws_ok($$select network_dashboard_more()$$, 'Só a conta da rede acessa o painel da rede', 'franqueado não vê o dashboard da rede');
select pg_temp.login(:cli);
select throws_ok(format($$select city_dashboard_more('%s', '7d')$$, :leo), 'Sem acesso a esta cidade', 'cliente não vê o dashboard');
select pg_temp.logout();
set local role anon;
select throws_ok(format($$select city_dashboard_more('%s', '7d')$$, :leo), '42501', null, 'sem login nem chama a função');
reset role;

-- Antes dos pedidos novos
select pg_temp.login(:franq_leo);
select city_dashboard_more(:leo, 'hoje') as before \gset
select pg_temp.logout();

select pg_temp.mk('entregue', 4000) as o1 \gset
select pg_temp.mk('em_preparo', 3000) as o2 \gset
select pg_temp.mk('cancelado_loja', 2500, 'Acabou um ingrediente') as o3 \gset
insert into order_items (order_id, product_snapshot, quantity, unit_price_cents, total_cents)
values (:'o1', '{"name": "Produto Teste 76"}', 3, 1000, 3000);

select pg_temp.login(:franq_leo);
select city_dashboard_more(:leo, 'hoje') as after \gset
select city_dashboard_more(:leo, '7d') as week \gset
select city_dashboard_more(:leo, 'mes') as month \gset
select city_dashboard_more(:leo, 'ano') as year \gset
select city_dashboard_more(:leo, 'qualquer') as bad \gset
select pg_temp.logout();

select is(jsonb_array_length(:'after'::jsonb -> 'series'), 24, 'hoje: 24 horas');
select is(jsonb_array_length(:'week'::jsonb -> 'series'), 7, '7 dias: 7 pontos');
select is(jsonb_array_length(:'month'::jsonb -> 'series'),
  extract(day from date_trunc('month', now() at time zone 'America/Sao_Paulo') + interval '1 month' - interval '1 day')::int, 'mês: um ponto por dia do mês');
select is(jsonb_array_length(:'year'::jsonb -> 'series'), 12, '12 meses: 12 pontos');
select is(:'bad'::jsonb ->> 'period', '7d', 'período desconhecido vira 7 dias');

select is(((select sum((p->>'sold')::int) from jsonb_array_elements(:'after'::jsonb -> 'series') p)
        - (select sum((p->>'sold')::int) from jsonb_array_elements(:'before'::jsonb -> 'series') p))::int, 7000,
  'a série soma as vendas novas (entregue + em preparo, cancelado não conta)');
select is(((:'after'::jsonb #>> '{live,preparando}')::int - (:'before'::jsonb #>> '{live,preparando}')::int), 1, 'agora: o pedido em preparo aparece em andamento');
select ok(exists (select 1 from jsonb_array_elements(:'after'::jsonb -> 'cancel_reasons') r where r->>'reason' = 'Acabou um ingrediente'), 'motivo do cancelamento aparece');
select ok(exists (select 1 from jsonb_array_elements(:'after'::jsonb -> 'products') p where p->>'name' = 'Produto Teste 76' and (p->>'qty')::int = 3),
  'mais vendidos vêm do que foi copiado no pedido');
select ok(exists (select 1 from jsonb_array_elements(:'after'::jsonb -> 'neighborhoods') n where n->>'name' = 'Bairro Teste 76' and (n->>'orders')::int = 2),
  'bairros contam só as vendas');
select ok(exists (select 1 from jsonb_array_elements(:'after'::jsonb -> 'stores') s where s->>'name' like 'Lanchonete Leopoldo%' and (s->>'cancelled')::int >= 1),
  'ranking das lojas mostra os cancelados da loja');
select is(jsonb_array_length(:'after'::jsonb -> 'heat'), 7, 'mapa de calor: 7 dias');
select is(jsonb_array_length(:'after'::jsonb -> 'heat' -> 0), 24, 'mapa de calor: 24 horas');
select ok((:'after'::jsonb #>> '{customers,total}')::int >= 1, 'clientes do período contados');
select ok(:'after'::text !~ '\+55|5562|@' and :'after'::text !~ 'customer_id|phone|cpf', 'nenhum telefone, e-mail ou id de cliente na resposta');

-- Rede vê todas as cidades
select pg_temp.login(:rede);
select network_dashboard_more() as net \gset
select pg_temp.logout();
select ok(exists (select 1 from jsonb_array_elements(:'net'::jsonb -> 'cities') c where c->>'name' = 'Leopoldo de Bulhões')
  and jsonb_array_length(:'net'::jsonb -> 'series') = 30, 'rede: cidades lado a lado e 30 dias de série');

select * from finish();
rollback;
