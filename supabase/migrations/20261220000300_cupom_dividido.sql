-- Cupom da operação com divisão do desconto entre loja e app (resposta do Reinaldo, 20/12).
--
-- Cupom criado pela loja: a loja paga 100% do desconto (como já era).
-- Cupom criado pela operação: a divisão é negociada e definida na criação do cupom
-- (store_share_bp = parte da loja, em centésimos de %; o resto é do app).
-- A parte da loja é copiada em cada pedido, então mudar o cupom depois não mexe nos pedidos já feitos.

alter table public.coupons
  add column store_share_bp integer not null default 0 check (store_share_bp between 0 and 10000);
comment on column public.coupons.store_share_bp is
  'Parte do desconto paga pela loja, em centésimos de % (10000 = loja paga tudo, 0 = app paga tudo).';
-- Até aqui, cupom com loja era pago pela loja e cupom da cidade toda era pago pela cidade
update public.coupons set store_share_bp = 10000 where store_id is not null;

alter table public.orders
  add column discount_store_cents integer not null default 0 check (discount_store_cents >= 0);
comment on column public.orders.discount_store_cents is
  'Parte do desconto do cupom paga pela loja neste pedido (cópia no momento da compra). O resto do desconto é do app.';
update public.orders o set discount_store_cents = o.discount_cents
from public.coupons c where c.id = o.coupon_id and c.store_id is not null;

-- Mesma conta de packages/shared/src/coupon.ts
create or replace function app.coupon_store_part(discount integer, share_bp integer)
returns integer language sql immutable set search_path = '' as $$
  select round(greatest(discount, 0) * least(greatest(share_bp, 0), 10000) / 10000.0)::int;
$$;

-- Cupom criado pela loja é sempre 100% da loja; só a cidade define outra divisão
create or replace function app.coupons_share_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if app.is_server() or app.is_city_staff(new.city_id) then return new; end if;
  if tg_op = 'INSERT' then
    new.store_share_bp := 10000;
  elsif new.store_share_bp <> old.store_share_bp then
    raise exception 'A divisão do desconto só a cidade altera';
  end if;
  return new;
end $$;
create trigger coupons_share_guard before insert or update on public.coupons
  for each row execute function app.coupons_share_guard();

-- Cópia da parte da loja no pedido
create or replace function app.orders_discount_snapshot()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.discount_store_cents := case when new.coupon_id is null then 0 else
    app.coupon_store_part(new.discount_cents, (select c.store_share_bp from public.coupons c where c.id = new.coupon_id)) end;
  return new;
end $$;
create trigger orders_discount_snapshot before insert on public.orders
  for each row execute function app.orders_discount_snapshot();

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
                            'store_share_bp', cp.store_share_bp,
                            'store_discount_cents', app.coupon_store_part(discount, cp.store_share_bp),
                            'funded_by', case cp.store_share_bp when 10000 then 'loja' when 0 then 'cidade' else 'dividido' end);
end $$;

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
                 - app.coupon_store_part(discount, coalesce((cpn->>'store_share_bp')::int, 0));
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

-- Divisão do dinheiro do pedido: a loja desconta só a parte dela no cupom
create or replace function app.order_split(o public.orders)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  st public.stores;
  commission int;
  store_share int;
  city_share int;
begin
  select * into st from public.stores where id = o.store_id;
  commission := round(o.subtotal_cents * app.commission_bp_for(st, o.source) / 10000.0)::int;
  store_share := o.subtotal_cents - commission - o.discount_store_cents;
  store_share := greatest(0, least(store_share, o.total_cents));
  city_share := o.total_cents - store_share;
  return jsonb_build_object('commission_cents', commission, 'store_cents', store_share, 'city_cents', city_share,
                            'store_wallet', st.gateway_account_id);
end $$;

create or replace function public.city_marketing(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  since timestamptz := now() - interval '30 days';
begin
  perform app.require_city_staff(city);
  return jsonb_build_object(
    'coupons', (select coalesce(jsonb_agg(x order by x.active desc, x.created_at desc), '[]') from (
      select c.id, c.code, c.title, c.type, c.value, c.rules, c.valid_from, c.valid_to, c.usage_limit, c.active, c.created_at,
             c.store_id, s.name as store_name, c.store_share_bp,
             (select count(*) from public.orders o where o.coupon_id = c.id and app.is_sale(o.status)) as uses,
             (select coalesce(sum(o.discount_cents), 0) from public.orders o where o.coupon_id = c.id and app.is_sale(o.status)) as discount_cents,
             (select coalesce(sum(o.discount_store_cents), 0) from public.orders o where o.coupon_id = c.id and app.is_sale(o.status)) as discount_store_cents,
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
  share int := coalesce((data->>'store_share_bp')::int, 0);
begin
  perform app.require_city_admin(city);
  if new_code !~ '^[A-Z0-9]{3,20}$' then raise exception 'O código precisa ter de 3 a 20 letras ou números, sem espaço'; end if;
  if t = 'valor' and v <= 0 then raise exception 'Informe o valor do desconto'; end if;
  if t = 'percentual' and (v <= 0 or v > 10000) then raise exception 'O percentual precisa ser de 1%% a 100%%'; end if;
  if share < 0 or share > 10000 then raise exception 'A parte da loja no desconto precisa ser de 0%% a 100%%'; end if;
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
    insert into public.coupons (city_id, store_id, store_share_bp, code, title, type, value, rules, valid_from, valid_to, usage_limit, active)
    values (city, st, share, new_code, nullif(trim(data->>'title'), ''), t, case when t = 'frete_gratis' then 0 else v end,
            coalesce(data->'rules', '{}'), (data->>'valid_from')::timestamptz, (data->>'valid_to')::timestamptz,
            nullif(data->>'usage_limit', '')::int, coalesce((data->>'active')::boolean, true))
    returning id into cid;
  else
    update public.coupons c set store_id = st, store_share_bp = share, code = new_code, title = nullif(trim(data->>'title'), ''), type = t,
      value = case when t = 'frete_gratis' then 0 else v end, rules = coalesce(data->'rules', '{}'),
      valid_from = (data->>'valid_from')::timestamptz, valid_to = (data->>'valid_to')::timestamptz,
      usage_limit = nullif(data->>'usage_limit', '')::int, active = coalesce((data->>'active')::boolean, true)
    where c.id = cid and c.city_id = city;
    if not found then raise exception 'Cupom não encontrado'; end if;
  end if;
  return cid;
end $$;

-- A parte da loja no desconto não muda depois que o pedido foi feito
create or replace function app.orders_discount_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.discount_store_cents <> old.discount_store_cents and not app.is_server() then
    raise exception 'Valores do pedido só podem ser alterados pelo servidor';
  end if;
  return new;
end $$;
create trigger orders_discount_guard before update on public.orders
  for each row execute function app.orders_discount_guard();
