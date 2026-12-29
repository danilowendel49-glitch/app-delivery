-- Pedido que passou do tempo de aceite (29/12): a loja não aceita mais; pode perguntar ao cliente no app se ele
-- ainda quer (Sim entra em preparo e imprime; Não ou sem resposta cancela como a falta de aceite). Sem pergunta,
-- cancela quando a janela de perguntar fecha. A Saúde da loja conta o "não aceitou a tempo" como falha da loja.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(30);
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
-- Pedido de retirada do cliente de Orizona que chegou na loja há `ago_min` minutos.
create or replace function pg_temp.new_order(ago_min numeric) returns uuid language plpgsql as $$
declare
  oid uuid;
  itens jsonb;
begin
  perform pg_temp.logout();
  select jsonb_build_array(jsonb_build_object('product_id', id, 'quantity', 1)) into itens
  from public.products where store_id = '5a000000-0000-0000-0000-000000000001' and name = 'Item simples';
  perform pg_temp.login('a0000000-0000-0000-0000-000000000006');
  oid := (public.place_order('5a000000-0000-0000-0000-000000000001', 'retirada', null, itens, 'dinheiro_entrega') ->> 'order_id')::uuid;
  perform pg_temp.logout();
  update public.order_events set at = now() - make_interval(secs => ago_min * 60) where order_id = oid and status = 'enviado_loja';
  return oid;
end $$;
create or replace function pg_temp.status(o uuid) returns text language sql as $$
  select status::text from public.orders where id = o;
$$;

\set dono '''a0000000-0000-0000-0000-000000000004'''
\set cliente '''a0000000-0000-0000-0000-000000000006'''
\set outro '''a0000000-0000-0000-0000-000000000007'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0 where id = :burger;

select pg_temp.new_order(1) as a \gset
select pg_temp.new_order(7) as b \gset
select pg_temp.new_order(7) as c \gset
select pg_temp.new_order(7) as d \gset
select pg_temp.new_order(9) as e \gset
select pg_temp.new_order(2) as f \gset
select is(pg_temp.status(:'b'), 'enviado_loja', 'pedido chega esperando aceite');

-- Dentro do tempo: aceita normal
select pg_temp.login(:dono);
select lives_ok(format($$select public.store_accept_order(%L)$$, :'a'), 'dentro do tempo a loja aceita');
select is(pg_temp.status(:'a'), 'em_preparo', 'aceito entra em preparo');

-- Passou do tempo: trava
select throws_ok(format($$select public.store_accept_order(%L)$$, :'b'), 'P0001',
  'O tempo para aceitar acabou. Pergunte ao cliente se ele ainda quer o pedido.', 'depois do tempo não aceita mais');
select throws_ok(format($$select public.store_ask_customer(%L)$$, :'f'), 'P0001',
  'Ainda dá para aceitar o pedido normalmente', 'antes do tempo acabar não pergunta');
select throws_ok(format($$select public.store_ask_customer(%L)$$, :'e'), 'P0001',
  'O prazo para perguntar ao cliente acabou', 'depois da janela de 2 min não pergunta mais');

-- O relógio não cancela dentro da janela de perguntar
select pg_temp.logout();
select app.run_order_timers();
select is(pg_temp.status(:'b'), 'enviado_loja', 'dentro da janela de perguntar o pedido espera');
select is(pg_temp.status(:'e'), 'cancelado_sistema', 'sem pergunta e passada a janela, cancela');
select is((select cancel_reason from public.orders where id = :'e'), 'A loja não aceitou a tempo', 'motivo de sempre');
select is(pg_temp.status(:'a'), 'em_preparo', 'pedido aceito não é tocado');

-- A loja pergunta
select pg_temp.login(:dono);
select isnt(public.store_ask_customer(:'b'), null, 'loja pergunta ao cliente');
select throws_ok(format($$select public.store_ask_customer(%L)$$, :'b'), 'P0001', 'A pergunta já foi enviada ao cliente', 'pergunta só uma vez');
select lives_ok(format($$select public.store_ask_customer(%L)$$, :'c'), 'pergunta no pedido c');
select lives_ok(format($$select public.store_ask_customer(%L)$$, :'d'), 'pergunta no pedido d');
select pg_temp.logout();
select is((select count(*)::int from public.campaign_sends where ref = format('pedido:%s:pergunta', :'b') and profile_id = :cliente), 1,
  'cliente recebe o aviso da pergunta');
select ok((select message from public.campaign_sends where ref = format('pedido:%s:pergunta', :'b')) like '%ainda quer%', 'aviso pergunta se ainda quer');

-- Quem vê a pergunta
select pg_temp.login(:outro);
select is((select count(*)::int from public.order_reconfirms where order_id = :'b'), 0, 'outro cliente não vê a pergunta');
select throws_ok(format($$select public.customer_answer_reconfirm(%L, true)$$, :'b'), 'P0001', 'Pedido não encontrado', 'outro cliente não responde');
select pg_temp.login(:cliente);
select is((select count(*)::int from public.order_reconfirms where order_id = :'b'), 1, 'o cliente vê a pergunta do pedido dele');
select throws_ok($$insert into public.order_reconfirms (order_id, city_id, store_id, customer_id, expires_at) values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), now())$$,
  '42501', null, 'ninguém escreve direto na tabela');

-- Sim: entra em preparo e imprime
select is(public.customer_answer_reconfirm(:'b', true), 'em_preparo', 'Sim responde em preparo');
select is(pg_temp.status(:'b'), 'em_preparo', 'Sim: pedido em preparo');
select pg_temp.logout();
select is((select count(*)::int from public.print_jobs where order_id = :'b'), 1, 'Sim: vai para a impressora');
select is((select answer from public.order_reconfirms where order_id = :'b'), 'sim', 'resposta guardada');
select pg_temp.login(:cliente);
select throws_ok(format($$select public.customer_answer_reconfirm(%L, false)$$, :'b'), 'P0001', 'Você já respondeu', 'responde uma vez só');

-- Não: cancela como falta de aceite
select is(public.customer_answer_reconfirm(:'c', false), 'cancelado_sistema', 'Não cancela');
select is((select cancel_reason from public.orders where id = :'c'), 'A loja não aceitou a tempo e o cliente desistiu', 'motivo do Não');

-- Sem resposta: cancela quando o prazo do cliente acaba
select pg_temp.logout();
update public.order_reconfirms set expires_at = now() - interval '1 second' where order_id = :'d';
select app.run_order_timers();
select is(pg_temp.status(:'d'), 'cancelado_sistema', 'sem resposta, cancela');

-- Saúde da loja: "não aceitou a tempo" conta como falha da loja
select pg_temp.login(:dono);
select ok((public.store_health('5a000000-0000-0000-0000-000000000001') ->> 'unaccepted')::int >= 3, 'saúde conta os não aceitos a tempo');
select ok((public.store_health('5a000000-0000-0000-0000-000000000001') ->> 'cancelled')::int
          >= (public.store_health('5a000000-0000-0000-0000-000000000001') ->> 'unaccepted')::int, 'e eles entram nos cancelados da loja');

select * from finish();
rollback;
