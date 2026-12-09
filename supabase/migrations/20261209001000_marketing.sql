-- Etapa 9: marketing e automações.
-- Cupons e banners geridos pela cidade, cashback em carteira (por loja), indique e ganhe,
-- campanhas automáticas por gatilho (push e WhatsApp) e carrinho abandonado.

-- ---------------------------------------------------------------------------
-- Estrutura
-- ---------------------------------------------------------------------------
alter table public.coupons
  add column title text,
  add column profile_id uuid references public.profiles (id) on delete cascade,
  add column created_at timestamptz not null default now();
comment on column public.coupons.profile_id is 'Cupom pessoal (só esta pessoa usa). Nulo = qualquer cliente da cidade.';
comment on column public.coupons.rules is
  'min_order_cents, first_order_only, per_customer_limit, max_discount_cents, show_in_app (aparece em "Meus cupons")';
create unique index if not exists coupons_city_code_idx on public.coupons (city_id, upper(code)) where store_id is null;

alter table public.banners
  alter column image_url drop not null,
  add column title text,
  add column subtitle text,
  add column cta_label text,
  add column store_id uuid references public.stores (id) on delete set null,
  add column coupon_code text,
  add column created_at timestamptz not null default now();

alter table public.stores add column cashback_bp integer not null default 0 check (cashback_bp between 0 and 2000);
comment on column public.stores.cashback_bp is 'Cashback ao cliente em centésimos de % do subtotal (500 = 5%). Pago pela cidade.';

alter table public.orders
  add column cashback_used_cents integer not null default 0 check (cashback_used_cents >= 0),
  add column cashback_earn_cents integer not null default 0 check (cashback_earn_cents >= 0);
alter table public.orders drop constraint orders_check;
alter table public.orders add constraint orders_check
  check (total_cents = subtotal_cents + delivery_fee_cents + service_fee_cents - discount_cents - cashback_used_cents);

alter table public.profiles
  add column referral_code text unique,
  add column referred_by uuid references public.profiles (id) on delete set null;

alter table public.campaigns
  add column title text,
  add column last_run_at timestamptz,
  add column created_at timestamptz not null default now(),
  add constraint campaigns_trigger_check
    check (trigger in ('manual', 'sumido', 'carrinho', 'aniversario', 'chuva', 'dia_fraco'));
comment on column public.campaigns.schedule is 'dia_fraco: {"weekdays": [1,2], "hour": 18}. sumido: {"days": 15}. carrinho: {"minutes": 20}.';

-- Envios (um por pessoa por ocasião; o "ref" impede mandar duas vezes a mesma coisa)
create table public.campaign_sends (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  city_id uuid not null references public.cities (id),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  channel public.campaign_channel not null,
  message text not null,
  ref text not null,
  status text not null default 'pendente' check (status in ('pendente', 'enviado', 'simulado', 'sem_contato', 'falhou')),
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (campaign_id, profile_id, ref)
);
create index on public.campaign_sends (status) where status = 'pendente';
create index on public.campaign_sends (city_id, created_at);
alter table public.campaign_sends enable row level security;
create policy campaign_sends_select on public.campaign_sends for select to authenticated using (app.is_city_staff(city_id));

-- Aparelhos para push (Expo)
create table public.push_tokens (
  token text primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  platform text not null default 'android',
  updated_at timestamptz not null default now()
);
create index on public.push_tokens (profile_id);
alter table public.push_tokens enable row level security;
create policy push_tokens_own on public.push_tokens for select to authenticated using (profile_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Indique e ganhe: código de cada pessoa
-- ---------------------------------------------------------------------------
create or replace function app.new_referral_code(name text)
returns text language plpgsql volatile set search_path = '' as $$
declare
  base text := upper(left(regexp_replace(translate(coalesce(split_part(trim(name), ' ', 1), ''),
    'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ', 'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC'), '[^A-Za-z]', '', 'g'), 6));
  code text;
begin
  if length(base) < 3 then base := 'AMIGO'; end if;
  loop
    code := base || lpad((floor(random() * 1000))::int::text, 3, '0');
    exit when not exists (select 1 from public.profiles p where p.referral_code = code);
  end loop;
  return code;
end $$;

create or replace function app.profiles_referral()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.referral_code := coalesce(new.referral_code, app.new_referral_code(new.full_name));
    return new;
  end if;
  if not app.is_server() and (new.referral_code is distinct from old.referral_code or new.referred_by is distinct from old.referred_by) then
    raise exception 'Este dado não pode ser alterado por aqui';
  end if;
  return new;
end $$;
create trigger profiles_referral before insert or update on public.profiles
  for each row execute function app.profiles_referral();

do $$
begin
  perform app.as_server();
  update public.profiles set referral_code = app.new_referral_code(full_name) where referral_code is null;
end $$;

-- ---------------------------------------------------------------------------
-- Carteira do cliente (cashback e indicação). Saldo por cidade.
-- ---------------------------------------------------------------------------
create or replace function app.customer_balance(p uuid, city uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce(sum(w.amount_cents), 0)::int from public.wallet_entries w
  where w.owner_type = 'cliente' and w.owner_id = p and w.city_id = city;
$$;

create or replace function app.customer_credit(p uuid, city uuid, kind text, cents integer, ord uuid, ref text)
returns void language sql volatile security definer set search_path = '' as $$
  insert into public.wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, order_id, week, ref)
  select city, 'cliente', p, kind, cents, ord, app.week_of(now()), ref
  where cents <> 0
  on conflict (owner_type, owner_id, kind, ref) where ref is not null do nothing;
$$;

-- ---------------------------------------------------------------------------
-- Cupom: agora também cupom pessoal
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
    and (c.profile_id is null or c.profile_id = p_customer)
  order by c.store_id nulls last, c.profile_id nulls last limit 1;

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
-- Resumo do pedido: cashback para usar e para ganhar.
-- O saldo usado sai da parte da cidade (comissão + entrega), nunca da parte da loja.
-- ---------------------------------------------------------------------------
drop function public.quote_order(uuid, public.order_type, uuid, jsonb, text);
drop function app.build_quote(uuid, public.order_type, uuid, jsonb, text);

create or replace function app.build_quote(p_store uuid, p_type public.order_type, p_address uuid, p_items jsonb, p_coupon text,
  p_use_cashback boolean default false)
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
  store_share int;
  balance int := 0;
  usable int := 0;
  used int := 0;
  earn int;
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

  -- Parte da loja (não pode diminuir com o saldo de cashback)
  store_share := subtotal - round(subtotal * st.commission_bp / 10000.0)::int
                 - case when cpn->>'funded_by' = 'loja' then discount else 0 end;
  balance := greatest(0, app.customer_balance(uid, st.city_id));
  usable := greatest(0, least(balance, subtotal + fee_cents + service - discount - greatest(store_share, 0)));
  if p_use_cashback then used := usable; end if;
  earn := round(greatest(0, subtotal - discount) * st.cashback_bp / 10000.0)::int;

  return jsonb_build_object(
    'store_id', p_store, 'type', p_type,
    'items', priced->'items',
    'subtotal_cents', subtotal,
    'delivery_fee_cents', fee_cents,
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
end $$;

create or replace function public.quote_order(store uuid, type public.order_type, address uuid, items jsonb, coupon text default null,
  use_cashback boolean default false)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.build_quote(store, type, address, items, coupon, use_cashback);
$$;
revoke execute on function public.quote_order(uuid, public.order_type, uuid, jsonb, text, boolean) from public, anon;
grant execute on function public.quote_order(uuid, public.order_type, uuid, jsonb, text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Cashback e indicação quando o pedido é entregue; saldo de volta se cancelar
-- ---------------------------------------------------------------------------
create or replace function app.orders_marketing()
returns trigger language plpgsql security definer set search_path = '' as $$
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
    end if;
  elsif new.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado') and new.cashback_used_cents > 0 then
    perform app.customer_credit(new.customer_id, new.city_id, 'cashback_devolvido', new.cashback_used_cents, new.id,
                                'cashback_devolvido:' || new.id);
  end if;
  return new;
end $$;
create trigger orders_marketing after update of status on public.orders
  for each row execute function app.orders_marketing();

-- ---------------------------------------------------------------------------
-- Fazer o pedido (agora com "usar meu saldo")
-- ---------------------------------------------------------------------------
drop function public.place_order(uuid, public.order_type, uuid, jsonb, public.payment_method, text, integer, text, uuid, text, text);
create or replace function public.place_order(
  store uuid, type public.order_type, address uuid, items jsonb, payment_method public.payment_method,
  coupon text default null, change_for_cents integer default null, notes text default null,
  client_key uuid default null, full_name text default null, cpf text default null, use_cashback boolean default false)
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

  -- Uma pessoa por vez gasta o próprio saldo (dois pedidos ao mesmo tempo não usam o mesmo cashback)
  perform pg_advisory_xact_lock(hashtext('carteira:' || uid::text));

  q := app.build_quote(store, type, address, items, coupon, coalesce(use_cashback, false));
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
    payment_method, change_for_cents, notes, coupon_id, client_key)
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
    (q->'coupon'->>'coupon_id')::uuid, client_key)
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

  update public.orders set status = (case when online then 'aguardando_pagamento' else 'enviado_loja' end)::public.order_status
  where id = o.id returning * into o;

  delete from public.carts c where c.profile_id = uid and c.store_id = st.id;

  return jsonb_build_object('order_id', o.id, 'number', o.number, 'status', o.status, 'needs_payment', online);
end $$;
revoke execute on function public.place_order(uuid, public.order_type, uuid, jsonb, public.payment_method, text, integer, text, uuid, text, text, boolean) from public, anon;
grant execute on function public.place_order(uuid, public.order_type, uuid, jsonb, public.payment_method, text, integer, text, uuid, text, text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Cliente: carteira, indicação, cupons, aparelho para push
-- ---------------------------------------------------------------------------
create or replace function public.my_wallet()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
          and o.status not in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado'))),
    'marketing_consent', prof.marketing_consent,
    'birth_date', prof.birth_date);
end $$;

-- Usar o código de um amigo (só antes do primeiro pedido)
create or replace function public.apply_referral(code text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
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
  perform app.customer_credit(uid, city, 'indicacao_boas_vindas', bonus, null, 'boas_vindas:' || uid);
  return jsonb_build_object('bonus_cents', bonus, 'friend', split_part(coalesce(friend.full_name, 'seu amigo'), ' ', 1));
end $$;

create or replace function public.register_push_token(token text, platform text default 'android')
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or length(coalesce(token, '')) < 10 then return; end if;
  insert into public.push_tokens (token, profile_id, platform, updated_at)
  values (token, (select auth.uid()), coalesce(platform, 'android'), now())
  on conflict (token) do update set profile_id = excluded.profile_id, platform = excluded.platform, updated_at = now();
end $$;

-- ---------------------------------------------------------------------------
-- Campanhas: o relógio do banco separa quem recebe; a função enviar-mensagens manda
-- ---------------------------------------------------------------------------
create or replace function app.render_message(tpl text, prof public.profiles, extra jsonb default '{}')
returns text language sql stable set search_path = '' as $$
  select replace(replace(replace(tpl,
    '{nome}', coalesce(nullif(split_part(trim(coalesce(prof.full_name, '')), ' ', 1), ''), 'cliente')),
    '{loja}', coalesce(extra->>'loja', '')),
    '{cupom}', coalesce(extra->>'cupom', ''));
$$;

-- Quem pode receber: aceitou receber novidades e é desta cidade
create or replace function app.queue_send(c public.campaigns, prof public.profiles, ref text, extra jsonb default '{}')
returns integer language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
  n int;
begin
  insert into public.campaign_sends (campaign_id, city_id, profile_id, channel, message, ref)
  values (c.id, c.city_id, prof.id, c.channel,
          app.render_message(c.message, prof, extra || jsonb_build_object('cupom', coalesce(
            (select cp.code from public.coupons cp where cp.id = c.coupon_id), ''))), queue_send.ref)
  on conflict (campaign_id, profile_id, ref) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function app.run_campaign(c public.campaigns, manual boolean default false)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  n int := 0;
  rec record;
  pr public.profiles;
  local_now timestamp := now() at time zone 'America/Sao_Paulo';
begin
  if c.trigger = 'manual' then
    if not manual then return 0; end if;
    for pr in select p.* from public.profiles p where p.city_id = c.city_id and p.marketing_consent loop
      n := n + app.queue_send(c, pr, 'manual:' || to_char(local_now, 'YYYY-MM-DD HH24:MI'));
    end loop;

  elsif c.trigger = 'carrinho' then
    -- Sacola parada há X minutos (até 3 h), sem pedido depois disso
    for rec in
      select p as prof, ct.id as cart_id, ct.updated_at as cart_at, s.name as store_name
      from public.carts ct join public.profiles p on p.id = ct.profile_id join public.stores s on s.id = ct.store_id
      where ct.city_id = c.city_id and p.marketing_consent and jsonb_array_length(ct.items) > 0
        and ct.updated_at < now() - make_interval(mins => coalesce((c.schedule->>'minutes')::int, 20))
        and ct.updated_at > now() - interval '3 hours'
        and not exists (select 1 from public.orders o where o.customer_id = p.id and o.created_at > ct.updated_at)
    loop
      n := n + app.queue_send(c, rec.prof,
        'carrinho:' || rec.cart_id || ':' || floor(extract(epoch from rec.cart_at))::bigint, jsonb_build_object('loja', rec.store_name));
    end loop;

  elsif c.trigger = 'sumido' then
    -- Último pedido entregue há mais de X dias (uma vez por "sumiço")
    for rec in
      select p as prof, last.id as last_order
      from public.profiles p
      cross join lateral (select o.id, o.created_at from public.orders o where o.customer_id = p.id and o.status = 'entregue'
                          order by o.created_at desc limit 1) last
      where p.city_id = c.city_id and p.marketing_consent
        and last.created_at < now() - make_interval(days => coalesce((c.schedule->>'days')::int, 15))
    loop
      n := n + app.queue_send(c, rec.prof, 'sumido:' || rec.last_order);
    end loop;

  elsif c.trigger = 'aniversario' then
    if extract(hour from local_now) < 9 then return 0; end if;
    for pr in select p.* from public.profiles p
      where p.city_id = c.city_id and p.marketing_consent and p.birth_date is not null
        and to_char(p.birth_date, 'MM-DD') = to_char(local_now, 'MM-DD')
    loop
      n := n + app.queue_send(c, pr, 'aniversario:' || to_char(local_now, 'YYYY'));
    end loop;

  elsif c.trigger = 'chuva' then
    -- Quando a cidade liga o adicional de chuva
    if app.rain_bonus(c.city_id) = 0 then return 0; end if;
    for pr in select p.* from public.profiles p where p.city_id = c.city_id and p.marketing_consent loop
      n := n + app.queue_send(c, pr, 'chuva:' || (select ci.rules->>'rain_until' from public.cities ci where ci.id = c.city_id));
    end loop;

  elsif c.trigger = 'dia_fraco' then
    if not (extract(isodow from local_now)::int in (select jsonb_array_elements_text(coalesce(c.schedule->'weekdays', '[1,2]'))::int)
            and extract(hour from local_now)::int >= coalesce((c.schedule->>'hour')::int, 18)) then
      return 0;
    end if;
    for pr in select p.* from public.profiles p where p.city_id = c.city_id and p.marketing_consent loop
      n := n + app.queue_send(c, pr, 'dia_fraco:' || to_char(local_now, 'YYYY-MM-DD'));
    end loop;
  end if;

  update public.campaigns set last_run_at = now() where id = c.id;
  return n;
end $$;

create or replace function app.run_campaigns()
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  c public.campaigns;
  n int := 0;
begin
  for c in select * from public.campaigns where active and trigger <> 'manual' loop
    n := n + app.run_campaign(c);
  end loop;
  return n;
end $$;

select cron.schedule('campanhas', '*/5 * * * *', 'select app.run_campaigns()');

-- A função enviar-mensagens roda a cada minuto quando há envio na fila (mesmo cofre da etapa 5)
select cron.schedule('enviar-mensagens', '* * * * *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/enviar-mensagens',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{}'::jsonb)
  where exists (select 1 from vault.decrypted_secrets where name = 'project_url')
    and exists (select 1 from vault.decrypted_secrets where name = 'cron_secret')
    and exists (select 1 from public.campaign_sends where status = 'pendente');
$job$);

-- Contatos dos envios pendentes (só para a função do servidor)
create or replace function public.pending_sends(max integer default 200)
returns table (id uuid, channel public.campaign_channel, message text, phone text, tokens text[])
language sql stable security definer set search_path = '' as $$
  select s.id, s.channel, s.message, p.phone,
         array(select t.token from public.push_tokens t where t.profile_id = s.profile_id)
  from public.campaign_sends s join public.profiles p on p.id = s.profile_id
  where s.status = 'pendente' order by s.created_at limit max;
$$;
revoke execute on function public.pending_sends(integer) from public, anon, authenticated;
grant execute on function public.pending_sends(integer) to service_role;

-- ---------------------------------------------------------------------------
-- Painel da cidade: cupons, banners, campanhas, cashback e indicação
-- ---------------------------------------------------------------------------
create or replace function public.city_marketing(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  since timestamptz := now() - interval '30 days';
begin
  perform app.require_city_staff(city);
  return jsonb_build_object(
    'coupons', (select coalesce(jsonb_agg(x order by x.active desc, x.created_at desc), '[]') from (
      select c.id, c.code, c.title, c.type, c.value, c.rules, c.valid_from, c.valid_to, c.usage_limit, c.active, c.created_at,
             c.store_id, s.name as store_name,
             (select count(*) from public.orders o where o.coupon_id = c.id and app.is_sale(o.status)) as uses,
             (select coalesce(sum(o.discount_cents), 0) from public.orders o where o.coupon_id = c.id and app.is_sale(o.status)) as discount_cents,
             (select coalesce(sum(o.total_cents), 0) from public.orders o where o.coupon_id = c.id and app.is_sale(o.status)) as sales_cents
      from public.coupons c left join public.stores s on s.id = c.store_id
      where c.city_id = city and c.profile_id is null) x),
    'banners', (select coalesce(jsonb_agg(to_jsonb(b) || jsonb_build_object('store_name', s.name) order by b.active desc, b.position), '[]')
      from public.banners b left join public.stores s on s.id = b.store_id where b.city_id = city),
    'campaigns', (select coalesce(jsonb_agg(x order by x.created_at), '[]') from (
      select c.id, c.title, c.trigger, c.channel, c.message, c.coupon_id, cp.code as coupon_code, c.schedule, c.active, c.last_run_at, c.created_at,
             (select count(*) from public.campaign_sends s where s.campaign_id = c.id and s.created_at > since) as sent_30d,
             (select count(*) from public.campaign_sends s where s.campaign_id = c.id and s.status = 'pendente') as pending,
             (select count(distinct o.id) from public.campaign_sends s join public.orders o on o.customer_id = s.profile_id
                and o.created_at between s.created_at and s.created_at + interval '48 hours' and app.is_sale(o.status)
              where s.campaign_id = c.id and s.created_at > since) as orders_48h
      from public.campaigns c left join public.coupons cp on cp.id = c.coupon_id where c.city_id = city) x),
    'audience', (select count(*) from public.profiles p where p.city_id = city and p.marketing_consent),
    'stores', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'cashback_bp', s.cashback_bp) order by s.name), '[]')
      from public.stores s where s.city_id = city and s.status = 'ativa'),
    'cashback', jsonb_build_object(
      'given_30d', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w where w.city_id = city and w.owner_type = 'cliente'
        and w.kind in ('cashback', 'indicacao', 'indicacao_boas_vindas') and w.created_at > since),
      'used_30d', (select coalesce(-sum(w.amount_cents), 0) from public.wallet_entries w where w.city_id = city and w.owner_type = 'cliente'
        and w.kind in ('cashback_usado') and w.created_at > since)
        - (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w where w.city_id = city and w.owner_type = 'cliente'
        and w.kind = 'cashback_devolvido' and w.created_at > since),
      'open_balance', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w where w.city_id = city and w.owner_type = 'cliente')),
    'referral', jsonb_build_object(
      'reward_cents', app.city_rule(city, 'referral_reward_cents', 1000),
      'friend_cents', app.city_rule(city, 'referral_friend_cents', 1000),
      'signups_30d', (select count(*) from public.wallet_entries w where w.city_id = city and w.kind = 'indicacao_boas_vindas' and w.created_at > since),
      'converted_30d', (select count(*) from public.wallet_entries w where w.city_id = city and w.kind = 'indicacao' and w.created_at > since)),
    'is_admin', app.is_city_admin(city));
end $$;

create or replace function public.city_save_coupon(city uuid, data jsonb)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  cid uuid := nullif(data->>'id', '')::uuid;
  new_code text := upper(regexp_replace(coalesce(data->>'code', ''), '\s', '', 'g'));
  t public.coupon_type := (data->>'type')::public.coupon_type;
  v int := coalesce((data->>'value')::int, 0);
  st uuid := nullif(data->>'store_id', '')::uuid;
begin
  perform app.require_city_admin(city);
  if new_code !~ '^[A-Z0-9]{3,20}$' then raise exception 'O código precisa ter de 3 a 20 letras ou números, sem espaço'; end if;
  if t = 'valor' and v <= 0 then raise exception 'Informe o valor do desconto'; end if;
  if t = 'percentual' and (v <= 0 or v > 10000) then raise exception 'O percentual precisa ser de 1%% a 100%%'; end if;
  if st is not null and not exists (select 1 from public.stores s where s.id = st and s.city_id = city) then
    raise exception 'Loja não encontrada nesta cidade';
  end if;
  if exists (select 1 from public.coupons c where c.city_id = city and upper(c.code) = new_code and c.profile_id is null
             and c.id is distinct from cid and c.store_id is not distinct from st) then
    raise exception 'Já existe um cupom com este código';
  end if;
  if (data->>'valid_to') is not null and (data->>'valid_from') is not null and (data->>'valid_to')::timestamptz <= (data->>'valid_from')::timestamptz then
    raise exception 'O fim da validade precisa ser depois do início';
  end if;

  if cid is null then
    insert into public.coupons (city_id, store_id, code, title, type, value, rules, valid_from, valid_to, usage_limit, active)
    values (city, st, new_code, nullif(trim(data->>'title'), ''), t, case when t = 'frete_gratis' then 0 else v end,
            coalesce(data->'rules', '{}'), (data->>'valid_from')::timestamptz, (data->>'valid_to')::timestamptz,
            nullif(data->>'usage_limit', '')::int, coalesce((data->>'active')::boolean, true))
    returning id into cid;
  else
    update public.coupons c set store_id = st, code = new_code, title = nullif(trim(data->>'title'), ''), type = t,
      value = case when t = 'frete_gratis' then 0 else v end, rules = coalesce(data->'rules', '{}'),
      valid_from = (data->>'valid_from')::timestamptz, valid_to = (data->>'valid_to')::timestamptz,
      usage_limit = nullif(data->>'usage_limit', '')::int, active = coalesce((data->>'active')::boolean, true)
    where c.id = cid and c.city_id = city;
    if not found then raise exception 'Cupom não encontrado'; end if;
  end if;
  return cid;
end $$;

create or replace function public.city_save_banner(city uuid, data jsonb)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  bid uuid := nullif(data->>'id', '')::uuid;
  st uuid := nullif(data->>'store_id', '')::uuid;
begin
  perform app.require_city_admin(city);
  if nullif(trim(data->>'title'), '') is null and nullif(data->>'image_url', '') is null then
    raise exception 'Coloque um título ou uma imagem';
  end if;
  if st is not null and not exists (select 1 from public.stores s where s.id = st and s.city_id = city) then
    raise exception 'Loja não encontrada nesta cidade';
  end if;
  if bid is null then
    insert into public.banners (city_id, title, subtitle, cta_label, image_url, store_id, coupon_code, link, starts_at, ends_at, position, active)
    values (city, nullif(trim(data->>'title'), ''), nullif(trim(data->>'subtitle'), ''), nullif(trim(data->>'cta_label'), ''),
            nullif(data->>'image_url', ''), st, nullif(upper(trim(data->>'coupon_code')), ''), nullif(trim(data->>'link'), ''),
            (data->>'starts_at')::timestamptz, (data->>'ends_at')::timestamptz,
            coalesce((data->>'position')::int, (select coalesce(max(b.position), 0) + 1 from public.banners b where b.city_id = city)),
            coalesce((data->>'active')::boolean, true))
    returning id into bid;
  else
    update public.banners b set title = nullif(trim(data->>'title'), ''), subtitle = nullif(trim(data->>'subtitle'), ''),
      cta_label = nullif(trim(data->>'cta_label'), ''), image_url = nullif(data->>'image_url', ''), store_id = st,
      coupon_code = nullif(upper(trim(data->>'coupon_code')), ''), link = nullif(trim(data->>'link'), ''),
      starts_at = (data->>'starts_at')::timestamptz, ends_at = (data->>'ends_at')::timestamptz,
      position = coalesce((data->>'position')::int, b.position), active = coalesce((data->>'active')::boolean, true)
    where b.id = bid and b.city_id = city;
    if not found then raise exception 'Banner não encontrado'; end if;
  end if;
  return bid;
end $$;

create or replace function public.city_save_campaign(city uuid, data jsonb)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  cid uuid := nullif(data->>'id', '')::uuid;
  cp uuid := nullif(data->>'coupon_id', '')::uuid;
  msg text := trim(coalesce(data->>'message', ''));
begin
  perform app.require_city_admin(city);
  if length(msg) < 10 then raise exception 'Escreva a mensagem (pelo menos 10 letras)'; end if;
  if length(msg) > 500 then raise exception 'A mensagem pode ter até 500 letras'; end if;
  if cp is not null and not exists (select 1 from public.coupons c where c.id = cp and c.city_id = city) then
    raise exception 'Cupom não encontrado nesta cidade';
  end if;
  if (data->>'trigger') not in ('manual', 'sumido', 'carrinho', 'aniversario', 'chuva', 'dia_fraco') then
    raise exception 'Escolha quando a mensagem sai';
  end if;
  if cid is null then
    insert into public.campaigns (city_id, title, trigger, channel, message, coupon_id, schedule, active)
    values (city, nullif(trim(data->>'title'), ''), data->>'trigger', (data->>'channel')::public.campaign_channel, msg, cp,
            coalesce(data->'schedule', '{}'), coalesce((data->>'active')::boolean, true))
    returning id into cid;
  else
    update public.campaigns c set title = nullif(trim(data->>'title'), ''), trigger = data->>'trigger',
      channel = (data->>'channel')::public.campaign_channel, message = msg, coupon_id = cp,
      schedule = coalesce(data->'schedule', '{}'), active = coalesce((data->>'active')::boolean, true)
    where c.id = cid and c.city_id = city;
    if not found then raise exception 'Campanha não encontrada'; end if;
  end if;
  return cid;
end $$;

-- Mandar agora (campanha manual ou teste de qualquer uma)
create or replace function public.city_send_campaign(campaign uuid)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  c public.campaigns;
begin
  select * into c from public.campaigns where id = campaign;
  if c.id is null then raise exception 'Campanha não encontrada'; end if;
  perform app.require_city_admin(c.city_id);
  if c.trigger <> 'manual' then raise exception 'Esta campanha sai sozinha; só as manuais são enviadas na hora'; end if;
  return app.run_campaign(c, true);
end $$;

create or replace function public.city_set_store_cashback(store uuid, bp integer)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  c uuid := app.store_city(store);
begin
  perform app.require_city_admin(c);
  if bp < 0 or bp > 2000 then raise exception 'O cashback pode ser de 0%% a 20%%'; end if;
  update public.stores set cashback_bp = bp where id = store;
end $$;

create or replace function public.city_set_referral(city uuid, reward_cents integer, friend_cents integer)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app.require_city_admin(city);
  if reward_cents < 0 or reward_cents > 5000 or friend_cents < 0 or friend_cents > 5000 then
    raise exception 'Os valores da indicação vão de R$ 0,00 a R$ 50,00';
  end if;
  update public.cities set rules = rules || jsonb_build_object('referral_reward_cents', reward_cents, 'referral_friend_cents', friend_cents)
  where id = city;
end $$;

-- Imagens dos banners (públicas). Caminho: <id da cidade>/<arquivo>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('banners', 'banners', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
create policy banners_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'banners' and app.is_city_staff(app.path_owner(name)));
create policy banners_update on storage.objects for update to authenticated
  using (bucket_id = 'banners' and app.is_city_staff(app.path_owner(name)));
create policy banners_delete on storage.objects for delete to authenticated
  using (bucket_id = 'banners' and app.is_city_staff(app.path_owner(name)));

-- ---------------------------------------------------------------------------
-- Permissões
-- ---------------------------------------------------------------------------
do $$
declare
  f text;
begin
  foreach f in array array['my_wallet()', 'apply_referral(text)', 'register_push_token(text, text)', 'city_marketing(uuid)',
                           'city_save_coupon(uuid, jsonb)', 'city_save_banner(uuid, jsonb)', 'city_save_campaign(uuid, jsonb)',
                           'city_send_campaign(uuid)', 'city_set_store_cashback(uuid, integer)', 'city_set_referral(uuid, integer, integer)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke execute on function app.run_campaigns() from public, anon, authenticated;
revoke execute on function app.customer_credit(uuid, uuid, text, integer, uuid, text) from public, anon, authenticated;
