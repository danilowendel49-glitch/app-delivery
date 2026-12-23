-- Resposta de avaliação com IA: só a equipe da loja lê o contexto; desligado por padrão; limite por pessoa;
-- o contexto não leva nome, telefone nem endereço do cliente.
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
\set dono '''a0000000-0000-0000-0000-000000000004'''
\set dono_leo '''a0000000-0000-0000-0000-000000000005'''
\set ori '''c0000000-0000-0000-0000-00000000000a'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set ped '''0d000000-0000-0000-0000-000000000091'''
\set rv '''4e000000-0000-0000-0000-000000000091'''

set local session_replication_role = replica;
insert into orders (id, city_id, store_id, customer_id, type, status, subtotal_cents, delivery_fee_cents, total_cents, payment_method, address_snapshot)
values (:ped, :ori, :burger, :cli, 'entrega', 'entregue', 2000, 500, 2500, 'cartao_entrega', '{"street":"Rua Secreta 123"}');
insert into order_items (order_id, product_snapshot, quantity, unit_price_cents, total_cents)
values (:ped, '{"name":"X-Teste"}', 2, 1000, 2000);
insert into reviews (id, city_id, order_id, store_id, customer_id, store_rating, comment)
values (:rv, :ori, :ped, :burger, :cli, 2, 'Chegou frio.');
set local session_replication_role = origin;
update cities set rules = rules - 'ai_store_enabled' - 'ai_store_daily_limit';

-- 1. Quem pode
select pg_temp.login(:cli);
select throws_ok(format('select review_ai_context(%L)', :rv), '42501', null, 'o cliente não lê o contexto, nem da própria avaliação');
select is(store_ai_enabled(:burger), false, 'quem não é da loja não sabe se está ligado');
select pg_temp.login(:dono_leo);
select throws_ok(format('select review_ai_context(%L)', :rv), '42501', null, 'loja de outra cidade não lê');
set local role anon;
select throws_ok(format('select review_ai_context(%L)', :rv), '42501', null, 'sem login não lê');

-- 2. Desligado por padrão
select pg_temp.login(:dono);
select is(review_ai_context(:rv) ->> 'code', 'desligado', 'nasce desligado na cidade');
select is(store_ai_enabled(:burger), false, 'a loja vê que está desligado');
select pg_temp.logout();
update cities set rules = rules || '{"ai_store_enabled": 1, "ai_store_daily_limit": 2}' where id = :ori;

-- 3. O que vai para a IA
select pg_temp.login(:dono);
select is(store_ai_enabled(:burger), true, 'ligado, a loja vê o botão');
select is(review_ai_context(:rv) ->> 'rating', '2', 'leva a nota');
select is(review_ai_context(:rv) -> 'items' -> 0 ->> 'name', 'X-Teste', 'leva os itens do pedido');
select ok(review_ai_context(:rv)::text !~* 'secreta|customer|phone|full_name', 'não leva endereço, nome nem telefone do cliente');

-- 4. Limite por pessoa
select pg_temp.logout();
select ai_usage_log(:ori, :dono, 'avaliacao', 'teste', 1, 1);
select ai_usage_log(:ori, :dono, 'avaliacao', 'teste', 1, 1);
select pg_temp.login(:dono);
select is(review_ai_context(:rv) ->> 'code', 'limite', 'passou do limite do dia, responde à mão');
select pg_temp.logout();

select * from finish();
rollback;
