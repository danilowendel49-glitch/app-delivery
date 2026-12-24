-- Pedido ao vivo na ilha dinâmica do iPhone: quem registra o código, o que vai para a tela (sem dado
-- pessoal) e a fila para a Apple a cada mudança do pedido.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(21);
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
\set cli2 '''a0000000-0000-0000-0000-000000000011'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set ad1 '''ad000000-0000-0000-0000-000000000077'''

insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select :ad1, :cli, :orizona, n.id, 'Rua 5', '30' from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
update stores set prep_minutes = 30 where id = :burger;
-- loja aberta o dia todo, para o teste não depender da hora em que roda
delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, paused_until = null where id = :burger;

select pg_temp.login(:cli);
select (place_order(:burger, 'entrega', :ad1,
  (select jsonb_build_array(jsonb_build_object('product_id', id, 'quantity', 2)) from products where store_id = :burger and name = 'Item simples'),
  'dinheiro_entrega') ->> 'order_id') as oid \gset

-- ---------------------------------------------------------------- registrar o código
select lives_ok(format($$ select register_live_activity('token-da-atividade-0001', %L) $$, :'oid'),
  'o cliente registra a Atividade do próprio pedido');
select lives_ok(format($$ select register_live_activity('token-do-outro-iphone-01', %L) $$, :'oid'),
  'e de outro iPhone dele');
select throws_ok($$ select count(*) from live_activity_tokens $$, '42501', null, 'o app não lê os códigos direto');
select throws_ok($$ select count(*) from live_activity_outbox $$, '42501', null, 'nem a fila');
select pg_temp.logout();

select pg_temp.login(:cli2);
select throws_ok(format($$ select register_live_activity('token-de-outra-pessoa-01', %L) $$, :'oid'),
  'P0001', 'Pedido não encontrado', 'ninguém registra Atividade no pedido de outra pessoa');
select pg_temp.logout();

-- ---------------------------------------------------------------- o que aparece na tela (mesmos casos de live-order.test.ts)
update orders set created_at = '2026-12-22T22:00:00Z' where id = :'oid';
select is((select app.order_live_props(o) - 'orderId' - 'number' from orders o where o.id = :'oid'),
  jsonb_build_object('store', (select name from stores where id = :burger), 'title', 'Recebido',
    'detail', 'O pedido chegou à loja e espera o aceite.', 'eta', '19:40 – 19:50', 'etaLabel', 'Chega entre',
    'step', 1, 'steps', 6, 'icon', 'bag.fill', 'done', false, 'cancelled', false),
  'chegou na loja: etapa 1 de 6, previsão pela hora do pedido (igual ao app)');
select is((select array_agg(k order by k) from jsonb_object_keys((select app.order_live_props(o) from orders o where o.id = :'oid')) k),
  array['cancelled', 'detail', 'done', 'eta', 'etaLabel', 'icon', 'number', 'orderId', 'step', 'steps', 'store', 'title'],
  'não leva endereço, telefone nem código de entrega');

-- ---------------------------------------------------------------- cada mudança entra na fila
select app.as_server();
update orders set status = 'aceito' where id = :'oid';
update order_events set at = '2026-12-22T22:05:00Z' where order_id = :'oid' and status = 'aceito';
select is((select distinct event || ' | ' || (props->>'title') from live_activity_outbox where order_id = :'oid' and ref = 'aceito'),
  'update | Preparando', 'loja aceitou: a ilha muda para Preparando');
select is((select app.order_live_props(o)->>'eta' from orders o where o.id = :'oid'), '19:45 – 19:55',
  'depois do aceite a previsão conta do aceite (igual ao app)');
select is((select count(*)::int from live_activity_outbox where order_id = :'oid' and ref = 'aceito'), 2, 'vai para os dois iPhones');

update orders set status = 'em_preparo' where id = :'oid';
update orders set status = 'pronto' where id = :'oid';
update order_events set at = '2026-12-22T22:20:00Z' where order_id = :'oid' and status = 'pronto';
select is((select app.order_live_props(o)->>'eta' from orders o where o.id = :'oid'), '19:30 – 19:40',
  'pronto: a previsão conta do pronto, igual à tela do pedido');
update orders set status = 'coletado' where id = :'oid';
update order_events set at = '2026-12-22T22:25:00Z' where order_id = :'oid' and status = 'coletado';
select is((select app.order_live_props(o)->>'eta' from orders o where o.id = :'oid'), '19:30 – 19:40',
  'saiu para entrega: 5 a 15 min da coleta, igual à tela do pedido');
select is((select distinct props->>'title' from live_activity_outbox where order_id = :'oid' and ref = 'coletado'), 'Saiu para entrega', 'saiu para entrega');
update orders set partner_at_customer_at = now() where id = :'oid';
select is((select distinct props->>'title' from live_activity_outbox where order_id = :'oid' and ref = 'coletado:porta'), 'Entregador na porta',
  'entregador chegou na porta também atualiza');
update orders set notes = 'outra coisa' where id = :'oid';
select is((select count(*)::int from live_activity_outbox where order_id = :'oid'), 10, 'mudança que não é de etapa não manda nada');
update orders set status = 'entregue' where id = :'oid';
select is((select distinct event || ' | ' || (props->>'done') from live_activity_outbox where order_id = :'oid' and ref = 'entregue'),
  'end | true', 'entregue: a Atividade termina');

-- ---------------------------------------------------------------- o que a função pedido-ao-vivo usa
select set_config('role', 'service_role', true);
select is((select count(*)::int from claim_live_activities(100)), 12, 'o servidor pega a fila');
select is((select count(*)::int from claim_live_activities(100)), 0, 'e não pega a mesma coisa duas vezes');
select finish_live_activity((select id from live_activity_outbox where token = 'token-da-atividade-0001' and ref = 'aceito'), 'falhou', 'BadDeviceToken', true);
select pg_temp.logout();
select is((select count(*)::int from live_activity_tokens where token = 'token-da-atividade-0001'), 0,
  'código que a Apple recusou sai da lista');
select is((select status from live_activity_outbox where token = 'token-da-atividade-0001' and ref = 'aceito'), 'falhou', 'e o envio fica marcado');

select pg_temp.login(:cli);
select unregister_live_activity('token-do-outro-iphone-01');
select pg_temp.logout();
select is((select count(*)::int from live_activity_tokens where token = 'token-do-outro-iphone-01'), 0,
  'ao sair da conta, o celular para de receber');

select * from finish();
rollback;
