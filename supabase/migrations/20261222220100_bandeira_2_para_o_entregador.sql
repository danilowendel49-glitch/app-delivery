-- Bandeira 2 inteira para o entregador (regra do Danilo, 22/12: "Vai o valor total para o entregador").
-- O acréscimo por horário que o cliente paga na taxa de entrega fica guardado no pedido
-- (orders.delivery_surcharge_cents) e é somado ao ganho do entregador, na oferta do despacho
-- e quando a central passa o pedido na mão. Vale para pedidos feitos a partir de agora.
-- Com frete grátis o cliente não paga o acréscimo, mas o entregador recebe do mesmo jeito
-- (quem banca o frete grátis já bancava o acréscimo, veja waived_cents em app.delivery_fee).

alter table public.orders
  add column delivery_surcharge_cents integer not null default 0 check (delivery_surcharge_cents >= 0);
comment on column public.orders.delivery_surcharge_cents is
  'Bandeira 2 cobrada na hora da compra, em centavos. Vai inteira para o entregador.';

-- coluna nova em orders: refaz a lista de colunas reservadas (regra do projeto)
select app.hide_columns('public.orders', array['delivery_code']);

CREATE OR REPLACE FUNCTION public.place_order(store uuid, type order_type, address uuid, items jsonb, payment_method payment_method, coupon text DEFAULT NULL::text, change_for_cents integer DEFAULT NULL::integer, notes text DEFAULT NULL::text, client_key uuid DEFAULT NULL::uuid, full_name text DEFAULT NULL::text, cpf text DEFAULT NULL::text, use_cashback boolean DEFAULT false, scheduled_for timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := (select auth.uid());
  q jsonb;
  st public.stores;
  ad public.addresses;
  prof public.profiles;
  o public.orders;
  online boolean := payment_method in ('pix_online', 'cartao_online');
  existing uuid;
  digits text := regexp_replace(coalesce(cpf, ''), '\D', '', 'g');
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;

  -- Toque duplo no botão: devolve o mesmo pedido
  if client_key is not null then
    select id into existing from public.orders where customer_id = uid and orders.client_key = place_order.client_key;
    if existing is not null then
      select * into o from public.orders where id = existing;
      return jsonb_build_object('order_id', o.id, 'number', o.number, 'status', o.status, 'needs_payment', o.status = 'aguardando_pagamento');
    end if;
  end if;

  -- Uma pessoa por vez gasta o próprio saldo (dois pedidos ao mesmo tempo não usam o mesmo cashback)
  perform pg_advisory_xact_lock(hashtext('carteira:' || uid::text));

  q := app.build_quote(store, type, address, items, coupon, coalesce(use_cashback, false), scheduled_for);
  if jsonb_array_length(q->'errors') > 0 then
    raise exception '%', q->'errors'->>0;
  end if;
  if q->>'coupon_error' is not null then
    raise exception '%', q->>'coupon_error';
  end if;

  select * into st from public.stores s where s.id = store;
  select * into prof from public.profiles p where p.id = uid;

  if payment_method = 'dinheiro_entrega' and change_for_cents is not null and change_for_cents < (q->>'total_cents')::int then
    raise exception 'O troco precisa ser para um valor maior que o total';
  end if;
  if online then
    if length(digits) > 0 and length(digits) <> 11 then raise exception 'CPF inválido'; end if;
    if coalesce(nullif(digits, ''), prof.cpf) is null then raise exception 'Informe o CPF para pagar online'; end if;
    if coalesce(nullif(trim(full_name), ''), prof.full_name) is null then raise exception 'Informe seu nome para pagar online'; end if;
  end if;

  perform app.as_server();

  if nullif(digits, '') is not null or nullif(trim(full_name), '') is not null then
    update public.profiles p set cpf = coalesce(nullif(digits, ''), p.cpf),
      full_name = coalesce(nullif(trim(place_order.full_name), ''), p.full_name), updated_at = now()
    where p.id = uid;
  end if;

  if type = 'entrega' then
    select * into ad from public.addresses a where a.id = address and a.profile_id = uid;
    if ad.id is null then raise exception 'Escolha o endereço de entrega'; end if;
  end if;

  insert into public.orders (city_id, store_id, customer_id, address_snapshot, type, status,
    subtotal_cents, delivery_fee_cents, discount_cents, service_fee_cents, cashback_used_cents, cashback_earn_cents, total_cents,
    payment_method, change_for_cents, notes, coupon_id, client_key, scheduled_for, free_delivery_store_cents, delivery_surcharge_cents)
  values (st.city_id, st.id, uid,
    case when type = 'entrega' then jsonb_build_object(
      'street', ad.street, 'number', ad.number, 'complement', ad.complement, 'reference', ad.reference,
      'neighborhood', q->>'neighborhood', 'label', ad.label,
      'lat', extensions.st_y(ad.location::extensions.geometry), 'lng', extensions.st_x(ad.location::extensions.geometry)) end,
    type, 'criado',
    (q->>'subtotal_cents')::int, (q->>'delivery_fee_cents')::int, (q->>'discount_cents')::int,
    (q->>'service_fee_cents')::int, (q->>'cashback_used_cents')::int, (q->>'cashback_earn_cents')::int, (q->>'total_cents')::int,
    payment_method, case when payment_method = 'dinheiro_entrega' then change_for_cents end,
    nullif(left(trim(coalesce(notes, '')), 280), ''),
    (q->'coupon'->>'coupon_id')::uuid, client_key, place_order.scheduled_for,
    coalesce((q->>'free_delivery_store_cents')::int, 0),
    -- Bandeira 2 do momento da compra (mesmo valor que entrou na taxa de entrega)
    case when type = 'entrega' then app.delivery_surcharge(st.city_id, now()) else 0 end)
  returning * into o;

  if o.cashback_used_cents > 0 then
    perform app.customer_credit(uid, st.city_id, 'cashback_usado', -o.cashback_used_cents, o.id, 'cashback_usado:' || o.id);
  end if;

  insert into public.order_items (order_id, product_id, product_snapshot, quantity, options_snapshot, unit_price_cents, total_cents)
  select o.id, (i->>'product_id')::uuid,
         jsonb_build_object('name', i->>'name', 'photo_url', i->>'photo_url', 'notes', i->>'notes')
           || case when (i->>'adults_only')::boolean then jsonb_build_object('adults_only', true) else '{}'::jsonb end
           || case when jsonb_typeof(i->'components') = 'array' then jsonb_build_object('components', i->'components') else '{}'::jsonb end
           || case when jsonb_typeof(i->'extra') = 'object' then i->'extra' else '{}'::jsonb end,
         (i->>'quantity')::int, i->'options', (i->>'unit_price_cents')::int, (i->>'total_cents')::int
  from jsonb_array_elements(q->'items') i;

  insert into public.payments (order_id, method, amount_cents, split, expires_at)
  values (o.id, payment_method, o.total_cents, app.order_split(o),
          case when online then now() + interval '10 minutes' end);

  update public.orders set status = (case when online then 'aguardando_pagamento' when o.scheduled_for is not null then 'agendado' else 'enviado_loja' end)::public.order_status
  where id = o.id returning * into o;

  delete from public.carts c where c.profile_id = uid and c.store_id = st.id;

  return jsonb_build_object('order_id', o.id, 'number', o.number, 'status', o.status, 'needs_payment', online, 'scheduled_for', o.scheduled_for);
end $function$;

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
          app.partner_pay(o.city_id, app.km(st.location, app.order_destination(o))) + o.dispatch_bonus_cents + o.delivery_surcharge_cents,
          r, gid, now() + make_interval(secs => secs), app.offer_details(o, cand.position));

  if other.id is not null then
    if other.dispatch_round = 0 then
      update public.orders set dispatch_round = 1, dispatch_started_at = now() where id = other.id;
    end if;
    insert into public.dispatch_offers (city_id, order_id, partner_id, amount_cents, round, group_id, expires_at, details)
    values (other.city_id, other.id, cand.id,
            app.partner_pay(other.city_id, app.km((select s.location from public.stores s where s.id = other.store_id), app.order_destination(other)))
              + other.dispatch_bonus_cents + other.delivery_surcharge_cents,
            greatest(other.dispatch_round, 1), gid, now() + make_interval(secs => secs),
            app.offer_details(other, cand.position));
  end if;
  return gid;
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
    partner_amount_cents = app.partner_pay(o.city_id, km) + o.dispatch_bonus_cents + o.delivery_surcharge_cents,
    partner_bonus_cents = o.dispatch_bonus_cents + app.rain_bonus(o.city_id) + app.peak_bonus(o.city_id),
    partner_km = coalesce(app.km(p.position, st.location), 0) + coalesce(km, 0), updated_at = now()
  where id = o.id;
  insert into public.order_events (order_id, status, by_profile, note)
  values (o.id, o.status, (select auth.uid()), 'Central passou o pedido para o entregador');
end $function$;

-- o app não muda esse valor direto (só as funções do banco)
CREATE OR REPLACE FUNCTION app.orders_direct_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if current_user in ('authenticated', 'anon') and (
       new.partner_amount_cents is distinct from old.partner_amount_cents
       or new.partner_bonus_cents is distinct from old.partner_bonus_cents
       or new.partner_km is distinct from old.partner_km
       or new.dispatch_bonus_cents is distinct from old.dispatch_bonus_cents
       or new.cashback_used_cents is distinct from old.cashback_used_cents
       or new.cashback_earn_cents is distinct from old.cashback_earn_cents
       or new.discount_store_cents is distinct from old.discount_store_cents
       or new.free_delivery_store_cents is distinct from old.free_delivery_store_cents
       or new.delivery_surcharge_cents is distinct from old.delivery_surcharge_cents
       or new.commission_cents is distinct from old.commission_cents
       or new.unattended_fee_cents is distinct from old.unattended_fee_cents
       or new.source is distinct from old.source
       or new.launched_by is distinct from old.launched_by
       or new.type is distinct from old.type
       or new.change_for_cents is distinct from old.change_for_cents
       or new.scheduled_for is distinct from old.scheduled_for
       or new.code_attempts is distinct from old.code_attempts
       or new.created_at is distinct from old.created_at) then
    raise exception 'Valores do pedido só podem ser alterados pelo servidor';
  end if;
  return new;
end $function$;
