-- Copiloto da central: só a equipe da cidade do chamado lê o contexto; desligado por padrão; limite por dia;
-- o contexto não leva telefone, endereço nem código de entrega; registro de uso só pelo servidor.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(14);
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
\set ori '''c0000000-0000-0000-0000-00000000000a'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set tk '''7c000000-0000-0000-0000-000000000001'''

set local session_replication_role = replica;
insert into orders (id, city_id, store_id, customer_id, type, status, subtotal_cents, delivery_fee_cents, total_cents, payment_method, address_snapshot)
values ('0d000000-0000-0000-0000-000000000089', :ori, :burger, :cli, 'entrega', 'entregue', 2000, 500, 2500, 'cartao_entrega', '{"street":"Rua Secreta 123"}');
insert into order_items (order_id, product_snapshot, quantity, unit_price_cents, total_cents)
values ('0d000000-0000-0000-0000-000000000089', '{"name":"X-Teste"}', 2, 1000, 2000);
set local session_replication_role = origin;
insert into support_tickets (id, city_id, author_id, order_id, category, subject, body)
values (:tk, :ori, :cli, '0d000000-0000-0000-0000-000000000089', 'problema', 'Cliente · pedido: Item errado', 'Veio sem a batata.');
update cities set rules = rules - 'ai_copilot_enabled' - 'ai_copilot_daily_limit';

-- 1. Quem pode
select pg_temp.login(:cli);
select throws_ok(format('select support_ai_context(%L)', :tk), '42501', null, 'o cliente não lê o contexto do copiloto, nem do próprio chamado');
select pg_temp.login(:dono);
select throws_ok(format('select support_ai_context(%L)', :tk), '42501', null, 'a loja não lê');
select pg_temp.login(:franq_b);
select throws_ok(format('select support_ai_context(%L)', :tk), '42501', null, 'a equipe de outra cidade não lê');
select pg_temp.login(:operador);
select is(support_ai_context(:tk) ->> 'code', 'desligado', 'nasce desligado na cidade');
select pg_temp.logout();
update cities set rules = rules || '{"ai_copilot_enabled":1,"ai_copilot_daily_limit":2}' where id = :ori;

-- 2. O que vai para a IA
select split_part(full_name, ' ', 1) as primeiro from profiles where id = :cli \gset
select pg_temp.login(:operador);
select support_ai_context(:tk) as c \gset
select is(:'c'::jsonb -> 'ticket' ->> 'body', 'Veio sem a batata.', 'leva o texto do chamado');
select is(:'c'::jsonb -> 'ticket' ->> 'author_first_name', :'primeiro', 'só o primeiro nome de quem abriu');
select is(:'c'::jsonb -> 'order' -> 'items' -> 0 ->> 'name', 'X-Teste', 'leva os itens do pedido');
select is(:'c'::jsonb -> 'order' ->> 'status', 'entregue', 'e a situação');
select ok(:'c'::text !~* 'delivery_code|address|Rua Secreta|phone|cpf|email', 'sem endereço, código de entrega nem contato');
select is(:'c'::jsonb ->> 'city', 'Orizona', 'diz a cidade');

-- 3. Registro de uso e limite
select throws_ok(format($$select ai_usage_log(%L, %L, 'copiloto', 'teste', 1, 1)$$, :ori, :operador), '42501', null, 'o app não registra uso');
select throws_ok(format($$insert into ai_usage (city_id, kind) values (%L, 'copiloto')$$, :ori), '42501', null, 'nem grava direto na tabela');
select pg_temp.logout();
select ai_usage_log(:ori, :operador, 'copiloto', 'teste', 10, 5);
select ai_usage_log(:ori, :operador, 'copiloto', 'teste', 10, 5);
select pg_temp.login(:operador);
select is(support_ai_context(:tk) ->> 'code', 'limite', 'passou do limite do dia, para');
select is((select count(*)::int from ai_usage where city_id = :ori), 2, 'a equipe da cidade vê o uso');
select pg_temp.logout();

select * from finish();
rollback;
