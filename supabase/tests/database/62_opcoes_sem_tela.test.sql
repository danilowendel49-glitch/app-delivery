-- Lote B: chuva (bônus do entregador + acréscimo do cliente), avisos aos entregadores e metas.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(24);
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
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set dono '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set ent_leo '''a0000000-0000-0000-0000-000000000009'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set ad1 '''ad000000-0000-0000-0000-000000000001'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0, free_delivery_above_cents = null where id = :burger;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select :ad1, :cli, :orizona, n.id, 'Rua 5', '30' from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
delete from delivery_surcharges where city_id = :orizona;
delete from delivery_fee_rules where city_id = :orizona;
select (app.delivery_fee(:burger, :ad1, 5000)->>'fee_cents')::int as base \gset

-- ---------------------------------------------------------------- chuva: valores
select pg_temp.login(:operador);
select throws_ok(format('select city_set_rain_values(%L, 150, 200)', :orizona), null, 'Só o franqueado altera os valores da chuva', 'operador não altera os valores da chuva');
select pg_temp.login(:franq_leo);
select throws_ok(format('select city_set_rain_values(%L, 150, 200)', :orizona), null, 'Só o franqueado altera os valores da chuva', 'franqueado de outra cidade não altera');
select pg_temp.login(:franq);
select throws_ok(format('select city_set_rain_values(%L, -1, 200)', :orizona), null, 'Informe valores entre R$ 0,00 e R$ 20,00', 'valor negativo é recusado');
select lives_ok(format('select city_set_rain_values(%L, 150, 200)', :orizona), 'o franqueado define os valores');
select pg_temp.logout();
select is(app.rain_bonus(:orizona), 0, 'definir os valores não liga a chuva: sem bônus para o entregador');
select is((app.delivery_fee(:burger, :ad1, 5000)->>'fee_cents')::int, :base, 'definir os valores não muda a taxa do cliente');

-- ---------------------------------------------------------------- chuva: ligar e desligar
select pg_temp.login(:cli);
select throws_ok(format('select city_set_rain(%L, true, 2)', :orizona), null, null, 'cliente não liga a chuva');
select pg_temp.login(:operador);
select throws_ok(format('select city_set_rain(%L, true, 30)', :orizona), null, 'Escolha de 1 a 12 horas', 'no máximo 12 horas');
select ok((city_set_rain(:orizona, true, 2)->>'on')::boolean, 'a central liga a chuva');
select pg_temp.logout();
select is(app.rain_bonus(:orizona), 150, 'com a chuva ligada, o entregador ganha o bônus por entrega');
select is((app.delivery_fee(:burger, :ad1, 5000)->>'fee_cents')::int, :base + 200, 'e o cliente paga o acréscimo na taxa');

-- passou a hora: os dois desligam juntos
update cities set rules = rules || jsonb_build_object('rain_until', now() - interval '1 minute') where id = :orizona;
select app.rain_expire();
select is((app.delivery_fee(:burger, :ad1, 5000)->>'fee_cents')::int, :base, 'passada a hora, o acréscimo do cliente desliga sozinho');
select ok(app.rain_bonus(:orizona) = 0 and not (select rules ? 'rain_until' from cities where id = :orizona), 'e o bônus do entregador também');

select pg_temp.login(:operador);
select city_set_rain(:orizona, true, 1);
select ok(not (city_set_rain(:orizona, false)->>'on')::boolean, 'a central desliga antes da hora');
select pg_temp.logout();
select is((app.delivery_fee(:burger, :ad1, 5000)->>'fee_cents')::int, :base, 'desligada, a taxa volta ao normal');

-- ---------------------------------------------------------------- avisos aos entregadores
update partners set status = 'aprovado' where id in (:gabriel, :ent_leo);
select pg_temp.login(:gabriel);
select register_push_token('ExponentPushToken[gabriel]', 'android', 'parceiro');
select throws_ok(format('select city_save_partner_notice(%L, %L, %L)', :orizona, 'Oi', 'Teste'), null, null, 'entregador não manda aviso');
select pg_temp.login(:operador);
select city_save_partner_notice(:orizona, 'Rua 7 interditada', 'Use a Rua 9 hoje.') as aviso \gset
select pg_temp.logout();
select is((select count(*)::int from push_outbox where kind = 'aviso' and profile_id = :gabriel), 1, 'quem tem o app instalado recebe o aviso no celular');

select pg_temp.login(:ent_leo);
select is(jsonb_array_length(partner_pending_notices()), 0, 'entregador de outra cidade não vê o aviso');
select throws_ok(format('select partner_read_notice(%L)', :'aviso'), null, 'Aviso não encontrado', 'nem marca como lido');
select pg_temp.login(:gabriel);
select is(partner_pending_notices()->0->>'title', 'Rua 7 interditada', 'o entregador da cidade vê o aviso');
select partner_read_notice(:'aviso');
select is(jsonb_array_length(partner_pending_notices()), 0, 'depois de ler, o aviso some da tela dele');
select throws_ok('select count(*) from partner_notices', '42501', null, 'o app não lê a tabela de avisos direto');
select pg_temp.login(:operador);
select is(jsonb_array_length(city_partner_notices(:orizona)->0->'read'), 1, 'a central vê quem leu');

-- ---------------------------------------------------------------- metas: só o franqueado cria
select throws_ok(format('insert into partner_goals (city_id, title, period, target, bonus_cents) values (%L, %L, %L, 10, 2000)', :orizona, '10 entregas no dia', 'dia'),
  '42501', null, 'operador não cria meta');
select pg_temp.logout();

select * from finish();
rollback;
