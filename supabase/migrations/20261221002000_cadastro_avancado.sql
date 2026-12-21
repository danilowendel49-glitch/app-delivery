-- Cadastro avançado de produto: código de barras, produto para maiores de 18 e combos
-- (produto formado por outros produtos, com preço próprio). Tamanhos com preço já existem
-- nos blocos de escolha.

alter table public.products
  add column barcode text check (barcode ~ '^[0-9]{8,14}$'),
  add column adults_only boolean not null default false;
create index products_store_barcode_idx on public.products (store_id, barcode) where barcode is not null;

create table public.product_components (
  product_id uuid not null references public.products(id) on delete cascade,
  component_id uuid not null references public.products(id) on delete cascade,
  quantity integer not null default 1 check (quantity between 1 and 20),
  position integer not null default 0,
  primary key (product_id, component_id),
  check (product_id <> component_id)
);
create index product_components_component_idx on public.product_components (component_id);
alter table public.product_components enable row level security;
alter table public.product_components force row level security;
create policy product_components_select on public.product_components for select to authenticated using (
  exists (select 1 from public.products p where p.id = product_id and app.can_view_store(p.store_id))
);
create policy product_components_write on public.product_components for all to authenticated using (
  exists (select 1 from public.products p where p.id = product_id and app.can_manage_store(p.store_id))
) with check (
  exists (select 1 from public.products p where p.id = product_id and app.can_manage_store(p.store_id))
);
revoke all on public.product_components from anon;
grant select on public.product_components to authenticated;
grant insert, update, delete on public.product_components to authenticated;

-- Combo só com produtos da mesma loja, e sem combo dentro de combo
create or replace function app.product_components_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  a uuid;
  b uuid;
begin
  select p.store_id into a from public.products p where p.id = new.product_id;
  select p.store_id into b from public.products p where p.id = new.component_id;
  if a is distinct from b then raise exception 'O combo só pode ter produtos da mesma loja'; end if;
  if exists (select 1 from public.product_components c where c.product_id = new.component_id) then
    raise exception 'Um combo não pode entrar dentro de outro combo';
  end if;
  if exists (select 1 from public.product_components c where c.component_id = new.product_id) then
    raise exception 'Este produto já faz parte de um combo, então não pode virar combo';
  end if;
  if (select count(*) from public.product_components c where c.product_id = new.product_id and c.component_id <> new.component_id) >= 12 then
    raise exception 'Um combo aceita até 12 produtos';
  end if;
  return new;
end $$;
create trigger product_components_guard before insert or update on public.product_components
  for each row execute function app.product_components_guard();

-- Combo fica indisponível quando um produto dele está pausado, esgotado ou sem estoque
create or replace function public.product_available(p public.products) returns boolean
language sql stable set search_path = '' as $$
  select p.active and (p.sold_out_until is null or p.sold_out_until <= now()) and (p.stock is null or p.stock > 0)
    and not exists (
      select 1 from public.product_components c join public.products x on x.id = c.component_id
      where c.product_id = p.id
        and not (x.active and (x.sold_out_until is null or x.sold_out_until <= now()) and (x.stock is null or x.stock >= c.quantity)));
$$;

-- O pedido guarda o que o combo inclui e se o item é para maiores de 18

CREATE OR REPLACE FUNCTION app.price_items(p_store uuid, p_items jsonb, at_time timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      'notes', nullif(left(trim(coalesce(it->>'notes', '')), 140), ''),
      'adults_only', prod.adults_only,
      'components', (select jsonb_agg(jsonb_build_object('name', x.name, 'quantity', c.quantity) order by c.position, x.name)
                     from public.product_components c join public.products x on x.id = c.component_id
                     where c.product_id = prod.id));
  end loop;

  return jsonb_build_object('subtotal_cents', subtotal, 'items', lines,
    'errors', to_jsonb(array(select distinct e from unnest(errors) e)));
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
         jsonb_build_object('name', i->>'name', 'photo_url', i->>'photo_url', 'notes', i->>'notes')
           || case when (i->>'adults_only')::boolean then jsonb_build_object('adults_only', true) else '{}'::jsonb end
           || case when jsonb_typeof(i->'components') = 'array' then jsonb_build_object('components', i->'components') else '{}'::jsonb end,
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
