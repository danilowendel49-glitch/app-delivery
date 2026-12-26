-- Lote 1 da comparação com os apps grandes (26/12): tipo do item, código de coleta, foto na coleta e na entrega,
-- conversa cliente x entregador sem telefone, e os avisos de encomenda voltando a entrar na fila do celular.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(34);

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
create or replace function pg_temp.offer(r uuid) returns public.dispatch_offers language sql as $$
  select * from public.dispatch_offers where ride_id = r and responded_at is null limit 1;
$$;
create or replace function pg_temp.code(r uuid, which text) returns text language sql security definer as $$
  select case which when 'coleta' then pickup_code::text else delivery_code::text end from public.rides where id = r;
$$;
create or replace function pg_temp.wrong(c text) returns text language sql as $$
  select case when c = '0000' then '1111' else '0000' end;
$$;
-- Simula a foto que o app mandou para o Storage
create or replace function pg_temp.photo(path text) returns void language sql as $$
  insert into storage.objects (bucket_id, name, owner) values ('ride-photos', path, null);
$$;

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set cli_leo '''a0000000-0000-0000-0000-000000000007'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location, label)
select 'ad000000-0000-0000-0000-0000000001e1', :cli, :orizona, n.id, 'Rua 1', '10', app.point(-17.0331, -48.2962), 'Casa'
from neighborhoods n where n.city_id = :orizona and n.name = 'Centro';
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location, label)
select 'ad000000-0000-0000-0000-0000000001e2', :cli, :orizona, n.id, 'Rua 8', '200', app.point(-17.0270, -48.2890), 'Casa da Maria'
from neighborhoods n where n.city_id = :orizona and n.name = 'Vila Nova';
update cities set rules = rules || '{"auto_dispatch": 1}' where id = :orizona;
update ride_settings set enabled = true where city_id = :orizona and kind = 'encomenda';
insert into push_tokens (token, profile_id, platform, target) values
  ('ExponentPushToken[teste-118-cli]', :cli, 'android', 'cliente'),
  ('ExponentPushToken[teste-118-gab]', :gabriel, 'android', 'parceiro')
on conflict (token) do update set profile_id = excluded.profile_id, target = excluded.target;

-- 1. Começa ligado e a cidade pode desligar
select is((select pickup_code and photo_proof from ride_settings where city_id = :orizona and kind = 'encomenda'), true,
  'código de coleta e fotos começam ligados');
select pg_temp.login(:franq);
select lives_ok($$select ride_settings_save('c0000000-0000-0000-0000-00000000000a', 'encomenda', '{"photo_proof": false}')$$,
  'franqueado desliga as fotos');
select is((select photo_proof from ride_settings where city_id = 'c0000000-0000-0000-0000-00000000000a' and kind = 'encomenda'), false, 'ficou desligado');
select lives_ok($$select ride_settings_save('c0000000-0000-0000-0000-00000000000a', 'encomenda', '{"photo_proof": true}')$$, 'e liga de novo');

-- 2. Tipo do item
select pg_temp.login(:gabriel);
select partner_set_online(true, -17.0335, -48.2962);
select pg_temp.login(:cli);
select ride_quote('encomenda', 'ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2') as q \gset
select throws_ok(format($$select ride_request('encomenda', 'enviar', 'ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2',
  '{"description": "Celular", "size": "P", "category": "arma", "rules_ok": true}', 'Maria', null, 'dinheiro', %s)$$,
  (:'q'::jsonb ->> 'price_cents')::int), 'Escolha o tipo do item', 'tipo fora da lista é recusado');
select ride_request('encomenda', 'enviar', 'ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2',
  '{"description": "Contrato assinado", "size": "P", "category": "documento", "rules_ok": true}', 'Maria Souza', null,
  'dinheiro', (:'q'::jsonb ->> 'price_cents')::int) as r1 \gset
select is(ride_detail(:'r1') -> 'package' ->> 'category', 'documento', 'tipo do item guardado no pedido');
select is(ride_detail(:'r1') ->> 'pickup_code', pg_temp.code(:'r1', 'coleta'), 'quem pediu vê o código de coleta');
select throws_ok($$select pickup_code from rides$$, '42501', null, 'código de coleta não sai direto da tabela');
select throws_ok($$select pickup_photo from rides$$, '42501', null, 'nem a foto direto da tabela');

-- 3. Conversa: só depois que tem entregador
select throws_ok(format($$select send_ride_message(%L, 'Oi')$$, :'r1'), 'Ainda não tem entregador', 'sem entregador não tem conversa');
select pg_temp.logout();
select pg_temp.offer(:'r1') as off \gset
select pg_temp.login(:gabriel);
select is(partner_accept_ride((:'off'::dispatch_offers).id), :'r1'::uuid, 'Gabriel aceita');
select is(ride_detail(:'r1') ->> 'pickup_code', null, 'entregador não vê o código de coleta');
select is(ride_detail(:'r1') ->> 'pickup_code_required', 'true', 'mas sabe que precisa pedir');
select is((ride_detail(:'r1') ->> 'chat_open')::boolean, true, 'conversa aberta');
select lives_ok(format($$select send_ride_message(%L, 'Cheguei no portão')$$, :'r1'), 'entregador manda mensagem');
select pg_temp.login(:cli);
select lives_ok(format($$select send_ride_message(%L, 'Já estou descendo')$$, :'r1'), 'cliente responde');
select is((select count(*)::int from ride_messages where ride_id = :'r1'), 2, 'cliente vê as duas mensagens');
select pg_temp.login(:cli_leo);
select is((select count(*)::int from ride_messages where ride_id = :'r1'), 0, 'outra pessoa não vê a conversa');
select throws_ok(format($$select send_ride_message(%L, 'oi')$$, :'r1'), 'Encomenda não encontrada', 'nem escreve nela');
select throws_ok(format($$insert into ride_messages (ride_id, city_id, sender_role, sender_id, body) values (%L, %L, 'cliente', %L, 'x')$$,
  :'r1', :orizona, :cli_leo), '42501', null, 'ninguém grava mensagem direto na tabela');
select pg_temp.login(:franq);
select is((select count(*)::int from ride_messages where ride_id = :'r1'), 2, 'a central lê a conversa');
select pg_temp.logout();
select ok(exists (select 1 from push_outbox where profile_id = :cli and kind = 'conversa'), 'cliente recebe aviso da mensagem no celular');
select ok(exists (select 1 from push_outbox where profile_id = :cli and kind = 'encomenda' and ref = 'encomenda:' || :'r1' || ':a_caminho'),
  'aviso de entregador a caminho volta a entrar na fila');

-- 4. Coleta: foto e código
select pg_temp.login(:gabriel);
select partner_ride_step(:'r1', 'cheguei_coleta');
select throws_ok(format($$select partner_ride_step(%L, 'coletei', %L)$$, :'r1', pg_temp.code(:'r1', 'coleta')), 'Tire a foto do item antes de sair',
  'sem foto não sai da coleta');
select throws_ok(format($$select partner_ride_photo(%L, 'coleta', %L)$$, :'r1', :'r1' || '/coleta-abc.jpg'), 'A foto não chegou. Tente de novo.',
  'foto que não subiu não vale');
select throws_ok(format($$select partner_ride_photo(%L, 'coleta', %L)$$, :'r1', 'outra/coleta-abc.jpg'), 'Foto inválida',
  'foto de outra pasta não vale');
select pg_temp.logout();
select pg_temp.photo(:'r1' || '/coleta-abc.jpg');
select pg_temp.login(:gabriel);
select ok(app.ride_photo_access(:'r1' || '/coleta-x.jpg', true), 'entregador da encomenda pode mandar foto');
select lives_ok(format($$select partner_ride_photo(%L, 'coleta', %L)$$, :'r1', :'r1' || '/coleta-abc.jpg'), 'foto da coleta gravada');
select is(partner_ride_step(:'r1', 'coletei', pg_temp.wrong(pg_temp.code(:'r1', 'coleta'))) ->> 'ok', 'false', 'código de coleta errado não coleta');
select is(partner_ride_step(:'r1', 'coletei', pg_temp.code(:'r1', 'coleta')) ->> 'ok', 'true', 'código certo coleta');
select pg_temp.login(:cli_leo);
select ok(not app.ride_photo_access(:'r1' || '/coleta-abc.jpg', false), 'outra pessoa não vê a foto');

-- 5. Entrega pede a foto
select pg_temp.login(:gabriel);
select partner_ride_step(:'r1', 'cheguei_entrega');
select throws_ok(format($$select partner_ride_step(%L, 'entreguei', %L)$$, :'r1', pg_temp.code(:'r1', 'entrega')), 'Tire a foto do item entregue primeiro',
  'sem foto não finaliza');
select pg_temp.logout();
select pg_temp.photo(:'r1' || '/entrega-abc.jpg');
select pg_temp.login(:gabriel);
select partner_ride_photo(:'r1', 'entrega', :'r1' || '/entrega-abc.jpg');
select is(partner_ride_step(:'r1', 'entreguei', pg_temp.code(:'r1', 'entrega')) ->> 'ok', 'true', 'com foto e código entrega');
select pg_temp.login(:cli);
select is(ride_detail(:'r1') ->> 'dropoff_photo', :'r1' || '/entrega-abc.jpg', 'cliente vê a foto da entrega');

select * from finish();
rollback;
