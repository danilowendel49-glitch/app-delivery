-- Avisos no celular: pedido novo para a loja, oferta para o entregador, lembretes e a fila só do servidor.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(27);
-- Estes testes olham o despacho mais perto; chamam o entregador logo no aceite (regra "aceite" da cidade).
-- A hora de chamar (pronto, antes, aceite) é testada no 101.
update public.cities set rules = rules || '{"dispatch_when": "aceite"}' where id = 'c0000000-0000-0000-0000-00000000000a';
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
-- Cliente faz um pedido em dinheiro (vai direto para a loja); devolve o id
create or replace function pg_temp.new_order() returns uuid language plpgsql as $$
declare
  oid uuid;
  itens jsonb;
begin
  perform pg_temp.logout();
  select jsonb_build_array(jsonb_build_object('product_id', id, 'quantity', 2)) into itens
  from public.products where store_id = '5a000000-0000-0000-0000-000000000001' and name = 'Item simples';
  perform pg_temp.login('a0000000-0000-0000-0000-000000000006');
  oid := (public.place_order('5a000000-0000-0000-0000-000000000001', 'entrega', 'ad000000-0000-0000-0000-000000000001', itens, 'dinheiro_entrega') ->> 'order_id')::uuid;
  perform pg_temp.logout();
  return oid;
end $$;

\set dono '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set func '''a0000000-0000-0000-0000-000000000007'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set ad1 '''ad000000-0000-0000-0000-000000000001'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0 where id = :burger;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select :ad1, :cli, :orizona, n.id, 'Rua 5', '30' from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
update profiles set full_name = 'Karoline Souza', cpf = '12345678909' where id = :cli;
insert into user_roles (profile_id, role, city_id, store_id, permissions) values (:func, 'loja_funcionario', :orizona, :burger, array['cardapio']);

-- ---------------------------------------------------------------- registro do celular por app
select pg_temp.login(:dono);
select register_push_token('ExponentPushToken[dono-cliente]', 'android');
select pg_temp.logout();
select is((select target from push_tokens where token = 'ExponentPushToken[dono-cliente]'), 'cliente', 'sem dizer o app, o celular entra como app do cliente');

-- ---------------------------------------------------------------- sem celular do app empresarial, nada entra na fila
select pg_temp.new_order() as p0 \gset
select is((select status::text from orders where id = :'p0'), 'enviado_loja', 'pedido em dinheiro vai direto para a loja');
select is((select count(*)::int from push_outbox), 0, 'dono só com o app do cliente não recebe aviso de pedido novo da loja');

select pg_temp.login(:dono);
select register_push_token('ExponentPushToken[dono-loja]', 'android', 'parceiro');
select pg_temp.login(:func);
select register_push_token('ExponentPushToken[func-loja]', 'ios', 'parceiro');
select pg_temp.login(:gabriel);
select register_push_token('ExponentPushToken[gabriel]', 'android', 'parceiro');
select register_push_token('ExponentPushToken[gabriel]', 'android', 'outro');
select pg_temp.logout();
select is((select target from push_tokens where token = 'ExponentPushToken[gabriel]'), 'parceiro', 'app desconhecido é ignorado e não troca o registro');

-- ---------------------------------------------------------------- pedido novo avisa o dono, e o funcionário só com a tela Pedidos
select pg_temp.new_order() as p1 \gset
select is((select count(*)::int from push_outbox where kind = 'pedido_novo' and profile_id = :dono and data->>'order_id' = :'p1'), 1, 'pedido novo entra na fila para o dono da loja');
select is((select count(*)::int from push_outbox where profile_id = :func), 0, 'funcionário sem a tela Pedidos não é avisado');
select ok((select body like 'Pedido #%Toque para aceitar.' and body like '%R$%' and data->>'url' = '/pedido-loja/' || :'p1' from push_outbox where profile_id = :dono and kind = 'pedido_novo' and data->>'order_id' = :'p1'),
  'o aviso leva número, valor e o caminho do pedido');
select ok((select body !~ '\d{8,}' from push_outbox where profile_id = :dono and kind = 'pedido_novo' limit 1), 'o aviso não leva telefone');

update user_roles set permissions = array['pedidos'] where profile_id = :func and store_id = :burger;
select pg_temp.new_order() as p2 \gset
select is((select count(*)::int from push_outbox where kind = 'pedido_novo' and data->>'order_id' = :'p2'), 2, 'com a tela Pedidos, o funcionário também é avisado');

-- mexer no pedido sem mudar de status não repete o aviso
update orders set notes = 'sem cebola' where id = :'p2';
select is((select count(*)::int from push_outbox where kind = 'pedido_novo' and data->>'order_id' = :'p2'), 2, 'o mesmo pedido não avisa duas vezes');

-- ---------------------------------------------------------------- lembretes com 1 e 2 minutos
select is(app.store_order_reminders(now() + interval '30 seconds'), 0, 'antes de 1 minuto não há lembrete');
select ok(app.store_order_reminders(now() + interval '70 seconds') > 0, 'com mais de 1 minuto sai o primeiro lembrete');
select is((select count(*)::int from push_outbox where kind = 'lembrete_loja' and profile_id = :dono and data->>'order_id' = :'p2' and body like '%1 minuto%'), 1, 'o primeiro lembrete fala em 1 minuto');
select is(app.store_order_reminders(now() + interval '80 seconds'), 0, 'o mesmo lembrete não sai de novo');
select ok(app.store_order_reminders(now() + interval '130 seconds') > 0, 'com mais de 2 minutos sai o segundo lembrete');
select is(app.store_order_reminders(now() + interval '200 seconds'), 0, 'depois de 3 minutos a central assume e a loja não é mais lembrada');

-- o aviso do cliente fica guardado (central de avisos), mas nunca usa o celular do app empresarial
select pg_temp.login(:cli);
select register_push_token('ExponentPushToken[cli-parceiro]', 'android', 'parceiro');
select pg_temp.login(:dono);
select store_accept_order(:'p2');
select pg_temp.logout();
select is((select coalesce(array_length(tokens, 1), 0) from pending_sends(50) where message like '%aceitou seu pedido%' limit 1), 0, 'cliente sem o app do cliente: o aviso fica guardado, sem celular para enviar (não usa o do app empresarial)');
select pg_temp.login(:cli);
select register_push_token('ExponentPushToken[cli]', 'android', 'cliente');
select pg_temp.login(:dono);
select store_accept_order(:'p1');
select pg_temp.logout();
select is((select tokens from pending_sends(50) where message like '%aceitou seu pedido%' limit 1), array['ExponentPushToken[cli]'], 'o aviso do cliente vai só para o celular com o app do cliente');

-- ---------------------------------------------------------------- oferta para o entregador
select pg_temp.login(:gabriel);
select partner_set_online(true, -17.0358, -48.2962);
select pg_temp.logout();
select app.run_dispatch();
select ok((select count(*) from dispatch_offers where partner_id = :gabriel and responded_at is null) > 0, 'o despacho ofereceu a entrega');
select ok((select count(*) = 1 and bool_and(body like 'Coleta na %' and expires_at <= now() + interval '5 minutes') from push_outbox where kind = 'oferta' and profile_id = :gabriel),
  'ofertas do mesmo grupo viram um aviso só, que vence junto com a oferta');

-- ---------------------------------------------------------------- a fila é só do servidor
select pg_temp.login(:dono);
select throws_ok('select count(*) from push_outbox', '42501', null, 'conta do app não lê a fila de avisos');
select throws_ok('select * from claim_pushes(10)', '42501', null, 'conta do app não pega avisos da fila');
select throws_ok('select server_ready()', '42501', null, 'conta do app não consulta a conferência do servidor');
select unregister_push_token('ExponentPushToken[gabriel]');
select pg_temp.logout();
select is((select count(*)::int from push_tokens where token = 'ExponentPushToken[gabriel]'), 1, 'ninguém apaga o celular de outra pessoa');

update push_outbox set expires_at = now() - interval '1 second' where kind = 'lembrete_loja';
select ok((select count(*) > 0 and bool_and(array_length(tokens, 1) = 1 and ttl >= 5) from claim_pushes(100)), 'o servidor pega os avisos com o celular certo e a validade');
select ok((select bool_and(status = 'expirado') from push_outbox where kind = 'lembrete_loja') and (select count(*) = 0 from push_outbox where status = 'pendente'),
  'aviso vencido não é enviado e o que foi pego não é pego de novo');

select pg_temp.login(:gabriel);
select unregister_push_token('ExponentPushToken[gabriel]');
select pg_temp.logout();
select ok((select count(*) = 0 from push_tokens where token = 'ExponentPushToken[gabriel]') and (server_ready() ? 'vault_cron_secret'),
  'ao sair da conta o celular some da lista; a conferência do servidor responde');

select * from finish();
rollback;
