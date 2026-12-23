-- Pedido por WhatsApp com IA: só o servidor conversa; só cliente cadastrado, com a cidade ligada;
-- a sacola é da cidade do cliente, com preço do banco; só o dono abre o link.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(27);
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
\set outro '''a0000000-0000-0000-0000-000000000007'''
\set ori '''c0000000-0000-0000-0000-00000000000a'''
\set leo '''c0000000-0000-0000-0000-00000000000b'''
\set burger '''5a000000-0000-0000-0000-000000000001'''

update stores set status = 'ativa' where id = :burger;
update profiles set terms_accepted_at = now() where id in (:cli, :outro);
update cities set rules = rules - 'ai_whatsapp_enabled';
create temp table t (k text primary key, v jsonb);
grant all on t to authenticated, service_role;

-- 1. Permissões: só o servidor chama; o app não lê as tabelas
select ok(not has_function_privilege('authenticated', 'public.wa_receive(text, text, text)', 'execute'), 'o app não chama wa_receive');
select ok(not has_function_privilege('anon', 'public.wa_search(uuid, text[])', 'execute'), 'visitante não chama wa_search');
select ok(not has_function_privilege('authenticated', 'public.wa_make_draft(uuid, uuid, jsonb)', 'execute'), 'o app não chama wa_make_draft');
select ok(not has_function_privilege('anon', 'public.cart_draft(uuid)', 'execute'), 'visitante não abre rascunho');

-- 2. Desligado por padrão: ninguém é atendido e nada é guardado
select is(wa_receive('5562900000006', 'quero um item', 'wamid.1') ->> 'code', 'desligada', 'cidade desligada não atende');
select is(wa_receive('5511988887777', 'oi', 'wamid.2') ->> 'code', 'desligada', 'com tudo desligado, desconhecido não recebe nem convite');
select is((select count(*)::int from wa_inbound), 0, 'nada guardado com a cidade desligada');

update cities set rules = rules || '{"ai_whatsapp_enabled": 1}' where id = :ori;

-- 3. Quem não tem cadastro: convite, e nada dele fica guardado
select is(wa_receive('5511988887777', 'oi', 'wamid.3') ->> 'code', 'sem_cadastro', 'desconhecido recebe o convite');
select is((select count(*)::int from wa_inbound), 0, 'nada do desconhecido fica guardado');
select is(wa_receive('5562900000007', 'oi', 'wamid.4') ->> 'code', 'desligada', 'cliente de cidade desligada não é atendido');

-- 4. Cliente cadastrado
insert into t select 'r1', wa_receive('5562900000006', 'quero 2 item simples', 'wamid.5');
select ok((select v ->> 'chat_id' from t where k = 'r1') is not null, 'cliente cadastrado abre conversa');
select is(wa_receive('5562900000006', 'quero 2 item simples', 'wamid.5') ->> 'code', 'repetida', 'a mesma mensagem reenviada pela Meta não entra duas vezes');
select is(wa_receive('556200000006', 'e uma coca', 'wamid.6') ->> 'chat_id', (select v ->> 'chat_id' from t where k = 'r1'),
  'número sem o 9 cai no mesmo cadastro e na mesma conversa');
select is(wa_receive('5562900000006', '', 'wamid.7') ->> 'code', 'mensagem', 'áudio ou foto (sem texto) não vira conversa');
select ok(not (select v::text from t where k = 'r1') like '%5562900000006%', 'o telefone não volta para a função do servidor');
update profiles set terms_accepted_at = null where id = :cli;
select is(wa_receive('5562900000006', 'oi', 'wamid.8') ->> 'code', 'sem_cadastro', 'sem aceitar os termos no app, não é atendido');
update profiles set terms_accepted_at = now() where id = :cli;

-- 5. Busca e sacola: só a cidade da conversa, preço do banco
select ok(jsonb_array_length(wa_search((select (v ->> 'chat_id')::uuid from t where k = 'r1'), array['item'])) >= 1, 'acha produto da cidade');
select ok(not exists (
  select 1 from jsonb_array_elements(wa_search((select (v ->> 'chat_id')::uuid from t where k = 'r1'), array['teste'])) e
  join stores s on s.id = (e ->> 'store_id')::uuid where s.city_id <> :ori), 'a busca nunca traz loja de outra cidade');
select ok(wa_make_draft((select (v ->> 'chat_id')::uuid from t where k = 'r1'),
  (select id from stores where city_id = :leo limit 1), '[{"product_id":"00000000-0000-0000-0000-000000000000","quantity":1}]') ? 'error',
  'não monta sacola em loja de outra cidade');
select ok(wa_make_draft((select (v ->> 'chat_id')::uuid from t where k = 'r1'), :burger,
  jsonb_build_array(jsonb_build_object('product_id', (select id from products where store_id <> :burger limit 1), 'quantity', 1))) ? 'error',
  'não monta com produto de outra loja');
insert into t select 'd1', wa_make_draft((select (v ->> 'chat_id')::uuid from t where k = 'r1'), :burger,
  jsonb_build_array(jsonb_build_object('product_id', (select id from products where store_id = :burger and name = 'Item simples'),
    'quantity', 2, 'unit_price_cents', 1, 'name', 'de graça')));
select is((select (v ->> 'subtotal_cents')::int from t where k = 'd1'), 2400, 'o preço é o do banco, não o que veio de fora');
select is((select items -> 0 from cart_drafts where id = (select (v ->> 'draft')::uuid from t where k = 'd1')) - 'product_id',
  '{"quantity": 2, "selection": {}}'::jsonb, 'o rascunho guarda só produto e quantidade');

-- 6. Abrir o link: só o dono, só dentro do prazo
select pg_temp.login(:outro);
select throws_ok(format('select cart_draft(%L)', (select v ->> 'draft' from t where k = 'd1')),
  'Este link é de outra conta ou não existe mais. Entre com o mesmo celular do WhatsApp.', 'outra pessoa não abre o link');
select is((select count(*)::int from cart_drafts), 0, 'o app não lê a tabela de rascunhos');
select is((select count(*)::int from wa_inbound), 0, 'o app não lê as mensagens recebidas');
select pg_temp.login(:cli);
select is((select cart_draft((select (v ->> 'draft')::uuid from t where k = 'd1')) #>> '{items,0,unit_cents}'), '1200', 'o dono abre e recebe o preço de agora');
select pg_temp.logout();
update cart_drafts set expires_at = now() - interval '1 minute';
select pg_temp.login(:cli);
select throws_ok(format('select cart_draft(%L)', (select v ->> 'draft' from t where k = 'd1')),
  'Este link venceu. Peça de novo pelo WhatsApp ou monte a sacola pelo app.', 'link vencido não abre');
select pg_temp.logout();

select * from finish();
rollback;
