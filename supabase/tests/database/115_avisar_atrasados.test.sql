-- Avisar de uma vez os clientes atrasados (decisão do Danilo, 24/12: só a mensagem): só quem passou da
-- previsão recebe, uma vez por pedido, com a nova previsão; outra cidade e a loja não disparam.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(12);

create or replace function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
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
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set atrasado '''0d000000-0000-0000-0000-000000000151'''
\set no_prazo '''0d000000-0000-0000-0000-000000000152'''
\set esperando '''0d000000-0000-0000-0000-000000000153'''

-- Um pedido aceito há 2 horas (passou da previsão) e outro aceito agora (no prazo)
insert into orders (id, city_id, store_id, customer_id, status, type, payment_method, subtotal_cents, delivery_fee_cents, total_cents)
values (:atrasado, :orizona, :burger, :cli, 'em_preparo', 'retirada', 'dinheiro_entrega', 3300, 0, 3300),
       (:no_prazo, :orizona, :burger, :cli, 'em_preparo', 'retirada', 'dinheiro_entrega', 3300, 0, 3300),
       (:esperando, :orizona, :burger, :cli, 'pronto', 'retirada', 'dinheiro_entrega', 3300, 0, 3300);
insert into order_events (order_id, status, at) values (:atrasado, 'aceito', now() - interval '2 hours'), (:no_prazo, 'aceito', now()),
  (:esperando, 'aceito', now() - interval '2 hours');

select ok(exists (select 1 from app.late_orders(:orizona) o where o.id = :atrasado), 'o pedido de 2 horas atrás está atrasado');
select ok(not exists (select 1 from app.late_orders(:orizona) o where o.id = :no_prazo), 'o pedido de agora está no prazo');
select ok(not exists (select 1 from app.late_orders(:orizona) o where o.id = :esperando), 'retirada pronta esperando o cliente não conta como atraso');

-- Quem pode avisar
select pg_temp.login(:loja);
select throws_ok(format('select city_notify_late(%L)', :orizona), null, 'a loja não avisa em massa');
select pg_temp.login(:franq_leo);
select throws_ok(format('select city_notify_late(%L)', :orizona), null, 'outra cidade não avisa aqui');

select pg_temp.login(:franq);
select ok(city_late_pending(:orizona) >= 1, 'a Central vê quantos atrasados faltam avisar');
select ok((city_notify_late(:orizona) ->> 'sent')::int >= 1, 'o gestor avisa os atrasados de uma vez');
select is(city_late_pending(:orizona), 0, 'depois de avisar, não falta ninguém');
select is((city_notify_late(:orizona) ->> 'sent')::int, 0, 'apertar de novo não manda o aviso duas vezes');
select pg_temp.logout();

select ok((select message from campaign_sends where ref = 'atraso:' || :atrasado) ~ 'nova previsão é até [0-9]{2}:[0-9]{2}',
  'a mensagem traz a nova previsão');
select is((select count(*)::int from campaign_sends where ref = 'atraso:' || :no_prazo), 0, 'quem está no prazo não recebe');
select ok(exists (select 1 from audit_log where action = 'avisar_atrasados' and city_id = :orizona), 'fica registrado quem avisou');

select * from finish();
rollback;
