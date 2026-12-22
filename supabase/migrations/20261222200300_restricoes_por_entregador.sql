-- Lote 4 da conferência final (22/12): restrições por entregador e dados do entregador.
-- A cidade define, para cada entregador:
--   - só entrega para estas lojas / não entrega para estas lojas;
--   - formas de pagamento que ele não aceita (ex.: não leva pedido em dinheiro);
--   - só estes bairros de destino;
--   - máximo próprio de entregas ao mesmo tempo (no lugar do máximo da cidade).
-- O despacho automático e a central (passar na mão) respeitam as restrições.
-- Também: endereço do entregador e dados da moto (cor e ano; modelo e placa já existiam).

alter table public.partners
  add column address text check (address is null or char_length(address) <= 200),
  add column vehicle_color text check (vehicle_color is null or char_length(vehicle_color) <= 30),
  add column vehicle_year integer check (vehicle_year is null or vehicle_year between 1970 and 2100);

create table public.partner_restrictions (
  partner_id uuid primary key references public.partners (id) on delete cascade,
  city_id uuid not null references public.cities (id),
  only_store_ids uuid[] not null default '{}',
  blocked_store_ids uuid[] not null default '{}',
  blocked_payment_methods public.payment_method[] not null default '{}',
  only_neighborhood_ids uuid[] not null default '{}',
  max_orders integer check (max_orders between 1 and 5),
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now()
);
create index partner_restrictions_city_idx on public.partner_restrictions (city_id);
comment on table public.partner_restrictions is 'Restrições de despacho de cada entregador, definidas pela cidade. Escrita só por public.city_save_partner.';

alter table public.partner_restrictions enable row level security;
alter table public.partner_restrictions force row level security;
create policy partner_restrictions_select on public.partner_restrictions for select to authenticated
  using (partner_id = (select auth.uid()) or app.is_city_staff(city_id));
grant select on public.partner_restrictions to authenticated;
create trigger audit_partner_restrictions after insert or update or delete on public.partner_restrictions
  for each row execute function app.audit();

-- Por que este entregador não pode pegar este pedido (nulo = pode)
create function app.partner_block_reason(pid uuid, o public.orders)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when cardinality(r.only_store_ids) > 0 and not (o.store_id = any (r.only_store_ids)) then 'só entrega para outras lojas'
    when o.store_id = any (r.blocked_store_ids) then 'não entrega para esta loja'
    when o.payment_method = any (r.blocked_payment_methods) then 'não aceita esta forma de pagamento'
    when cardinality(r.only_neighborhood_ids) > 0 and not exists (
           select 1 from public.neighborhoods n
           where n.id = any (r.only_neighborhood_ids) and n.name = o.address_snapshot->>'neighborhood') then 'não entrega neste bairro'
  end
  from public.partner_restrictions r where r.partner_id = pid;
$$;
revoke all on function app.partner_block_reason(uuid, public.orders) from public, anon;

create function app.partner_allowed(pid uuid, o public.orders)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.partner_block_reason(pid, o) is null;
$$;
revoke all on function app.partner_allowed(uuid, public.orders) from public, anon;

-- Máximo de entregas ao mesmo tempo: o do entregador, se tiver; senão o da cidade
create function app.partner_max_orders(pid uuid, city uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce((select r.max_orders from public.partner_restrictions r where r.partner_id = pid),
                  app.city_rule(city, 'partner_max_orders', 2))::int;
$$;
revoke all on function app.partner_max_orders(uuid, uuid) from public, anon;
grant execute on function app.partner_max_orders(uuid, uuid) to authenticated;

CREATE OR REPLACE FUNCTION app.partner_can_take(pid uuid, city uuid, n integer)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select app.partner_active_orders(pid) + n <= app.partner_max_orders(pid, city)
     and not exists (select 1 from public.dispatch_offers d where d.partner_id = pid and d.responded_at is null)
     and app.partner_on_shift(pid, city)
     and not app.peak_waiting(pid, city);
$function$;

CREATE OR REPLACE FUNCTION app.dispatch_order_nearest(p_order uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o public.orders;
  other public.orders;
  st public.stores;
  cand record;
  r int;
  per_round int;
  gid uuid := gen_random_uuid();
  secs int;
  radius numeric;
  max_radius numeric;
  tried int := 0;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null or o.type <> 'entrega' or o.partner_id is not null
     or o.status not in ('aceito', 'em_preparo', 'pronto') then
    return null;
  end if;
  if exists (select 1 from public.dispatch_offers d where d.order_id = o.id and d.responded_at is null) then
    return null;
  end if;
  select * into st from public.stores where id = o.store_id;
  secs := app.city_rule(o.city_id, 'offer_seconds', 30);
  per_round := app.city_rule(o.city_id, 'dispatch_bonus_rounds', 3);
  max_radius := app.city_rule(o.city_id, 'dispatch_radius_km', 5) * 1000;
  r := greatest(o.dispatch_round, 1);

  perform app.as_server();
  if o.dispatch_round = 0 then
    update public.orders set dispatch_round = 1, dispatch_started_at = now() where id = o.id returning * into o;
  end if;
  radius := app.dispatch_radius_m(o);

  loop
    -- Online, aprovado, com GPS recente, dentro da área de agora, com vaga e que ainda não recebeu nesta rodada.
    -- O mais perto primeiro; empate: quem está sem entrega, depois a nota e a taxa de aceite.
    select p.id, p.position into cand
    from public.partners p
    where p.city_id = o.city_id and p.status = 'aprovado' and p.online
      and p.position is not null and p.position_updated_at > now() - interval '5 minutes'
      and st.location is not null and extensions.st_dwithin(p.position, st.location, radius)
      and app.partner_can_take(p.id, o.city_id, 1)
      and app.partner_allowed(p.id, o)
      and not exists (select 1 from public.dispatch_offers d where d.order_id = o.id and d.partner_id = p.id and d.round = r)
    order by round(extensions.st_distance(p.position, st.location) / 100),
             app.partner_active_orders(p.id),
             p.rating desc nulls last, p.accept_rate desc nulls last,
             extensions.st_distance(p.position, st.location)
    limit 1;

    exit when cand.id is not null;

    -- Ninguém novo nesta rodada. Se a área ainda vai crescer, espera o próximo passo do relógio.
    if not exists (select 1 from public.dispatch_offers d where d.order_id = o.id and d.round = r)
       or tried > 0 or radius < max_radius then
      -- Ninguém aceitou ainda: alerta a cidade se já passou de 2 minutos
      if coalesce(o.dispatch_started_at, now()) < now() - interval '2 minutes' and not o.dispatch_alert then
        update public.orders set dispatch_alert = true where id = o.id;
      end if;
      return null;
    end if;
    -- Área já no máximo e todos recusaram ou deixaram passar: nova rodada; a cada N rodadas sobe o valor e alerta a cidade
    r := r + 1;
    tried := tried + 1;
    update public.orders set dispatch_round = r where id = o.id;
    if (r - 1) % per_round = 0 and o.dispatch_bonus_cents < 3 * app.city_rule(o.city_id, 'dispatch_bonus_cents', 200) then
      update public.orders
        set dispatch_bonus_cents = dispatch_bonus_cents + app.city_rule(o.city_id, 'dispatch_bonus_cents', 200)::int,
            dispatch_alert = true
        where id = o.id returning * into o;
    end if;
  end loop;

  -- Junta outro pedido parecido (mesma loja ou loja a até 300 m, destino perto), só para quem tem vaga para os dois
  if app.partner_can_take(cand.id, o.city_id, 2) then
    select x.* into other
    from public.orders x join public.stores xs on xs.id = x.store_id
    where x.city_id = o.city_id and x.id <> o.id and x.type = 'entrega' and x.partner_id is null and not x.own_delivery
      and x.status in ('aceito', 'em_preparo', 'pronto')
      and app.partner_allowed(cand.id, x)
      and not exists (select 1 from public.dispatch_offers d where d.order_id = x.id and d.responded_at is null)
      and (x.store_id = o.store_id or extensions.st_dwithin(xs.location, st.location, app.city_rule(o.city_id, 'group_store_m', 300)))
      and ((x.address_snapshot->>'neighborhood') = (o.address_snapshot->>'neighborhood')
           or extensions.st_dwithin(app.order_destination(x), app.order_destination(o), app.city_rule(o.city_id, 'group_dest_m', 1500)))
    order by x.created_at
    limit 1
    for update of x skip locked;
  end if;

  insert into public.dispatch_offers (city_id, order_id, partner_id, amount_cents, round, group_id, expires_at, details)
  values (o.city_id, o.id, cand.id,
          app.partner_pay(o.city_id, app.km(st.location, app.order_destination(o))) + o.dispatch_bonus_cents,
          r, gid, now() + make_interval(secs => secs), app.offer_details(o, cand.position));

  if other.id is not null then
    if other.dispatch_round = 0 then
      update public.orders set dispatch_round = 1, dispatch_started_at = now() where id = other.id;
    end if;
    insert into public.dispatch_offers (city_id, order_id, partner_id, amount_cents, round, group_id, expires_at, details)
    values (other.city_id, other.id, cand.id,
            app.partner_pay(other.city_id, app.km((select s.location from public.stores s where s.id = other.store_id), app.order_destination(other)))
              + other.dispatch_bonus_cents,
            greatest(other.dispatch_round, 1), gid, now() + make_interval(secs => secs),
            app.offer_details(other, cand.position));
  end if;
  return gid;
end $function$;

CREATE OR REPLACE FUNCTION public.partner_accept_offer(offer_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  p public.partners := app.me_partner();
  d public.dispatch_offers;
  o public.orders;
  first_order uuid;
  n int;
begin
  select * into d from public.dispatch_offers where id = offer_id and partner_id = p.id for update;
  if d.id is null then raise exception 'Oferta não encontrada'; end if;
  if d.responded_at is not null then raise exception 'Esta oferta já foi respondida'; end if;
  if d.expires_at + interval '3 seconds' < now() then raise exception 'O tempo para aceitar acabou'; end if;
  select count(*) into n from public.dispatch_offers x where x.group_id = d.group_id and x.responded_at is null;
  if app.partner_active_orders(p.id) + n > app.partner_max_orders(p.id, p.city_id) then
    raise exception 'Você já está com o máximo de entregas. Termine uma para pegar outra.';
  end if;
  perform app.as_server();
  for d in select * from public.dispatch_offers where group_id = d.group_id and responded_at is null order by sent_at, id for update loop
    select * into o from public.orders where id = d.order_id for update;
    if o.partner_id is not null or o.status not in ('aceito', 'em_preparo', 'pronto') then
      update public.dispatch_offers set responded_at = now(), response = 'cancelado' where id = d.id;
      continue;
    end if;
    update public.dispatch_offers set responded_at = now(), response = 'aceitou' where id = d.id;
    update public.orders set partner_id = p.id, partner_accepted_at = now(), dispatch_alert = false,
      partner_amount_cents = d.amount_cents, partner_bonus_cents = o.dispatch_bonus_cents + app.rain_bonus(o.city_id) + app.peak_bonus(o.city_id),
      partner_km = coalesce((d.details->>'total_km')::numeric, 0), updated_at = now()
    where id = o.id;
    insert into public.order_events (order_id, status, by_profile, note) values (o.id, o.status, p.id, 'Entregador a caminho da loja');
    first_order := coalesce(first_order, o.id);
  end loop;
  perform app.refresh_accept_rate(p.id);
  if first_order is null then raise exception 'Este pedido já foi pego por outro entregador'; end if;
  return first_order;
end $function$;

CREATE OR REPLACE FUNCTION public.city_assign_partner(order_id uuid, partner_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o public.orders;
  p public.partners;
  st public.stores;
  km numeric;
begin
  select * into o from public.orders where id = order_id for update;
  perform app.require_city_staff(o.city_id);
  if o.partner_id is not null or o.type <> 'entrega' or o.status not in ('aceito', 'em_preparo', 'pronto') then
    raise exception 'Este pedido não está esperando entregador';
  end if;
  select * into p from public.partners where id = partner_id;
  if p.id is null or p.city_id <> o.city_id or p.status <> 'aprovado' then raise exception 'Entregador não encontrado nesta cidade'; end if;
  if not app.partner_allowed(p.id, o) then
    raise exception 'Este entregador tem uma restrição que não deixa pegar este pedido (%). Mude a restrição ou escolha outro.', app.partner_block_reason(p.id, o);
  end if;
  select * into st from public.stores where id = o.store_id;
  km := app.km(st.location, app.order_destination(o));
  perform app.as_server();
  update public.dispatch_offers set responded_at = now(), response = 'cancelado' where dispatch_offers.order_id = o.id and responded_at is null;
  update public.orders set partner_id = p.id, partner_accepted_at = now(), dispatch_alert = false,
    partner_amount_cents = app.partner_pay(o.city_id, km) + o.dispatch_bonus_cents,
    partner_bonus_cents = o.dispatch_bonus_cents + app.rain_bonus(o.city_id) + app.peak_bonus(o.city_id),
    partner_km = coalesce(app.km(p.position, st.location), 0) + coalesce(km, 0), updated_at = now()
  where id = o.id;
  insert into public.order_events (order_id, status, by_profile, note)
  values (o.id, o.status, (select auth.uid()), 'Central passou o pedido para o entregador');
end $function$;

-- Ficha do entregador para a cidade: dados e restrições
create function public.city_partner_details(partner_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.partners;
begin
  select * into p from public.partners x where x.id = city_partner_details.partner_id;
  if p.id is null then raise exception 'Entregador não encontrado'; end if;
  perform app.require_city_staff(p.city_id);
  return jsonb_build_object(
    'id', p.id, 'name', (select pf.full_name from public.profiles pf where pf.id = p.id),
    'vehicle', p.vehicle, 'vehicle_model', p.vehicle_model, 'plate', p.plate, 'vehicle_color', p.vehicle_color, 'vehicle_year', p.vehicle_year,
    'address', p.address,
    'city_max_orders', app.city_rule(p.city_id, 'partner_max_orders', 2)::int,
    'restrictions', coalesce((select jsonb_build_object('only_store_ids', r.only_store_ids, 'blocked_store_ids', r.blocked_store_ids,
        'blocked_payment_methods', r.blocked_payment_methods, 'only_neighborhood_ids', r.only_neighborhood_ids, 'max_orders', r.max_orders,
        'updated_at', r.updated_at, 'updated_by', (select pf.full_name from public.profiles pf where pf.id = r.updated_by))
      from public.partner_restrictions r where r.partner_id = p.id),
      jsonb_build_object('only_store_ids', '[]'::jsonb, 'blocked_store_ids', '[]'::jsonb, 'blocked_payment_methods', '[]'::jsonb,
        'only_neighborhood_ids', '[]'::jsonb, 'max_orders', null)),
    'stores', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.name), '[]')
               from public.stores s where s.city_id = p.city_id and s.status <> 'em_analise'),
    'neighborhoods', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'name', n.name) order by n.name), '[]')
                      from public.neighborhoods n where n.city_id = p.city_id));
end $$;
revoke all on function public.city_partner_details(uuid) from public, anon;
grant execute on function public.city_partner_details(uuid) to authenticated;

create function public.city_save_partner(partner_id uuid, data jsonb)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  p public.partners;
  only_stores uuid[] := coalesce((select array_agg(distinct x::uuid) from jsonb_array_elements_text(coalesce(data->'only_store_ids', '[]')) x), '{}');
  no_stores uuid[] := coalesce((select array_agg(distinct x::uuid) from jsonb_array_elements_text(coalesce(data->'blocked_store_ids', '[]')) x), '{}');
  no_pay public.payment_method[] := coalesce((select array_agg(distinct x::public.payment_method) from jsonb_array_elements_text(coalesce(data->'blocked_payment_methods', '[]')) x), '{}');
  hoods uuid[] := coalesce((select array_agg(distinct x::uuid) from jsonb_array_elements_text(coalesce(data->'only_neighborhood_ids', '[]')) x), '{}');
  mx int := nullif(data->>'max_orders', '')::int;
  yr int := nullif(data->>'vehicle_year', '')::int;
begin
  select * into p from public.partners x where x.id = city_save_partner.partner_id for update;
  if p.id is null then raise exception 'Entregador não encontrado'; end if;
  perform app.require_city_admin(p.city_id);
  if mx is not null and (mx < 1 or mx > 5) then raise exception 'O máximo de entregas ao mesmo tempo vai de 1 a 5'; end if;
  if yr is not null and (yr < 1970 or yr > 2100) then raise exception 'Ano da moto inválido'; end if;
  if only_stores && no_stores then raise exception 'A mesma loja não pode estar nas duas listas'; end if;
  if exists (select 1 from unnest(only_stores || no_stores) s(id)
             where not exists (select 1 from public.stores st where st.id = s.id and st.city_id = p.city_id)) then
    raise exception 'Loja não encontrada nesta cidade';
  end if;
  if exists (select 1 from unnest(hoods) h(id)
             where not exists (select 1 from public.neighborhoods n where n.id = h.id and n.city_id = p.city_id)) then
    raise exception 'Bairro não encontrado nesta cidade';
  end if;
  if cardinality(no_pay) >= 5 then raise exception 'O entregador precisa aceitar pelo menos uma forma de pagamento'; end if;

  update public.partners x set
    address = nullif(left(trim(coalesce(data->>'address', '')), 200), ''),
    vehicle_model = nullif(left(trim(coalesce(data->>'vehicle_model', '')), 60), ''),
    plate = nullif(upper(regexp_replace(coalesce(data->>'plate', ''), '[^A-Za-z0-9]', '', 'g')), ''),
    vehicle_color = nullif(left(trim(coalesce(data->>'vehicle_color', '')), 30), ''),
    vehicle_year = yr
  where x.id = p.id;

  if cardinality(only_stores) = 0 and cardinality(no_stores) = 0 and cardinality(no_pay) = 0 and cardinality(hoods) = 0 and mx is null then
    delete from public.partner_restrictions r where r.partner_id = p.id;
  else
    insert into public.partner_restrictions as r (partner_id, city_id, only_store_ids, blocked_store_ids, blocked_payment_methods,
      only_neighborhood_ids, max_orders, updated_by, updated_at)
    values (p.id, p.city_id, only_stores, no_stores, no_pay, hoods, mx, (select auth.uid()), now())
    on conflict on constraint partner_restrictions_pkey do update set only_store_ids = excluded.only_store_ids, blocked_store_ids = excluded.blocked_store_ids,
      blocked_payment_methods = excluded.blocked_payment_methods, only_neighborhood_ids = excluded.only_neighborhood_ids,
      max_orders = excluded.max_orders, updated_by = excluded.updated_by, updated_at = now();
  end if;
end $$;
revoke all on function public.city_save_partner(uuid, jsonb) from public, anon;
grant execute on function public.city_save_partner(uuid, jsonb) to authenticated;
