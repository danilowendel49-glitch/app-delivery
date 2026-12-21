-- Chat do pedido: três conversas separadas, quem lê e quem escreve, e quando fecha.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(18);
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
\set outro_dono '''a0000000-0000-0000-0000-000000000005'''
\set func '''a0000000-0000-0000-0000-000000000014'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set cidade '''a0000000-0000-0000-0000-000000000002'''
\set parceiro '''a0000000-0000-0000-0000-000000000008'''
\set burger '''5a000000-0000-0000-0000-000000000001'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0 where id = :burger;
select format('[{"product_id": "%s", "quantity": 1}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset

select pg_temp.login(:cli);
select place_order(:burger, 'retirada', null, :'itens', 'dinheiro_entrega') ->> 'order_id' as o1 \gset
select pg_temp.logout();

-- 1) Loja e cliente conversam
select pg_temp.login(:cli);
select lives_ok(format($$ select send_order_message(%L, 'loja_cliente', 'Pode tirar a cebola?') $$, :'o1'), 'cliente manda mensagem para a loja');
select pg_temp.login(:dono);
select lives_ok(format($$ select send_order_message(%L, 'loja_cliente', 'Claro, sem cebola!') $$, :'o1'), 'loja responde');
select is((select count(*) from order_messages where order_id = :'o1' and channel = 'loja_cliente'), 2::bigint, 'loja vê as duas mensagens');
select is((select sender_role from order_messages where order_id = :'o1' order by id limit 1), 'cliente', 'quem mandou fica registrado');
select throws_ok(format($$ select send_order_message(%L, 'loja_cliente', '   ') $$, :'o1'), 'P0001', 'Escreva a mensagem', 'mensagem vazia não vai');
select throws_ok(format($$ select send_order_message(%L, 'loja_cliente', %L) $$, :'o1', repeat('a', 501)), 'P0001', 'Mensagem muito longa (até 500 letras)', 'mensagem longa demais não vai');
select throws_ok(format($$ insert into order_messages (order_id, city_id, channel, sender_role, sender_id, body) select %L, city_id, 'loja_cliente', 'loja', %L, 'x' from orders where id = %L $$, :'o1', :dono, :'o1'),
  '42501', null, 'ninguém grava direto na tabela');

-- 2) Quem está de fora não vê nem escreve
select pg_temp.login(:outro_dono);
select is((select count(*) from order_messages where order_id = :'o1'), 0::bigint, 'dono de outra loja não vê');
select throws_ok(format($$ select send_order_message(%L, 'loja_cliente', 'oi') $$, :'o1'), 'P0001', 'Você não participa desta conversa', 'nem escreve');
select pg_temp.login(:parceiro);
select is((select count(*) from order_messages where order_id = :'o1'), 0::bigint, 'entregador não vê a conversa da loja com o cliente');
select throws_ok(format($$ select send_order_message(%L, 'entregador_cliente', 'oi') $$, :'o1'), 'P0001', 'O pedido ainda não tem entregador', 'sem entregador no pedido, a conversa dele não abre');

-- funcionário sem a tela Pedidos não conversa
select pg_temp.login(:dono);
select store_add_staff(:burger, '62900000014');
select role_id as rid from jsonb_to_recordset(store_team(:burger)) as t(role_id uuid, role text) where role = 'loja_funcionario' \gset
select store_set_staff_screens(:'rid', array['cardapio']);
select pg_temp.login(:func);
select is((select count(*) from order_messages where order_id = :'o1'), 0::bigint, 'funcionário sem Pedidos não vê o chat');

-- 3) Com entregador: as conversas dele abrem, separadas
select pg_temp.logout();
update orders set partner_id = :parceiro where id = :'o1';
select pg_temp.login(:parceiro);
select lives_ok(format($$ select send_order_message(%L, 'entregador_cliente', 'Estou chegando') $$, :'o1'), 'entregador fala com o cliente');
select lives_ok(format($$ select send_order_message(%L, 'loja_entregador', 'Já estou na porta') $$, :'o1'), 'entregador fala com a loja');
select is((select count(*) from order_messages where order_id = :'o1'), 2::bigint, 'entregador vê só as conversas dele');
select pg_temp.login(:cli);
select is((select count(*) from order_messages where order_id = :'o1'), 3::bigint, 'cliente vê as conversas com a loja e com o entregador, não a da loja com o entregador');

-- 4) A central lê tudo; o chat fecha quando o pedido termina
select pg_temp.login(:cidade);
select is((select count(*) from order_messages where order_id = :'o1'), 4::bigint, 'a central lê as três conversas');
select pg_temp.logout();
update orders set status = 'cancelado_loja', cancel_reason = 'Teste' where id = :'o1';
select pg_temp.login(:cli);
select throws_ok(format($$ select send_order_message(%L, 'loja_cliente', 'oi?') $$, :'o1'), 'P0001', 'O chat fecha quando o pedido termina', 'pedido encerrado: chat só para leitura');

select pg_temp.logout();
select * from finish();
rollback;
