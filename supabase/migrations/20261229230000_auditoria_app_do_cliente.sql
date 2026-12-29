-- Auditoria do app do cliente (29/12): o cupom de "primeiro pedido" aparecia em Promoções e na Fidelidade para quem
-- já tinha comprado, e o pagamento recusava. A carteira passa a usar a mesma regra do pagamento. Só leitura.
CREATE OR REPLACE FUNCTION public.my_wallet()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := (select auth.uid());
  city uuid := app.current_city();
  prof public.profiles;
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;
  select * into prof from public.profiles where id = uid;
  return jsonb_build_object(
    'balance_cents', greatest(0, app.customer_balance(uid, city)),
    'entries', (select coalesce(jsonb_agg(jsonb_build_object('kind', w.kind, 'amount_cents', w.amount_cents, 'at', w.created_at,
        'order_number', o.number) order by w.created_at desc), '[]')
      from (select * from public.wallet_entries w where w.owner_type = 'cliente' and w.owner_id = uid and w.city_id = city
            order by w.created_at desc limit 30) w
      left join public.orders o on o.id = w.order_id),
    'referral', jsonb_build_object(
      'code', prof.referral_code,
      'reward_cents', app.city_rule(city, 'referral_reward_cents', 1000),
      'friend_cents', app.city_rule(city, 'referral_friend_cents', 1000),
      'friends', (select count(*) from public.profiles p where p.referred_by = uid),
      'friends_ordered', (select count(*) from public.wallet_entries w where w.owner_type = 'cliente' and w.owner_id = uid and w.kind = 'indicacao'),
      'can_use_code', prof.referred_by is null and not exists (select 1 from public.orders o where o.customer_id = uid
        and (app.is_sale(o.status) or o.status = 'aguardando_pagamento'))),
    'coupons', (select coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'title', c.title, 'type', c.type, 'value', c.value,
        'min_order_cents', (c.rules->>'min_order_cents')::int, 'valid_to', c.valid_to, 'store_name', s.name,
        'personal', c.profile_id is not null) order by c.valid_to nulls last), '[]')
      from public.coupons c left join public.stores s on s.id = c.store_id
      where c.city_id = city and c.active and (c.valid_to is null or c.valid_to > now()) and (c.valid_from is null or c.valid_from <= now())
        and (c.profile_id = uid or (c.profile_id is null and coalesce((c.rules->>'show_in_app')::boolean, false)))
        and not exists (select 1 from public.orders o where o.coupon_id = c.id and o.customer_id = uid
          and o.status not in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado'))
        -- Mesma regra do pagamento (app.apply_coupon): quem já recebeu um pedido não vê cupom de primeiro pedido
        and not (coalesce((c.rules->>'first_order_only')::boolean, false)
          and exists (select 1 from public.orders o where o.customer_id = uid and o.status = 'entregue'))),
    'marketing_consent', prof.marketing_consent,
    'birth_date', prof.birth_date);
end $function$;

-- O link "Acompanhe aqui" da corrida de mototáxi parava de mostrar o lugar da moto justamente durante a viagem
-- (a função é de antes do mototáxi e só conhecia os passos da encomenda). Agora mostra também em viagem.
CREATE OR REPLACE FUNCTION public.track_ride(token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.rides;
  pa public.partners;
  pp public.profiles;
  moving boolean;
begin
  if token is null or token !~ '^[0-9a-f]{64}$' then return null; end if;
  select x.* into r from public.ride_track_links l join public.rides x on x.id = l.ride_id where l.token = track_ride.token;
  if r.id is null then return null; end if;
  if r.created_at < now() - interval '3 days' or coalesce(r.finished_at, r.cancelled_at) < now() - interval '12 hours' then
    return jsonb_build_object('expired', true);
  end if;
  select * into pa from public.partners x where x.id = r.partner_id;
  select * into pp from public.profiles x where x.id = r.partner_id;
  moving := r.status in ('a_caminho', 'coletado', 'em_viagem', 'devolvendo');
  return jsonb_build_object(
    'number', r.number, 'kind', r.kind, 'mode', r.mode, 'status', r.status, 'arrived', r.arrived_pickup_at is not null,
    'pickup', r.pickup->>'neighborhood', 'dropoff', r.dropoff->>'neighborhood',
    'description', r.package->>'description', 'contact', split_part(coalesce(r.contact_name, ''), ' ', 1),
    'partner', case when pa.id is not null then jsonb_build_object('name', split_part(coalesce(pp.full_name, 'Entregador'), ' ', 1),
      'vehicle_model', pa.vehicle_model, 'plate', pa.plate,
      'lat', case when moving then app.lat(pa.position) end, 'lng', case when moving then app.lng(pa.position) end) end,
    'events', (select coalesce(jsonb_agg(jsonb_build_object('status', e.status, 'note', e.note, 'at', e.at) order by e.at, e.id), '[]')
               from public.ride_events e where e.ride_id = r.id));
end $function$;

-- Lista de corridas e encomendas do cliente: diz de que cidade é (o app mostra só a cidade atual, como nos pedidos)
-- e se o piloto ou entregador já chegou para buscar (a barra "em andamento" avisa).
create or replace function public.my_rides()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'number', r.number, 'kind', r.kind, 'mode', r.mode, 'status', r.status,
      'price_cents', r.price_cents + r.extra_cents, 'pickup', r.pickup->>'neighborhood', 'dropoff', r.dropoff->>'neighborhood',
      'description', r.package->>'description', 'created_at', r.created_at, 'rated', r.customer_rating is not null,
      'city_id', r.city_id, 'arrived', r.arrived_pickup_at is not null)
      order by r.created_at desc), '[]')
  from (select * from public.rides x where x.customer_id = (select auth.uid()) order by x.created_at desc limit 30) r;
$$;
