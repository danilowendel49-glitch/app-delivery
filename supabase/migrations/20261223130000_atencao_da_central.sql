-- Atenção da central: pedidos em andamento com o horário de cada etapa, para o painel da cidade
-- dizer o que está no prazo, quase atrasando ou atrasado (regra em packages/shared/src/order-watch.ts).
-- E o "Estou cuidando": um operador marca o pedido para outro não ligar para a mesma loja.

create table public.order_watch_claims (
  order_id uuid primary key references public.orders (id) on delete cascade,
  city_id uuid not null references public.cities (id),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  claimed_at timestamptz not null default now()
);
create index order_watch_claims_city on public.order_watch_claims (city_id);
alter table public.order_watch_claims enable row level security;
-- Só pelas funções abaixo
revoke all on public.order_watch_claims from anon, authenticated;

create or replace function public.city_watch(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  r jsonb;
begin
  perform app.require_city_staff(city);
  select coalesce(c.rules, '{}'::jsonb) into r from public.cities c where c.id = city;
  return jsonb_build_object(
    'checked_at', now(),
    -- Só os prazos (o resto das regras da cidade não interessa aqui)
    'rules', (select coalesce(jsonb_object_agg(k, r -> k), '{}'::jsonb) from unnest(array[
        'accept_minutes', 'watch_prep_warn_pct', 'watch_ready_warn', 'watch_ready_late', 'watch_pickup_warn',
        'watch_pickup_late', 'watch_route_warn', 'watch_route_late', 'watch_gps_minutes']) k where r ? k),
    'orders', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', o.id, 'number', o.number, 'status', o.status, 'type', o.type, 'own_delivery', o.own_delivery,
        'store_id', o.store_id, 'store_name', s.name, 'prep_minutes', s.prep_minutes, 'busy_extra_minutes', s.busy_extra_minutes,
        'scheduled_for', o.scheduled_for,
        'sent_at', app.status_at(o.id, 'enviado_loja'),
        'accepted_at', coalesce(app.status_at(o.id, 'aceito'), app.status_at(o.id, 'em_preparo')),
        'ready_at', app.status_at(o.id, 'pronto'),
        'picked_at', app.status_at(o.id, 'coletado'),
        'partner_id', o.partner_id,
        'partner_name', split_part(nullif(trim(pf.full_name), ''), ' ', 1),
        'partner_accepted_at', o.partner_accepted_at, 'partner_at_store_at', o.partner_at_store_at,
        'gps_at', pa.position_updated_at,
        'claimed_by', split_part(coalesce(nullif(trim(cp.full_name), ''), 'Alguém da central'), ' ', 1),
        'claimed_at', w.claimed_at,
        'claimed_by_me', w.profile_id = (select auth.uid())
      ) order by o.created_at), '[]'::jsonb)
      from public.orders o
      join public.stores s on s.id = o.store_id
      left join public.profiles pf on pf.id = o.partner_id
      left join public.partners pa on pa.id = o.partner_id
      left join public.order_watch_claims w on w.order_id = o.id
      left join public.profiles cp on cp.id = w.profile_id
      where o.city_id = city and o.status in ('enviado_loja', 'aceito', 'em_preparo', 'pronto', 'coletado')),
    -- Lojas com preparo acima do prazo hoje (pedidos que já ficaram prontos)
    'stores_today', (select coalesce(jsonb_agg(x order by x.late desc), '[]'::jsonb) from (
        select s.id as store_id, s.name as store_name, count(*)::int as ready,
               count(*) filter (where t.ready - t.accepted > make_interval(mins => s.prep_minutes))::int as late
        from (select o.store_id, coalesce(app.status_at(o.id, 'aceito'), app.status_at(o.id, 'em_preparo')) as accepted,
                     app.status_at(o.id, 'pronto') as ready
              from public.orders o
              where o.city_id = city and o.scheduled_for is null and app.sp_day(o.created_at) = app.sp_day(now())) t
        join public.stores s on s.id = t.store_id
        where t.accepted is not null and t.ready is not null
        group by s.id, s.name) x where x.late > 0)
  );
end $$;
revoke execute on function public.city_watch(uuid) from public, anon;
grant execute on function public.city_watch(uuid) to authenticated;

-- Marcar (ou desmarcar) "Estou cuidando". Marcar de novo passa o pedido para quem marcou.
create or replace function public.city_watch_claim(order_id uuid, take boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  me uuid := (select auth.uid());
begin
  select * into o from public.orders where id = order_id;
  if o.id is null or not app.is_city_staff(o.city_id) then raise exception 'Pedido não encontrado'; end if;
  if coalesce(take, true) then
    if o.status not in ('enviado_loja', 'aceito', 'em_preparo', 'pronto', 'coletado') then
      raise exception 'Este pedido já terminou';
    end if;
    insert into public.order_watch_claims (order_id, city_id, profile_id) values (o.id, o.city_id, me)
    on conflict on constraint order_watch_claims_pkey do update set profile_id = excluded.profile_id, claimed_at = now();
  else
    delete from public.order_watch_claims c where c.order_id = o.id;
  end if;
  return jsonb_build_object('claimed', coalesce(take, true));
end $$;
revoke execute on function public.city_watch_claim(uuid, boolean) from public, anon;
grant execute on function public.city_watch_claim(uuid, boolean) to authenticated;
