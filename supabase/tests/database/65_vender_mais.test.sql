-- Lote E: saúde da loja, primeiros passos, de onde vêm os clientes e cupom de volta para clientes sumidos.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(22);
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
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

-- Pedidos de teste lançados direto, com data no passado (o app nunca faz isso; aqui é só para ter histórico)
create or replace function pg_temp.old_order(cust uuid, days_ago int, st public.order_status, hood text default 'Centro') returns uuid language plpgsql as $$
declare oid uuid;
begin
  perform app.as_server();
  insert into public.orders (city_id, store_id, customer_id, address_snapshot, type, status, subtotal_cents, delivery_fee_cents, total_cents, payment_method, created_at)
  values ('c0000000-0000-0000-0000-00000000000a', '5a000000-0000-0000-0000-000000000001', cust, jsonb_build_object('neighborhood', hood, 'street', 'Rua 1'),
          'entrega', st, 3000, 500, 3500, 'pix_online', now() - make_interval(days => days_ago))
  returning id into oid;
  return oid;
end $$;

delete from order_items where order_id in (select id from orders where store_id = :burger);
delete from reviews where store_id = :burger;
delete from orders where store_id = :burger;
delete from coupons where store_id = :burger;
update profiles set full_name = 'Karoline Souza', marketing_consent = true where id = :cli;
update profiles set full_name = 'Gabriel Lima', marketing_consent = false where id = :gabriel;

-- ---------------------------------------------------------------- saúde da loja
select pg_temp.login(:dono);
select is(store_health(:burger)->>'score', null, 'sem pedidos suficientes, a loja ainda não tem nota');
select pg_temp.logout();
select pg_temp.old_order(:cli, 3, 'entregue'), pg_temp.old_order(:cli, 4, 'entregue'), pg_temp.old_order(:cli, 5, 'entregue', 'Vila Nova'),
       pg_temp.old_order(:gabriel, 6, 'entregue'), pg_temp.old_order(:gabriel, 7, 'cancelado_loja');
select pg_temp.login(:dono);
select is((store_health(:burger)->>'orders')::int, 5, 'conta os pedidos dos últimos 30 dias');
select is((store_health(:burger)->>'cancel_pct')::numeric, 20.0, '1 de 5 cancelado pela loja = 20%');
select is((store_health(:burger)->>'score')::int, 60, 'a nota desconta o cancelamento (20% × 2 = 40 pontos)');
select pg_temp.login(:cli);
select throws_ok(format('select store_health(%L)', :burger), null, 'Sem acesso a esta loja', 'cliente não vê a saúde da loja');
select pg_temp.login(:franq_leo);
select throws_ok(format('select store_health(%L)', :burger), null, 'Sem acesso a esta loja', 'franqueado de outra cidade não vê');

-- ---------------------------------------------------------------- primeiros passos
select pg_temp.login(:dono);
select ok((store_first_steps(:burger)->>'first_order')::boolean, 'primeiros passos: já teve pedido entregue');
select ok((store_first_steps(:burger)->>'products')::int > 0, 'primeiros passos: conta os produtos ativos');
select ok(store_first_steps(:burger)::text not like '%@%' and store_first_steps(:burger) ? 'pix_key', 'a chave Pix sai só como sim ou não');
select pg_temp.login(:cli);
select throws_ok(format('select store_first_steps(%L)', :burger), null, 'Sem acesso a esta loja', 'cliente não vê os primeiros passos');

-- ---------------------------------------------------------------- de onde vêm os clientes
select pg_temp.login(:dono);
select is(store_customer_origin(:burger, 30)->'neighborhoods'->0->>'name', 'Centro', 'o bairro que mais compra vem primeiro');
select is((store_customer_origin(:burger, 30)->>'new_customers')::int, 2, 'dois clientes novos no período');
select is((store_customer_origin(:burger, 30)->>'repeat_orders')::int, 2, 'dois pedidos de quem já tinha comprado');
select pg_temp.logout();

-- ---------------------------------------------------------------- clientes sumidos
delete from orders where store_id = :burger;
select pg_temp.old_order(:cli, 45, 'entregue'), pg_temp.old_order(:cli, 50, 'entregue'), pg_temp.old_order(:gabriel, 40, 'entregue');
select pg_temp.login(:dono);
select is((store_lost_customers(:burger)->0->>'customers')::int, 2, 'dois clientes sumidos há mais de 30 dias');
select is((store_lost_customers(:burger)->0->>'reachable')::int, 1, 'só um aceita receber promoções');
select is(store_lost_customers(:burger)->0->'top'->0->>'name', 'Karoline', 'a loja vê só o primeiro nome');
select throws_ok(format('select store_winback_coupon(%L, 30, 80)', :burger), null, 'O desconto vai de 5% a 50%', 'desconto fora do limite é recusado');
select is((store_winback_coupon(:burger, 30, 15, 7)->>'created')::int, 1, 'cria cupom só para quem aceita promoções');
select is((store_winback_coupon(:burger, 30, 15, 7)->>'created')::int, 0, 'não repete enquanto o cupom anterior vale');
select pg_temp.logout();
select is((select count(*)::int from coupons where store_id = :burger and profile_id = :gabriel), 0, 'quem não aceita promoções não recebe cupom');
select ok((select store_share_bp = 10000 and value = 1500 and usage_limit = 1 and profile_id = :cli from coupons where store_id = :burger and rules->>'origin' = 'volta'),
          'o cupom é de 15%, pessoal, de um uso e pago pela loja');
select pg_temp.login(:cli);
select throws_ok(format('select store_winback_coupon(%L, 30, 15, 7)', :burger), null, 'Sem acesso a esta loja', 'cliente não cria cupom da loja');
select pg_temp.logout();

select * from finish();
rollback;
