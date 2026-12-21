-- Regras de dinheiro fechadas pelo Danilo em 21/12:
-- 1. Frete grátis acima de um valor: a cidade escolhe, por loja, quem paga (a loja ou a operação).
--    Configurado na loja, o padrão é a loja pagar: o valor da entrega sai do repasse dela.
-- 2. Pedido lançado pela loja: a cidade define limite por dia e valor máximo por pedido.
-- 3. Bônus de indicação: quem indica e quem foi indicado só recebem depois do primeiro pedido entregue.

alter table public.stores add column free_delivery_paid_by text not null default 'loja'
  check (free_delivery_paid_by in ('loja', 'operacao'));
alter table public.orders add column free_delivery_store_cents integer not null default 0
  check (free_delivery_store_cents >= 0);
-- Coluna nova em orders e stores: refaz a lista de colunas reservadas (regra do projeto)
select app.hide_columns('public.orders', array['delivery_code']);
select app.hide_columns('public.stores', array['commission_bp', 'launched_commission_bp', 'unattended_fee_cents',
  'pix_key', 'document', 'gateway_account_id', 'review_note', 'billing_block_prev']);

CREATE OR REPLACE FUNCTION app.delivery_fee(p_store uuid, p_address uuid, p_subtotal integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  st public.stores;
  ad public.addresses;
  rule public.delivery_fee_rules;
  nb public.neighborhoods;
  km numeric;
  fee int;
  rng jsonb;
begin
  select * into st from public.stores where id = p_store;
  select * into ad from public.addresses where id = p_address;
  if ad.id is null or ad.city_id <> st.city_id then
    return jsonb_build_object('error', 'Escolha um endereço desta cidade');
  end if;
  if st.delivery_area is not null and ad.location is not null
     and not extensions.st_covers(st.delivery_area, ad.location) then
    return jsonb_build_object('error', 'Este endereço fica fora da área de entrega da loja');
  end if;

  select * into rule from public.delivery_fee_rules where city_id = st.city_id order by updated_at desc limit 1;

  if coalesce(rule.type, 'bairro') = 'km' then
    if st.location is null or ad.location is null then
      return jsonb_build_object('error', 'Marque o endereço no mapa para calcular a entrega');
    end if;
    km := extensions.st_distance(st.location, ad.location) / 1000.0;
    select r into rng from jsonb_array_elements(rule.ranges) r
    where (r->>'up_to_km')::numeric >= km order by (r->>'up_to_km')::numeric limit 1;
    if rng is null then
      return jsonb_build_object('error', 'Este endereço fica longe demais da loja');
    end if;
    fee := (rng->>'fee_cents')::int;
  else
    select n.* into nb from public.neighborhoods n where n.id = ad.neighborhood_id and n.city_id = st.city_id;
    if nb.id is null and ad.location is not null then
      select n.* into nb from public.neighborhoods n
      where n.city_id = st.city_id and n.area is not null and extensions.st_covers(n.area, ad.location) limit 1;
    end if;
    if nb.id is null then
      return jsonb_build_object('error', 'Escolha o bairro do endereço');
    end if;
    fee := nb.delivery_fee_cents;
    if st.free_delivery_above_cents is not null and p_subtotal >= st.free_delivery_above_cents and nb.free_delivery_eligible then
      -- waived_cents: o que o cliente pagaria de entrega; paid_by: quem banca esse valor (loja ou operação)
      return jsonb_build_object('fee_cents', 0, 'free_by_store', true, 'neighborhood', nb.name,
        'waived_cents', fee + case when rule.rain_extra_on then rule.rain_extra_cents else 0 end,
        'paid_by', st.free_delivery_paid_by);
    end if;
  end if;

  if st.free_delivery_above_cents is not null and p_subtotal >= st.free_delivery_above_cents and coalesce(rule.type, 'bairro') = 'km' then
    return jsonb_build_object('fee_cents', 0, 'free_by_store', true,
      'waived_cents', fee + case when rule.rain_extra_on then rule.rain_extra_cents else 0 end,
      'paid_by', st.free_delivery_paid_by);
  end if;
  if rule.rain_extra_on then
    fee := fee + rule.rain_extra_cents;
  end if;
  return jsonb_build_object('fee_cents', fee, 'rain', coalesce(rule.rain_extra_on, false), 'neighborhood', nb.name);
end $function$;

CREATE OR REPLACE FUNCTION app.build_quote(p_store uuid, p_type order_type, p_address uuid, p_items jsonb, p_coupon text, p_use_cashback boolean DEFAULT false, p_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := (select auth.uid());
  st public.stores;
  priced jsonb;
  fee jsonb := '{"fee_cents": 0}';
  cpn jsonb;
  errors jsonb;
  subtotal int;
  fee_cents int;
  discount int;
  service int := 0;
  store_share int;
  balance int := 0;
  usable int := 0;
  used int := 0;
  earn int;
  sched text;
  free_store int := 0;
begin
  select * into st from public.stores where id = p_store;
  if uid is null then raise exception 'Faça login primeiro'; end if;
  if st.id is null or st.status <> 'ativa' or st.city_id is distinct from app.current_city() then
    raise exception 'Loja não encontrada na sua cidade';
  end if;

  priced := app.price_items(p_store, p_items);
  errors := priced->'errors';
  subtotal := (priced->>'subtotal_cents')::int;

  if p_at is not null then
    -- Pedido agendado: vale o horário de funcionamento do dia marcado, não o de agora
    sched := app.schedule_error(p_store, p_type, p_at);
    if sched is not null then errors := errors || to_jsonb(sched); end if;
  elsif not app.store_open_now(p_store) then
    errors := errors || to_jsonb('A loja está fechada agora'::text);
  end if;
  if subtotal < st.min_order_cents then
    errors := errors || to_jsonb(format('O pedido mínimo da loja é %s', app.brl(st.min_order_cents)));
  end if;
  if p_type = 'entrega' then
    if p_address is null then
      errors := errors || to_jsonb('Escolha o endereço de entrega'::text);
    else
      fee := app.delivery_fee(p_store, p_address, subtotal);
      if fee ? 'error' then errors := errors || to_jsonb(fee->>'error'); end if;
    end if;
  end if;
  fee_cents := coalesce((fee->>'fee_cents')::int, 0);
  -- Frete grátis da loja: quando é ela quem paga, o valor da entrega sai do repasse dela
  if coalesce((fee->>'free_by_store')::boolean, false) and fee->>'paid_by' = 'loja' then
    free_store := coalesce((fee->>'waived_cents')::int, 0);
  end if;

  cpn := app.apply_coupon(p_coupon, p_store, uid, subtotal, fee_cents);
  discount := least((cpn->>'discount_cents')::int, subtotal + fee_cents + service);

  -- Parte da loja (não pode diminuir com o saldo de cashback)
  store_share := subtotal - round(subtotal * st.commission_bp / 10000.0)::int
                 - app.coupon_store_part(discount, coalesce((cpn->>'store_share_bp')::int, 0)) - free_store;
  balance := greatest(0, app.customer_balance(uid, st.city_id));
  usable := greatest(0, least(balance, subtotal + fee_cents + service - discount - greatest(store_share, 0)));
  if p_use_cashback then used := usable; end if;
  earn := round(greatest(0, subtotal - discount) * st.cashback_bp / 10000.0)::int;

  return jsonb_build_object(
    'store_id', p_store, 'type', p_type, 'scheduled_for', p_at,
    'items', priced->'items',
    'subtotal_cents', subtotal,
    'delivery_fee_cents', fee_cents,
    'free_delivery_store_cents', free_store,
    'free_by_store', coalesce((fee->>'free_by_store')::boolean, false),
    'neighborhood', fee->>'neighborhood',
    'discount_cents', discount,
    'service_fee_cents', service,
    'cashback_balance_cents', balance,
    'cashback_usable_cents', usable,
    'cashback_used_cents', used,
    'cashback_earn_cents', earn,
    'total_cents', subtotal + fee_cents + service - discount - used,
    'coupon', cpn - 'error',
    'coupon_error', cpn->>'error',
    'errors', errors);
end $function$;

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
    payment_method, change_for_cents, notes, coupon_id, client_key, scheduled_for, free_delivery_store_cents)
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
    coalesce((q->>'free_delivery_store_cents')::int, 0))
  returning * into o;

  if o.cashback_used_cents > 0 then
    perform app.customer_credit(uid, st.city_id, 'cashback_usado', -o.cashback_used_cents, o.id, 'cashback_usado:' || o.id);
  end if;

  insert into public.order_items (order_id, product_id, product_snapshot, quantity, options_snapshot, unit_price_cents, total_cents)
  select o.id, (i->>'product_id')::uuid,
         jsonb_build_object('name', i->>'name', 'photo_url', i->>'photo_url', 'notes', i->>'notes'),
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

CREATE OR REPLACE FUNCTION app.order_split(o orders)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  st public.stores;
  commission int;
  store_share int;
begin
  select * into st from public.stores where id = o.store_id;
  commission := o.commission_cents;
  store_share := greatest(0, o.subtotal_cents - commission - o.discount_store_cents - o.free_delivery_store_cents);
  return jsonb_build_object('commission_cents', commission, 'store_cents', store_share,
                            'city_cents', o.total_cents - store_share, 'store_wallet', st.gateway_account_id);
end $function$;

CREATE OR REPLACE FUNCTION app.close_week_base(city uuid, wk date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  n int := 0;
  rec record;
  st record;
  per record;
begin
  -- Lojas: cada uma no seu prazo. O período entra na semana em que fecha.
  for st in select s.id, s.payout_frequency from public.stores s where s.city_id = city loop
    select * into per from app.payout_period_closing(st.payout_frequency, wk);
    continue when per.p_start is null;

    -- A loja trocou de prazo: fechamentos ainda não conferidos que cabem inteiros no período novo entram nele
    delete from public.payouts p
    where p.owner_type = 'loja' and p.owner_id = st.id and p.status = 'aguardando_conferencia'
      and p.week <> per.p_start and p.week >= per.p_start and p.period_end <= per.p_end;

    with done as (
      select o.*, app.order_split(o) as split, app.sp_day(app.status_at(o.id, 'entregue')) as day
      from public.orders o where o.store_id = st.id and o.status = 'entregue'
    ), in_period as (
      select d.*, (d.split->>'store_cents')::int as share,
             case when d.payment_method in ('pix_online', 'cartao_online') then
                    case when (select nullif(p.split->>'store_wallet', '') from public.payments p where p.order_id = d.id) is not null
                         then (d.split->>'store_cents')::int else 0 end
                  when d.payment_method in ('cartao_entrega', 'pix_loja') or d.type = 'retirada' then d.total_cents
                  else 0 end as already
      from done d
      where d.day between per.p_start and per.p_end
        -- dia que já está em outro fechamento da loja (prazo antigo) não conta duas vezes
        and not exists (select 1 from public.payouts p where p.owner_type = 'loja' and p.owner_id = st.id
                          and p.week <> per.p_start and d.day between p.week and p.period_end)
    ), fees as (
      select count(*) as unattended_orders, coalesce(sum(o.unattended_fee_cents), 0) as unattended_fee_cents
      from public.orders o
      where o.store_id = st.id and o.status = 'cancelado_loja' and o.unattended_fee_cents > 0
        and app.sp_day(app.status_at(o.id, 'cancelado_loja')) between per.p_start and per.p_end
        and not exists (select 1 from public.payouts p where p.owner_type = 'loja' and p.owner_id = st.id
                          and p.week <> per.p_start
                          and app.sp_day(app.status_at(o.id, 'cancelado_loja')) between p.week and p.period_end)
    )
    select count(w.id) as orders,
           coalesce(sum(case when w.payment_method in ('pix_online', 'cartao_online') then w.total_cents else 0 end), 0) as online_cents,
           coalesce(sum(case when w.payment_method not in ('pix_online', 'cartao_online') and (w.payment_method in ('cartao_entrega', 'pix_loja') or w.type = 'retirada')
                    then w.total_cents else 0 end), 0) as store_collected_cents,
           coalesce(sum(case when w.payment_method = 'dinheiro_entrega' and w.type = 'entrega' then w.total_cents else 0 end), 0) as partner_collected_cents,
           coalesce(sum(w.commission_cents), 0) as commission_cents,
           coalesce(sum(w.free_delivery_store_cents), 0) as free_delivery_cents,
           (select f.unattended_orders from fees f) as unattended_orders,
           (select f.unattended_fee_cents from fees f) as unattended_fee_cents,
           coalesce(sum(w.share - w.already), 0) - (select f.unattended_fee_cents from fees f) as balance
    into rec
    from in_period w;

    if rec.orders = 0 and rec.unattended_orders = 0 then
      delete from public.payouts p where p.owner_type = 'loja' and p.owner_id = st.id and p.week = per.p_start
        and p.status = 'aguardando_conferencia';
      continue;
    end if;

    insert into public.payouts (city_id, owner_type, owner_id, week, period_end, amount_cents, details)
    values (city, 'loja', st.id, per.p_start, per.p_end, rec.balance, jsonb_build_object(
      'orders', rec.orders, 'online_cents', rec.online_cents, 'store_collected_cents', rec.store_collected_cents,
      'partner_collected_cents', rec.partner_collected_cents, 'commission_cents', rec.commission_cents, 'free_delivery_cents', rec.free_delivery_cents,
      'unattended_orders', rec.unattended_orders, 'unattended_fee_cents', rec.unattended_fee_cents))
    on conflict (owner_type, owner_id, week) do update
      set amount_cents = excluded.amount_cents, details = excluded.details, period_end = excluded.period_end, updated_at = now()
      where public.payouts.status = 'aguardando_conferencia';
    n := n + 1;
  end loop;

  -- Entregadores: sempre por semana
  for rec in
    select w.owner_id, sum(w.amount_cents) as balance,
           sum(w.amount_cents) filter (where w.kind = 'entrega') as fees,
           sum(w.amount_cents) filter (where w.kind in ('bonus', 'meta')) as bonus,
           -sum(w.amount_cents) filter (where w.kind = 'dinheiro_recebido') as cash,
           count(*) filter (where w.kind = 'entrega') as deliveries
    from public.wallet_entries w
    where w.city_id = city and w.owner_type = 'parceiro' and w.week = wk
    group by w.owner_id
  loop
    insert into public.payouts (city_id, owner_type, owner_id, week, period_end, amount_cents, details)
    values (city, 'parceiro', rec.owner_id, wk, wk + 6, rec.balance, jsonb_build_object(
      'deliveries', rec.deliveries, 'fees_cents', coalesce(rec.fees, 0), 'bonus_cents', coalesce(rec.bonus, 0), 'cash_cents', coalesce(rec.cash, 0)))
    on conflict (owner_type, owner_id, week) do update
      set amount_cents = excluded.amount_cents, details = excluded.details, updated_at = now()
      where public.payouts.status = 'aguardando_conferencia';
    n := n + 1;
  end loop;
  return n;
end $function$;

CREATE OR REPLACE FUNCTION app.stores_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.city_id <> old.city_id and not app.is_network_admin() and not app.is_server() then
    raise exception 'Só a rede pode mudar a loja de cidade';
  end if;
  if not app.is_server() and not app.is_city_staff(old.city_id) and (
       new.commission_bp <> old.commission_bp or new.status <> old.status
       or new.launched_commission_bp is distinct from old.launched_commission_bp
       or new.unattended_fee_cents <> old.unattended_fee_cents
       or new.free_delivery_paid_by <> old.free_delivery_paid_by
       or new.gateway_account_id is distinct from old.gateway_account_id or new.rating is distinct from old.rating) then
    raise exception 'Comissão, situação e conta de pagamento da loja só a cidade altera';
  end if;
  if not app.is_server() and not app.is_city_staff(old.city_id) and new.cashback_bp is distinct from old.cashback_bp then
    raise exception 'O cashback da loja só a cidade altera';
  end if;
  if not app.is_server() and new.pix_key is distinct from old.pix_key
     and not (app.is_store_owner(old.id) or app.is_city_staff(old.city_id)) then
    raise exception 'A chave Pix da loja só o dono ou a cidade altera';
  end if;
  return new;
end $function$;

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

CREATE OR REPLACE FUNCTION public.city_store_fees(city uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform app.require_city_staff(city);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'commission_bp', s.commission_bp,
      'launched_commission_bp', s.launched_commission_bp, 'unattended_fee_cents', s.unattended_fee_cents,
      'payout_frequency', s.payout_frequency, 'free_delivery_paid_by', s.free_delivery_paid_by,
      'free_delivery_above_cents', s.free_delivery_above_cents, 'status', s.status) order by s.name), '[]'::jsonb)
    from public.stores s where s.city_id = city);
end $function$;

CREATE OR REPLACE FUNCTION public.launch_order(store uuid, phone text, full_name text, type order_type, neighborhood uuid DEFAULT NULL::uuid, street text DEFAULT NULL::text, number text DEFAULT NULL::text, complement text DEFAULT NULL::text, reference text DEFAULT NULL::text, subtotal_cents integer DEFAULT 0, delivery_fee_cents integer DEFAULT NULL::integer, payment_method payment_method DEFAULT 'dinheiro_entrega'::payment_method, change_for_cents integer DEFAULT NULL::integer, has_drink boolean DEFAULT false, notes text DEFAULT NULL::text, confirmed boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := (select auth.uid());
  st public.stores;
  nb public.neighborhoods;
  by_city boolean;
  cust uuid;
  fee int;
  o public.orders;
  day_limit int;
  max_cents int;
  launched_today int;
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;
  select * into st from public.stores s where s.id = store;
  if st.id is null then raise exception 'Loja não encontrada'; end if;
  by_city := app.is_city_staff(st.city_id);
  if not (by_city or app.is_store_staff(st.id)) then raise exception 'Loja não encontrada'; end if;
  if st.status <> 'ativa' then raise exception 'Esta loja não está ativa'; end if;

  if coalesce(subtotal_cents, 0) <= 0 then raise exception 'Informe o valor do pedido'; end if;
  if subtotal_cents > 500000 then raise exception 'Valor do pedido muito alto. Confira.'; end if;
  -- Limites que a cidade define para o pedido lançado pela loja (a central lança sem esses limites)
  if not by_city then
    max_cents := app.city_rule(st.city_id, 'launch_max_cents', 0);
    if max_cents > 0 and subtotal_cents > max_cents then
      raise exception 'A cidade aceita pedido lançado pela loja de até %. Para um valor maior, fale com a central.', app.brl(max_cents);
    end if;
    day_limit := app.city_rule(st.city_id, 'launch_daily_limit', 0);
    if day_limit > 0 then
      perform pg_advisory_xact_lock(hashtext('lancado:' || st.id::text));
      select count(*) into launched_today from public.orders x
      where x.store_id = st.id and x.source = 'lancado_loja'
        and x.created_at >= ((now() at time zone 'America/Sao_Paulo')::date::timestamp at time zone 'America/Sao_Paulo');
      if launched_today >= day_limit then
        raise exception 'A loja já lançou % pedidos hoje, que é o limite da cidade. Para lançar mais, fale com a central.', launched_today;
      end if;
    end if;
  end if;
  if payment_method in ('pix_online', 'cartao_online') then
    raise exception 'Pedido lançado não cobra pelo app. Use dinheiro, maquininha ou Pix já pago à loja.';
  end if;

  if type = 'entrega' then
    select * into nb from public.neighborhoods n where n.id = neighborhood and n.city_id = st.city_id;
    if nb.id is null then raise exception 'Escolha o bairro da entrega'; end if;
    if nullif(trim(coalesce(street, '')), '') is null then raise exception 'Informe a rua da entrega'; end if;
    fee := coalesce(delivery_fee_cents, nb.delivery_fee_cents);
  else
    fee := 0;
  end if;
  if fee < 0 or fee > 10000 then raise exception 'Taxa de entrega inválida'; end if;
  if payment_method = 'dinheiro_entrega' and change_for_cents is not null and change_for_cents < subtotal_cents + fee then
    raise exception 'O troco precisa ser para um valor maior que o total';
  end if;

  cust := app.customer_by_phone(phone, full_name, st.city_id);
  perform app.as_server();

  insert into public.orders (city_id, store_id, customer_id, address_snapshot, type, status,
    subtotal_cents, delivery_fee_cents, discount_cents, service_fee_cents, total_cents,
    payment_method, change_for_cents, notes, source, launched_by, has_drink)
  values (st.city_id, st.id, cust,
    case when type = 'entrega' then jsonb_build_object(
      'street', left(trim(street), 120), 'number', nullif(left(trim(coalesce(number, '')), 20), ''),
      'complement', nullif(left(trim(coalesce(complement, '')), 120), ''),
      'reference', nullif(left(trim(coalesce(reference, '')), 160), ''),
      'neighborhood', nb.name, 'lat', null, 'lng', null) end,
    type, 'criado', subtotal_cents, fee, 0, 0, subtotal_cents + fee,
    payment_method, case when payment_method = 'dinheiro_entrega' then change_for_cents end,
    nullif(left(trim(coalesce(notes, '')), 500), ''),
    case when by_city then 'lancado_cidade' else 'lancado_loja' end, uid, coalesce(has_drink, false))
  returning * into o;

  -- Sem itens do cardápio: uma linha com o valor; o que o cliente pediu fica na observação (vai na comanda)
  insert into public.order_items (order_id, product_id, product_snapshot, quantity, options_snapshot, unit_price_cents, total_cents)
  values (o.id, null, jsonb_build_object('name', 'Pedido por telefone/WhatsApp'), 1, '[]', subtotal_cents, subtotal_cents);

  insert into public.payments (order_id, method, amount_cents, split, status)
  values (o.id, payment_method, o.total_cents, app.order_split(o),
          (case when payment_method = 'pix_loja' then 'confirmado' else 'pendente' end)::public.payment_status);

  update public.orders set status = 'enviado_loja' where id = o.id;
  update public.order_events e set note = case when by_city then 'Pedido lançado pela central' else 'Pedido lançado pela loja' end
  where e.order_id = o.id and e.status = 'enviado_loja';

  -- Lançado pela loja (ou já combinado com ela): entra direto em preparo e imprime
  if not by_city or confirmed then
    update public.orders set status = 'aceito' where id = o.id;
    update public.orders set status = 'em_preparo' where id = o.id;
    insert into public.print_jobs (city_id, store_id, order_id) values (o.city_id, o.store_id, o.id);
  end if;

  select * into o from public.orders where id = o.id;
  return jsonb_build_object('order_id', o.id, 'number', o.number, 'status', o.status);
end $function$;

CREATE OR REPLACE FUNCTION public.apply_referral(code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := (select auth.uid());
  me public.profiles;
  friend public.profiles;
  city uuid := app.current_city();
  bonus int;
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;
  select * into me from public.profiles where id = uid;
  if city is null then raise exception 'Escolha sua cidade primeiro'; end if;
  if me.referred_by is not null then raise exception 'Você já usou um código de indicação'; end if;
  if exists (select 1 from public.orders o where o.customer_id = uid
             and (app.is_sale(o.status) or o.status = 'aguardando_pagamento')) then
    raise exception 'O código de indicação vale só antes do primeiro pedido';
  end if;
  select * into friend from public.profiles p where p.referral_code = upper(trim(coalesce(code, '')));
  if friend.id is null then raise exception 'Código não encontrado'; end if;
  if friend.id = uid then raise exception 'Este é o seu próprio código'; end if;

  bonus := app.city_rule(city, 'referral_friend_cents', 1000);
  perform app.as_server();
  update public.profiles set referred_by = friend.id where id = uid;
  -- O bônus de boas-vindas só entra depois do primeiro pedido entregue (app.orders_marketing)
  return jsonb_build_object('bonus_cents', bonus, 'after_first_order', true, 'friend', split_part(coalesce(friend.full_name, 'seu amigo'), ' ', 1));
end $function$;

CREATE OR REPLACE FUNCTION app.orders_marketing()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  prof public.profiles;
  reward int;
begin
  if new.status = old.status then return new; end if;

  if new.status = 'entregue' then
    perform app.customer_credit(new.customer_id, new.city_id, 'cashback', new.cashback_earn_cents, new.id, 'cashback:' || new.id);
    -- Primeiro pedido entregue de quem foi indicado: prêmio para quem indicou
    select * into prof from public.profiles where id = new.customer_id;
    if prof.referred_by is not null and not exists (
         select 1 from public.orders o where o.customer_id = new.customer_id and o.status = 'entregue' and o.id <> new.id) then
      reward := app.city_rule(new.city_id, 'referral_reward_cents', 1000);
      perform app.customer_credit(prof.referred_by, new.city_id, 'indicacao', reward, new.id, 'indicacao:' || new.customer_id);
      -- e o bônus de boas-vindas de quem foi indicado (quem já recebeu pela regra antiga não recebe de novo)
      perform app.customer_credit(new.customer_id, new.city_id, 'indicacao_boas_vindas',
        app.city_rule(new.city_id, 'referral_friend_cents', 1000)::int, new.id, 'boas_vindas:' || new.customer_id);
    end if;
  elsif new.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado') and new.cashback_used_cents > 0 then
    perform app.customer_credit(new.customer_id, new.city_id, 'cashback_devolvido', new.cashback_used_cents, new.id,
                                'cashback_devolvido:' || new.id);
  end if;
  return new;
end $function$;
