-- E-mail marketing: só recebe quem aceitou e tem e-mail; aceite separado do push/WhatsApp; link para sair da lista.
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

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set cli2 '''a0000000-0000-0000-0000-000000000011'''
\set cli3 '''a0000000-0000-0000-0000-000000000012'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
-- Sem horário de silêncio e sem limite por semana (regras das notificações, testadas no 76): o teste roda a qualquer hora
update cities set rules = coalesce(rules, '{}') || '{"quiet_start": 0, "quiet_end": 0, "message_week_cap": 0}' where id = :orizona;

-- cli2 aceita push/WhatsApp mas não e-mail; cli3 tem e-mail mas não aceitou nada
update profiles set marketing_consent = true, email = 'cli2@exemplo.com' where id = :cli2;
update profiles set email = 'cli3@exemplo.com' where id = :cli3;

-- 1) O aceite
select pg_temp.login(:cli);
select throws_ok($$ update profiles set marketing_email_consent = true where id = 'a0000000-0000-0000-0000-000000000006' $$,
  'Cadastre seu e-mail para receber promoções por e-mail', 'sem e-mail cadastrado não dá para aceitar');
select lives_ok($$ update profiles set email = 'cliente@exemplo.com', marketing_email_consent = true where id = 'a0000000-0000-0000-0000-000000000006' $$,
  'com e-mail, o cliente aceita');
select ok((select marketing_email_consent_at is not null and not marketing_consent from profiles where id = :cli),
  'fica a data do aceite, e o aceite de push e WhatsApp não muda junto');
select pg_temp.logout();
select is((select count(*) from profiles where marketing_email_consent), 1::bigint, 'ninguém começa aceitando: só quem marcou');

-- 2) A campanha por e-mail
select pg_temp.login(:franq);
select city_save_campaign(:orizona, jsonb_build_object('title', 'Promoção da semana', 'trigger', 'manual', 'channel', 'email',
  'message', 'Oi {nome}, tem novidade no app esta semana.')) as camp_email \gset
select city_save_campaign(:orizona, jsonb_build_object('title', 'Aviso push', 'trigger', 'manual', 'channel', 'push',
  'message', 'Oi {nome}, tem novidade no app esta semana.')) as camp_push \gset
select is((city_marketing(:orizona) ->> 'audience_email')::int, 1, 'o painel mostra quantos aceitam e-mail');
select is(city_send_campaign(:'camp_email'), 1, 'a campanha por e-mail vai só para quem aceitou e-mail');
select is(city_send_campaign(:'camp_push'), 1, 'e a de push só para quem aceitou push');
select pg_temp.logout();
select is((select profile_id from campaign_sends where campaign_id = :'camp_email'), :cli::uuid, 'quem recebeu o e-mail foi o cliente que aceitou');
select is((select profile_id from campaign_sends where campaign_id = :'camp_push'), :cli2::uuid, 'e o push foi para o outro');

-- 3) A fila de envio
select is((select email || ' | ' || subject from pending_sends() where channel = 'email'), 'cliente@exemplo.com | Promoção da semana', 'a fila entrega o e-mail e o assunto');
select ok((select unsubscribe is not null from pending_sends() where channel = 'email'), 'e o código para sair da lista');
select ok((select email is null and unsubscribe is null from pending_sends() where channel = 'push'), 'o push não leva e-mail nem código');
select unsubscribe as tok from pending_sends() where channel = 'email' \gset
select pg_temp.login(:cli);
select throws_ok($$ select * from pending_sends() $$, '42501', null, 'o app não lê a fila de envio');
select throws_ok($$ select * from email_unsubscribe $$, '42501', null, 'nem os códigos de saída');

-- 4) Sair da lista pelo link, sem login
select pg_temp.logout();
select set_config('role', 'anon', true);
select is(email_unsubscribe(gen_random_uuid()), false, 'código que não existe não faz nada');
select is(email_unsubscribe(:'tok'), true, 'o link de saída funciona sem login');
select pg_temp.logout();
select ok((select not marketing_email_consent and marketing_email_consent_at is null and email = 'cliente@exemplo.com' from profiles where id = :cli),
  'o cliente saiu da lista e o e-mail dele continua no cadastro');
select ok((select email is null from pending_sends() where channel = 'email'), 'e o e-mail que ainda estava na fila não sai mais');

select * from finish();
rollback;
