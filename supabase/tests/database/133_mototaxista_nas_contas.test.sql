-- Corridas de passageiro nas contas do app: aparecem no Início, na Carteira e no Extrato com o nome certo,
-- contam na meta pessoal (só marcador) e NÃO contam na meta da cidade por valor (regra: só entregas de pedidos).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(13);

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

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location, label)
select 'ad000000-0000-0000-0000-0000000001e1', :cli, :orizona, n.id, 'Rua 1', '10', app.point(-17.0331, -48.2962), 'Casa'
from neighborhoods n where n.city_id = :orizona and n.name = 'Centro';
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location, label)
select 'ad000000-0000-0000-0000-0000000001e2', :cli, :orizona, n.id, 'Rua 8', '200', app.point(-17.0270, -48.2890), 'Trabalho'
from neighborhoods n where n.city_id = :orizona and n.name = 'Vila Nova';
update cities set rules = rules || '{"auto_dispatch": 1}' where id = :orizona;
update partners set rating = 4.9 where id = :gabriel;
insert into moto_pilots (partner_id, city_id, status, birth_date, cnh_category, cnh_first_date, cnh_ear, course_done, plate, extra_helmet, is_woman)
select :gabriel, :orizona, 'aprovado', '1990-01-01', 'A', '2012-01-01', true, true, 'MOT1A23', true, false;

-- Meta da cidade por valor, ligada e fácil de bater: R$ 10,00 em entregas no dia
update partner_goals set active = false;
insert into partner_goals (id, city_id, title, kind, period, target, bonus_cents)
values ('90000000-0000-0000-0000-000000000009', :orizona, 'R$ 10,00 em entregas no dia', 'ganhos', 'dia', 1000, 5000);
update partner_goals set active = true where id = '90000000-0000-0000-0000-000000000009';
delete from wallet_entries where owner_id = :gabriel and kind in ('entrega', 'meta');

select pg_temp.login(:rede);
select ride_settings_save(:orizona, 'moto', '{"enabled": true, "base_cents": 1500, "per_km_cents": 300, "min_cents": 2000}');
select pg_temp.login(:gabriel);
select (partner_home() ->> 'deliveries_today')::int as dels \gset
select (partner_wallet('hoje') ->> 'deliveries')::int as wdels \gset
select partner_set_personal_goal('entregas', 'dia', 5);
select (partner_goals_progress() -> 'personal' ->> 'done')::int as mine \gset
select partner_set_mode('moto');
select partner_set_online(true, -17.0335, -48.2962);
select is(partner_home() ->> 'work_mode', 'moto', 'Início sabe que está no modo passageiros');

-- Uma corrida de passageiro inteira, paga em dinheiro
select pg_temp.login(:cli);
select ride_quote('moto', 'ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2') ->> 'price_cents' as price \gset
select moto_request('ad000000-0000-0000-0000-0000000001e1', 'ad000000-0000-0000-0000-0000000001e2', 'dinheiro', :price) as r1 \gset
select pg_temp.logout();
select app.dispatch_ride(:'r1');
select pg_temp.login(:gabriel);
select is((partner_home() ->> 'waiting_rides')::int, 1, 'Início mostra o passageiro esperando');
select partner_accept_ride((pg_temp.offer(:'r1')).id);
select partner_ride_step(:'r1', 'cheguei_coleta');
select partner_ride_step(:'r1', 'embarcou', pg_temp.pin(:'r1'));
select partner_ride_step(:'r1', 'finalizei');

select is((partner_home() ->> 'rides_today')::int, 1, 'Início conta a corrida de hoje');
select is((partner_home() ->> 'deliveries_today')::int, :dels, 'corrida não vira entrega de pedido no Início');
select is((partner_wallet('hoje') ->> 'rides')::int, 1, 'Carteira conta a corrida');
select is((partner_wallet('hoje') ->> 'deliveries')::int, :wdels, 'Carteira não soma a corrida nas entregas de pedido');
select is(partner_wallet('hoje') -> 'recent' -> 0 ->> 'kind', 'moto', 'a corrida aparece primeiro na lista da Carteira');
select is((partner_wallet('hoje') -> 'recent' -> 0 ->> 'amount_cents')::int, (select partner_cents + extra_cents from rides where id = :'r1'),
  'com o valor que o piloto ganhou');
select is((select count(*)::int from jsonb_array_elements(partner_statement() -> 'lines') l where l ->> 'ride_kind' = 'moto' and (l ->> 'ride_number') is not null), 2,
  'Extrato marca os lançamentos da corrida (ganho e dinheiro recebido)');
select is((partner_goals_progress() -> 'personal' ->> 'done')::int, :mine + 1, 'meta pessoal conta a corrida');
select pg_temp.logout();

-- Regra da meta por valor: só entregas de pedidos. A corrida pagou mais de R$ 10,00 ao piloto e não conta.
select ok((select partner_cents from rides where id = :'r1') >= 1000, 'a corrida pagou mais que o alvo da meta');
select pg_temp.login(:gabriel);
select is((select (g ->> 'done')::int from jsonb_array_elements(partner_goals_progress() -> 'goals') g where g ->> 'kind' = 'ganhos'), 0,
  'ganho de corrida de passageiro não conta na meta da cidade por valor');
select pg_temp.logout();
select is((select count(*)::int from wallet_entries where owner_id = :gabriel and kind = 'meta'), 0, 'e a meta não paga por causa da corrida');

select * from finish();
rollback;
