-- Lote 2 (26/12): mototáxi seguro. Contatos de confiança, viagem tranquila, primeira corrida na oferta,
-- bloquear piloto (despacho pula), parada longa pergunta ao passageiro e "pedir ajuda" vira emergência.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(33);

-- Seguro de acidentes do mototáxi (decisão 8 de 26/12) marcado pela rede: teste próprio no 121
insert into city_insurance (city_id, kind, policy_number, valid_until) select id, 'acidentes_pessoais', 'AP-TESTE', '2030-12-31' from cities;

update ride_settings set pickup_code = false, photo_proof = false;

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
create or replace function pg_temp.offer(r uuid) returns public.dispatch_offers language sql security definer as $$
  select * from public.dispatch_offers where ride_id = r and responded_at is null limit 1;
$$;
create or replace function pg_temp.pin(r uuid) returns text language sql security definer as $$
  select delivery_code::text from public.rides where id = r;
$$;
create or replace function pg_temp.pilot(uid uuid, woman boolean default false) returns void language plpgsql security definer as $$
begin
  insert into public.moto_pilots (partner_id, city_id, status, birth_date, cnh_category, cnh_first_date, cnh_ear, course_done, plate, extra_helmet, is_woman)
  select uid, p.city_id, 'aprovado', '1990-01-01', 'A', '2012-01-01', true, true, 'MOT1A23', true, woman from public.partners p where p.id = uid;
end $$;

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set reuber '''a0000000-0000-0000-0000-000000000011'''
\set carlos '''a0000000-0000-0000-0000-000000000012'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location, label)
select 'ad000000-0000-0000-0000-0000000001e1', :cli, :orizona, n.id, 'Rua 1', '10', app.point(-17.0331, -48.2962), 'Casa'
from neighborhoods n where n.city_id = :orizona and n.name = 'Centro';
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location, label)
select 'ad000000-0000-0000-0000-0000000001e2', :cli, :orizona, n.id, 'Rua 8', '200', app.point(-17.0270, -48.2890), 'Trabalho'
from neighborhoods n where n.city_id = :orizona and n.name = 'Vila Nova';
update cities set rules = rules || '{"auto_dispatch": 1}' where id = :orizona;
update partners set tip_pix_key = '+5562900000008' where id = :gabriel;
select pg_temp.pilot(:gabriel);
select pg_temp.pilot(:reuber);

-- Desligado: nem cotação
select pg_temp.login(:cli);
select throws_ok($$select ride_quote('moto', 'ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2')$$,
  'Mototáxi ainda não chegou na sua cidade', 'mototáxi desligado não cota');
select pg_temp.login(:franq);
select throws_ok($$select ride_settings_save('c0000000-0000-0000-0000-00000000000a', 'moto', '{"enabled": true}')$$,
  'Só a rede liga o mototáxi numa cidade (precisa da prefeitura, do advogado e do seguro)', 'franqueado não liga o mototáxi');
select pg_temp.login(:rede);
select ride_settings_save(:orizona, 'moto', '{"enabled": true, "base_cents": 400, "per_km_cents": 150, "min_cents": 600}');

\set kar '''a0000000-0000-0000-0000-000000000007'''

select pg_temp.logout();
insert into push_tokens (token, profile_id, platform, target) values ('ExponentPushToken[teste-119-cli]', :cli, 'android', 'cliente');

-- 1. Contatos de confiança
select pg_temp.login(:cli);
select is(my_safety() ->> 'share_mode', 'nunca', 'começa sem avisar ninguém');
select throws_ok($$select trusted_contacts_save('[{"name":"A","phone":"62999990001"}]', 'sempre')$$, 'Informe o nome do contato', 'nome curto recusado');
select throws_ok($$select trusted_contacts_save('[{"name":"Mãe","phone":"123"}]', 'sempre')$$, 'Celular de Mãe inválido', 'celular inválido recusado');
select throws_ok($$select trusted_contacts_save('[{"name":"Aa","phone":"62999990001"},{"name":"Bb","phone":"62999990002"},{"name":"Cc","phone":"62999990003"},{"name":"Dd","phone":"62999990004"}]', 'sempre')$$,
  'Até 3 contatos de confiança', 'no máximo 3');
select throws_ok($$select trusted_contacts_save('[]', 'as vezes')$$, 'Escolha quando avisar', 'modo inválido');
select is(jsonb_array_length(trusted_contacts_save('[{"name":"Mãe","phone":"(62) 99999-0001"},{"name":"Irmão","phone":"62999990002"}]', 'sempre') -> 'contacts'), 2, 'salva 2 contatos');
select is((select count(*)::int from trusted_contacts), 2, 'dono lê os próprios contatos');
select throws_ok($$insert into trusted_contacts (profile_id, name, phone, position) values (auth.uid(), 'Xx', '62999990009', 3)$$, '42501', null, 'não grava direto na tabela');
select pg_temp.login(:kar);
select is((select count(*)::int from trusted_contacts), 0, 'outra pessoa não vê os contatos');
select pg_temp.logout();
select ok(app.share_now('noite', '2026-12-26 23:30-03'), 'noite vale às 23h30');
select ok(app.share_now('noite', '2026-12-27 04:10-03'), 'noite vale às 4h10');
select ok(not app.share_now('noite', '2026-12-26 15:00-03'), 'noite não vale às 15h');

-- 2. Viagem tranquila e primeira corrida
select pg_temp.login(:gabriel);
select partner_set_mode('moto');
select partner_set_online(true, -17.0335, -48.2962);
select pg_temp.logout();
update partners set rating = 4.9 where id = :gabriel;
select pg_temp.login(:cli);
select ride_quote('moto', 'ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2') ->> 'price_cents' as price \gset
select moto_request('ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2', 'dinheiro', :price, quiet => true) as r1 \gset
select pg_temp.logout();
select is((pg_temp.offer(:'r1')).details ->> 'quiet', 'true', 'oferta avisa viagem tranquila');
select is((pg_temp.offer(:'r1')).details ->> 'first_ride', 'true', 'oferta avisa primeira corrida');
select pg_temp.login(:gabriel);
select partner_accept_ride((pg_temp.offer(:'r1')).id);
select is((ride_detail(:'r1') ->> 'quiet')::boolean, true, 'piloto vê viagem tranquila na corrida');
select is(ride_detail(:'r1') -> 'share', 'null'::jsonb, 'piloto não vê os contatos do passageiro');
select partner_ride_step(:'r1', 'cheguei_coleta');
select partner_ride_step(:'r1', 'embarcou', pg_temp.pin(:'r1'));
select pg_temp.login(:cli);
select is((ride_detail(:'r1') -> 'share' ->> 'now')::boolean, true, 'modo sempre: app sugere avisar os contatos');
select is(jsonb_array_length(ride_detail(:'r1') -> 'share' -> 'contacts'), 2, 'passageiro recebe os contatos para avisar');
select throws_ok(format($$select ride_block_partner(%L)$$, :'r1'), 'Dá para bloquear depois que a corrida terminar', 'não bloqueia no meio da corrida');

-- 3. Parada longa
select pg_temp.logout();
select app.ride_stop_watch();
select ok((select stop_point is not null and stop_alert_at is null from rides where id = :'r1'), 'primeira volta só marca o ponto');
update rides set stop_since = now() - interval '4 minutes' where id = :'r1';
select is(app.ride_stop_watch(), 1, 'parada de 4 min longe do destino pergunta ao passageiro');
select is((select count(*)::int from push_outbox where profile_id = :cli and title = 'Está tudo bem?'), 1, 'passageiro recebe o aviso no celular');
select is(app.ride_stop_watch(), 0, 'não pergunta de novo na mesma parada');
select pg_temp.login(:gabriel);
select is((ride_detail(:'r1') ->> 'stop_check')::boolean, false, 'piloto não vê a pergunta');
select pg_temp.login(:kar);
select throws_ok(format($$select ride_stop_answer(%L, false)$$, :'r1'), 'Corrida não encontrada', 'outro não responde');
select pg_temp.login(:cli);
select is((ride_detail(:'r1') ->> 'stop_check')::boolean, true, 'passageiro vê "Está tudo bem?"');
select ride_stop_answer(:'r1', false);
select pg_temp.logout();
select ok((select sos_at is not null and dispatch_alert and stop_answer = 'ajuda' from rides where id = :'r1'), 'pedir ajuda vira emergência na central');

-- 4. Bloquear piloto
select pg_temp.login(:gabriel);
select partner_ride_step(:'r1', 'finalizei');
select pg_temp.login(:cli);
select ride_block_partner(:'r1', 'Correu demais');
select is((ride_detail(:'r1') ->> 'blocked')::boolean, true, 'passageiro vê que bloqueou');
select pg_temp.login(:gabriel);
select is((select count(*)::int from partner_blocks), 0, 'piloto não fica sabendo do bloqueio');
select pg_temp.login(:cli);
select moto_request('ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2', 'dinheiro', :price) as r2 \gset
select pg_temp.logout();
select is((pg_temp.offer(:'r2')).partner_id, null, 'piloto bloqueado não recebe a corrida desse cliente');
select pg_temp.login(:cli);
select ride_unblock_partner(:'r1');
select pg_temp.logout();
select app.dispatch_ride(:'r2');
select is((pg_temp.offer(:'r2')).partner_id, :gabriel::uuid, 'desbloqueado volta a receber');

select * from finish();
rollback;
