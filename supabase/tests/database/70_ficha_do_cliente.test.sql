-- Ficha do cliente no painel da cidade: dados mascarados, só a cidade certa, anotações da central.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(41);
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
\set cli_leo '''a0000000-0000-0000-0000-000000000007'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set dono '''a0000000-0000-0000-0000-000000000004'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

-- Pedidos e dados do cliente para a ficha
select app.as_server();
update profiles set email = 'cliente.teste@exemplo.com', marketing_email_consent = true where id = :cli;
insert into orders (city_id, store_id, customer_id, type, status, subtotal_cents, delivery_fee_cents, total_cents, payment_method)
values (:orizona, :burger, :cli, 'entrega', 'entregue', 3000, 500, 3500, 'pix_online'),
       (:orizona, :burger, :cli, 'retirada', 'entregue', 2500, 0, 2500, 'pix_online'),
       (:orizona, :burger, :cli, 'entrega', 'cancelado_loja', 4000, 500, 4500, 'dinheiro_entrega');
insert into addresses (profile_id, city_id, street, number, reference, label)
values (:cli, :orizona, 'Rua da Ficha', '10', 'casa amarela', 'Casa');
select pg_temp.logout();

-- ---------------------------------------------------------------- leitura
select pg_temp.login(:franq);
select is((city_customer_detail(:orizona, :cli)) ->> 'full_name', 'Cliente Orizona (teste)', 'franqueado abre a ficha do cliente');
select isnt((city_customer_detail(:orizona, :cli)) ->> 'phone', '5562900000006', 'telefone sai escondido');
select ok((city_customer_detail(:orizona, :cli)) ->> 'phone' like '%•%', 'telefone vem mascarado');
select isnt((city_customer_detail(:orizona, :cli)) ->> 'email', 'cliente.teste@exemplo.com', 'e-mail sai escondido');
select is(((city_customer_detail(:orizona, :cli)) -> 'stats' ->> 'delivered')::int, 2, 'conta só os pedidos entregues');
select is(((city_customer_detail(:orizona, :cli)) -> 'stats' ->> 'avg_cents')::int, 3000, 'ticket médio em centavos');
select is(((city_customer_detail(:orizona, :cli)) -> 'stats' ->> 'cancelled')::int, 1, 'conta os cancelados');
select is(((city_customer_detail(:orizona, :cli)) -> 'stats' ->> 'pickup')::int, 1, 'conta as retiradas');
select is((city_customer_detail(:orizona, :cli)) -> 'top_stores' -> 0 ->> 'name', (select name from stores where id = :burger), 'loja preferida aparece');
select ok(exists (select 1 from jsonb_array_elements((city_customer_detail(:orizona, :cli)) -> 'addresses') a where a ->> 'street' = 'Rua da Ficha'),
  'endereços do cliente na cidade aparecem');
select is((city_customer_detail(:orizona, :cli)) ->> 'marketing_email', 'true', 'mostra se aceitou e-mail de propaganda');

select throws_ok(format($$select city_customer_detail(%L, %L)$$, :orizona, :cli_leo), 'Cliente não encontrado nesta cidade',
  'cliente de outra cidade não abre');
select throws_ok(format($$select city_customer_detail(%L, %L)$$, :orizona, :gabriel), 'Cliente não encontrado nesta cidade',
  'entregador sem pedido não aparece como cliente');

select pg_temp.login(:franq_leo);
select throws_ok(format($$select city_customer_detail(%L, %L)$$, :orizona, :cli), 'Sem acesso a esta cidade',
  'franqueado de outra cidade não abre');

select pg_temp.login(:dono);
select throws_ok(format($$select city_customer_detail(%L, %L)$$, :orizona, :cli), 'Sem acesso a esta cidade',
  'a loja não abre a ficha');

-- ---------------------------------------------------------------- anotações
select pg_temp.login(:operador);
select ok(city_customer_note(:orizona, :cli, '  Prefere que liguem antes de entregar  ') is not null, 'operador escreve anotação');
select is((city_customer_detail(:orizona, :cli)) -> 'notes' -> 0 ->> 'body', 'Prefere que liguem antes de entregar', 'anotação aparece na ficha, sem espaços sobrando');
select throws_ok(format($$select city_customer_note(%L, %L, '   ')$$, :orizona, :cli), 'Escreva a anotação', 'anotação vazia é recusada');
select throws_ok($$select * from customer_notes$$, '42501', null, 'ninguém lê a tabela de anotações direto');

select pg_temp.login(:cli);
select throws_ok(format($$select city_customer_detail(%L, %L)$$, :orizona, :cli), 'Sem acesso a esta cidade',
  'o próprio cliente não vê as anotações da central');

select pg_temp.logout();
select id as nota from customer_notes where profile_id = :cli limit 1 \gset
select pg_temp.login(:franq);
select lives_ok(format($$select city_customer_note_delete(%L)$$, :'nota'),
  'franqueado apaga anotação de outra pessoa');
select is(jsonb_array_length((city_customer_detail(:orizona, :cli)) -> 'notes'), 0, 'a anotação sumiu');


-- ---------------------------------------------------------------- pré-cadastro pela central
select pg_temp.logout();
select id as bairro_leo from neighborhoods where city_id <> :orizona limit 1 \gset
select pg_temp.login(:operador);
select throws_ok(format($$select city_customer_preregister(%L, '(62) 97777-1234', 'Dona Maria', false)$$, :orizona),
  'Confirme que o próprio cliente pediu o cadastro e passou os dados', 'sem confirmar que o cliente pediu, não cadastra');
select throws_ok(format($$select city_customer_preregister(%L, '7777', 'Dona Maria', true)$$, :orizona),
  'Informe o celular com DDD', 'celular sem DDD é recusado');
select throws_ok(format($$select city_customer_preregister(%L, '(62) 90000-0006', 'Outro Nome', true)$$, :orizona),
  'Esse celular já tem conta no app. Peça para o cliente entrar com ele, sem cadastro novo', 'quem já tem conta não ganha cadastro novo');
select throws_ok(format($$select city_customer_preregister(%L, '(62) 97777-1234', 'Dona Maria', true, 'Rua X', null, null, null, %L)$$, :orizona, :'bairro_leo'),
  'O bairro não é desta cidade', 'bairro de outra cidade é recusado');
select ok(city_customer_preregister(:orizona, '(62) 97777-1234', '  Dona   Maria  ', true, 'Rua das Flores', '45', 'fundos', 'perto da igreja',
  (select id from neighborhoods where city_id = :orizona and name = 'Centro')) is not null, 'operador pré-cadastra com endereço');
select throws_ok(format($$select city_customer_preregister(%L, '62977771234', 'Dona Maria', true)$$, :orizona),
  'Esse celular já tem um pré-cadastro esperando o primeiro acesso', 'não duplica o pré-cadastro');
select is((city_customer_invites(:orizona)) -> 0 ->> 'full_name', 'Dona Maria', 'aparece na lista de quem espera o primeiro acesso');
select is((city_customer_invites(:orizona)) -> 0 ->> 'phone', '(62) 9••••-1234', 'com o telefone escondido');
select throws_ok($$select * from customer_invites$$, '42501', null, 'ninguém lê os pré-cadastros direto');

select pg_temp.login(:franq_leo);
select throws_ok(format($$select city_customer_invites(%L)$$, :orizona), 'Sem acesso a esta cidade', 'outra cidade não vê os pré-cadastros');
select pg_temp.login(:dono);
select throws_ok(format($$select city_customer_preregister(%L, '(62) 96666-1234', 'Fulano', true)$$, :orizona), 'Sem acesso a esta cidade',
  'a loja não pré-cadastra cliente');

-- O cliente entra no app com o próprio celular
select pg_temp.logout();
insert into auth.users (id, phone, instance_id, aud, role) values ('a0000000-0000-0000-0000-000000000067', '5562977771234', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
insert into profiles (id, phone) values ('a0000000-0000-0000-0000-000000000067', '5562977771234') on conflict (id) do update set phone = excluded.phone;
select pg_temp.login('a0000000-0000-0000-0000-000000000067');
select is((my_signup_state()) ->> 'full_name', 'Dona Maria', 'no primeiro acesso o nome já vem pronto');
select is((my_signup_state()) ->> 'needs_terms', 'true', 'e o app pede o aceite dos termos ao próprio cliente');
select is((select street || ', ' || number from addresses where profile_id = 'a0000000-0000-0000-0000-000000000067'), 'Rua das Flores, 45', 'o endereço da central já está salvo');
select pg_temp.login(:franq);
select is((city_customer_detail(:orizona, 'a0000000-0000-0000-0000-000000000067')) -> 'registered_by' ->> 'by', 'Operador Orizona (teste)', 'a ficha mostra quem fez o pré-cadastro');
select is(jsonb_array_length(city_customer_invites(:orizona)), 0, 'sai da lista de espera');

-- Cancelar apaga o que foi digitado
select ok(city_customer_preregister(:orizona, '(62) 95555-1234', 'Seu Zé', true, 'Rua A') is not null, 'novo pré-cadastro');
select pg_temp.logout();
select id as conv from customer_invites where full_name = 'Seu Zé' \gset
select pg_temp.login(:franq);
select lives_ok(format($$select city_customer_invite_cancel(%L)$$, :'conv'), 'franqueado cancela o pré-cadastro');
select pg_temp.logout();
select is((select street from customer_invites where id = :'conv'), null, 'os dados digitados somem');

select * from finish();
rollback;
