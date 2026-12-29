-- Plantão da Central e duas ferramentas novas do automático (29/12, estudo do operador): quem escolhe o posto,
-- quem entra no plantão, o aviso de serviço sem ninguém, "avisar" e "trocar" sozinhos (só quando ligados pelo
-- franqueado), o registro com a marca "automático" e uma cidade não mexer na outra.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(30);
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

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set dono '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set leo '''a0000000-0000-0000-0000-000000000009'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set atrasado '''0d000000-0000-0000-0000-000000000411'''
\set mudo '''0d000000-0000-0000-0000-000000000412'''

-- ================================================================ 1. plantão
select pg_temp.login(:operador);
select is(jsonb_array_length(city_desk(:orizona) -> 'people'), 2, 'a equipe de Orizona aparece no plantão (franqueado e operador)');
select is(city_desk(:orizona) -> 'uncovered', '[]'::jsonb, 'sem ninguém no plantão, não acusa serviço descoberto');
select is((city_desk(:orizona) ->> 'can_assign')::boolean, false, 'o operador não escolhe posto');
select throws_ok(format('select city_desk_set_post(%L, %L, %L)', :orizona, :operador, 'comida'), null, null, 'o operador não muda o próprio posto');
select lives_ok(format('select city_desk_duty(%L, true)', :orizona), 'o operador entra no plantão');
select is((select on_duty from city_desk_posts where profile_id = :operador), true, 'fica marcado no plantão');
select is((select post from city_desk_posts where profile_id = :operador), 'tudo', 'sem posto escolhido, cuida de tudo');
select is(city_desk(:orizona) -> 'uncovered', '[]'::jsonb, 'com alguém em "tudo", nada fica descoberto');
select is_empty(format('select 1 from city_desk_posts where city_id <> %L', :orizona), 'só vê o plantão da própria cidade');
select throws_ok(format('insert into city_desk_posts (city_id, profile_id) values (%L, %L)', :orizona, :franq), '42501', null, 'ninguém escreve direto na tabela');

select pg_temp.login(:franq);
select is((city_desk(:orizona) ->> 'can_assign')::boolean, true, 'o franqueado escolhe o posto');
select lives_ok(format('select city_desk_set_post(%L, %L, %L)', :orizona, :operador, 'comida'), 'franqueado põe o operador na comida');
select is(city_desk(:orizona) -> 'uncovered',
  (select coalesce(jsonb_agg(kind order by kind), '[]') from ride_settings where city_id = :orizona and enabled and kind in ('encomenda', 'moto')),
  'com só a comida coberta, os outros serviços ligados ficam sem ninguém');
select throws_ok(format('select city_desk_set_post(%L, %L, %L)', :orizona, :cli, 'comida'), null, 'Esta pessoa não é da equipe desta cidade', 'cliente não entra na equipe');
select throws_ok(format('select city_desk_set_post(%L, %L, %L)', :orizona, :operador, 'corridas'), null, 'Posto inválido', 'posto desconhecido');
select lives_ok(format('select city_desk_duty(%L, true)', :orizona), 'o franqueado também entra no plantão');
select is(city_desk(:orizona) -> 'uncovered', '[]'::jsonb, 'franqueado em "tudo" cobre o resto');
select lives_ok(format('select city_desk_duty(%L, false)', :orizona), 'e sai');
select is((select duty_since from city_desk_posts where profile_id = :franq), null, 'ao sair, o horário de entrada some');

select pg_temp.login(:franq_leo);
select throws_ok(format('select city_desk(%L)', :orizona), null, 'Sem acesso a esta cidade', 'outra cidade não vê o plantão');
select throws_ok(format('select city_desk_set_post(%L, %L, %L)', :orizona, :operador, 'tudo'), null, null, 'outra cidade não muda o posto');
select pg_temp.login(:cli);
select throws_ok(format('select city_desk_duty(%L, true)', :orizona), null, 'Sem acesso a esta cidade', 'cliente não entra no plantão');
select pg_temp.logout();

-- ================================================================ 2. avisar e trocar
select pg_temp.login(:operador);
select throws_ok(format('select city_autopilot_save(%L, %L)', :orizona, '{"enabled": true, "tools": ["avisar", "trocar"]}'),
  null, 'Só o franqueado muda o que o sistema faz sozinho', 'o operador não liga o automático');
select pg_temp.logout();

-- Um pedido atrasado (aceito há 2 horas) e um com o entregador sem sinal há 10 min antes da coleta
insert into orders (id, city_id, store_id, customer_id, status, type, payment_method, subtotal_cents, delivery_fee_cents, total_cents)
values (:atrasado, :orizona, :burger, :cli, 'em_preparo', 'retirada', 'dinheiro_entrega', 3300, 0, 3300);
insert into order_events (order_id, status, at) values (:atrasado, 'aceito', now() - interval '2 hours');
insert into orders (id, city_id, store_id, customer_id, status, type, payment_method, subtotal_cents, delivery_fee_cents, total_cents,
                    partner_id, partner_accepted_at)
values (:mudo, :orizona, :burger, :cli, 'pronto', 'entrega', 'dinheiro_entrega', 3300, 500, 3800, :leo, now() - interval '10 minutes');
insert into order_events (order_id, status, at) values (:mudo, 'aceito', now() - interval '12 minutes');
update partners set online = true, status = 'aprovado', work_mode = 'entregas', position_updated_at = now() - interval '10 minutes' where id = :leo;
update partners set online = true, status = 'aprovado', work_mode = 'entregas',
  position = (select location from stores where id = :burger), position_updated_at = now() where id = :gabriel;

select is(app.autopilot_more_run(:orizona), 0, 'com o automático desligado, nada acontece sozinho');
select pg_temp.login(:franq);
select lives_ok(format('select city_autopilot_save(%L, %L)', :orizona, '{"enabled": true, "tools": ["avisar", "trocar"]}'), 'o franqueado liga avisar e trocar');
select pg_temp.logout();
select is(app.autopilot_more_run(:orizona), 2, 'o sistema avisa e troca');
select ok(exists (select 1 from campaign_sends where ref = 'atraso:' || :atrasado), 'o cliente atrasado recebe o aviso');
select is((select partner_id from orders where id = :mudo), :gabriel::uuid, 'o pedido sem sinal passa para o livre mais perto');
select is((select count(*)::int from monitor_actions where city_id = :orizona and source = 'automatico' and cause_key in ('ajuste:avisar', 'ajuste:trocar')), 2,
  'as duas ações ficam no registro com a marca automático');
select is(app.autopilot_more_run(:orizona), 0, 'na volta seguinte não avisa de novo nem troca de novo');

select * from finish();
rollback;
