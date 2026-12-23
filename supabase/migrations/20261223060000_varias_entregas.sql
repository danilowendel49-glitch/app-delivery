-- Várias entregas de uma vez (Danilo, 22/12). No pico o entregador sai com 3, 4, até 5 pedidos.
--
-- public.partner_route()                 todos os pedidos em andamento do entregador numa chamada só
--                                         (para internet fraca), com loja, endereço, ponto no mapa e o que cobrar.
--                                         Nome do cliente só primeiro nome + inicial, sem telefone.
-- public.partner_arrived_store(store_id)  "Cheguei na loja" de uma vez para todos os pedidos dele naquela loja.
-- public.partner_pickup_many(order_ids)   "Peguei os pedidos" de uma vez. Cada pedido passa pela mesma função de
--                                         sempre (partner_pickup_order); um que não pode ainda não trava os outros.
--
-- Nenhuma regra de dinheiro muda aqui, e cada mudança de status continua gravando em order_events
-- pelas funções de sempre. A entrega continua um pedido por vez, com o código de 4 números de cada cliente.

create or replace function public.partner_route()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
begin
  return jsonb_build_object(
    'here', case when p.position is null then null else jsonb_build_object(
      'lat', extensions.st_y(p.position::extensions.geometry), 'lng', extensions.st_x(p.position::extensions.geometry)) end,
    'city', (select c.name || ' - ' || c.state from public.cities c where c.id = p.city_id),
    'orders', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', o.id, 'number', o.number, 'status', o.status,
        'partner_at_store_at', o.partner_at_store_at, 'partner_at_customer_at', o.partner_at_customer_at,
        'store_id', s.id, 'store_name', s.name, 'store_address', s.address,
        'store_point', case when s.location is null then null else jsonb_build_object(
          'lat', extensions.st_y(s.location::extensions.geometry), 'lng', extensions.st_x(s.location::extensions.geometry)) end,
        'customer_name', split_part(coalesce(pf.full_name, 'Cliente'), ' ', 1)
          || coalesce(' ' || left(nullif(split_part(pf.full_name, ' ', 2), ''), 1) || '.', ''),
        'street', nullif(concat_ws(', ', o.address_snapshot->>'street', o.address_snapshot->>'number'), ''),
        'neighborhood', o.address_snapshot->>'neighborhood',
        'complement', o.address_snapshot->>'complement',
        'reference', o.address_snapshot->>'reference',
        'dest_point', case when d.pt is null then null else jsonb_build_object(
          'lat', extensions.st_y(d.pt::extensions.geometry), 'lng', extensions.st_x(d.pt::extensions.geometry)) end,
        'payment_method', o.payment_method, 'total_cents', o.total_cents, 'change_for_cents', o.change_for_cents,
        'partner_amount_cents', o.partner_amount_cents)
        order by o.partner_accepted_at, o.number), '[]')
      from public.orders o
      join public.stores s on s.id = o.store_id
      left join public.profiles pf on pf.id = o.customer_id
      cross join lateral (select app.order_destination(o) as pt) d
      where o.partner_id = p.id and o.status in ('aceito', 'em_preparo', 'pronto', 'coletado'))
  );
end $$;

create or replace function public.partner_arrived_store(store_id uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  oid uuid;
  n int := 0;
begin
  for oid in
    select o.id from public.orders o
    where o.partner_id = p.id and o.store_id = partner_arrived_store.store_id
      and o.status in ('aceito', 'em_preparo', 'pronto') and o.partner_at_store_at is null
    order by o.number
  loop
    perform public.partner_arrived(oid, 'loja');
    n := n + 1;
  end loop;
  return n;
end $$;

-- Devolve, para cada pedido, ok ou o motivo (ex.: "Este pedido não está pronto para coleta").
create or replace function public.partner_pickup_many(order_ids uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  oid uuid;
  out jsonb := '[]';
begin
  perform app.me_partner();
  if coalesce(array_length(order_ids, 1), 0) > 10 then raise exception 'No máximo 10 pedidos de uma vez'; end if;
  foreach oid in array coalesce(order_ids, '{}') loop
    begin
      perform public.partner_pickup_order(oid);
      out := out || jsonb_build_object('id', oid, 'ok', true);
    exception when others then
      out := out || jsonb_build_object('id', oid, 'ok', false, 'error', sqlerrm);
    end;
  end loop;
  return out;
end $$;

revoke all on function public.partner_route() from public, anon;
revoke all on function public.partner_arrived_store(uuid) from public, anon;
revoke all on function public.partner_pickup_many(uuid[]) from public, anon;
grant execute on function public.partner_route() to authenticated;
grant execute on function public.partner_arrived_store(uuid) to authenticated;
grant execute on function public.partner_pickup_many(uuid[]) to authenticated;

-- Máximo de entregas ao mesmo tempo fica sempre entre 1 e 5 (o da cidade em cities.rules.partner_max_orders,
-- ou o do entregador em partner_restrictions, que já vai de 1 a 5). Um número fora disso na cidade não passa de 5.
create or replace function app.partner_max_orders(pid uuid, city uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select least(5, greatest(1, coalesce((select r.max_orders from public.partner_restrictions r where r.partner_id = pid),
                                       app.city_rule(city, 'partner_max_orders', 2))::int));
$$;
