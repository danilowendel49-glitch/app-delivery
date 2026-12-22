-- Lote 3 da conferência final (22/12): regras de venda.
--   1) Cupom: só certos segmentos, formas de pagamento, entrega ou retirada, dias e horários.
--      (cupom "exclusivo", só para quem recebe o código, já existia: rules.show_in_app = false)
--   2) Bandeira 2: acréscimo na taxa de entrega por dia da semana e horário, até 3 faixas por dia.
--      O acréscimo faz parte da taxa de entrega cobrada do cliente, como o adicional de chuva; não muda o que o
--      entregador recebe nem a conta da loja (nenhuma regra nova de dinheiro).
--   3) Formas de pagamento e entrega/retirada por loja.
--   4) CPF só quando a loja exige.

-- ------------------------------------------------------------------------------------------------ loja
alter table public.stores
  add column payment_methods public.payment_method[] not null
    default array['pix_online', 'cartao_online', 'dinheiro_entrega', 'cartao_entrega']::public.payment_method[],
  add column accepts_delivery boolean not null default true,
  add column accepts_pickup boolean not null default true,
  add column require_cpf boolean not null default false,
  add constraint stores_payment_methods_check check (cardinality(payment_methods) > 0 and not ('pix_loja' = any (payment_methods))),
  add constraint stores_order_types_check check (accepts_delivery or accepts_pickup);
comment on column public.stores.payment_methods is 'Formas de pagamento que a loja aceita nos pedidos do app. "Pix direto à loja" é só do pedido lançado.';
comment on column public.stores.accepts_delivery is 'A loja aceita pedido para entrega.';
comment on column public.stores.accepts_pickup is 'A loja aceita pedido para retirada no balcão.';
comment on column public.stores.require_cpf is 'A loja exige o CPF do cliente para fechar o pedido (o CPF nunca é pedido no cadastro).';
-- Coluna nova em stores: refaz a lista de colunas reservadas (regra do projeto)
select app.hide_columns('public.stores', array['commission_bp', 'launched_commission_bp', 'unattended_fee_cents',
  'pix_key', 'document', 'gateway_account_id', 'review_note', 'billing_block_prev']);

-- ------------------------------------------------------------------------------------------------ Bandeira 2
create table public.delivery_surcharges (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  starts_at time not null,
  ends_at time not null,
  extra_cents integer not null check (extra_cents > 0 and extra_cents <= 10000),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (starts_at <> ends_at)
);
create index delivery_surcharges_city_idx on public.delivery_surcharges (city_id, weekday);
comment on table public.delivery_surcharges is
  'Bandeira 2: acréscimo na taxa de entrega por dia da semana (0 = domingo) e horário. Faixa que termina antes de começar passa da meia-noite.';

alter table public.delivery_surcharges enable row level security;
alter table public.delivery_surcharges force row level security;
create policy delivery_surcharges_select on public.delivery_surcharges for select to anon, authenticated
  using (app.can_view_city(city_id));
create policy delivery_surcharges_write on public.delivery_surcharges for all to authenticated
  using (app.is_city_admin(city_id)) with check (app.is_city_admin(city_id));
grant select on public.delivery_surcharges to anon, authenticated;
grant insert, update, delete on public.delivery_surcharges to authenticated;
create trigger audit_delivery_surcharges after insert or update or delete on public.delivery_surcharges
  for each row execute function app.audit();

-- até 3 faixas por dia
create function app.delivery_surcharges_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.delivery_surcharges d
      where d.city_id = new.city_id and d.weekday = new.weekday and d.id <> new.id) >= 3 then
    raise exception 'Cada dia aceita até 3 faixas de acréscimo';
  end if;
  return new;
end $$;
create trigger delivery_surcharges_limit before insert or update on public.delivery_surcharges
  for each row execute function app.delivery_surcharges_limit();

-- Acréscimo que vale agora na cidade (a maior faixa ativa, se duas se cruzarem)
create function app.delivery_surcharge(p_city uuid, p_at timestamptz)
returns integer language sql stable security definer set search_path = '' as $$
  with t as (
    select (p_at at time zone c.time_zone) as local from public.cities c where c.id = p_city
  )
  select coalesce(max(d.extra_cents), 0)::int
  from public.delivery_surcharges d, t
  where d.city_id = p_city and d.active and (
    (d.weekday = extract(dow from t.local) and (
       (d.starts_at < d.ends_at and t.local::time >= d.starts_at and t.local::time < d.ends_at)
       or (d.starts_at > d.ends_at and t.local::time >= d.starts_at)))
    or (d.weekday = (extract(dow from t.local)::int + 6) % 7 and d.starts_at > d.ends_at and t.local::time < d.ends_at));
$$;
revoke all on function app.delivery_surcharge(uuid, timestamptz) from public, anon;
grant execute on function app.delivery_surcharge(uuid, timestamptz) to authenticated;

-- Para o app mostrar "inclui acréscimo de horário" antes de fechar o pedido
create function public.delivery_surcharge_now(city uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select case when app.can_view_city(city) then app.delivery_surcharge(city, now()) else 0 end;
$$;
revoke all on function public.delivery_surcharge_now(uuid) from public;
grant execute on function public.delivery_surcharge_now(uuid) to anon, authenticated;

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
  extra int;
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
  -- Bandeira 2: acréscimo por dia da semana e horário (0 fora das faixas)
  extra := app.delivery_surcharge(st.city_id, now());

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
        'waived_cents', fee + extra + case when rule.rain_extra_on then rule.rain_extra_cents else 0 end,
        'paid_by', st.free_delivery_paid_by);
    end if;
  end if;

  if st.free_delivery_above_cents is not null and p_subtotal >= st.free_delivery_above_cents and coalesce(rule.type, 'bairro') = 'km' then
    return jsonb_build_object('fee_cents', 0, 'free_by_store', true,
      'waived_cents', fee + extra + case when rule.rain_extra_on then rule.rain_extra_cents else 0 end,
      'paid_by', st.free_delivery_paid_by);
  end if;
  if rule.rain_extra_on then
    fee := fee + rule.rain_extra_cents;
  end if;
  fee := fee + extra;
  return jsonb_build_object('fee_cents', fee, 'rain', coalesce(rule.rain_extra_on, false), 'neighborhood', nb.name,
                            'surcharge_cents', extra);
end $function$;

-- ------------------------------------------------------------------------------------------------ cupom
-- rules.weekdays: [0..6]; rules.from_time / rules.to_time: "HH:MM" (faixa que termina antes de começar passa da meia-noite)
create function app.coupon_time_ok(rules jsonb, p_city uuid, p_at timestamptz)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  loc timestamp;
  t time;
  f time := nullif(rules->>'from_time', '')::time;
  u time := nullif(rules->>'to_time', '')::time;
  days int[];
  dow int;
begin
  select (p_at at time zone c.time_zone) into loc from public.cities c where c.id = p_city;
  t := loc::time;
  dow := extract(dow from loc)::int;
  if f is not null and u is not null and f <> u then
    if f < u then
      if t < f or t >= u then return false; end if;
    else
      if t < f and t >= u then return false; end if;
      -- depois da meia-noite ainda conta como o dia em que a faixa começou
      if t < u then dow := (dow + 6) % 7; end if;
    end if;
  end if;
  if jsonb_typeof(rules->'weekdays') = 'array' and jsonb_array_length(rules->'weekdays') > 0 then
    select array_agg(x::int) into days from jsonb_array_elements_text(rules->'weekdays') x;
    if not (dow = any (days)) then return false; end if;
  end if;
  return true;
end $$;
revoke all on function app.coupon_time_ok(jsonb, uuid, timestamptz) from public, anon;

CREATE OR REPLACE FUNCTION app.apply_coupon(p_code text, p_store uuid, p_customer uuid, p_subtotal integer, p_fee integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    and (c.profile_id is null or c.profile_id = p_customer)
  order by c.store_id nulls last, c.profile_id nulls last limit 1;

  if cp.id is null or not cp.active then
    return jsonb_build_object('discount_cents', 0, 'error', 'Cupom não encontrado');
  end if;
  if (cp.valid_from is not null and now() < cp.valid_from) or (cp.valid_to is not null and now() > cp.valid_to) then
    return jsonb_build_object('discount_cents', 0, 'error', 'Este cupom está fora da validade');
  end if;
  -- Só para lojas de certos segmentos
  if jsonb_typeof(cp.rules->'segment_ids') = 'array' and jsonb_array_length(cp.rules->'segment_ids') > 0 and not exists (
       select 1 from jsonb_array_elements_text(cp.rules->'segment_ids') g
       where g.value = st.segment_id::text or g.value = any (st.extra_segment_ids::text[])) then
    return jsonb_build_object('discount_cents', 0, 'error', 'Este cupom não vale para esta loja');
  end if;
  -- Só em certos dias e horários
  if not app.coupon_time_ok(cp.rules, st.city_id, now()) then
    return jsonb_build_object('discount_cents', 0, 'error', 'Este cupom não vale neste dia ou horário');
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
                            'store_share_bp', cp.store_share_bp,
                            'store_discount_cents', app.coupon_store_part(discount, cp.store_share_bp),
                            'funded_by', case cp.store_share_bp when 10000 then 'loja' when 0 then 'cidade' else 'dividido' end);
end $function$;

-- As regras do cupom precisam ter o formato certo (vale para o cupom da cidade e para o da loja)
create function app.coupons_rules_guard()
returns trigger language plpgsql set search_path = '' as $$
declare
  x text;
begin
  if new.rules ? 'payment_methods' then
    if jsonb_typeof(new.rules->'payment_methods') <> 'array' then raise exception 'Formas de pagamento do cupom inválidas'; end if;
    for x in select jsonb_array_elements_text(new.rules->'payment_methods') loop
      if x not in ('pix_online', 'cartao_online', 'dinheiro_entrega', 'cartao_entrega') then
        raise exception 'Forma de pagamento do cupom inválida';
      end if;
    end loop;
  end if;
  if new.rules ? 'order_types' then
    if jsonb_typeof(new.rules->'order_types') <> 'array' then raise exception 'Tipo de pedido do cupom inválido'; end if;
    for x in select jsonb_array_elements_text(new.rules->'order_types') loop
      if x not in ('entrega', 'retirada') then raise exception 'Tipo de pedido do cupom inválido'; end if;
    end loop;
  end if;
  if new.rules ? 'weekdays' then
    if jsonb_typeof(new.rules->'weekdays') <> 'array' then raise exception 'Dias do cupom inválidos'; end if;
    for x in select jsonb_array_elements_text(new.rules->'weekdays') loop
      if x !~ '^[0-6]$' then raise exception 'Dias do cupom inválidos'; end if;
    end loop;
  end if;
  if (nullif(new.rules->>'from_time', '') is null) <> (nullif(new.rules->>'to_time', '') is null) then
    raise exception 'Informe o início e o fim do horário do cupom';
  end if;
  if nullif(new.rules->>'from_time', '') is not null and
     (new.rules->>'from_time' !~ '^([01]\d|2[0-3]):[0-5]\d$' or new.rules->>'to_time' !~ '^([01]\d|2[0-3]):[0-5]\d$') then
    raise exception 'Horário do cupom inválido';
  end if;
  if new.rules ? 'segment_ids' then
    if jsonb_typeof(new.rules->'segment_ids') <> 'array' then raise exception 'Segmentos do cupom inválidos'; end if;
    if new.store_id is not null and jsonb_array_length(new.rules->'segment_ids') > 0 then
      raise exception 'Cupom da loja não tem regra de segmento';
    end if;
  end if;
  return new;
end $$;
create trigger coupons_rules_guard before insert or update of rules, store_id on public.coupons
  for each row execute function app.coupons_rules_guard();

-- ------------------------------------------------------------------------------------------------ na hora do pedido
-- Pedido do app: a loja precisa aceitar a forma de pagamento e o tipo; o CPF é exigido se a loja pedir;
-- o cupom precisa valer para a forma de pagamento e para o tipo escolhidos.
create function app.orders_sale_rules()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  st public.stores;
  cp public.coupons;
begin
  if new.source <> 'app' then return new; end if;
  select * into st from public.stores s where s.id = new.store_id;
  if new.type = 'entrega' and not st.accepts_delivery then raise exception 'Esta loja não faz entrega, só retirada no balcão'; end if;
  if new.type = 'retirada' and not st.accepts_pickup then raise exception 'Esta loja não aceita retirada no balcão, só entrega'; end if;
  if not (new.payment_method = any (st.payment_methods)) then
    raise exception 'Esta loja não aceita esta forma de pagamento';
  end if;
  if st.require_cpf and coalesce((select length(p.cpf) from public.profiles p where p.id = new.customer_id), 0) <> 11 then
    raise exception 'Esta loja pede o CPF para fazer o pedido';
  end if;
  if new.coupon_id is not null then
    select * into cp from public.coupons c where c.id = new.coupon_id;
    if jsonb_typeof(cp.rules->'payment_methods') = 'array' and jsonb_array_length(cp.rules->'payment_methods') > 0
       and not (cp.rules->'payment_methods' ? new.payment_method::text) then
      raise exception 'Este cupom não vale para esta forma de pagamento';
    end if;
    if jsonb_typeof(cp.rules->'order_types') = 'array' and jsonb_array_length(cp.rules->'order_types') > 0
       and not (cp.rules->'order_types' ? new.type::text) then
      raise exception '%', case when new.type = 'entrega' then 'Este cupom vale só para retirada no balcão' else 'Este cupom vale só para entrega' end;
    end if;
  end if;
  return new;
end $$;
create trigger orders_sale_rules before insert on public.orders
  for each row execute function app.orders_sale_rules();
