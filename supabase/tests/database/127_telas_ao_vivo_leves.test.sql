-- Telas ao vivo mais leves (27/12): o banco manda um aviso curto para o canal certo quando um pedido ou
-- uma oferta muda, cada canal só deixa entrar quem pode ver, e o sinal do entregador é uma escrita só.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(27);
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
-- Avisos mandados desde a última marca (lidos como administrador; tudo roda numa transação só, então a hora não serve)
create temp table seen (id uuid);
create or replace function pg_temp.mark() returns void language sql as $$
  delete from seen; insert into seen select id from realtime.messages;
$$;
create or replace function pg_temp.sent() returns table (topic text, payload jsonb, private boolean) language sql as $$
  select m.topic, m.payload, m.private from realtime.messages m
  where m.extension = 'broadcast' and m.event = 'mudou' and not exists (select 1 from seen s where s.id = m.id);
$$;
grant all on seen to authenticated;

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set loja_leo '''a0000000-0000-0000-0000-000000000005'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select 'ad000000-0000-0000-0000-000000000126', :cli, :orizona, n.id, 'Rua 5, Qd. 12', '30'
from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
select format('[{"product_id": "%s", "quantity": 2}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset
update partners set status = 'aprovado' where id = :gabriel;

-- ---------------------------------------------------------------- avisos de pedido
select pg_temp.mark();
select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000126', :'itens', 'dinheiro_entrega') ->> 'order_id' as pedido \gset
select pg_temp.logout();
select ok(exists (select 1 from pg_temp.sent() where topic = 'pedidos:cidade:' || :orizona), 'pedido novo avisa a central da cidade');
select ok(exists (select 1 from pg_temp.sent() where topic = 'pedidos:loja:' || :burger), 'pedido novo avisa a loja');
select ok(exists (select 1 from pg_temp.sent() where topic = 'pedidos:pedido:' || :'pedido'), 'pedido novo avisa quem acompanha o pedido');
select ok(exists (select 1 from pg_temp.sent() where topic = 'pedidos:cliente:' || :cli), 'pedido novo avisa o cliente');
select is((select count(*)::int from pg_temp.sent() where topic like 'pedidos:cidade:%' and payload ? 'ids' and jsonb_typeof(payload -> 'ids') = 'array'
           and (payload - 'ids' - 'id') = '{}'::jsonb), (select count(*)::int from pg_temp.sent() where topic like 'pedidos:cidade:%'),
  'o aviso da central só traz ids (e o número do próprio aviso)');
select is((select count(*)::int from pg_temp.sent() where topic like 'pedidos:%' and payload::text ~ '(phone|cpf|email|address|street|delivery_code)'), 0,
  'nenhum aviso leva dado pessoal ou o código de entrega');
select ok((select bool_and(private) from pg_temp.sent() where topic like 'pedidos:%'), 'todos os avisos são de canal privado');

select pg_temp.mark();
select pg_temp.login(:loja);
select store_accept_order(:'pedido');
select pg_temp.logout();
select ok(exists (select 1 from pg_temp.sent() where topic = 'pedidos:pedido:' || :'pedido' and payload ->> 'status' = 'em_preparo'), 'aceite da loja avisa com a situação nova');
select ok(exists (select 1 from pg_temp.sent() where topic = 'pedidos:loja:' || :burger and payload -> 'ids' ? :'pedido'), 'aceite avisa a loja com o id do pedido');

-- Regravar os mesmos valores (ou só a hora) não acorda as telas
select pg_temp.mark();
update orders set updated_at = now(), status = status where id = :'pedido';
select is((select count(*)::int from pg_temp.sent()), 0, 'update sem mudança de verdade não manda aviso');

-- Vários pedidos no mesmo comando: um aviso só para a cidade
select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000126', :'itens', 'dinheiro_entrega') ->> 'order_id' as pedido2 \gset
select pg_temp.logout();
select pg_temp.mark();
update orders set dispatch_alert = not dispatch_alert where id in (:'pedido', :'pedido2');
select is((select count(*)::int from pg_temp.sent() where topic = 'pedidos:cidade:' || :orizona), 1, 'dois pedidos num comando: um aviso para a cidade');
select is((select jsonb_array_length(payload -> 'ids') from pg_temp.sent() where topic = 'pedidos:cidade:' || :orizona), 2, 'com os dois ids');

-- Passo novo na linha do tempo também avisa quem acompanha o pedido
select pg_temp.mark();
insert into order_events (order_id, status, note) values (:'pedido', 'em_preparo', 'teste da linha do tempo');
select ok(exists (select 1 from pg_temp.sent() where topic = 'pedidos:pedido:' || :'pedido'), 'passo novo na linha do tempo avisa o pedido');

-- Oferta do despacho avisa o entregador
select pg_temp.mark();
insert into dispatch_offers (city_id, order_id, partner_id, amount_cents, round, group_id, expires_at, details)
values (:orizona, :'pedido2', :gabriel, 700, 1, gen_random_uuid(), now() + interval '30 seconds', '{}');
select ok(exists (select 1 from pg_temp.sent() where topic = 'ofertas:entregador:' || :gabriel), 'oferta nova avisa o entregador');

-- ---------------------------------------------------------------- quem entra em cada canal
select pg_temp.login(:franq);
select ok(app.live_topic_ok('pedidos:cidade:' || :orizona), 'franqueado ouve a própria cidade');
select pg_temp.login(:franq_leo);
select ok(not app.live_topic_ok('pedidos:cidade:' || :orizona), 'franqueado de outra cidade não ouve');
select pg_temp.login(:loja);
select ok(app.live_topic_ok('pedidos:loja:' || :burger), 'loja ouve os próprios pedidos');
select ok(not app.live_topic_ok('pedidos:cidade:' || :orizona), 'loja não ouve a central');
select pg_temp.login(:loja_leo);
select ok(not app.live_topic_ok('pedidos:loja:' || :burger), 'outra loja não ouve');
select ok(not app.live_topic_ok('pedidos:pedido:' || :'pedido'), 'outra loja não ouve o pedido');
select pg_temp.login(:cli);
select ok(app.live_topic_ok('pedidos:pedido:' || :'pedido') and app.live_topic_ok('pedidos:cliente:' || :cli), 'cliente ouve o próprio pedido');
select ok(not app.live_topic_ok('pedidos:cliente:' || :loja) and not app.live_topic_ok('ofertas:entregador:' || :gabriel), 'cliente não ouve outra pessoa');
select ok(not app.live_topic_ok('pedidos:cidade:nao-e-id') and not app.live_topic_ok('qualquer:coisa:' || :orizona) and not app.live_topic_ok(null), 'canal estranho fica de fora');
select pg_temp.login(:gabriel);
select ok(app.live_topic_ok('ofertas:entregador:' || :gabriel), 'entregador ouve as próprias ofertas');

-- ---------------------------------------------------------------- Realtime não lê mais essas tabelas
select pg_temp.logout();
select is((select count(*)::int from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'
           and tablename in ('orders', 'order_events', 'dispatch_offers', 'payments', 'refunds', 'store_printers')), 0,
  'pedidos, ofertas e pagamentos saíram da leitura linha a linha do Realtime');

-- ---------------------------------------------------------------- sinal do entregador
select pg_temp.login(:gabriel);
select partner_ping(-17.0301, -48.2901);
select pg_temp.logout();
select ok((select app.lat(position) between -17.0302 and -17.0300 and position_updated_at > now() - interval '5 seconds' from partners where id = :gabriel),
  'sinal grava a posição e a hora');
select pg_temp.login(:cli);
select throws_ok($$select partner_ping(-17.03, -48.29)$$, 'Você ainda não é parceiro', 'quem não é entregador não manda sinal');

select * from finish();
rollback;
