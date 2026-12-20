-- Mapas (briefing, seções 8 e 25): mapa de entregadores no painel da cidade e mapa das cidades na rede.
-- Só saem pontos para quem já pode ver aquilo: a equipe da cidade vê a própria cidade, a rede vê as cidades.
-- Do pedido sai só o ponto de entrega e a etapa; nome, telefone e endereço do cliente não saem daqui.

create function app.lat(g extensions.geography) returns float8 language sql immutable set search_path = '' as $$
  select extensions.st_y(g::extensions.geometry);
$$;
create function app.lng(g extensions.geography) returns float8 language sql immutable set search_path = '' as $$
  select extensions.st_x(g::extensions.geometry);
$$;

create function public.city_map(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_city_staff(city) then raise exception 'Sem permissão nesta cidade'; end if;
  return jsonb_build_object(
    'center', app.city_center(city),
    'stores', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'lat', app.lat(s.location), 'lng', app.lng(s.location),
        'open', app.store_open_now(s.id)) order by s.name), '[]')
      from public.stores s where s.city_id = city and s.status = 'ativa' and s.location is not null),
    'partners', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(pf.full_name, 'Entregador'),
        'lat', app.lat(p.position), 'lng', app.lng(p.position), 'online', p.online, 'updated_at', p.position_updated_at,
        'active_orders', app.partner_active_orders(p.id), 'on_shift', app.partner_on_shift(p.id, city)) order by pf.full_name), '[]')
      from public.partners p join public.profiles pf on pf.id = p.id
      where p.city_id = city and p.status = 'aprovado' and p.position is not null
        and (p.online or app.partner_active_orders(p.id) > 0)),
    'orders', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'number', o.number, 'status', o.status, 'store', s.name,
        'partner_id', o.partner_id, 'lat', app.lat(app.order_destination(o)), 'lng', app.lng(app.order_destination(o)),
        'waiting_partner', o.partner_id is null and o.dispatch_started_at is not null) order by o.number), '[]')
      from public.orders o join public.stores s on s.id = o.store_id
      where o.city_id = city and o.type = 'entrega' and o.status in ('aceito', 'em_preparo', 'pronto', 'coletado')
        and app.order_destination(o) is not null));
end $$;

create function public.network_map()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_network_admin() then raise exception 'Só a conta da rede acessa o painel da rede'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('city_id', c.id, 'name', c.name, 'state', c.state, 'status', c.status,
      'lat', (app.city_center(c.id)->>'lat')::float8, 'lng', (app.city_center(c.id)->>'lng')::float8,
      'orders_24h', (select count(*) from public.orders o where o.city_id = c.id and app.is_sale(o.status) and o.created_at >= now() - interval '24 hours'),
      'partners_online', (select count(*) from public.partners p where p.city_id = c.id and p.status = 'aprovado' and p.online)) order by c.name), '[]')
    from public.cities c);
end $$;

revoke all on function public.city_map(uuid), public.network_map() from public, anon;
grant execute on function public.city_map(uuid), public.network_map() to authenticated;
