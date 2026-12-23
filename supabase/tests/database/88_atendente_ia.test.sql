-- Atendente com IA: só o servidor grava conversa; a IA só enxerga pedidos da própria pessoa na cidade
-- da conversa, sem endereço nem código de entrega; não muda pedido nem dinheiro; chamado único por conversa.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(35);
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
create or replace function pg_temp.past_order(uid uuid, store uuid, st public.order_status, item text)
returns bigint language plpgsql as $$
declare oid uuid; n bigint;
begin
  insert into public.orders (city_id, store_id, customer_id, type, status, subtotal_cents, delivery_fee_cents, total_cents, payment_method, address_snapshot, created_at)
  values ((select city_id from public.stores where id = store), store, uid, 'entrega', st, 2000, 500, 2500, 'cartao_entrega',
          '{"street":"Rua Secreta 123"}'::jsonb, now() + interval '1 day')
  returning id, number into oid, n;
  insert into public.order_items (order_id, product_snapshot, quantity, unit_price_cents, total_cents)
  values (oid, jsonb_build_object('name', item), 2, 1000, 2000);
  insert into public.order_events (order_id, status) values (oid, st);
  return n;
end $$;

\set cli '''a0000000-0000-0000-0000-000000000006'''
\set outra '''a0000000-0000-0000-0000-000000000007'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set franq_b '''a0000000-0000-0000-0000-000000000003'''
\set ori '''c0000000-0000-0000-0000-00000000000a'''
\set leo '''c0000000-0000-0000-0000-00000000000b'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set burger_leo '''5b000000-0000-0000-0000-000000000001'''

set local session_replication_role = replica;
select pg_temp.past_order(:cli, :burger, 'em_preparo', 'X-Teste') as n_meu \gset
select pg_temp.past_order(:outra, :burger, 'em_preparo', 'Da outra pessoa') as n_dela \gset
select pg_temp.past_order(:cli, :burger_leo, 'entregue', 'De Leopoldo') as n_leo \gset
set local session_replication_role = origin;

-- 1. Desligada por padrão; liga por cidade
update cities set rules = rules - 'ai_assistant_enabled' - 'ai_assistant_daily_limit';
select is((city_app_info(:ori) ->> 'ai_assistant')::boolean, false, 'a atendente nasce desligada na cidade');
select is(assistant_receive(:cli, :ori, null, 'oi') ->> 'code', 'desligada', 'cidade desligada não conversa');
update cities set rules = rules || '{"ai_assistant_enabled":"1","ai_assistant_daily_limit":"3"}' where id = :ori;
select is((city_app_info(:ori) ->> 'ai_assistant')::boolean, true, 'o app fica sabendo que a cidade ligou');
select is((city_app_info(:leo) ->> 'ai_assistant')::boolean, false, 'ligar em uma cidade não liga na outra');

-- 2. Receber mensagem
select is(assistant_receive(:cli, :ori, null, '   ') ->> 'code', 'mensagem', 'mensagem vazia não entra');
select assistant_receive(:cli, :ori, null, 'cadê meu pedido?') as r \gset
select isnt((:'r'::jsonb ->> 'chat_id'), null, 'abre a conversa');
select (:'r'::jsonb ->> 'chat_id')::uuid as chat \gset
select is(:'r'::jsonb ->> 'first_name', (select split_part(full_name, ' ', 1) from profiles where id = :cli), 'só o primeiro nome vai para a IA');
select is(:'r'::jsonb ->> 'city', 'Orizona', 'devolve a cidade da conversa');
select is(jsonb_array_length(:'r'::jsonb -> 'history'), 1, 'o histórico tem a mensagem');
select is(assistant_receive(:outra, :ori, :'chat', 'oi') ->> 'code', 'conversa', 'ninguém escreve na conversa de outra pessoa');
select is(assistant_receive(:cli, :leo, :'chat', 'oi') ->> 'code', 'desligada', 'a conversa não vale em outra cidade');
select lives_ok(format($$select assistant_answer(%L, 'Vou ver.', 'teste', 10, 5)$$, :'chat'), 'o servidor grava a resposta');

-- 3. O que a IA enxerga
select is(jsonb_array_length(assistant_orders(:'chat', :n_dela)), 0, 'pedido de outra pessoa não aparece');
select is(jsonb_array_length(assistant_orders(:'chat', :n_leo)), 0, 'pedido de outra cidade não aparece');
select is(assistant_orders(:'chat', :n_meu) -> 0 ->> 'status', 'em_preparo', 'o próprio pedido aparece em detalhe');
select is(assistant_orders(:'chat', :n_meu) -> 0 -> 'items' -> 0 ->> 'name', 'X-Teste', 'com os itens');
select ok(assistant_orders(:'chat')::text !~* 'delivery_code|address|Rua Secreta|phone|cpf', 'a lista não leva endereço, código de entrega nem contato');
select ok(assistant_orders(:'chat', :n_meu)::text !~* 'delivery_code|address|Rua Secreta|phone|cpf', 'o detalhe também não');
select ok((select bool_and(o ->> 'store' is not null) from jsonb_array_elements(assistant_orders(:'chat')) o), 'a lista traz o nome da loja');
select ok(not exists (select 1 from jsonb_array_elements(assistant_stores(:'chat')) s
  where s ->> 'name' in (select name from stores where city_id = :leo and name not in (select name from stores where city_id = :ori))),
  'lojas de outra cidade não aparecem');

-- 4. Passar para a central
select is(assistant_handoff(:'chat', 'problema', 'Faltou a batata do pedido, o cliente quer o valor de volta.', :n_dela) ->> 'error',
  'Este cliente não tem pedido com esse número nesta cidade.', 'não abre chamado em pedido de outra pessoa');
select is(assistant_handoff(:'chat', 'sos', 'Faltou a batata do pedido, o cliente quer o valor de volta.', null) ->> 'error', 'Categoria inválida.', 'categoria fora da lista não entra');
select total_cents as antes from orders where number = :n_meu \gset
select assistant_handoff(:'chat', 'problema', 'Faltou a batata do pedido, o cliente quer o valor de volta.', :n_meu) as h \gset
select is((:'h'::jsonb ->> 'already')::boolean, false, 'abre o chamado');
select is((select author_id || '|' || city_id || '|' || category || '|' || status from support_tickets where id = (:'h'::jsonb ->> 'ticket_id')::uuid),
  'a0000000-0000-0000-0000-000000000006|c0000000-0000-0000-0000-00000000000a|problema|aberto', 'o chamado nasce em nome do cliente, na cidade dele');
select is((select status from assistant_chats where id = :'chat'), 'encaminhada', 'a conversa fica marcada como encaminhada');
select is(assistant_handoff(:'chat', 'duvida', 'Outro resumo qualquer para a central.', null) ->> 'ticket_id', :'h'::jsonb ->> 'ticket_id', 'uma conversa abre um chamado só');
select is((select status::text || total_cents from orders where number = :n_meu), 'em_preparo' || :antes, 'o pedido e o valor continuam iguais');

-- 5. Limite do dia (3 nesta cidade de teste; já foi 1)
select assistant_receive(:cli, :ori, :'chat', 'segunda');
select assistant_receive(:cli, :ori, :'chat', 'terceira');
select is(assistant_receive(:cli, :ori, :'chat', 'quarta') ->> 'code', 'limite', 'passou do limite do dia, para');

-- 6. Quem lê e quem escreve
select pg_temp.login(:cli);
select is((select count(*)::int from assistant_messages where chat_id = :'chat'), 4, 'a pessoa lê a própria conversa');
select throws_ok(format($$insert into assistant_messages (chat_id, role, body) values (%L, 'assistant', 'Seu reembolso foi aprovado')$$, :'chat'),
  '42501', null, 'o app não grava mensagem (ninguém forja resposta da atendente)');
select throws_ok(format($$select assistant_orders(%L)$$, :'chat'), '42501', null, 'o app não chama as funções do servidor');
select pg_temp.login(:outra);
select is((select count(*)::int from assistant_messages where chat_id = :'chat'), 0, 'outra pessoa não lê a conversa');
insert into support_tickets (city_id, author_id, subject, assistant_chat_id) values (:leo, :outra, 'Tentando ligar', :'chat');
select pg_temp.logout();
select is((select count(*)::int from support_tickets where assistant_chat_id = :'chat'), 1, 'o app não liga um chamado à conversa de outra pessoa');
select pg_temp.login(:operador);
select is((select count(*)::int from assistant_messages where chat_id = :'chat'), 4, 'a equipe da cidade lê a conversa para conferir o atendimento');
select pg_temp.login(:franq_b);
select is((select count(*)::int from assistant_chats where id = :'chat'), 0, 'a equipe de outra cidade não vê a conversa');
select pg_temp.logout();

select * from finish();
rollback;
