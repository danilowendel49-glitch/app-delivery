-- Resumo da semana com IA: só a equipe da cidade lê os números; desligado por padrão; limite por dia;
-- o que vai para a IA são números da cidade, sem dado de cliente nem de entregador.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(11);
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

\set cli '''a0000000-0000-0000-0000-000000000006'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set franq_b '''a0000000-0000-0000-0000-000000000003'''
\set dono '''a0000000-0000-0000-0000-000000000004'''
\set entregador '''a0000000-0000-0000-0000-000000000008'''
\set ori '''c0000000-0000-0000-0000-00000000000a'''
\set burger '''5a000000-0000-0000-0000-000000000001'''

set local session_replication_role = replica;
insert into orders (id, city_id, store_id, customer_id, partner_id, type, status, subtotal_cents, delivery_fee_cents, total_cents, payment_method, address_snapshot)
values ('0d000000-0000-0000-0000-000000000941', :ori, :burger, :cli, :entregador, 'entrega', 'entregue', 2000, 500, 2500, 'pix_online',
        '{"street":"Rua Secreta 123","neighborhood":"Bairro do Teste"}');
insert into order_items (order_id, product_snapshot, quantity, unit_price_cents, total_cents)
values ('0d000000-0000-0000-0000-000000000941', '{"name":"X-Resumo"}', 2, 1000, 2000);
set local session_replication_role = origin;
update cities set rules = rules - 'ai_report_enabled' - 'ai_report_daily_limit';
delete from ai_usage where kind = 'resumo';

-- 1. Quem pode
select pg_temp.login(:cli);
select throws_ok(format('select week_ai_context(%L)', :ori), 'P0001', 'Sem acesso a esta cidade', 'o cliente não lê os números da cidade');
select pg_temp.login(:dono);
select throws_ok(format('select week_ai_context(%L)', :ori), 'P0001', 'Sem acesso a esta cidade', 'a loja não lê');
select pg_temp.login(:entregador);
select throws_ok(format('select week_ai_context(%L)', :ori), 'P0001', 'Sem acesso a esta cidade', 'o entregador não lê');
select pg_temp.login(:franq_b);
select throws_ok(format('select week_ai_context(%L)', :ori), 'P0001', 'Sem acesso a esta cidade', 'a equipe de outra cidade não lê');
select pg_temp.login(:operador);
select is(week_ai_context(:ori) ->> 'code', 'desligado', 'nasce desligado na cidade');
select pg_temp.logout();
update cities set rules = rules || '{"ai_report_enabled":1,"ai_report_daily_limit":2}' where id = :ori;

-- 2. O que vai para a IA
select pg_temp.login(:operador);
select week_ai_context(:ori) as ctx \gset
select pg_temp.logout();
select ok((:'ctx'::jsonb ->> 'orders')::int >= 1 and (:'ctx'::jsonb ->> 'sold_cents')::int >= 2500, 'traz os pedidos e o vendido da semana');
select ok(:'ctx'::jsonb -> 'products' @> '[{"name":"X-Resumo"}]' or jsonb_array_length(:'ctx'::jsonb -> 'products') = 5, 'traz os mais vendidos');
select ok(:'ctx' !~* 'secreta|customer_id|partner_id|phone|cpf|email|delivery_code|pix_key', 'sem endereço, telefone, documento nem identificação de pessoa');
select is(:'ctx'::jsonb ->> 'city', (select name from cities where id = :ori), 'os números são da cidade pedida');

-- 3. Limite por dia e registro só pelo servidor
select ai_usage_log(:ori, :operador, 'resumo', 'teste', 10, 10);
select ai_usage_log(:ori, :operador, 'resumo', 'teste', 10, 10);
select pg_temp.login(:operador);
select is(week_ai_context(:ori) ->> 'code', 'limite', 'passou do limite do dia, não escreve mais');
select throws_ok(format('select ai_usage_log(%L, %L, ''resumo'', ''x'', 1, 1)', :ori, :operador), '42501', null, 'o painel não registra uso por conta própria');
select pg_temp.logout();

select * from finish();
rollback;
