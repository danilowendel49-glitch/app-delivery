-- Aceite do entregador: bônus de pico gravado e limite de entregas do pico e do entregador (achado na simulação de 24/12)
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(8);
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
create or replace function pg_temp.offer(o uuid, p uuid) returns uuid language sql as $$
  insert into public.dispatch_offers (city_id, order_id, partner_id, amount_cents, round, group_id, expires_at, details)
  values ('c0000000-0000-0000-0000-00000000000a', o, p, 600, 1, gen_random_uuid(), now() + interval '30 seconds', '{}') returning id;
$$;

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set burger '''5a000000-0000-0000-0000-000000000001'''

select extract(dow from now() at time zone 'America/Sao_Paulo')::int as hoje \gset
update partners set online = false;
update partners set online = true, position = (select location from stores where id = :burger), position_updated_at = now() where id = :gabriel;

-- quatro pedidos fictícios lançados pela central, sem entregador
select pg_temp.login(:franq);
select launch_order(:burger, '62 99999-1111', 'Ana Teste', 'entrega', neighborhood => (select id from neighborhoods where city_id = :orizona order by name limit 1),
  street => 'Rua 5', number => '30', subtotal_cents => 5000, confirmed => true) ->> 'order_id' as o1 \gset
select launch_order(:burger, '62 99999-1112', 'Bia Teste', 'entrega', neighborhood => (select id from neighborhoods where city_id = :orizona order by name limit 1),
  street => 'Rua 6', number => '31', subtotal_cents => 5000, confirmed => true) ->> 'order_id' as o2 \gset
select launch_order(:burger, '62 99999-1113', 'Cia Teste', 'entrega', neighborhood => (select id from neighborhoods where city_id = :orizona order by name limit 1),
  street => 'Rua 7', number => '32', subtotal_cents => 5000, confirmed => true) ->> 'order_id' as o3 \gset
select launch_order(:burger, '62 99999-1114', 'Dani Teste', 'entrega', neighborhood => (select id from neighborhoods where city_id = :orizona order by name limit 1),
  street => 'Rua 8', number => '33', subtotal_cents => 5000, confirmed => true) ->> 'order_id' as o4 \gset
select pg_temp.logout();
delete from dispatch_offers where order_id in (:'o1', :'o2', :'o3', :'o4');
update orders set partner_id = null where id in (:'o1', :'o2', :'o3', :'o4');

-- Fora do pico: limite da cidade (2) e nenhum bônus
select pg_temp.offer(:'o1', :gabriel) as f1 \gset
select pg_temp.login(:gabriel);
select lives_ok(format('select partner_accept_offer(%L)', :'f1'), 'fora do pico aceita a 1ª');
select pg_temp.logout();
select is((select partner_bonus_cents from orders where id = :'o1'), 0, 'fora do pico não tem bônus de pico');

-- Pico valendo agora, bônus ligado (R$ 2,50) e 3 entregas no pico
insert into peak_windows (city_id, weekday, start_time, end_time) values (:orizona, :hoje, '00:00', '23:59:59');
select app.as_server();
update cities set rules = rules || '{"peak_bonus_enabled": 1, "peak_bonus_cents": 250, "partner_max_orders_peak": 3}' where id = :orizona;
select pg_temp.offer(:'o2', :gabriel) as f2 \gset
select pg_temp.login(:gabriel);
select lives_ok(format('select partner_accept_offer(%L)', :'f2'), 'no pico aceita a 2ª');
select pg_temp.logout();
select is((select partner_bonus_cents from orders where id = :'o2'), 250, 'o aceite pelo app grava o bônus de pico');
select pg_temp.offer(:'o3', :gabriel) as f3 \gset
select pg_temp.login(:gabriel);
select lives_ok(format('select partner_accept_offer(%L)', :'f3'), 'no pico aceita a 3ª entrega');
select pg_temp.logout();
select pg_temp.offer(:'o4', :gabriel) as f4 \gset
select pg_temp.login(:gabriel);
select throws_ok(format('select partner_accept_offer(%L)', :'f4'), 'Você já está com o máximo de entregas. Termine uma para pegar outra.', 'mas não a 4ª');
select pg_temp.logout();

-- Limite próprio do entregador vale também no aceite
update orders set partner_id = null where id in (:'o2', :'o3');
update dispatch_offers set responded_at = now() where partner_id = :gabriel and responded_at is null;
insert into partner_restrictions (partner_id, city_id, max_orders) values (:gabriel, :orizona, 1)
  on conflict (partner_id) do update set max_orders = 1;
select pg_temp.offer(:'o2', :gabriel) as f5 \gset
select pg_temp.login(:gabriel);
select throws_ok(format('select partner_accept_offer(%L)', :'f5'), 'Você já está com o máximo de entregas. Termine uma para pegar outra.', 'limite de 1 do entregador vale no aceite');
select pg_temp.logout();
select is(app.partner_max_orders(:gabriel, :orizona), 1, 'e o despacho usa o mesmo número');

select * from finish();
rollback;
