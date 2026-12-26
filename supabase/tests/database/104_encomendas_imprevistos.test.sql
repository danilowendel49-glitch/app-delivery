-- Encomendas, etapa 2: espera cobrada, ninguém na coleta, devolução com acréscimo, carteira e link sem login.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(25);

-- Código de coleta e fotos (lote de 26/12) têm teste próprio (118); aqui seguem desligados
update ride_settings set pickup_code = false, photo_proof = false;
delete from audit_log where table_name = 'ride_settings';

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
create or replace function pg_temp.code(r uuid) returns text language sql security definer as $$
  select delivery_code::text from public.rides where id = r;
$$;
-- Cria uma encomenda e entrega para o Gabriel (como dono do banco)
create or replace function pg_temp.new_ride(mode text default 'enviar') returns uuid language plpgsql as $$
declare
  rid uuid;
  off uuid;
begin
  perform pg_temp.login('a0000000-0000-0000-0000-000000000006');
  rid := ride_request('encomenda', mode, 'ad000000-0000-0000-0000-0000000000e1', 'ad000000-0000-0000-0000-0000000000e2',
    '{"description": "Caixa", "size": "P", "declared_cents": 0, "rules_ok": true}', 'Maria', null, 'dinheiro',
    (ride_quote('encomenda', 'ad000000-0000-0000-0000-0000000000e1', 'ad000000-0000-0000-0000-0000000000e2') ->> 'price_cents')::int);
  perform pg_temp.logout();
  select id into off from dispatch_offers where ride_id = rid and responded_at is null;
  perform pg_temp.login('a0000000-0000-0000-0000-000000000008');
  perform partner_accept_ride(off);
  perform pg_temp.logout();
  return rid;
end $$;

\set cli '''a0000000-0000-0000-0000-000000000006'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location, label)
select 'ad000000-0000-0000-0000-0000000000e1', :cli, :orizona, n.id, 'Rua 1', '10', app.point(-17.0331, -48.2962), 'Casa'
from neighborhoods n where n.city_id = :orizona and n.name = 'Centro';
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location, label)
select 'ad000000-0000-0000-0000-0000000000e2', :cli, :orizona, n.id, 'Rua 8', '200', app.point(-17.0270, -48.2890), 'Casa da Maria'
from neighborhoods n where n.city_id = :orizona and n.name = 'Vila Nova';
update profiles set full_name = 'Gabriel Rocha' where id = :gabriel;
update cities set rules = rules || '{"auto_dispatch": 1}' where id = :orizona;
update ride_settings set enabled = true where city_id = :orizona and kind = 'encomenda';
select pg_temp.login(:gabriel);
select partner_set_online(true, -17.0335, -48.2962);
select pg_temp.logout();

-- ---------------------------------------------------------------------------
-- 1. Espera: 3 min grátis, depois R$ 0,50 por minuto (no máximo 15 cobrados)
-- ---------------------------------------------------------------------------
select pg_temp.new_ride() as r1 \gset
select is(app.ride_wait_cents(r, now() - interval '2 minutes', now()), 0, 'até 3 min não cobra') from rides r where id = :'r1';
select is(app.ride_wait_cents(r, now() - interval '10 minutes', now()), 350, '10 min: 7 x R$ 0,50') from rides r where id = :'r1';
select is(app.ride_wait_cents(r, now() - interval '2 hours', now()), 750, 'cobra no máximo 15 min') from rides r where id = :'r1';

select pg_temp.login(:gabriel);
select partner_ride_step(:'r1', 'cheguei_coleta');
select pg_temp.logout();
update rides set arrived_pickup_at = now() - interval '8 minutes' where id = :'r1';
select pg_temp.login(:gabriel);
select partner_ride_step(:'r1', 'coletei');
select pg_temp.logout();
select is((select wait_cents from rides where id = :'r1'), 250, '8 min na coleta: R$ 2,50 de espera');
select pg_temp.login(:gabriel);
select partner_ride_step(:'r1', 'entreguei', pg_temp.code(:'r1'));
select pg_temp.logout();
select is((select sum(amount_cents)::int from wallet_entries where ride_id = :'r1'), -(select commission_cents from rides where id = :'r1'),
  'espera fica inteira com o entregador: o repasse só desconta a parte do app');
select is((select amount_cents from wallet_entries where ride_id = :'r1' and kind = 'dinheiro_recebido'),
  -(select price_cents + 250 from rides where id = :'r1'), 'cliente pagou o preço mais a espera');
select pg_temp.login(:cli);
select is((ride_detail(:'r1') ->> 'total_cents')::int, (select price_cents + 250 from rides where id = :'r1'), 'cliente vê o total com a espera');

-- ---------------------------------------------------------------------------
-- 2. Ninguém na coleta: cancela, sem custo
-- ---------------------------------------------------------------------------
select pg_temp.new_ride() as r2 \gset
select pg_temp.login(:gabriel);
select throws_ok(format($$select partner_ride_problem(%L, 'ninguem_na_coleta')$$, :'r2'), 'Marque que chegou na coleta primeiro', 'precisa chegar antes');
select partner_ride_step(:'r2', 'cheguei_coleta');
select throws_ok(format($$select partner_ride_problem(%L, 'ninguem_na_coleta')$$, :'r2'), 'Espere pelo menos 3 minutos na coleta antes de cancelar',
  'precisa esperar o tempo grátis');
select pg_temp.logout();
update rides set arrived_pickup_at = now() - interval '5 minutes' where id = :'r2';
select pg_temp.login(:gabriel);
select is(partner_ride_problem(:'r2', 'ninguem_na_coleta') ->> 'status', 'cancelada', 'ninguém na coleta cancela');
select pg_temp.logout();
select is((select count(*)::int from wallet_entries where ride_id = :'r2'), 0, 'sem lançamento na carteira');
select is((select app.partner_active_orders(:gabriel)), 0, 'entregador fica livre');

-- ---------------------------------------------------------------------------
-- 3. Ninguém na entrega: volta com + 50% e devolve
-- ---------------------------------------------------------------------------
select pg_temp.new_ride() as r3 \gset
select pg_temp.login(:gabriel);
select partner_ride_step(:'r3', 'coletei');
select throws_ok(format($$select partner_ride_problem(%L, 'ninguem_na_entrega')$$, :'r3'), 'Marque que chegou na entrega primeiro', 'precisa chegar na entrega');
select partner_ride_step(:'r3', 'cheguei_entrega');
select pg_temp.logout();
update rides set arrived_dropoff_at = now() - interval '4 minutes' where id = :'r3';
select pg_temp.login(:gabriel);
select is(partner_ride_problem(:'r3', 'ninguem_na_entrega', 'Toquei a campainha') ->> 'status', 'devolvendo', 'volta com o item');
select pg_temp.logout();
select is((select return_cents from rides where id = :'r3'), (select round(price_cents * 0.5)::int from rides where id = :'r3'), 'volta custa + 50%');
select is((select wait_cents from rides where id = :'r3'), 50, '4 min na entrega: R$ 0,50 de espera');
select is((select note from ride_events where ride_id = :'r3' and status = 'devolvendo'), 'Ninguém para receber: Toquei a campainha', 'evento com o motivo');
select pg_temp.login(:cli);
select throws_ok(format($$select ride_cancel(%L)$$, :'r3'), 'Depois que o entregador coletou, só a central cancela. Fale com ela pela ajuda.', 'cliente não cancela na volta');
select pg_temp.login(:gabriel);
select throws_ok(format($$select partner_ride_step(%L, 'entreguei', %L)$$, :'r3', pg_temp.code(:'r3')), 'Colete a encomenda primeiro', 'na volta não entrega com código');
select lives_ok(format($$select partner_ride_step(%L, 'devolvi')$$, :'r3'), 'devolveu a quem enviou');
select pg_temp.logout();
select is((select status from rides where id = :'r3'), 'devolvida', 'encomenda devolvida');
select is((select sum(amount_cents)::int from wallet_entries where ride_id = :'r3'), -(select commission_cents from rides where id = :'r3'),
  'na devolução também só a parte do app sai do repasse');

-- ---------------------------------------------------------------------------
-- 4. Link para quem recebe, sem login
-- ---------------------------------------------------------------------------
select pg_temp.login(:cli);
select ride_track_link(:'r1') as tk \gset
select pg_temp.login(:gabriel);
select throws_ok(format($$select ride_track_link(%L)$$, :'r1'), 'Encomenda não encontrada', 'entregador não gera o link');
select pg_temp.logout();
set local role anon;
select is(track_ride(:'tk') ->> 'status', 'finalizada', 'link abre sem login');
select ok(not (track_ride(:'tk')::text ~ pg_temp.code(:'r1') and track_ride(:'tk')::text ~ 'delivery_code'), 'link não mostra o código');
reset role;

select * from finish();
rollback;
