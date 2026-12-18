-- Pedidos que não chegavam ao entregador (18/12)
--
-- O despacho só oferece pedido para quem está a até 5 km da loja (regra da cidade).
-- Na demonstração o entregador ficava online com o GPS do computador, longe de
-- Orizona, e nenhum pedido chegava, sem nenhum aviso na tela.
--
-- Agora o início do app recebe também:
--   nearest_store_km  distância até a loja ativa mais perto da cidade (null sem GPS)
--   radius_km         raio do despacho da cidade
--   city_center       ponto central das lojas da cidade (a demonstração usa como posição)
--   waiting_orders    quantos pedidos da cidade estão esperando entregador agora
-- Com isso o app avisa "você está longe" em vez de ficar calado.

create or replace function app.city_center(c uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('lat', extensions.st_y(pt::extensions.geometry), 'lng', extensions.st_x(pt::extensions.geometry))
  from (select coalesce(
          (select extensions.st_centroid(extensions.st_collect(s.location::extensions.geometry))::extensions.geography
             from public.stores s where s.city_id = c and s.status = 'ativa' and s.location is not null),
          (select extensions.st_centroid(extensions.st_collect(n.center::extensions.geometry))::extensions.geography
             from public.neighborhoods n where n.city_id = c and n.center is not null)) as pt) x
  where pt is not null;
$$;

create or replace function public.partner_home()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  today date := app.sp_day(now());
begin
  return jsonb_build_object(
    'online', p.online,
    'status', p.status,
    'review_note', p.review_note,
    'vehicle', p.vehicle,
    'level', app.partner_level(p),
    'rating', p.rating,
    'accept_rate', p.accept_rate,
    'city', (select c.name from public.cities c where c.id = p.city_id),
    'earned_today_cents', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w
      where w.owner_type = 'parceiro' and w.owner_id = p.id and w.amount_cents > 0 and app.sp_day(w.created_at) = today),
    'deliveries_today', (select count(*) from public.orders o where o.partner_id = p.id and o.status = 'entregue' and app.sp_day(o.updated_at) = today),
    'online_minutes_today', (select coalesce(sum(extract(epoch from (coalesce(s.ended_at, now()) - greatest(s.started_at, (today::timestamp at time zone 'America/Sao_Paulo')))) / 60), 0)::int
      from public.partner_sessions s where s.partner_id = p.id and coalesce(s.ended_at, now()) > (today::timestamp at time zone 'America/Sao_Paulo')),
    'active_orders', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'number', o.number, 'status', o.status,
        'store_name', s.name, 'neighborhood', o.address_snapshot->>'neighborhood') order by o.partner_accepted_at, o.number), '[]')
      from public.orders o join public.stores s on s.id = o.store_id
      where o.partner_id = p.id and o.status in ('aceito', 'em_preparo', 'pronto', 'coletado')),
    'rain_bonus_cents', app.rain_bonus(p.city_id),
    'busy_neighborhood', (select o.address_snapshot->>'neighborhood' from public.orders o
      where o.city_id = p.city_id and o.type = 'entrega' and o.created_at > now() - interval '1 hour'
      group by 1 having count(*) >= 3 order by count(*) desc limit 1),
    'nearest_store_km', (select min(app.km(p.position, s.location)) from public.stores s
      where s.city_id = p.city_id and s.status = 'ativa' and s.location is not null),
    'radius_km', app.city_rule(p.city_id, 'dispatch_radius_km', 5),
    'city_center', app.city_center(p.city_id),
    'waiting_orders', (select count(*) from public.orders o
      where o.city_id = p.city_id and o.type = 'entrega' and o.partner_id is null
        and o.status in ('aceito', 'em_preparo', 'pronto')));
end $$;

revoke execute on function public.partner_home() from public, anon;
grant execute on function public.partner_home() to authenticated;
revoke execute on function app.city_center(uuid) from public, anon, authenticated;
