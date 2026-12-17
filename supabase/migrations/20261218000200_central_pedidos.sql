-- Central de pedidos, inspirada na tela "Pedidos" do painel antigo (Mais Delivery):
--  * busca de pedidos por período, situação e texto (com exportação na tela)
--  * detalhe completo do pedido (itens, valores, pagamento, histórico com quem fez)
--  * pedido lançado pela central ou pela loja (cliente ligou ou chamou no WhatsApp)
--  * selos: possui bebida, primeiro pedido, lançado, reembolsado

-- ---------------------------------------------------------------------------
-- Colunas novas
-- ---------------------------------------------------------------------------
alter table public.products add column is_drink boolean not null default false;
comment on column public.products.is_drink is 'Bebida: o pedido ganha o selo "possui bebida" para o entregador levar separado.';

-- Primeiro palpite: produtos em categorias com cara de bebida
update public.products p set is_drink = true
from public.menu_categories c
where c.id = p.category_id
  and c.name ~* '(bebida|refri|suco|cerveja|chopp|drink|água|agua|vinho|energ|whisky|vodka|destilado)';

alter table public.orders
  add column source text not null default 'app' check (source in ('app', 'lancado_cidade', 'lancado_loja')),
  add column launched_by uuid references public.profiles (id),
  add column has_drink boolean not null default false;
comment on column public.orders.source is 'De onde veio: app do cliente, lançado pela central da cidade ou pela loja.';
comment on column public.orders.has_drink is 'Marcado na mão em pedidos lançados. Nos pedidos do app vem dos produtos (products.is_drink).';

create index if not exists orders_city_created on public.orders (city_id, created_at desc);

-- Pix direto na conta da loja: a loja já recebeu, igual à maquininha dela
create or replace function app.close_week(city uuid, wk date)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  n int := 0;
  rec record;
begin
  -- Lojas
  for rec in
    with done as (
      select o.*, app.order_split(o) as split, app.status_at(o.id, 'entregue') as done_at
      from public.orders o where o.city_id = city and o.status = 'entregue'
    ), wk_orders as (
      select d.*, (d.split->>'store_cents')::int as share,
             case when d.payment_method in ('pix_online', 'cartao_online') then (d.split->>'store_cents')::int
                  when d.payment_method in ('cartao_entrega', 'pix_loja') or d.type = 'retirada' then d.total_cents
                  else 0 end as already
      from done d where app.week_of(d.done_at) = wk
    )
    select w.store_id, count(*) as orders,
           sum(case when w.payment_method in ('pix_online', 'cartao_online') then w.total_cents else 0 end) as online_cents,
           sum(case when w.payment_method not in ('pix_online', 'cartao_online') and (w.payment_method in ('cartao_entrega', 'pix_loja') or w.type = 'retirada')
                    then w.total_cents else 0 end) as store_collected_cents,
           sum(case when w.payment_method = 'dinheiro_entrega' and w.type = 'entrega' then w.total_cents else 0 end) as partner_collected_cents,
           sum(w.commission_cents) as commission_cents,
           sum(w.share - w.already) as balance
    from wk_orders w group by w.store_id
  loop
    insert into public.payouts (city_id, owner_type, owner_id, week, amount_cents, details)
    values (city, 'loja', rec.store_id, wk, rec.balance, jsonb_build_object(
      'orders', rec.orders, 'online_cents', rec.online_cents, 'store_collected_cents', rec.store_collected_cents,
      'partner_collected_cents', rec.partner_collected_cents, 'commission_cents', rec.commission_cents))
    on conflict (owner_type, owner_id, week) do update
      set amount_cents = excluded.amount_cents, details = excluded.details, updated_at = now()
      where public.payouts.status = 'aguardando_conferencia';
    n := n + 1;
  end loop;

  -- Entregadores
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
    insert into public.payouts (city_id, owner_type, owner_id, week, amount_cents, details)
    values (city, 'parceiro', rec.owner_id, wk, rec.balance, jsonb_build_object(
      'deliveries', rec.deliveries, 'fees_cents', coalesce(rec.fees, 0), 'bonus_cents', coalesce(rec.bonus, 0), 'cash_cents', coalesce(rec.cash, 0)))
    on conflict (owner_type, owner_id, week) do update
      set amount_cents = excluded.amount_cents, details = excluded.details, updated_at = now()
      where public.payouts.status = 'aguardando_conferencia';
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- Ajudantes
-- ---------------------------------------------------------------------------
create or replace function app.order_has_drink(o public.orders)
returns boolean language sql stable security definer set search_path = '' as $$
  select o.has_drink or exists (
    select 1 from public.order_items i join public.products p on p.id = i.product_id
    where i.order_id = o.id and p.is_drink);
$$;

-- Primeiro pedido do cliente na cidade (desconsidera os que não foram para frente)
create or replace function app.order_is_first(o public.orders)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from public.orders x
    where x.customer_id = o.customer_id and x.city_id = o.city_id and x.created_at < o.created_at
      and x.status not in ('criado', 'aguardando_pagamento', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado'));
$$;

-- Telefone no formato guardado no login (55 + DDD + número, só dígitos)
create or replace function app.normalize_phone(raw text)
returns text language plpgsql immutable set search_path = '' as $$
declare
  d text := regexp_replace(coalesce(raw, ''), '\D', '', 'g');
begin
  if length(d) in (10, 11) then d := '55' || d; end if;
  if length(d) not in (12, 13) or left(d, 2) <> '55' then raise exception 'Telefone inválido. Use DDD + número.'; end if;
  return d;
end $$;

-- Cliente pelo telefone: usa a conta que já existe ou cria uma (quando ele entrar no app com
-- esse número, já encontra o histórico)
create or replace function app.customer_by_phone(phone text, full_name text, city uuid)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  d text := app.normalize_phone(phone);
  uid uuid;
  nm text := nullif(trim(coalesce(full_name, '')), '');
begin
  select p.id into uid from public.profiles p where p.phone = d;
  if uid is null then
    select u.id into uid from auth.users u where u.phone = d;
  end if;
  if uid is null then
    uid := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, phone, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change, phone_change, phone_change_token,
      email_change_token_current, reauthentication_token)
    values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', d,
      '{"provider": "phone", "providers": ["phone"]}', jsonb_build_object('full_name', nm), now(), now(),
      '', '', '', '', '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, provider, identity_data, created_at, updated_at)
    values (gen_random_uuid(), uid, uid::text, 'phone', jsonb_build_object('sub', uid::text, 'phone', d), now(), now());
  end if;
  update public.profiles p set full_name = coalesce(p.full_name, nm), city_id = coalesce(p.city_id, city) where p.id = uid;
  return uid;
end $$;
revoke execute on function app.customer_by_phone(text, text, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Busca de pedidos (lista com filtros, como a tela "Pedidos" antiga)
-- ---------------------------------------------------------------------------
create or replace function public.city_orders_search(
  city uuid, date_from date default null, date_to date default null, statuses text[] default null,
  q text default null, page integer default 1, page_size integer default 25, store uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  d_from date := coalesce(date_from, app.sp_day(now()));
  d_to date := coalesce(date_to, d_from);
  size int := least(greatest(coalesce(page_size, 25), 1), 5000);
  pg int := greatest(coalesce(page, 1), 1);
  term text := nullif(trim(coalesce(q, '')), '');
  digits text := regexp_replace(coalesce(q, ''), '\D', '', 'g');
  result jsonb;
begin
  perform app.require_city_staff(city);
  if d_to < d_from then raise exception 'A data final é antes da inicial'; end if;
  if d_to - d_from > 92 then raise exception 'Escolha um período de até 3 meses'; end if;

  with base as (
    select o.*, s.name as store_name, cp.full_name as customer_name, cp.phone as customer_phone,
           pp.full_name as partner_name, pay.status as payment_status,
           exists (select 1 from public.refunds r where r.payment_id = pay.id and r.status = 'feito') as refunded
    from public.orders o
    join public.stores s on s.id = o.store_id
    left join public.profiles cp on cp.id = o.customer_id
    left join public.profiles pp on pp.id = o.partner_id
    left join public.payments pay on pay.order_id = o.id
    where o.city_id = city
      and app.sp_day(o.created_at) between d_from and d_to
      and (store is null or o.store_id = store)
      and (statuses is null or cardinality(statuses) = 0 or o.status::text = any (statuses))
      and (term is null
           or o.number::text = digits
           or s.name ilike '%' || term || '%'
           or cp.full_name ilike '%' || term || '%'
           or pp.full_name ilike '%' || term || '%'
           or (length(digits) >= 4 and cp.phone like '%' || digits || '%')
           or o.address_snapshot->>'neighborhood' ilike '%' || term || '%')
  ), counted as (
    select count(*) as total, coalesce(sum(total_cents) filter (where app.is_sale(status)), 0) as sold_cents from base
  ), paged as (
    select * from base order by created_at desc offset (pg - 1) * size limit size
  )
  select jsonb_build_object(
    'total', (select total from counted),
    'sold_cents', (select sold_cents from counted),
    'page', pg, 'page_size', size,
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'number', p.number, 'status', p.status, 'type', p.type, 'source', p.source,
      'store_id', p.store_id, 'store_name', p.store_name,
      'customer_name', coalesce(p.customer_name, 'Cliente'), 'customer_phone', p.customer_phone,
      'partner_id', p.partner_id, 'partner_name', p.partner_name,
      'neighborhood', p.address_snapshot->>'neighborhood',
      'payment_method', p.payment_method, 'payment_status', p.payment_status,
      'subtotal_cents', p.subtotal_cents, 'delivery_fee_cents', p.delivery_fee_cents,
      'discount_cents', p.discount_cents + p.cashback_used_cents, 'total_cents', p.total_cents,
      'change_for_cents', p.change_for_cents, 'notes', p.notes, 'cancel_reason', p.cancel_reason,
      'created_at', p.created_at, 'updated_at', p.updated_at,
      'has_drink', (select app.order_has_drink(x) from public.orders x where x.id = p.id),
      'first_order', (select app.order_is_first(x) from public.orders x where x.id = p.id),
      'refunded', p.refunded
    ) order by p.created_at desc) from paged p), '[]'::jsonb)
  ) into result;
  return result;
end $$;

-- ---------------------------------------------------------------------------
-- Detalhe completo do pedido (central e loja)
-- ---------------------------------------------------------------------------
create or replace function public.order_full(order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  o public.orders;
  city_staff boolean;
begin
  select * into o from public.orders where id = order_id;
  if o.id is null then raise exception 'Pedido não encontrado'; end if;
  city_staff := app.is_city_staff(o.city_id);
  if not (city_staff or app.is_store_staff(o.store_id)) then raise exception 'Pedido não encontrado'; end if;

  return jsonb_build_object(
    'id', o.id, 'number', o.number, 'status', o.status, 'type', o.type, 'source', o.source,
    'created_at', o.created_at, 'updated_at', o.updated_at,
    'address', o.address_snapshot,
    'subtotal_cents', o.subtotal_cents, 'delivery_fee_cents', o.delivery_fee_cents, 'service_fee_cents', o.service_fee_cents,
    'discount_cents', o.discount_cents, 'cashback_used_cents', o.cashback_used_cents, 'total_cents', o.total_cents,
    'commission_cents', case when city_staff then o.commission_cents end,
    'payment_method', o.payment_method, 'change_for_cents', o.change_for_cents,
    'notes', o.notes, 'cancel_reason', o.cancel_reason,
    'has_drink', app.order_has_drink(o), 'first_order', app.order_is_first(o),
    'coupon_code', (select c.code from public.coupons c where c.id = o.coupon_id),
    'store', (select jsonb_build_object('id', s.id, 'name', s.name, 'address', s.address,
                'phone', (select p.phone from public.user_roles r join public.profiles p on p.id = r.profile_id
                          where r.store_id = s.id and r.role = 'loja_dono' limit 1))
              from public.stores s where s.id = o.store_id),
    'customer', (select jsonb_build_object('name', coalesce(p.full_name, 'Cliente'), 'phone', p.phone,
                   'orders_in_city', (select count(*) from public.orders x where x.customer_id = o.customer_id and x.city_id = o.city_id
                                       and x.status = 'entregue'))
                 from public.profiles p where p.id = o.customer_id),
    'partner', (select jsonb_build_object('id', p.id, 'name', p.full_name, 'phone', p.phone)
                from public.profiles p where p.id = o.partner_id),
    'launched_by', (select p.full_name from public.profiles p where p.id = o.launched_by),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
                'name', i.product_snapshot->>'name', 'notes', i.product_snapshot->>'notes', 'quantity', i.quantity,
                'unit_price_cents', i.unit_price_cents, 'total_cents', i.total_cents, 'options', i.options_snapshot,
                'is_drink', coalesce(pr.is_drink, false)) order by i.id)
              from public.order_items i left join public.products pr on pr.id = i.product_id where i.order_id = o.id), '[]'::jsonb),
    'payment', (select jsonb_build_object('method', p.method, 'status', p.status, 'gateway', p.gateway, 'gateway_id', p.gateway_id,
                  'amount_cents', p.amount_cents, 'invoice_url', p.invoice_url,
                  'refund', (select jsonb_build_object('status', r.status, 'amount_cents', r.amount_cents, 'reason', r.reason, 'at', r.created_at)
                             from public.refunds r where r.payment_id = p.id))
                from public.payments p where p.order_id = o.id),
    'events', coalesce((select jsonb_agg(jsonb_build_object('status', e.status, 'at', e.at, 'note', e.note,
                 'by', coalesce(p.full_name, 'Sistema'),
                 'by_role', case when e.by_profile is null then 'sistema'
                                 when e.by_profile = o.customer_id then 'cliente'
                                 when e.by_profile = o.partner_id then 'entregador'
                                 when exists (select 1 from public.user_roles r where r.profile_id = e.by_profile and r.store_id = o.store_id) then 'loja'
                                 else 'central' end) order by e.at, e.id)
               from public.order_events e left join public.profiles p on p.id = e.by_profile where e.order_id = o.id), '[]'::jsonb)
  );
end $$;

-- ---------------------------------------------------------------------------
-- Lançar pedido (cliente ligou ou chamou no WhatsApp)
-- ---------------------------------------------------------------------------
create or replace function public.launch_order(
  store uuid, phone text, full_name text, type public.order_type,
  neighborhood uuid default null, street text default null, number text default null,
  complement text default null, reference text default null,
  subtotal_cents integer default 0, delivery_fee_cents integer default null,
  payment_method public.payment_method default 'dinheiro_entrega', change_for_cents integer default null,
  has_drink boolean default false, notes text default null, confirmed boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  st public.stores;
  nb public.neighborhoods;
  by_city boolean;
  cust uuid;
  fee int;
  o public.orders;
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;
  select * into st from public.stores s where s.id = store;
  if st.id is null then raise exception 'Loja não encontrada'; end if;
  by_city := app.is_city_staff(st.city_id);
  if not (by_city or app.is_store_staff(st.id)) then raise exception 'Loja não encontrada'; end if;
  if st.status <> 'ativa' then raise exception 'Esta loja não está ativa'; end if;

  if coalesce(subtotal_cents, 0) <= 0 then raise exception 'Informe o valor do pedido'; end if;
  if subtotal_cents > 500000 then raise exception 'Valor do pedido muito alto. Confira.'; end if;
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
end $$;

-- Bairros da cidade com a taxa (para o formulário de lançar pedido)
create or replace function public.city_neighborhoods(city uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'name', n.name, 'delivery_fee_cents', n.delivery_fee_cents) order by n.name), '[]')
  from public.neighborhoods n
  where n.city_id = city and (app.is_city_staff(city) or exists (
    select 1 from public.stores s where s.city_id = city and app.is_store_staff(s.id)));
$$;

-- Selos dos cartões da central (bebida, primeiro pedido) para uma lista de pedidos
create or replace function public.city_order_flags(city uuid, ids uuid[])
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_city_staff(city);
  return coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'has_drink', app.order_has_drink(o), 'first_order', app.order_is_first(o)))
                   from public.orders o where o.city_id = city and o.id = any (ids[1:500])), '[]');
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'city_orders_search(uuid, date, date, text[], text, integer, integer, uuid)', 'order_full(uuid)',
    'launch_order(uuid, text, text, public.order_type, uuid, text, text, text, text, integer, integer, public.payment_method, integer, boolean, text, boolean)',
    'city_neighborhoods(uuid)', 'city_order_flags(uuid, uuid[])'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
