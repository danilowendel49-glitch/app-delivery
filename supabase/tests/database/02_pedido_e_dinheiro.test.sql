-- Regras do pedido e do dinheiro no banco: linha do tempo, mudanças de status e valores protegidos.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(12);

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

\set pedido '''0d000000-0000-0000-0000-00000000000a'''
\set loja_ori '''a0000000-0000-0000-0000-000000000004'''
\set ent_ori '''a0000000-0000-0000-0000-000000000008'''
\set cli_ori '''a0000000-0000-0000-0000-000000000006'''

select is((select count(*) from order_events where order_id = :pedido)::int, 1, 'pedido criado já tem o primeiro evento na linha do tempo');

select throws_ok(
  $$insert into orders (city_id, store_id, customer_id, subtotal_cents, delivery_fee_cents, total_cents, payment_method)
    values ('c0000000-0000-0000-0000-00000000000a', '5a000000-0000-0000-0000-000000000001',
            'a0000000-0000-0000-0000-000000000006', 3490, 500, 9999, 'pix_online')$$,
  '23514', null, 'total diferente de subtotal + taxas - desconto é recusado');

select pg_temp.login(:loja_ori);
select throws_ok(
  $$update orders set status = 'entregue' where id = '0d000000-0000-0000-0000-00000000000a'$$,
  null, null, 'loja não pula etapas (criado -> entregue)');
select throws_ok(
  $$update orders set status = 'enviado_loja' where id = '0d000000-0000-0000-0000-00000000000a'$$,
  'Este status só o sistema altera', 'loja não marca o pedido como enviado (isso é do sistema, depois do pagamento)');
select pg_temp.logout();
update orders set status = 'enviado_loja' where id = '0d000000-0000-0000-0000-00000000000a';
select pg_temp.login(:loja_ori);
select lives_ok(
  $$update orders set status = 'aceito' where id = '0d000000-0000-0000-0000-00000000000a'$$, 'loja aceita o pedido');
select is((select count(*) from order_events where order_id = :pedido)::int, 3, 'cada mudança de status grava um evento');
select is((select by_profile from order_events where order_id = :pedido order by id desc limit 1),
  :loja_ori::uuid, 'o evento registra quem mudou');
select throws_ok(
  $$update orders set total_cents = 1, subtotal_cents = 1, delivery_fee_cents = 0 where id = '0d000000-0000-0000-0000-00000000000a'$$,
  null, null, 'loja não altera valores do pedido');
select throws_ok(
  $$update orders set city_id = 'c0000000-0000-0000-0000-00000000000b' where id = '0d000000-0000-0000-0000-00000000000a'$$,
  null, null, 'pedido não muda de cidade');
select lives_ok($$update orders set status = 'em_preparo' where id = '0d000000-0000-0000-0000-00000000000a'$$, 'em preparo');
select lives_ok($$update orders set status = 'pronto', partner_id = 'a0000000-0000-0000-0000-000000000008' where id = '0d000000-0000-0000-0000-00000000000a'$$, 'pronto e com entregador');
select pg_temp.logout();

select pg_temp.login(:ent_ori);
select throws_ok(
  $$update orders set status = 'cancelado_loja' where id = '0d000000-0000-0000-0000-00000000000a'$$,
  null, null, 'entregador não cancela pedido pela loja');
select pg_temp.logout();

select * from finish();
rollback;
