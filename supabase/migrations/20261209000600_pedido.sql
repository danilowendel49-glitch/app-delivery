-- Etapa 5: pedido e pagamento.
-- O cliente nunca grava pedido direto na tabela: tudo passa por place_order, que recalcula
-- preços, taxa e cupom no servidor. Pagamento online só libera o pedido quando o gateway avisa.

-- ---------------------------------------------------------------------------
-- "Modo servidor": funções do sistema marcam a transação para passar pelos guardas
-- ---------------------------------------------------------------------------
create or replace function app.is_server()
returns boolean language sql stable set search_path = '' as $$
  select (select auth.uid()) is null or coalesce(current_setting('app.server', true), '') = 'on';
$$;

create or replace function app.as_server()
returns void language sql volatile set search_path = '' as $$
  select set_config('app.server', 'on', true);
$$;
revoke execute on function app.as_server() from public, anon, authenticated;

-- Valor em reais para mensagens: 123456 -> "R$ 1.234,56"
create or replace function app.brl(cents integer)
returns text language sql immutable set search_path = '' as $$
  select 'R$ ' || translate(to_char(cents / 100.0, 'FM999,999,990.00'), ',.', '.,');
$$;

-- ---------------------------------------------------------------------------
-- Colunas novas
-- ---------------------------------------------------------------------------
alter table public.stores add column free_delivery_above_cents integer check (free_delivery_above_cents >= 0);
comment on column public.stores.free_delivery_above_cents is 'Frete grátis (pago pela loja) a partir deste subtotal. Nulo = não tem.';

alter table public.profiles add column gateway_customer_id text;

alter table public.orders add column coupon_id uuid references public.coupons (id);
alter table public.orders add column cancel_reason text;
alter table public.orders add column client_key uuid;
alter table public.orders add constraint orders_client_key unique (customer_id, client_key);
create index on public.orders (customer_id, created_at desc);
create index on public.orders (coupon_id) where coupon_id is not null;

alter table public.payments add column pix_payload text;
alter table public.payments add column pix_image text;
alter table public.payments add column invoice_url text;
alter table public.payments add column expires_at timestamptz;
alter table public.payments add column gateway_closed boolean not null default false;
alter table public.payments add constraint payments_one_per_order unique (order_id);
create index on public.payments (gateway_id) where gateway_id is not null;

create type public.refund_status as enum ('aguardando_aprovacao', 'pendente', 'feito', 'falhou');
alter table public.refunds add column status public.refund_status not null default 'pendente';
alter table public.refunds add column gateway_id text;
alter table public.refunds add column updated_at timestamptz not null default now();
alter table public.refunds add constraint refunds_one_per_payment unique (payment_id);

-- O endereço precisa ser de um bairro da mesma cidade
create or replace function app.addresses_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.neighborhood_id is not null and not exists (
    select 1 from public.neighborhoods n where n.id = new.neighborhood_id and n.city_id = new.city_id
  ) then
    raise exception 'O bairro não é desta cidade';
  end if;
  return new;
end $$;
create trigger addresses_guard before insert or update on public.addresses
  for each row execute function app.addresses_guard();

-- ---------------------------------------------------------------------------
-- O cliente não grava mais pedido direto: só pelo place_order
-- ---------------------------------------------------------------------------
drop policy orders_insert on public.orders;
drop policy order_items_insert on public.order_items;

-- Linha do tempo com o motivo do cancelamento
create or replace function app.log_order_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.status <> old.status then
    insert into public.order_events (order_id, status, by_profile, note)
    values (new.id, new.status, (select auth.uid()),
            case when new.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado')
                 then new.cancel_reason end);
  end if;
  return new;
end $$;

-- Quem pode mover o pedido para cada status
create or replace function app.orders_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.city_id <> old.city_id or new.store_id <> old.store_id or new.customer_id <> old.customer_id
     or new.number <> old.number or new.delivery_code <> old.delivery_code then
    raise exception 'Cidade, loja, cliente, número e código do pedido não podem ser alterados';
  end if;
  if not app.is_server() and (
       new.subtotal_cents <> old.subtotal_cents or new.delivery_fee_cents <> old.delivery_fee_cents
       or new.discount_cents <> old.discount_cents or new.service_fee_cents <> old.service_fee_cents
       or new.total_cents <> old.total_cents or new.payment_method <> old.payment_method
       or new.coupon_id is distinct from old.coupon_id or new.address_snapshot is distinct from old.address_snapshot) then
    raise exception 'Valores do pedido só podem ser alterados pelo servidor';
  end if;
  if new.status <> old.status and not app.can_transition(old.status, new.status, new.type) then
    raise exception 'Mudança de status inválida: % -> %', old.status, new.status;
  end if;
  if new.status <> old.status and not app.is_server() and not app.is_city_staff(new.city_id) then
    -- Pagamento, envio para a loja e cancelamento pelo sistema/cliente só o servidor faz
    if new.status in ('aguardando_pagamento', 'enviado_loja', 'cancelado_sistema', 'cancelado_cliente') then
      raise exception 'Este status só o sistema altera';
    end if;
    if old.partner_id = (select auth.uid()) and not app.is_store_staff(new.store_id) then
      if new.status not in ('coletado', 'entregue') then
        raise exception 'O entregador só pode marcar coleta e entrega';
      end if;
    elsif app.is_store_staff(new.store_id) then
      if new.status in ('coletado') or (new.status = 'entregue' and new.type = 'entrega') then
        raise exception 'Coleta e entrega quem marca é o entregador';
      end if;
    else
      raise exception 'Sem permissão para mudar o status';
    end if;
  end if;
  if not app.is_server() and old.partner_id = (select auth.uid())
     and not app.is_store_staff(new.store_id) and not app.is_city_staff(new.city_id)
     and new.partner_id is distinct from old.partner_id then
    raise exception 'O entregador só pode marcar coleta e entrega';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Loja aberta agora (horário da cidade, passa da meia-noite)
-- ---------------------------------------------------------------------------
create or replace function app.store_open_now(s uuid, at_time timestamptz default now())
returns boolean language sql stable security definer set search_path = '' as $$
  with st as (
    select st.is_open, (at_time at time zone c.time_zone) as local
    from public.stores st join public.cities c on c.id = st.city_id where st.id = s
  )
  select coalesce((select st.is_open and exists (
    select 1 from public.store_hours h
    where h.store_id = s and (
      (h.weekday = extract(dow from st.local) and (
         (h.opens_at < h.closes_at and st.local::time >= h.opens_at and st.local::time < h.closes_at)
         or (h.opens_at >= h.closes_at and st.local::time >= h.opens_at)))
      or (h.weekday = (extract(dow from st.local)::int + 6) % 7 and h.opens_at >= h.closes_at
          and st.local::time < h.closes_at))
  ) from st), false);
$$;

-- ---------------------------------------------------------------------------
-- Preço dos itens (mesma regra do packages/shared/src/menu.ts)
-- itens: [{"product_id": uuid, "quantity": 2, "selection": {"<group_id>": ["<option_id>"]}, "notes": "..."}]
-- ---------------------------------------------------------------------------
create or replace function app.price_items(p_store uuid, p_items jsonb, at_time timestamptz default now())
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  it jsonb;
  prod public.products;
  cat public.menu_categories;
  g public.option_groups;
  qty int;
  unit int;
  add_cents int;
  ids text[];
  chosen jsonb;
  n int;
  min_n int;
  opts jsonb;
  lines jsonb := '[]';
  errors text[] := '{}';
  subtotal int := 0;
  local_t time;
begin
  select (at_time at time zone c.time_zone)::time into local_t
  from public.stores s join public.cities c on c.id = s.city_id where s.id = p_store;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    return jsonb_build_object('subtotal_cents', 0, 'items', '[]'::jsonb, 'errors', jsonb_build_array('A sacola está vazia'));
  end if;
  if jsonb_array_length(p_items) > 50 then
    return jsonb_build_object('subtotal_cents', 0, 'items', '[]'::jsonb, 'errors', jsonb_build_array('Itens demais na sacola'));
  end if;

  for it in select value from jsonb_array_elements(p_items) loop
    prod := null;
    select p.* into prod from public.products p
    where p.id::text = (it->>'product_id') and p.store_id = p_store;
    if prod.id is null then
      errors := errors || 'Um produto da sacola não existe mais nesta loja';
      continue;
    end if;
    if not public.product_available(prod) then
      errors := errors || format('%s não está disponível agora', prod.name);
      continue;
    end if;
    if prod.category_id is not null then
      select c.* into cat from public.menu_categories c where c.id = prod.category_id;
      if not cat.active or (cat.available_from is not null and not (
           case when cat.available_from < cat.available_to
                then local_t >= cat.available_from and local_t < cat.available_to
                else local_t >= cat.available_from or local_t < cat.available_to end)) then
        errors := errors || format('%s não está disponível neste horário', prod.name);
        continue;
      end if;
    end if;

    qty := case when (it->>'quantity') ~ '^[0-9]{1,3}$' then (it->>'quantity')::int else 0 end;
    if qty < 1 or qty > 99 then
      errors := errors || format('Quantidade inválida em %s', prod.name);
      continue;
    end if;

    unit := prod.price_cents;
    opts := '[]';
    for g in select og.* from public.option_groups og where og.product_id = prod.id order by og.position, og.name loop
      ids := array(select jsonb_array_elements_text(coalesce(it->'selection'->(g.id::text), '[]'::jsonb)));
      select coalesce(jsonb_agg(jsonb_build_object('group', g.name, 'name', o.name, 'price_cents', o.price_cents) order by x.ord), '[]'::jsonb),
             count(o.id)
        into chosen, n
      from unnest(ids) with ordinality as x(id, ord)
      join public.options o on o.id::text = x.id and o.group_id = g.id and o.active;
      if n < coalesce(array_length(ids, 1), 0) then
        errors := errors || format('Opção indisponível em "%s"', g.name);
      end if;
      min_n := greatest(g.min_choices, case when g.required then 1 else 0 end);
      if n < min_n then
        errors := errors || case when min_n = 1 then format('Escolha uma opção em "%s"', g.name)
                                 else format('Escolha pelo menos %s em "%s"', min_n, g.name) end;
      end if;
      if n > g.max_choices then
        errors := errors || format('Escolha no máximo %s em "%s"', g.max_choices, g.name);
      end if;
      if n > 0 then
        select case g.pricing
                 when 'maior' then max((e->>'price_cents')::int)
                 when 'media' then ceil(sum((e->>'price_cents')::int)::numeric / count(*))::int
                 else sum((e->>'price_cents')::int)::int end
          into add_cents
        from jsonb_array_elements(chosen) e;
        unit := unit + add_cents;
        opts := opts || chosen;
      end if;
    end loop;

    subtotal := subtotal + unit * qty;
    lines := lines || jsonb_build_object(
      'product_id', prod.id, 'name', prod.name, 'photo_url', prod.photo_url, 'quantity', qty,
      'unit_price_cents', unit, 'total_cents', unit * qty, 'options', opts,
      'notes', nullif(left(trim(coalesce(it->>'notes', '')), 140), ''));
  end loop;

  return jsonb_build_object('subtotal_cents', subtotal, 'items', lines,
    'errors', to_jsonb(array(select distinct e from unnest(errors) e)));
end $$;

-- ---------------------------------------------------------------------------
-- Taxa de entrega: por bairro ou por km (faixas), adicional de chuva, frete grátis da loja
-- ---------------------------------------------------------------------------
create or replace function app.delivery_fee(p_store uuid, p_address uuid, p_subtotal int)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
      return jsonb_build_object('fee_cents', 0, 'free_by_store', true, 'neighborhood', nb.name);
    end if;
  end if;

  if st.free_delivery_above_cents is not null and p_subtotal >= st.free_delivery_above_cents and coalesce(rule.type, 'bairro') = 'km' then
    return jsonb_build_object('fee_cents', 0, 'free_by_store', true);
  end if;
  if rule.rain_extra_on then
    fee := fee + rule.rain_extra_cents;
  end if;
  return jsonb_build_object('fee_cents', fee, 'rain', coalesce(rule.rain_extra_on, false), 'neighborhood', nb.name);
end $$;

-- ---------------------------------------------------------------------------
-- Cupom. rules: {"min_order_cents": 3000, "first_order_only": true, "per_customer_limit": 1, "max_discount_cents": 1000}
-- ---------------------------------------------------------------------------
create or replace function app.apply_coupon(p_code text, p_store uuid, p_customer uuid, p_subtotal int, p_fee int)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  st public.stores;
  cp public.coupons;
  used int;
  discount int;
begin
  if nullif(trim(coalesce(p_code, '')), '') is null then
    return jsonb_build_object('discount_cents', 0);
  end if;
  select * into st from public.stores where id = p_store;
  select * into cp from public.coupons c
  where c.city_id = st.city_id and upper(c.code) = upper(trim(p_code)) and (c.store_id is null or c.store_id = p_store)
  order by c.store_id nulls last limit 1;

  if cp.id is null or not cp.active then
    return jsonb_build_object('discount_cents', 0, 'error', 'Cupom não encontrado');
  end if;
  if (cp.valid_from is not null and now() < cp.valid_from) or (cp.valid_to is not null and now() > cp.valid_to) then
    return jsonb_build_object('discount_cents', 0, 'error', 'Este cupom está fora da validade');
  end if;
  if p_subtotal < coalesce((cp.rules->>'min_order_cents')::int, 0) then
    return jsonb_build_object('discount_cents', 0,
      'error', format('Este cupom vale para pedidos a partir de %s', app.brl((cp.rules->>'min_order_cents')::int)));
  end if;
  if cp.usage_limit is not null and (
       select count(*) from public.orders o where o.coupon_id = cp.id
       and o.status not in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado')) >= cp.usage_limit then
    return jsonb_build_object('discount_cents', 0, 'error', 'Este cupom já esgotou');
  end if;
  if coalesce((cp.rules->>'first_order_only')::boolean, false) and exists (
       select 1 from public.orders o where o.customer_id = p_customer and o.status = 'entregue') then
    return jsonb_build_object('discount_cents', 0, 'error', 'Este cupom é só para o primeiro pedido');
  end if;
  select count(*) into used from public.orders o where o.coupon_id = cp.id and o.customer_id = p_customer
    and o.status not in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado');
  if used >= coalesce((cp.rules->>'per_customer_limit')::int, 1) then
    return jsonb_build_object('discount_cents', 0, 'error', 'Você já usou este cupom');
  end if;

  discount := case cp.type
    when 'valor' then least(cp.value, p_subtotal)
    when 'percentual' then least(round(p_subtotal * cp.value / 10000.0)::int,
                                 coalesce((cp.rules->>'max_discount_cents')::int, p_subtotal))
    else p_fee end;
  return jsonb_build_object('coupon_id', cp.id, 'code', cp.code, 'discount_cents', discount,
                            'funded_by', case when cp.store_id is null then 'cidade' else 'loja' end);
end $$;

-- ---------------------------------------------------------------------------
-- Resumo do pedido antes de pagar (o app mostra exatamente isto)
-- ---------------------------------------------------------------------------
create or replace function app.build_quote(p_store uuid, p_type public.order_type, p_address uuid, p_items jsonb, p_coupon text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
begin
  select * into st from public.stores where id = p_store;
  if uid is null then raise exception 'Faça login primeiro'; end if;
  if st.id is null or st.status <> 'ativa' or st.city_id is distinct from app.current_city() then
    raise exception 'Loja não encontrada na sua cidade';
  end if;

  priced := app.price_items(p_store, p_items);
  errors := priced->'errors';
  subtotal := (priced->>'subtotal_cents')::int;

  if not app.store_open_now(p_store) then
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

  cpn := app.apply_coupon(p_coupon, p_store, uid, subtotal, fee_cents);
  discount := least((cpn->>'discount_cents')::int, subtotal + fee_cents + service);

  return jsonb_build_object(
    'store_id', p_store, 'type', p_type,
    'items', priced->'items',
    'subtotal_cents', subtotal,
    'delivery_fee_cents', fee_cents,
    'free_by_store', coalesce((fee->>'free_by_store')::boolean, false),
    'neighborhood', fee->>'neighborhood',
    'discount_cents', discount,
    'service_fee_cents', service,
    'total_cents', subtotal + fee_cents + service - discount,
    'coupon', cpn - 'error',
    'coupon_error', cpn->>'error',
    'errors', errors);
end $$;

create or replace function public.quote_order(store uuid, type public.order_type, address uuid, items jsonb, coupon text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.build_quote(store, type, address, items, coupon);
$$;
revoke execute on function public.quote_order(uuid, public.order_type, uuid, jsonb, text) from public, anon;
grant execute on function public.quote_order(uuid, public.order_type, uuid, jsonb, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Divisão do dinheiro (split). Loja: subtotal − comissão (− cupom da loja).
-- Cidade: comissão + entrega + taxa de serviço (− cupom da cidade). No gateway, só a parte da loja
-- vai por split; a parte da cidade fica na conta que emite a cobrança (que também paga a tarifa do gateway).
-- ---------------------------------------------------------------------------
create or replace function app.order_split(o public.orders)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  st public.stores;
  commission int;
  store_share int;
  city_share int;
  store_funded boolean;
begin
  select * into st from public.stores where id = o.store_id;
  commission := round(o.subtotal_cents * st.commission_bp / 10000.0)::int;
  store_funded := exists (select 1 from public.coupons c where c.id = o.coupon_id and c.store_id is not null);
  store_share := o.subtotal_cents - commission - case when store_funded then o.discount_cents else 0 end;
  store_share := greatest(0, least(store_share, o.total_cents));
  city_share := o.total_cents - store_share;
  return jsonb_build_object('commission_cents', commission, 'store_cents', store_share, 'city_cents', city_share,
                            'store_wallet', st.gateway_account_id);
end $$;

-- ---------------------------------------------------------------------------
-- Fazer o pedido
-- ---------------------------------------------------------------------------
create or replace function public.place_order(
  store uuid, type public.order_type, address uuid, items jsonb, payment_method public.payment_method,
  coupon text default null, change_for_cents integer default null, notes text default null,
  client_key uuid default null, full_name text default null, cpf text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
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

  q := app.build_quote(store, type, address, items, coupon);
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
    subtotal_cents, delivery_fee_cents, discount_cents, service_fee_cents, total_cents,
    payment_method, change_for_cents, notes, coupon_id, client_key)
  values (st.city_id, st.id, uid,
    case when type = 'entrega' then jsonb_build_object(
      'street', ad.street, 'number', ad.number, 'complement', ad.complement, 'reference', ad.reference,
      'neighborhood', q->>'neighborhood', 'label', ad.label,
      'lat', extensions.st_y(ad.location::extensions.geometry), 'lng', extensions.st_x(ad.location::extensions.geometry)) end,
    type, 'criado',
    (q->>'subtotal_cents')::int, (q->>'delivery_fee_cents')::int, (q->>'discount_cents')::int,
    (q->>'service_fee_cents')::int, (q->>'total_cents')::int,
    payment_method, case when payment_method = 'dinheiro_entrega' then change_for_cents end,
    nullif(left(trim(coalesce(notes, '')), 280), ''),
    (q->'coupon'->>'coupon_id')::uuid, client_key)
  returning * into o;

  insert into public.order_items (order_id, product_id, product_snapshot, quantity, options_snapshot, unit_price_cents, total_cents)
  select o.id, (i->>'product_id')::uuid,
         jsonb_build_object('name', i->>'name', 'photo_url', i->>'photo_url', 'notes', i->>'notes'),
         (i->>'quantity')::int, i->'options', (i->>'unit_price_cents')::int, (i->>'total_cents')::int
  from jsonb_array_elements(q->'items') i;

  insert into public.payments (order_id, method, amount_cents, split, expires_at)
  values (o.id, payment_method, o.total_cents, app.order_split(o),
          case when online then now() + interval '10 minutes' end);

  update public.orders set status = (case when online then 'aguardando_pagamento' else 'enviado_loja' end)::public.order_status
  where id = o.id returning * into o;

  delete from public.carts c where c.profile_id = uid and c.store_id = st.id;

  return jsonb_build_object('order_id', o.id, 'number', o.number, 'status', o.status, 'needs_payment', online);
end $$;
revoke execute on function public.place_order(uuid, public.order_type, uuid, jsonb, public.payment_method, text, integer, text, uuid, text, text) from public, anon;
grant execute on function public.place_order(uuid, public.order_type, uuid, jsonb, public.payment_method, text, integer, text, uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Reembolso automático. Antes da loja aceitar (ou recusa/sistema): reembolso total na hora.
-- Depois de aceito: fica aguardando a aprovação da cidade.
-- ---------------------------------------------------------------------------
create or replace function app.order_refund_on_cancel()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  pay public.payments;
begin
  if new.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado') and new.status <> old.status then
    select * into pay from public.payments where order_id = new.id;
    if pay.id is null then return new; end if;
    if pay.status = 'confirmado' then
      insert into public.refunds (payment_id, amount_cents, reason, status)
      values (pay.id, pay.amount_cents, coalesce(new.cancel_reason, new.status::text),
              case when old.status in ('criado', 'aguardando_pagamento', 'enviado_loja')
                     or new.status in ('recusado', 'cancelado_sistema') then 'pendente'
                   else 'aguardando_aprovacao' end::public.refund_status)
      on conflict (payment_id) do nothing;
    elsif pay.status = 'pendente' then
      update public.payments set status = 'expirado', updated_at = now() where id = pay.id;
    end if;
  end if;
  return new;
end $$;
create trigger orders_refund after update of status on public.orders
  for each row execute function app.order_refund_on_cancel();

-- A cidade aprova o reembolso de pedido já aceito
create or replace function public.approve_refund(refund uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.refunds;
  city uuid;
begin
  select rf.* into r from public.refunds rf where rf.id = refund;
  select o.city_id into city from public.payments p join public.orders o on o.id = p.order_id where p.id = r.payment_id;
  if r.id is null or not app.is_city_admin(city) then raise exception 'Sem permissão'; end if;
  if r.status <> 'aguardando_aprovacao' then raise exception 'Este reembolso não está aguardando aprovação'; end if;
  update public.refunds set status = 'pendente', approved_by = (select auth.uid()), updated_at = now() where id = refund;
end $$;
revoke execute on function public.approve_refund(uuid) from public, anon;
grant execute on function public.approve_refund(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- O cliente cancela (só antes da loja aceitar)
-- ---------------------------------------------------------------------------
create or replace function public.cancel_my_order(order_id uuid, reason text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  o public.orders;
begin
  select * into o from public.orders where id = order_id and customer_id = (select auth.uid()) for update;
  if o.id is null then raise exception 'Pedido não encontrado'; end if;
  if o.status not in ('criado', 'aguardando_pagamento', 'enviado_loja') then
    raise exception 'A loja já aceitou o pedido. Fale com o suporte para cancelar.';
  end if;
  perform app.as_server();
  update public.orders set status = 'cancelado_cliente',
    cancel_reason = coalesce(nullif(left(trim(reason), 140), ''), 'Cancelado pelo cliente'), updated_at = now()
  where id = o.id;
end $$;
revoke execute on function public.cancel_my_order(uuid, text) from public, anon;
grant execute on function public.cancel_my_order(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Aviso do gateway (chamado só pela função de webhook, com a chave de serviço)
-- ---------------------------------------------------------------------------
create or replace function public.payment_event(gateway_id text, event text, amount_cents integer default null)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  pay public.payments;
  o public.orders;
begin
  select * into pay from public.payments p where p.gateway_id = payment_event.gateway_id for update;
  if pay.id is null then return 'ignorado'; end if;
  select * into o from public.orders where id = pay.order_id for update;
  perform app.as_server();

  if event in ('PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED') then
    if pay.status = 'confirmado' then return 'repetido'; end if;
    update public.payments set status = 'confirmado', updated_at = now() where id = pay.id;
    if amount_cents is not null and amount_cents <> pay.amount_cents then
      if o.status = 'aguardando_pagamento' then
        update public.orders set status = 'cancelado_sistema', cancel_reason = 'Valor pago diferente do pedido' where id = o.id;
      else
        insert into public.refunds (payment_id, amount_cents, reason) values (pay.id, amount_cents, 'Valor pago diferente do pedido')
        on conflict (payment_id) do nothing;
      end if;
      return 'valor_diferente';
    end if;
    if o.status = 'aguardando_pagamento' then
      update public.orders set status = 'enviado_loja', updated_at = now() where id = o.id;
      return 'liberado';
    end if;
    -- Pagou depois de expirar ou cancelar: devolve
    insert into public.refunds (payment_id, amount_cents, reason) values (pay.id, pay.amount_cents, 'Pagamento depois do cancelamento')
    on conflict (payment_id) do nothing;
    return 'reembolsar';
  elsif event in ('PAYMENT_OVERDUE', 'PAYMENT_DELETED') then
    if pay.status = 'pendente' then
      update public.payments set status = 'expirado', gateway_closed = true, updated_at = now() where id = pay.id;
    end if;
    if o.status = 'aguardando_pagamento' then
      update public.orders set status = 'cancelado_sistema', cancel_reason = 'Pagamento não confirmado' where id = o.id;
    end if;
    return 'expirado';
  elsif event in ('PAYMENT_REPROVED_BY_RISK_ANALYSIS', 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED') then
    if pay.status = 'pendente' then
      update public.payments set status = 'falhou', updated_at = now() where id = pay.id;
    end if;
    if o.status = 'aguardando_pagamento' then
      update public.orders set status = 'cancelado_sistema', cancel_reason = 'Cartão recusado' where id = o.id;
    end if;
    return 'recusado';
  elsif event in ('PAYMENT_REFUNDED', 'PAYMENT_PARTIALLY_REFUNDED') then
    update public.payments set status = 'estornado', updated_at = now() where id = pay.id;
    update public.refunds set status = 'feito', updated_at = now() where payment_id = pay.id;
    return 'estornado';
  end if;
  return 'ignorado';
end $$;
revoke execute on function public.payment_event(text, text, integer) from public, anon, authenticated;
grant execute on function public.payment_event(text, text, integer) to service_role;

-- ---------------------------------------------------------------------------
-- Relógio do pedido (roda a cada minuto)
-- ---------------------------------------------------------------------------
create or replace function app.run_order_timers(at_time timestamptz default now())
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  n int := 0;
  k int;
begin
  perform app.as_server();
  -- Pix/cartão sem confirmação em 10 minutos
  update public.orders o set status = 'cancelado_sistema', cancel_reason = 'Pagamento não confirmado em 10 minutos', updated_at = at_time
  from public.payments p
  where p.order_id = o.id and o.status = 'aguardando_pagamento' and p.status = 'pendente' and p.expires_at <= at_time;
  get diagnostics k = row_count; n := n + k;

  -- Loja não aceitou em 2× o tempo da cidade: cancela (o reembolso sai sozinho)
  update public.orders o set status = 'cancelado_sistema', cancel_reason = 'A loja não aceitou a tempo', updated_at = at_time
  from public.cities c
  where c.id = o.city_id and o.status = 'enviado_loja'
    and (select max(e.at) from public.order_events e where e.order_id = o.id and e.status = 'enviado_loja')
        <= at_time - make_interval(mins => 2 * coalesce((c.rules->>'accept_minutes')::int, 3));
  get diagnostics k = row_count; n := n + k;
  return n;
end $$;
revoke execute on function app.run_order_timers(timestamptz) from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.schedule('pedidos-relogio', '* * * * *', 'select app.run_order_timers()');

-- Atualização ao vivo para o acompanhamento do pedido
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.orders, public.order_events, public.payments;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Reembolsos e cobranças vencidas no gateway: chama a função pagamentos-pendentes a cada minuto,
-- só quando há o que fazer e quando o endereço do projeto e o segredo estão no cofre (vault):
--   select vault.create_secret('https://<projeto>.supabase.co', 'project_url');
--   select vault.create_secret('<mesmo valor de CRON_SECRET>', 'cron_secret');
-- ---------------------------------------------------------------------------
create extension if not exists pg_net;
select cron.schedule('pagamentos-pendentes', '* * * * *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/pagamentos-pendentes',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{}'::jsonb)
  where exists (select 1 from vault.decrypted_secrets where name = 'project_url')
    and exists (select 1 from vault.decrypted_secrets where name = 'cron_secret')
    and (exists (select 1 from public.refunds where status = 'pendente' and gateway_id is null)
      or exists (select 1 from public.payments where status = 'expirado' and not gateway_closed and gateway_id is not null));
$job$);
