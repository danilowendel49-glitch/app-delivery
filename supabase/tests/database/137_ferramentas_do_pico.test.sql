-- Ferramentas do pico (28/12): modos da operação (o que ligam, a troca e a volta), chuva pelos valores do
-- franqueado, chamar pilotos desligados, os passos novos da solução e quem pode cada coisa.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(75);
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
create or replace function pg_temp.step(res jsonb, k text) returns jsonb language sql as $$
  select x from jsonb_array_elements(res -> 'steps') x where x ->> 'key' = k limit 1;
$$;
create or replace function pg_temp.pilot(uid uuid) returns void language plpgsql security definer as $$
begin
  insert into public.moto_pilots (partner_id, city_id, status, birth_date, cnh_category, cnh_first_date, cnh_ear, course_done, plate, extra_helmet, is_woman)
  select uid, p.city_id, 'aprovado', '1990-01-01', 'A', '2012-01-01', true, true, 'MOT1A23', true, false from public.partners p where p.id = uid
  on conflict (partner_id) do update set status = 'aprovado';
end $$;

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set dono '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set leo '''a0000000-0000-0000-0000-000000000009'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set bulhoes '''c0000000-0000-0000-0000-00000000000b'''

-- Cidade no normal: 2 entregas por entregador, sem horário de pico, sem chuva, prazo no automático
delete from peak_windows where city_id = :orizona;
update cities set rules = (coalesce(rules, '{}') - 'partner_max_orders' - 'partner_max_orders_peak' - 'partner_max_orders_now'
  - 'partner_max_orders_now_until' - 'peak_boost_until' - 'rain_until') || '{"auto_dispatch": 0, "rain_bonus_cents": 0}' where id = :orizona;
delete from city_busy where city_id = :orizona;
delete from monitor_actions;
delete from partner_calls;
update delivery_fee_rules set rain_extra_cents = 0, rain_extra_on = false where city_id = :orizona;
update ride_settings set enabled = true, paused = false, pause_note = null, paused_until = null where city_id = :orizona and kind = 'encomenda';
update ride_settings set enabled = false, paused = false, pause_note = null, paused_until = null where city_id = :orizona and kind = 'moto';
insert into city_insurance (city_id, kind, policy_number, valid_until) select id, 'acidentes_pessoais', 'AP-TESTE', '2030-12-31' from cities
on conflict do nothing;
update partners set online = false;
update partners set status = 'aprovado', work_mode = 'entregas', moto_only = false, city_id = :orizona where id in (:gabriel, :leo);
select pg_temp.pilot(:leo);
insert into push_tokens (token, profile_id, platform, target) values
  ('ExponentPushToken[teste-pico-0001]', :gabriel, 'android', 'parceiro'), ('ExponentPushToken[teste-pico-0002]', :leo, 'android', 'parceiro')
on conflict do nothing;
delete from push_outbox where kind = 'chamado';
select id as role_op from user_roles where profile_id = :operador and role = 'cidade_operador' \gset

-- ------------------------------------------------------------------------------------------------ quem pode
select pg_temp.login(:cli);
select throws_ok(format('select city_peak_tools(%L)', :orizona), null, null, 'cliente não lê as ferramentas do pico');
select throws_ok(format('select city_set_mode(%L, %L)', :orizona, 'pico'), null, null, 'cliente não troca o modo');
select throws_ok(format('select city_call_pilots(%L)', :orizona), null, null, 'cliente não chama pilotos');
select pg_temp.login(:dono);
select throws_ok(format('select city_set_mode(%L, %L)', :orizona, 'pico'), null, null, 'dono de loja não troca o modo');
select throws_ok(format('select city_peak_tools(%L)', :orizona), null, null, 'dono de loja não lê as ferramentas');
select pg_temp.login(:gabriel);
select throws_ok(format('select city_set_mode(%L, %L)', :orizona, 'pico'), null, null, 'entregador não troca o modo');
select throws_ok(format('select city_call_pilots(%L)', :orizona), null, null, 'entregador não chama pilotos');
select pg_temp.login(:franq_leo);
select throws_ok(format('select city_set_mode(%L, %L)', :orizona, 'pico'), null, null, 'franqueado de outra cidade não troca o modo daqui');
select throws_ok(format('select city_peak_tools(%L)', :orizona), null, null, 'franqueado de outra cidade não lê as ferramentas daqui');
select throws_ok(format('select city_call_pilots(%L)', :orizona), null, null, 'franqueado de outra cidade não chama os pilotos daqui');
select pg_temp.login(:franq);
select throws_ok(format('select app.city_mode_preset(%L, %L)', :orizona, 'pico'), '42501', null, 'função interna dos modos fechada');
select throws_ok(format('select app.city_mode_now(%L)', :orizona), '42501', null, 'função interna do modo de agora fechada');
select throws_ok(format('select app.pilot_call_recent(%L)', :orizona), '42501', null, 'função interna do chamado de pilotos fechada');

-- ------------------------------------------------------------------------------------------------ o que a página lê
select is(city_peak_tools(:orizona) #>> '{mode,key}', 'normal', 'sem nada ligado, o modo é Normal');
select is(city_peak_tools(:orizona) #> '{presets,pico}', '{"limit": 3, "eta_minutes": 10}'::jsonb, 'Pico: 3 por entregador e prazo + 10 min');
select is(city_peak_tools(:orizona) #> '{presets,pico_forte}', '{"limit": 4, "eta_minutes": 20, "pause_parcels": true}'::jsonb,
  'Pico forte: 4 por entregador, prazo + 20 min e encomendas em pausa');
select is(city_peak_tools(:orizona) #> '{presets,chuva}', '{"eta_minutes": 15, "rain": true}'::jsonb, 'Chuva: prazo + 15 min e os valores de chuva');
select ok(city_peak_tools(:orizona) ?& array['mode', 'presets', 'rain', 'short_radius', 'pilot_call', 'can'], 'a leitura traz todos os blocos');
select is(city_peak_tools(:orizona) -> 'can', '{"admin": true, "network": false, "rain": true, "peak": true}'::jsonb, 'franqueado: pode tudo da cidade, menos o que é da rede');
select pg_temp.logout();
update cities set rules = rules || '{"partner_max_orders": 4, "partner_max_orders_peak": 4}' where id = :orizona;
select pg_temp.login(:franq);
select is(city_peak_tools(:orizona) #>> '{presets,pico_forte,limit}', '5', 'o limite dos modos nunca passa de 5');
select is(city_peak_tools(:orizona) #>> '{presets,pico,limit}', '5', 'Pico é sempre pelo menos 1 a mais que o normal');
select pg_temp.logout();
update cities set rules = rules - 'partner_max_orders' - 'partner_max_orders_peak' where id = :orizona;

-- ------------------------------------------------------------------------------------------------ modos
select pg_temp.login(:operador);
select throws_ok(format('select city_set_mode(%L, %L)', :orizona, 'festa'), null, 'Modo desconhecido', 'modo que não existe é recusado');
select throws_ok(format('select city_set_mode(%L, %L)', :orizona, 'normal'), null, 'A cidade já está no modo Normal', 'já está no Normal');
select city_set_mode(:orizona, 'pico') as m1 \gset
select is((:'m1'::jsonb) ->> 'mode', 'pico', 'operador da central liga o modo Pico');
select is((pg_temp.step(:'m1'::jsonb, 'limite') ->> 'ok')::boolean, true, 'Pico sobe as entregas por entregador');
select is(city_monitor(:orizona) #>> '{limit,now}', '3', 'limite em 3');
select is(city_monitor(:orizona) #>> '{capacity,mode}', 'ligado', 'prazo da cidade ligado');
select is(city_monitor(:orizona) #>> '{capacity,extra_minutes}', '10', 'com + 10 min');
select is(city_peak_tools(:orizona) #>> '{mode,key}', 'pico', 'a página mostra o modo Pico');
select ok((city_peak_tools(:orizona) #>> '{mode,until}')::timestamptz between now() + interval '119 minutes' and now() + interval '121 minutes', 'o modo vale por 2 horas');
select is((select count(*)::int from monitor_actions where city_id = :orizona and cause_key = 'modo:pico' and created_by = :operador), 1, 'fica no registro quem ligou');
select throws_ok(format('select city_set_mode(%L, %L)', :orizona, 'pico'), null, 'A cidade já está neste modo', 'não liga duas vezes o mesmo modo');

-- trocar de modo desfaz o anterior e liga o novo
select city_set_mode(:orizona, 'pico_forte') as m2 \gset
select is(city_monitor(:orizona) #>> '{limit,now}', '4', 'Pico forte: limite em 4');
select is(city_monitor(:orizona) #>> '{capacity,extra_minutes}', '20', 'prazo com + 20 min');
select is((select paused from ride_settings where city_id = :orizona and kind = 'encomenda'), true, 'encomendas em pausa');
select ok((select paused_until from ride_settings where city_id = :orizona and kind = 'encomenda') between now() + interval '119 minutes' and now() + interval '121 minutes',
  'a pausa das encomendas tem hora para acabar');
select is((select count(*)::int from monitor_actions where cause_key = 'modo:pico' and undone_at is not null), 1, 'o modo Pico ficou como encerrado no registro');
select is(city_peak_tools(:orizona) #>> '{mode,key}', 'pico_forte', 'a página mostra Pico forte');

-- Normal volta tudo
select city_set_mode(:orizona, 'normal') as m3 \gset
select is(city_monitor(:orizona) #>> '{limit,now}', '2', 'Normal: limite de volta a 2');
select is(city_monitor(:orizona) #>> '{capacity,mode}', 'auto', 'prazo de volta ao automático');
select is((select paused from ride_settings where city_id = :orizona and kind = 'encomenda'), false, 'encomendas recebendo de novo');
select is(city_peak_tools(:orizona) #>> '{mode,key}', 'normal', 'a página mostra Normal');

-- a pausa do franqueado (sem hora) não é mexida pelo modo
select pg_temp.login(:franq);
select ride_settings_save(:orizona, 'encomenda', '{"paused": true}');
select pg_temp.login(:operador);
select city_set_mode(:orizona, 'pico_forte') as m4 \gset
select is(pg_temp.step(:'m4'::jsonb, 'pausar_encomendas'), null, 'com as encomendas já pausadas pelo franqueado, o modo não tenta pausar');
select city_set_mode(:orizona, 'normal');
select is((select paused from ride_settings where city_id = :orizona and kind = 'encomenda'), true, 'e a pausa do franqueado continua depois do Normal');
select pg_temp.login(:franq);
select ride_settings_save(:orizona, 'encomenda', '{"paused": false}');

-- pausa curta já marcada (15 min) é esticada até o fim do modo
select pg_temp.login(:operador);
select city_pause_service(:orizona, 'encomenda', 15);
select city_set_mode(:orizona, 'pico_forte') as m5 \gset
select is(pg_temp.step(:'m5'::jsonb, 'pausar_encomendas') ->> 'ok', 'true', 'com uma pausa curta já marcada, o Pico forte pausa de novo');
select ok((select paused_until from ride_settings where city_id = :orizona and kind = 'encomenda') > now() + interval '119 minutes',
  'e a pausa passa a valer até o fim do modo');
select city_set_mode(:orizona, 'normal');

-- modo vencido (2 horas) vira Normal sozinho
select pg_temp.login(:operador);
select city_set_mode(:orizona, 'pico');
select pg_temp.logout();
update monitor_actions set created_at = now() - interval '121 minutes' where cause_key = 'modo:pico' and undone_at is null;
select pg_temp.login(:operador);
select is(city_peak_tools(:orizona) #>> '{mode,key}', 'normal', 'passadas 2 horas o modo volta a Normal sozinho');
select lives_ok(format('select city_set_mode(%L, %L)', :orizona, 'pico'), 'e dá para ligar o Pico de novo');
select city_set_mode(:orizona, 'normal');

-- ------------------------------------------------------------------------------------------------ chuva
select city_set_mode(:orizona, 'chuva') as c1 \gset
select is(pg_temp.step(:'c1'::jsonb, 'chuva') ->> 'detail', 'O franqueado ainda não definiu os valores da chuva', 'sem valores definidos, a chuva não liga e a tela explica');
select is((pg_temp.step(:'c1'::jsonb, 'prazo_cidade') ->> 'ok')::boolean, true, 'o prazo + 15 min entra mesmo assim');
select city_set_mode(:orizona, 'normal');
select pg_temp.login(:franq);
select city_set_rain_values(:orizona, 150, 200);
select pg_temp.login(:operador);
select city_set_mode(:orizona, 'chuva') as c2 \gset
select is((pg_temp.step(:'c2'::jsonb, 'chuva') ->> 'ok')::boolean, true, 'com os valores do franqueado, a Chuva liga');
select ok((select (rules ->> 'rain_until')::timestamptz > now() + interval '119 minutes' from cities where id = :orizona), 'bônus de chuva do entregador valendo por 2 horas');
select is((select bool_and(rain_extra_on) from delivery_fee_rules where city_id = :orizona), true, 'acréscimo de chuva na taxa ligado');
select is(app.rain_bonus(:orizona), 150, 'o entregador recebe o valor que o franqueado definiu, nem mais nem menos');
select city_set_mode(:orizona, 'normal');
select is((select rules ? 'rain_until' from cities where id = :orizona), false, 'Normal desliga a chuva');
select is((select bool_or(rain_extra_on) from delivery_fee_rules where city_id = :orizona), false, 'e tira o acréscimo da taxa');
-- operador sem a tela de taxas não liga a chuva
select city_set_operator_screens(:'role_op', array['central']) from (select pg_temp.login(:franq)) x;
select pg_temp.login(:operador);
select city_monitor_apply(:orizona, 'ajuste', 'ajuste:chuva', 'Chuva', array['chuva']) as c3 \gset
select is((pg_temp.step(:'c3'::jsonb, 'chuva') ->> 'ok')::boolean, false, 'operador sem a tela de taxas não liga a chuva');
select is((select rules ? 'rain_until' from cities where id = :orizona), false, 'e a chuva segue desligada');
select is(city_peak_tools(:orizona) #>> '{can,rain}', 'false', 'a página sabe que este operador não pode a chuva');
select city_set_operator_screens(:'role_op', array[]::text[]) from (select pg_temp.login(:franq)) x;

-- ------------------------------------------------------------------------------------------------ passos novos
select pg_temp.login(:operador);
select city_monitor_apply(:orizona, 'ajuste', 'ajuste:prazo', 'Prazo do app', array['prazo_cidade'], '{"eta_minutes": 25}') as p1 \gset
select is(city_monitor(:orizona) #>> '{capacity,extra_minutes}', '25', 'prazo do app com os minutos escolhidos');
select city_monitor_apply(:orizona, 'ajuste', 'ajuste:prazo', 'Prazo do app', array['prazo_cidade'], '{"eta_minutes": 90}') as p2 \gset
select is(pg_temp.step(:'p2'::jsonb, 'prazo_cidade') ->> 'detail', 'Escolha de 5 a 60 minutos', 'prazo fora da faixa é recusado com a explicação');
select city_monitor_apply(:orizona, 'ajuste', 'ajuste:prazo', 'Prazo do app no automático', array['prazo_normal']) as p3 \gset
select is(city_monitor(:orizona) #>> '{capacity,mode}', 'auto', 'prazo de volta ao automático');
select city_monitor_apply(:orizona, 'ajuste', 'ajuste:bonus', 'Bônus', array['bonus_desligar']) as b1 \gset
select is(pg_temp.step(:'b1'::jsonb, 'bonus_desligar') ->> 'detail', 'O bônus não estava ligado', 'não desliga bônus que não estava ligado');

-- ------------------------------------------------------------------------------------------------ chamar pilotos
select throws_ok(format('select city_call_pilots(%L)', :orizona), null, 'O mototáxi está desligado nesta cidade', 'com o mototáxi desligado não chama piloto');
select pg_temp.logout();
update ride_settings set enabled = true where city_id = :orizona and kind = 'moto';
select pg_temp.login(:operador);
select city_call_pilots(:orizona) as k1 \gset
select pg_temp.logout();
select is((:'k1'::jsonb ->> 'called')::int,
  (select count(*)::int from partners p join moto_pilots m on m.partner_id = p.id where p.city_id = :orizona and p.status = 'aprovado' and m.status = 'aprovado' and not p.online),
  'chama só quem é piloto aprovado e está desligado');
select is((select count(*)::int from push_outbox where profile_id = :leo and kind = 'chamado'), 1, 'o piloto recebe o aviso no celular');
select is((select count(*)::int from push_outbox where profile_id = :gabriel and kind = 'chamado'), 0, 'entregador que não é piloto não recebe');
select ok((select body || title from push_outbox where profile_id = :leo and kind = 'chamado') !~ '[0-9]{8,}', 'sem telefone no aviso');
select pg_temp.login(:operador);
select throws_ok(format('select city_call_pilots(%L)', :orizona), null, null, 'não chama de novo antes de 30 min');
select isnt(city_peak_tools(:orizona) -> 'pilot_call', 'null'::jsonb, 'a página mostra o chamado de pilotos recente');
select is(city_last_call(:orizona), null, 'o chamado de pilotos não conta como chamado de entregadores');
select lives_ok(format('select city_call_partners(%L)', :orizona), 'e não trava o chamado dos entregadores');
select pg_temp.logout();
select is((select count(*)::int from partner_calls where city_id = :orizona and kind = 'entregas'), 1, 'cada chamado fica com o seu tipo');
update partner_calls set created_at = now() - interval '31 minutes' where kind = 'moto';
update partners set online = true where status = 'aprovado' and id in (select partner_id from moto_pilots where city_id = :orizona and status = 'aprovado');
select pg_temp.login(:operador);
select throws_ok(format('select city_call_pilots(%L)', :orizona), null, 'Não há piloto desligado para chamar', 'com todos os pilotos ligados não há quem chamar');
select pg_temp.logout();
select is((select count(*)::int from partner_calls where city_id = :orizona and kind = 'moto'), 1, 'chamado sem ninguém não fica registrado');

select * from finish();
rollback;
