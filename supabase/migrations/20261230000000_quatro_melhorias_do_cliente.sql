-- Quatro melhorias do app do cliente aprovadas pelo Danilo em 29/12 (a parte do banco):
-- 1) na corrida de mototáxi, o passageiro vê a moto no mapa e quanto falta;
-- 2) o lugar de uma corrida pode ser escrito ou marcado no mapa na hora, sem virar endereço salvo;
-- 3) a oferta pode ter hora para acabar de verdade: na hora marcada o preço volta sozinho.
-- (A quarta, avisos em uma tela só, é só de tela.)

-- ---------------------------------------------------------------------------
-- 1) Onde está o piloto
-- Mesmos cuidados do acompanhar entregador (20261228000000): só o cliente da própria corrida, só com ela em
-- andamento, só a última posição (nada de histórico) e nada de posição com mais de 10 minutos.
-- ---------------------------------------------------------------------------
create function public.ride_pilot_location(ride uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  r public.rides;
  p public.partners;
  cur extensions.geography;
  target extensions.geography;
  heading text;
  meters numeric := 0;
  stops_left int := 0;
  x jsonb;
  pt extensions.geography;
begin
  select * into r from public.rides y where y.id = ride_pilot_location.ride;
  if r.id is null or r.customer_id is distinct from (select auth.uid()) then raise exception 'Corrida não encontrada'; end if;
  if r.kind <> 'moto' or r.partner_id is null or r.status not in ('a_caminho', 'em_viagem') then
    return jsonb_build_object('tracking', false, 'reason', 'sem_corrida');
  end if;

  select * into p from public.partners y where y.id = r.partner_id;
  if p.position is null or p.position_updated_at is null or p.position_updated_at < now() - app.courier_position_ttl() then
    return jsonb_build_object('tracking', false, 'reason', 'sem_sinal',
      'arrived', r.status = 'a_caminho' and r.arrived_pickup_at is not null);
  end if;

  if r.status = 'a_caminho' then
    heading := 'embarque';
    target := r.pickup_point;
    meters := extensions.st_distance(p.position, r.pickup_point);
  else
    -- Em viagem: soma as paradas que ainda faltam e o destino; o mapa mostra o próximo ponto
    cur := p.position;
    for x in select y.v from jsonb_array_elements(r.stops) with ordinality y(v, o) where y.v->>'done_at' is null order by y.o loop
      pt := app.point((x->>'lat')::float8, (x->>'lng')::float8);
      continue when pt is null;
      if target is null then target := pt; heading := 'parada'; end if;
      meters := meters + extensions.st_distance(cur, pt);
      stops_left := stops_left + 1;
      cur := pt;
    end loop;
    if target is null then target := r.dropoff_point; heading := 'destino'; end if;
    meters := meters + extensions.st_distance(cur, r.dropoff_point);
  end if;

  return jsonb_build_object('tracking', true, 'heading', heading,
    'lat', app.lat(p.position), 'lng', app.lng(p.position), 'updated_at', p.position_updated_at,
    'target_lat', app.lat(target), 'target_lng', app.lng(target),
    'meters', round(meters)::int, 'stops_left', stops_left,
    'arrived', r.status = 'a_caminho' and r.arrived_pickup_at is not null);
end $$;
revoke all on function public.ride_pilot_location(uuid) from public, anon;
grant execute on function public.ride_pilot_location(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2) Lugar avulso de uma corrida
-- Fica em addresses para o preço, o pedido, o agendamento e a troca de destino funcionarem igual, mas marcado
-- como avulso: não aparece nos endereços salvos, na entrega de comida, na ficha do cliente nem nas campanhas.
-- ---------------------------------------------------------------------------
alter table public.addresses add column one_off boolean not null default false;
comment on column public.addresses.one_off is 'Lugar usado só numa corrida (ride_place). Não é endereço salvo: some em 30 dias.';
create index addresses_one_off_idx on public.addresses (profile_id, created_at desc) where one_off;

-- O app só lê e grava endereço salvo; o avulso entra e sai pelas funções abaixo
alter policy addresses_own on public.addresses
  using (profile_id = (select auth.uid()) and not one_off)
  with check (profile_id = (select auth.uid()) and city_id = app.current_city() and not one_off);

-- Lugar avulso preso a uma corrida agendada que ainda vai sair: não pode sumir
create function app.one_off_in_use(address uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ride_schedules s where s.status = 'agendada'
    and address::text in (s.args->>'from_address', s.args->>'to_address'));
$$;
revoke all on function app.one_off_in_use(uuid) from public, anon, authenticated;

create function app.ride_place_json(a public.addresses)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', a.id, 'street', a.street, 'number', a.number, 'complement', a.complement,
    'reference', a.reference, 'label', a.label, 'neighborhood_id', a.neighborhood_id,
    'neighborhoods', (select jsonb_build_object('name', n.name) from public.neighborhoods n where n.id = a.neighborhood_id),
    'lat', a.lat, 'lng', a.lng, 'pin_source', a.pin_source, 'one_off', true);
$$;
revoke all on function app.ride_place_json(public.addresses) from public, anon, authenticated;

create function public.ride_place(
  city uuid, street text, lat double precision default null, lng double precision default null,
  number text default null, label text default null,
  neighborhood uuid default null, pin_source text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  st text := left(trim(regexp_replace(coalesce(street, ''), '\s+', ' ', 'g')), 120);
  nb text := nullif(left(trim(coalesce(number, '')), 20), '');
  lb text := nullif(left(trim(regexp_replace(coalesce(label, ''), '\s+', ' ', 'g')), 60), '');
  pin extensions.geography := app.point(lat, lng);
  hood uuid := neighborhood;
  a public.addresses;
begin
  if me is null then raise exception 'Faça login primeiro'; end if;
  if city is null or city is distinct from app.current_city() then raise exception 'Escolha a sua cidade primeiro'; end if;
  if lat not between -90 and 90 or lng not between -180 and 180 then raise exception 'Ponto inválido'; end if;
  if length(st) < 3 then raise exception 'Escreva a rua ou o nome do lugar'; end if;
  -- Bairro pelo ponto; sem ponto no mapa, o bairro é que dá a distância
  if pin is not null then hood := coalesce(public.neighborhood_at(city, lat, lng), hood); end if;
  if pin is null and hood is null then raise exception 'Marque o ponto no mapa ou escolha o bairro'; end if;

  -- Mesmo lugar de novo: reaproveita em vez de encher a lista
  select * into a from public.addresses x
  where x.profile_id = me and x.city_id = city and x.one_off
    and lower(x.street) = lower(st) and x.number is not distinct from nb and x.label is not distinct from lb
    and case when pin is null then x.location is null and x.neighborhood_id is not distinct from hood
             else x.location is not null and extensions.st_dwithin(x.location, pin, 15) end
  order by x.created_at desc limit 1 for update;
  if a.id is not null then
    update public.addresses x set created_at = now() where x.id = a.id returning * into a;
  else
    insert into public.addresses (profile_id, city_id, neighborhood_id, street, number, label, location, pin_source, one_off)
    values (me, city, hood, st, nb, lb, pin, case when pin is not null and ride_place.pin_source = 'gps' then 'gps' when pin is not null then 'mapa' end, true)
    returning * into a;
  end if;

  -- Guarda só os 10 últimos lugares
  delete from public.addresses x where x.profile_id = me and x.one_off and not app.one_off_in_use(x.id)
    and x.id not in (select y.id from public.addresses y where y.profile_id = me and y.one_off order by y.created_at desc, y.id limit 10);
  return app.ride_place_json(a);
end $$;
revoke all on function public.ride_place(uuid, text, double precision, double precision, text, text, uuid, text) from public, anon;
grant execute on function public.ride_place(uuid, text, double precision, double precision, text, text, uuid, text) to authenticated;

-- Os últimos lugares usados em corridas, para escolher de novo com um toque
create function public.my_ride_places(city uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(app.ride_place_json(a) order by a.created_at desc), '[]')
  from public.addresses a where a.profile_id = (select auth.uid()) and a.city_id = city and a.one_off;
$$;
revoke all on function public.my_ride_places(uuid) from public, anon;
grant execute on function public.my_ride_places(uuid) to authenticated;

create function public.ride_place_forget(place uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if app.one_off_in_use(place) then raise exception 'Este lugar está numa corrida agendada. Cancele o agendamento primeiro.'; end if;
  delete from public.addresses a where a.id = place and a.one_off and a.profile_id = (select auth.uid());
end $$;
revoke all on function public.ride_place_forget(uuid) from public, anon;
grant execute on function public.ride_place_forget(uuid) to authenticated;

create function app.purge_one_off_places()
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from public.addresses a where a.one_off and a.created_at < now() - interval '30 days' and not app.one_off_in_use(a.id);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function app.purge_one_off_places() from public, anon, authenticated;
select cron.schedule('lugares-avulsos-limpa', '23 6 * * *', $job$select app.purge_one_off_places()$job$);

-- Pedir de novo: o lugar avulso só vale para repetir corrida de mototáxi (na encomenda a lista é de endereços salvos)
CREATE OR REPLACE FUNCTION public.ride_repeat(ride uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := (select auth.uid());
  r public.rides;
begin
  select * into r from public.rides x where x.id = ride;
  if r.id is null or r.customer_id is distinct from me then raise exception 'Pedido não encontrado'; end if;
  return jsonb_build_object('kind', r.kind, 'mode', r.mode,
    'from_address', (select a.id from public.addresses a where a.profile_id = me and a.city_id = r.city_id and (r.kind = 'moto' or not a.one_off)
                       and r.pickup_point is not null and app.address_point(a) is not null
                       and extensions.st_dwithin(app.address_point(a), r.pickup_point, 25)
                     order by extensions.st_distance(app.address_point(a), r.pickup_point) limit 1),
    'to_address', (select a.id from public.addresses a where a.profile_id = me and a.city_id = r.city_id and (r.kind = 'moto' or not a.one_off)
                     and r.dropoff_point is not null and app.address_point(a) is not null
                     and extensions.st_dwithin(app.address_point(a), r.dropoff_point, 25)
                   order by extensions.st_distance(app.address_point(a), r.dropoff_point) limit 1),
    'package', case when r.kind = 'encomenda' then jsonb_build_object('description', r.package->>'description',
       'size', r.package->>'size', 'category', r.package->>'category') end,
    'contact_name', case when r.kind = 'encomenda' then r.contact_name end,
    'contact_phone', case when r.kind = 'encomenda' then r.contact_phone end,
    'payment_method', r.payment_method);
end $function$;

-- Ficha do cliente na cidade: só endereço salvo (aonde a pessoa foi de mototáxi não é da conta da central)
CREATE OR REPLACE FUNCTION public.city_customer_detail(city uuid, customer uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  p public.profiles;
begin
  perform app.require_city_screen(city, 'clientes');
  if customer is null or not app.is_city_customer(city, customer) then raise exception 'Cliente não encontrado nesta cidade'; end if;
  select * into p from public.profiles x where x.id = customer;

  return jsonb_build_object(
    'id', p.id,
    'full_name', p.full_name,
    'phone', app.mask_phone(p.phone),
    'email', app.mask_email(p.email),
    'created_at', p.created_at,
    'terms_ok', p.terms_version is not distinct from app.terms_version(),
    'terms_accepted_at', p.terms_accepted_at,
    'marketing_email', p.marketing_email_consent,
    'referred_by', (select r.full_name from public.profiles r where r.id = p.referred_by),
    'friends_referred', (select count(*) from public.profiles f where f.referred_by = p.id),
    'registered_by', (select jsonb_build_object('by', coalesce(a.full_name, 'Equipe'), 'at', i.created_at)
      from public.customer_invites i left join public.profiles a on a.id = i.created_by
      where i.accepted_by = p.id and i.city_id = city order by i.accepted_at desc limit 1),
    'balance_cents', greatest(0, app.customer_balance(p.id, city)),
    'stats', (select jsonb_build_object(
        'delivered', count(*) filter (where o.status = 'entregue'),
        'spent_cents', coalesce(sum(o.total_cents) filter (where o.status = 'entregue'), 0),
        'avg_cents', coalesce(round(avg(o.total_cents) filter (where o.status = 'entregue')), 0),
        'cancelled', count(*) filter (where o.status::text like 'cancelado%'),
        'first_at', min(o.created_at) filter (where o.status = 'entregue'),
        'last_at', max(o.created_at) filter (where o.status = 'entregue'),
        'coupons_used', count(*) filter (where o.status = 'entregue' and o.coupon_id is not null),
        'discount_cents', coalesce(sum(o.discount_cents) filter (where o.status = 'entregue'), 0),
        'cashback_used_cents', coalesce(sum(o.cashback_used_cents) filter (where o.status = 'entregue'), 0),
        'pickup', count(*) filter (where o.status = 'entregue' and o.type = 'retirada'))
      from public.orders o where o.customer_id = p.id and o.city_id = city),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('method', x.payment_method, 'count', x.n) order by x.n desc), '[]')
      from (select o.payment_method, count(*) as n from public.orders o
            where o.customer_id = p.id and o.city_id = city and o.status = 'entregue' group by o.payment_method) x),
    'top_stores', (select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'count', x.n, 'spent_cents', x.spent) order by x.n desc, x.spent desc), '[]')
      from (select s.name, count(*) as n, sum(o.total_cents) as spent from public.orders o join public.stores s on s.id = o.store_id
            where o.customer_id = p.id and o.city_id = city and o.status = 'entregue'
            group by s.name order by count(*) desc, sum(o.total_cents) desc limit 3) x),
    'favorites', (select coalesce(jsonb_agg(s.name order by s.name), '[]')
      from public.favorite_stores f join public.stores s on s.id = f.store_id where f.profile_id = p.id and f.city_id = city),
    'addresses', (select coalesce(jsonb_agg(jsonb_build_object(
        'label', a.label, 'street', a.street, 'number', a.number, 'complement', a.complement, 'reference', a.reference,
        'neighborhood', n.name, 'has_pin', a.location is not null) order by a.created_at), '[]')
      from public.addresses a left join public.neighborhoods n on n.id = a.neighborhood_id
      where a.profile_id = p.id and a.city_id = city and not a.one_off),
    'reviews', (select coalesce(jsonb_agg(jsonb_build_object('store', x.name, 'store_rating', x.store_rating,
        'partner_rating', x.partner_rating, 'comment', x.comment, 'at', x.created_at) order by x.created_at desc), '[]')
      from (select s.name, r.store_rating, r.partner_rating, r.comment, r.created_at from public.reviews r
            join public.stores s on s.id = r.store_id
            where r.customer_id = p.id and r.city_id = city order by r.created_at desc limit 5) x),
    'tickets', (select coalesce(jsonb_agg(jsonb_build_object('subject', t.subject, 'status', t.status, 'category', t.category,
        'at', t.created_at) order by t.created_at desc), '[]')
      from (select * from public.support_tickets t where t.author_id = p.id and t.city_id = city
            order by t.created_at desc limit 5) t),
    'notes', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'body', x.body, 'at', x.created_at,
        'author', coalesce(x.author, 'Equipe')) order by x.created_at desc), '[]')
      from (select n.id, n.body, n.created_at, a.full_name as author from public.customer_notes n
            left join public.profiles a on a.id = n.author_id
            where n.profile_id = p.id and n.city_id = city order by n.created_at desc limit 30) x)
  );
end $function$;

-- Campanha por bairro: quem mora ali, não quem foi ali uma vez de mototáxi
CREATE OR REPLACE FUNCTION app.in_audience(c public.campaigns, p public.profiles)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  k text := coalesce(c.audience->>'kind', 'todos');
begin
  if k = 'todos' then return true; end if;
  if k = 'ja_pediu' then
    return exists (select 1 from public.orders o where o.customer_id = p.id and o.city_id = c.city_id and app.is_sale(o.status));
  elsif k = 'nunca_pediu' then
    return not exists (select 1 from public.orders o where o.customer_id = p.id and app.is_sale(o.status));
  elsif k = 'pediu_loja' then
    return exists (select 1 from public.orders o where o.customer_id = p.id and app.is_sale(o.status)
                   and o.store_id = nullif(c.audience->>'store_id', '')::uuid);
  elsif k = 'bairro' then
    return exists (select 1 from public.addresses a where a.profile_id = p.id and not a.one_off
                   and a.neighborhood_id = nullif(c.audience->>'neighborhood_id', '')::uuid);
  end if;
  return true;
end $function$;

-- ---------------------------------------------------------------------------
-- 3) Oferta com hora para acabar
-- ---------------------------------------------------------------------------
alter table public.products add column promo_ends_at timestamptz;
comment on column public.products.promo_ends_at is 'Hora em que a oferta acaba: o preço volta para original_price_cents sozinho (app.end_promos).';
create index products_promo_ends_idx on public.products (promo_ends_at) where promo_ends_at is not null;

-- O nome começa com products_promo para rodar depois do preço do combo (products_combo_price)
create function app.products_promo_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.promo_ends_at is null then return new; end if;
  -- Sem preço de antes não há oferta; no combo com desconto o preço é calculado e não volta
  if new.original_price_cents is null or new.original_price_cents <= new.price_cents or new.combo_discount_bp is not null then
    new.promo_ends_at := null;
  elsif new.promo_ends_at <= now() and (tg_op = 'INSERT' or new.promo_ends_at is distinct from old.promo_ends_at) then
    raise exception 'A hora para a oferta acabar precisa ser no futuro';
  end if;
  return new;
end $$;
create trigger products_promo_guard before insert or update of price_cents, original_price_cents, promo_ends_at, combo_discount_bp
  on public.products for each row execute function app.products_promo_guard();

create function app.end_promos()
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  update public.products p set price_cents = p.original_price_cents, original_price_cents = null, promo_ends_at = null
  where p.promo_ends_at <= now();
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function app.end_promos() from public, anon, authenticated;
select cron.schedule('ofertas-acabam', '* * * * *', $job$select app.end_promos()$job$);
