-- Meta do entregador conta pela hora da entrega (evento 'entregue'), não pela última alteração
-- do pedido. Entregas antigas mexidas hoje (avaliação, ajuste) não contam para a meta de hoje.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(6);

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
-- Pedido do Gabriel no Burger, já com ele
create or replace function pg_temp.order_for_gabriel(st public.order_status) returns uuid language sql as $$
  insert into public.orders (city_id, store_id, customer_id, partner_id, type, status, subtotal_cents, delivery_fee_cents,
                             total_cents, payment_method, address_snapshot)
  values ('c0000000-0000-0000-0000-00000000000a', '5a000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000006',
          'a0000000-0000-0000-0000-000000000008', 'entrega', st, 3490, 500, 3990, 'cartao_entrega', '{"neighborhood": "Centro"}')
  returning id;
$$;
create or replace function pg_temp.deliver(o uuid) returns void language plpgsql as $$
begin
  perform app.as_server();
  update public.orders set status = 'entregue', updated_at = now() where id = o;
end $$;

\set gabriel '''a0000000-0000-0000-0000-000000000008'''

-- Metas pequenas para o teste: 2 no dia, 3 na semana, valendo a qualquer hora
update partner_goals set target = case period when 'dia' then 2 else 3 end, until_time = null, weekdays = null
where city_id = 'c0000000-0000-0000-0000-00000000000a';

-- 4 entregas de 10 dias atrás que foram mexidas hoje (updated_at de agora)
select app.as_server();
select pg_temp.order_for_gabriel('entregue') from generate_series(1, 4);
update order_events e set at = now() - interval '10 days'
from orders o where o.id = e.order_id and o.partner_id = :gabriel;
update orders set updated_at = now() where partner_id = :gabriel;

-- 1ª entrega de hoje: as antigas não contam, a meta não paga
select pg_temp.order_for_gabriel('coletado') as o1 \gset
select pg_temp.deliver(:'o1');
select is((select count(*)::int from wallet_entries where owner_id = :gabriel and kind = 'meta'), 0,
  'entregas antigas mexidas hoje não batem a meta');
select pg_temp.login(:gabriel);
select is((select (g ->> 'done')::int from jsonb_array_elements(partner_goals_progress() -> 'goals') g where g ->> 'period' = 'dia'), 1,
  'meta do dia mostra só a entrega de hoje');
select is((select (g ->> 'done')::int from jsonb_array_elements(partner_goals_progress() -> 'goals') g where g ->> 'period' = 'semana'), 1,
  'meta da semana mostra só a entrega desta semana');
select pg_temp.logout();

-- 2ª entrega de hoje: bate a meta do dia (2), a da semana (3) ainda não
select pg_temp.order_for_gabriel('coletado') as o2 \gset
select pg_temp.deliver(:'o2');
select is((select coalesce(sum(amount_cents), 0)::int from wallet_entries where owner_id = :gabriel and kind = 'meta'), 2000,
  'duas entregas hoje: paga só a meta do dia');

-- 3ª entrega: bate a da semana, e a do dia não paga de novo
select pg_temp.order_for_gabriel('coletado') as o3 \gset
select pg_temp.deliver(:'o3');
select is((select coalesce(sum(amount_cents), 0)::int from wallet_entries where owner_id = :gabriel and kind = 'meta'), 7000,
  'três entregas na semana: paga a meta da semana, a do dia uma vez só');

-- Ranking da semana também conta pela hora da entrega
select pg_temp.login(:gabriel);
select is((select (r ->> 'deliveries')::int from jsonb_array_elements(partner_goals_progress() -> 'ranking') r where (r ->> 'me')::boolean), 3,
  'ranking da semana conta só as entregas desta semana');
select pg_temp.logout();

select * from finish();
rollback;
