-- Notificações para os clientes: regras de envio (limite, silêncio, quem acabou de pedir, preferências, público,
-- teste de dois textos), momentos novos, central de avisos no app e "entregador chegando".
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(42);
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
-- Hora de agora em São Paulo, para montar o silêncio sem depender da hora em que o teste roda
create or replace function pg_temp.hr() returns int language sql as $$
  select extract(hour from now() at time zone 'America/Sao_Paulo')::int;
$$;

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set cli2 '''a0000000-0000-0000-0000-000000000011'''
\set cli3 '''a0000000-0000-0000-0000-000000000012'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set pizza '''5a000000-0000-0000-0000-000000000002'''
\set leopoldo_store '''5b000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set ad1 '''ad000000-0000-0000-0000-000000000001'''

-- Sem silêncio e sem limite para começar; três clientes que aceitam promoções
update cities set rules = coalesce(rules, '{}') || '{"quiet_start": 0, "quiet_end": 0, "message_week_cap": 0}' where id = :orizona;
update profiles set marketing_consent = true, city_id = :orizona where id in (:cli, :cli2, :cli3);
update profiles set full_name = 'Karoline Souza' where id = :cli;
update orders set created_at = now() - interval '3 days' where customer_id in (:cli, :cli2, :cli3);
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select :ad1, :cli, :orizona, n.id, 'Rua 5', '30' from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';

-- ---------------------------------------------------------------- A: título, foto e caminho
select pg_temp.login(:franq);
select city_save_campaign(:orizona, jsonb_build_object('title', 'Sexta', 'trigger', 'manual', 'channel', 'push',
  'message', 'Oi {nome}, hoje tem pizza com desconto.', 'push_title', '{nome}, sexta da pizza',
  'image_url', 'https://exemplo.supabase.co/storage/v1/object/public/banners/x.jpg',
  'link', jsonb_build_object('kind', 'loja', 'store_id', :burger))) as camp \gset
select is(city_send_campaign(:'camp'), 3, 'a mensagem manual vai para os três que aceitam');
select pg_temp.logout();
select is((select title || ' | ' || url from campaign_sends where campaign_id = :'camp' and profile_id = :cli),
  'Karoline, sexta da pizza | /loja/' || :burger, 'o título leva o nome e o toque abre a loja escolhida');
select is((select image_url from pending_sends() where title like 'Karoline%'), 'https://exemplo.supabase.co/storage/v1/object/public/banners/x.jpg',
  'a fila entrega a foto para o envio');
select ok((select not is_order from pending_sends() where title like 'Karoline%'), 'e diz que é propaganda (leva o botão Pedir agora)');

select pg_temp.login(:franq);
select throws_ok(format($$ select city_save_campaign(%L, jsonb_build_object('trigger', 'manual', 'channel', 'push',
  'message', 'Mensagem de teste longa', 'link', jsonb_build_object('kind', 'loja', 'store_id', %L))) $$, :orizona, :leopoldo_store),
  'Escolha a loja que abre ao tocar', 'não dá para abrir loja de outra cidade');
select throws_ok(format($$ select city_save_campaign(%L, jsonb_build_object('trigger', 'manual', 'channel', 'push',
  'message', 'Mensagem de teste longa', 'image_url', 'http://site-qualquer.com/x.jpg')) $$, :orizona),
  'A foto precisa ser enviada pelo painel', 'foto só pelo envio do painel');
select throws_ok(format($$ select city_save_campaign(%L, jsonb_build_object('trigger', 'manual', 'channel', 'push',
  'message', 'Mensagem de teste longa', 'link', jsonb_build_object('kind', 'https://golpe.com'))) $$, :orizona),
  'Escolha o que abre ao tocar', 'o toque nunca leva para site de fora');
-- Cupom junto: o caminho leva o cupom para a sacola já preencher
insert into coupons (id, city_id, code, type, value, active) values ('cc000000-0000-0000-0000-0000000000a1', :orizona, 'SEXTA10', 'valor', 1000, true);
select city_save_campaign(:orizona, jsonb_build_object('trigger', 'carrinho', 'channel', 'push', 'message', 'Sua sacola te espera, {nome}',
  'coupon_id', 'cc000000-0000-0000-0000-0000000000a1')) as camp_cart \gset
select pg_temp.logout();
select is(app.campaign_url((select c from campaigns c where c.id = :'camp_cart')), '/sacola?cupom=SEXTA10',
  'carrinho abre a sacola com o cupom');

-- ---------------------------------------------------------------- central de avisos
select id as send_cli from campaign_sends where campaign_id = :'camp' and profile_id = :cli \gset
select id as send_cli2 from campaign_sends where campaign_id = :'camp' and profile_id = :cli2 \gset
select pg_temp.login(:cli);
select is(jsonb_array_length(my_notices()), 1, 'o cliente vê o aviso na central do app');
select is(my_notices_unread(), 1, 'com a bolinha de não lido');
select notice_opened(:'send_cli2');
select mark_notices_read();
select is(my_notices_unread(), 0, 'abrir a central marca como lido');
select notice_opened(:'send_cli');
select pg_temp.logout();
select ok((select opened_at is not null from campaign_sends where id = :'send_cli'), 'tocar conta como aberta');
select ok((select opened_at is null and read_at is null from campaign_sends where id = :'send_cli2'), 'e ninguém marca o aviso de outra pessoa');
select pg_temp.login(:cli2);
select is((select count(*)::int from jsonb_array_elements(my_notices()) x where x->>'title' like 'Karoline%'), 0, 'cada um só vê os próprios avisos');
select pg_temp.logout();

-- ---------------------------------------------------------------- C: preferências do cliente
select pg_temp.login(:cli2);
select is(set_notify_prefs('{"promocoes": false, "hackear": true, "lembretes": "sim"}') ->> 'promocoes', 'false', 'o cliente desliga as promoções');
select ok((select notify_prefs = '{"promocoes": false}' from profiles where id = :cli2), 'e só guarda as opções que existem');
select pg_temp.logout();
select pg_temp.login(:franq);
select city_save_campaign(:orizona, jsonb_build_object('trigger', 'manual', 'channel', 'push', 'message', 'Promo de teste dois')) as camp2 \gset
select is(city_send_campaign(:'camp2'), 2, 'quem desligou as promoções não recebe');
select pg_temp.logout();

-- ---------------------------------------------------------------- C: limite por semana
update cities set rules = rules || '{"message_week_cap": 2}' where id = :orizona;
select pg_temp.login(:franq);
select city_save_campaign(:orizona, jsonb_build_object('trigger', 'manual', 'channel', 'push', 'message', 'Promo de teste três')) as camp3 \gset
select is(city_send_campaign(:'camp3'), 0, 'com limite de 2 por semana, quem já recebeu 2 fica de fora');
select pg_temp.logout();
update cities set rules = rules || '{"message_week_cap": 3}' where id = :orizona;
select pg_temp.login(:franq);
select city_save_campaign(:orizona, jsonb_build_object('trigger', 'manual', 'channel', 'push', 'message', 'Promo de teste quatro')) as camp4 \gset
select is(city_send_campaign(:'camp4'), 2, 'com limite de 3, ainda cabe mais uma');
select pg_temp.logout();
update cities set rules = rules || '{"message_week_cap": 0}' where id = :orizona;

-- ---------------------------------------------------------------- C: público escolhido
select pg_temp.login(:franq);
select city_save_campaign(:orizona, jsonb_build_object('trigger', 'manual', 'channel', 'push', 'message', 'Só para o bairro Campo Formoso',
  'audience', jsonb_build_object('kind', 'bairro', 'neighborhood_id',
    (select id from neighborhoods where city_id = 'c0000000-0000-0000-0000-00000000000a' and name = 'Campo Formoso')))) as camp_bairro \gset
select is(city_send_campaign(:'camp_bairro'), 1, 'por bairro: só quem tem endereço lá');
select city_save_campaign(:orizona, jsonb_build_object('trigger', 'manual', 'channel', 'push', 'message', 'Para quem nunca pediu',
  'audience', jsonb_build_object('kind', 'nunca_pediu'), 'message_b', 'Segundo texto para testar')) as camp_ab \gset
select is(city_send_campaign(:'camp_ab'), 2, 'nunca pediu: os dois que aceitam promoções');
select throws_ok(format($$ select city_save_campaign(%L, jsonb_build_object('trigger', 'manual', 'channel', 'push',
  'message', 'Mensagem de teste longa', 'audience', jsonb_build_object('kind', 'pediu_loja', 'store_id', %L))) $$, :orizona, :leopoldo_store),
  'Escolha a loja do público', 'público só com loja da cidade');
select pg_temp.logout();
select ok((select bool_and(variant is not null) and bool_and(message = case variant when 'A' then 'Para quem nunca pediu' else 'Segundo texto para testar' end)
  from campaign_sends where campaign_id = :'camp_ab'), 'teste de dois textos: cada um recebe o texto da sua metade');

-- ---------------------------------------------------------------- C: horário de silêncio
update cities set rules = rules || jsonb_build_object('quiet_start', pg_temp.hr(), 'quiet_end', (pg_temp.hr() + 1) % 24) where id = :orizona;
select ok(app.quiet_until(:orizona) > now(), 'agora está no silêncio');
select pg_temp.login(:franq);
select city_save_campaign(:orizona, jsonb_build_object('trigger', 'manual', 'channel', 'push', 'message', 'Mandada no silêncio')) as camp_q \gset
select is(city_send_campaign(:'camp_q'), 2, 'a manual entra na fila');
select pg_temp.logout();
select ok((select bool_and(deliver_after > now()) from campaign_sends where campaign_id = :'camp_q'), 'mas só sai quando o silêncio acaba');
select is((select count(*)::int from pending_sends() where message = 'Mandada no silêncio'), 0, 'o envio não pega a que está esperando');
select pg_temp.login(:cli);
select is((select count(*)::int from jsonb_array_elements(my_notices()) x where x->>'message' = 'Mandada no silêncio'), 0,
  'nem a central mostra antes da hora');
select pg_temp.logout();
-- automática no silêncio não entra (a próxima rodada depois do silêncio manda)
insert into campaigns (id, city_id, trigger, channel, message, schedule)
values ('ca000000-0000-0000-0000-0000000000b1', :orizona, 'boas_vindas', 'push', 'Bem-vindo, {nome}!', '{"days": 1}');
update profiles set created_at = now() - interval '2 days' where id in (:cli, :cli2, :cli3);
select is(app.run_campaign((select c from campaigns c where c.id = 'ca000000-0000-0000-0000-0000000000b1')), 0, 'automática no silêncio não sai');
update cities set rules = rules || '{"quiet_start": 0, "quiet_end": 0}' where id = :orizona;

-- ---------------------------------------------------------------- B: momentos novos
select is(app.run_campaign((select c from campaigns c where c.id = 'ca000000-0000-0000-0000-0000000000b1')), 2,
  'boas-vindas: quem criou a conta há 1 dia e ainda não pediu (cli2 desligou promoções)');
select is(app.run_campaign((select c from campaigns c where c.id = 'ca000000-0000-0000-0000-0000000000b1')), 0, 'e sai uma vez só');

-- cupom pessoal vencendo amanhã
insert into coupons (id, city_id, code, type, value, active, profile_id, valid_to)
values ('cc000000-0000-0000-0000-0000000000a2', :orizona, 'ROLETA5', 'valor', 500, true, :cli3, now() + interval '20 hours');
insert into campaigns (id, city_id, trigger, channel, message)
values ('ca000000-0000-0000-0000-0000000000b2', :orizona, 'cupom_vencendo', 'push', '{nome}, seu cupom {cupom} vence amanhã!');
select is(app.run_campaign((select c from campaigns c where c.id = 'ca000000-0000-0000-0000-0000000000b2')), 1, 'cupom vencendo: avisa o dono do cupom');
select ok((select message like '%ROLETA5 vence amanhã!' and url = '/carteira' from campaign_sends where campaign_id = 'ca000000-0000-0000-0000-0000000000b2'),
  'com o código do cupom dele e abrindo os cupons');

-- loja favorita abriu agora
delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at)
select :burger, extract(dow from now() at time zone 'America/Sao_Paulo')::int,
       ((now() at time zone 'America/Sao_Paulo') - interval '10 minutes')::time, '23:59';
update stores set is_open = true, status = 'ativa', paused_until = null where id = :burger;
insert into favorite_stores (profile_id, store_id, city_id) values (:cli, :burger, :orizona);
insert into campaigns (id, city_id, trigger, channel, message)
values ('ca000000-0000-0000-0000-0000000000b3', :orizona, 'favorita_abriu', 'push', '{nome}, a {loja} acabou de abrir!');
select is(app.run_campaign((select c from campaigns c where c.id = 'ca000000-0000-0000-0000-0000000000b3')), 1, 'loja favorita abriu: avisa quem favoritou');
select ok((select url = '/loja/' || :burger and message like '%acabou de abrir!' from campaign_sends where campaign_id = 'ca000000-0000-0000-0000-0000000000b3'),
  'e o toque abre a loja');
-- quem desliga as novidades das favoritas não recebe
update profiles set notify_prefs = '{"favoritas": false}' where id = :cli;
delete from campaign_sends where campaign_id = 'ca000000-0000-0000-0000-0000000000b3';
select is(app.run_campaign((select c from campaigns c where c.id = 'ca000000-0000-0000-0000-0000000000b3')), 0, 'quem desligou as favoritas não recebe');
update profiles set notify_prefs = '{}' where id = :cli;

-- loja nova na cidade
update stores set created_at = now() - interval '1 day' where id = :burger;
insert into campaigns (id, city_id, trigger, channel, message)
values ('ca000000-0000-0000-0000-0000000000b4', :orizona, 'loja_nova', 'push', 'Chegou a {loja} no app, {nome}!');
select ok(app.run_campaign((select c from campaigns c where c.id = 'ca000000-0000-0000-0000-0000000000b4')) >= 1, 'loja nova: avisa a cidade');
select lives_ok($$ select app.run_campaign(c) from campaigns c where c.trigger in ('hora_de_sempre', 'repor') $$, 'hora de sempre e hora de repor rodam');

-- ---------------------------------------------------------------- quem acabou de pedir
insert into push_tokens (token, profile_id, platform, target) values ('ExponentPushToken[cli-teste]', :cli, 'android', 'cliente');
select pg_temp.login(:cli);
select (place_order(:burger, 'entrega', :ad1,
  (select jsonb_build_array(jsonb_build_object('product_id', id, 'quantity', 2)) from products where store_id = '5a000000-0000-0000-0000-000000000001' and name = 'Item simples'),
  'dinheiro_entrega') ->> 'order_id') as oid \gset
select pg_temp.logout();
select pg_temp.login(:franq);
select city_save_campaign(:orizona, jsonb_build_object('trigger', 'manual', 'channel', 'push', 'message', 'Depois do pedido')) as camp_after \gset
select city_send_campaign(:'camp_after');
select pg_temp.logout();
select is((select count(*)::int from campaign_sends where campaign_id = :'camp_after' and profile_id = :cli), 0, 'quem pediu agora não recebe propaganda');

-- ---------------------------------------------------------------- aviso do pedido e entregador chegando
select pg_temp.logout();
select app.as_server();
update orders set status = 'aceito' where id = :'oid';
select is((select title || ' | ' || url from campaign_sends where ref = 'pedido:' || :'oid' || ':aceito'),
  (select name from stores where id = :burger) || ' | /pedido/' || :'oid', 'aviso do pedido vem com o nome da loja e abre o pedido');
update orders set status = 'em_preparo' where id = :'oid';
update orders set status = 'pronto' where id = :'oid';
update orders set status = 'coletado', partner_id = :gabriel,
  address_snapshot = coalesce(address_snapshot, '{}') || '{"lat": -17.0330, "lng": -48.2960}' where id = :'oid';
update partners set position = app.point(-17.0400, -48.2960) where id = :gabriel;
select is((select count(*)::int from campaign_sends where ref = 'pedido:' || :'oid' || ':chegando'), 0, 'longe (800 m) ainda não avisa');
update partners set position = app.point(-17.0332, -48.2961) where id = :gabriel;
update partners set position = app.point(-17.0331, -48.2960) where id = :gabriel;
select is((select count(*)::int from campaign_sends where ref = 'pedido:' || :'oid' || ':chegando'), 1, 'perto avisa "o entregador está chegando", uma vez só');

select * from finish();
rollback;
