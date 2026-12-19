-- Inventário do Mais Delivery, primeira leva: comissão separada para pedido lançado,
-- números da loja, lista de clientes da cidade e equipe da loja.

-- ---------------------------------------------------------------------------
-- Comissão do pedido lançado (telefone/WhatsApp), por loja
-- ---------------------------------------------------------------------------
alter table public.stores
  add column launched_commission_bp integer check (launched_commission_bp between 0 and 10000);
comment on column public.stores.launched_commission_bp is
  'Comissão dos pedidos lançados pela central ou pela loja, em centésimos de %. Nulo = a mesma comissão do app.';

-- Qual comissão vale para um pedido desta loja, conforme a origem
create or replace function app.commission_bp_for(s public.stores, src text)
returns integer language sql immutable set search_path = '' as $$
  select case when src <> 'app' and s.launched_commission_bp is not null then s.launched_commission_bp else s.commission_bp end;
$$;

create or replace function app.orders_commission_snapshot()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.commission_cents := round(new.subtotal_cents
    * (select app.commission_bp_for(s, new.source) from public.stores s where s.id = new.store_id) / 10000.0)::int;
  return new;
end $$;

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
  commission := round(o.subtotal_cents * app.commission_bp_for(st, o.source) / 10000.0)::int;
  store_funded := exists (select 1 from public.coupons c where c.id = o.coupon_id and c.store_id is not null);
  store_share := o.subtotal_cents - commission - case when store_funded then o.discount_cents else 0 end;
  store_share := greatest(0, least(store_share, o.total_cents));
  city_share := o.total_cents - store_share;
  return jsonb_build_object('commission_cents', commission, 'store_cents', store_share, 'city_cents', city_share,
                            'store_wallet', st.gateway_account_id);
end $$;

-- A loja não muda a própria comissão (nem a do lançado)
create or replace function app.stores_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.city_id <> old.city_id and not app.is_network_admin() and not app.is_server() then
    raise exception 'Só a rede pode mudar a loja de cidade';
  end if;
  if not app.is_server() and not app.is_city_staff(old.city_id) and (
       new.commission_bp <> old.commission_bp or new.status <> old.status
       or new.launched_commission_bp is distinct from old.launched_commission_bp
       or new.gateway_account_id is distinct from old.gateway_account_id or new.rating is distinct from old.rating) then
    raise exception 'Comissão, situação e conta de pagamento da loja só a cidade altera';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Números da loja (dashboard do painel da loja)
-- ---------------------------------------------------------------------------
create or replace function public.store_dashboard(store uuid, days integer default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  since timestamptz := now() - make_interval(days => greatest(1, least(days, 365)));
  prev timestamptz := now() - make_interval(days => 2 * greatest(1, least(days, 365)));
  result jsonb;
begin
  if not app.can_manage_store(store) then raise exception 'Sem acesso a esta loja'; end if;
  select jsonb_build_object(
    'sold_cents', coalesce(sum(o.subtotal_cents) filter (where o.status = 'entregue' and o.created_at >= since), 0),
    'sold_prev_cents', coalesce(sum(o.subtotal_cents) filter (where o.status = 'entregue' and o.created_at < since), 0),
    'orders', count(*) filter (where o.status = 'entregue' and o.created_at >= since),
    'orders_prev', count(*) filter (where o.status = 'entregue' and o.created_at < since),
    'cancelled', count(*) filter (where o.status::text like 'cancelado%' and o.created_at >= since),
    'commission_cents', coalesce(sum(o.commission_cents) filter (where o.status = 'entregue' and o.created_at >= since), 0)
  ) into result
  from public.orders o where o.store_id = store and o.created_at >= prev;

  return result || jsonb_build_object(
    'top_products', (select coalesce(jsonb_agg(t order by t.qty desc, t.name), '[]') from (
        select i.product_snapshot->>'name' as name, sum(i.quantity)::int as qty, sum(i.total_cents)::int as cents
        from public.order_items i join public.orders o on o.id = i.order_id
        where o.store_id = store and o.status = 'entregue' and o.created_at >= since
        group by 1 order by 2 desc, 1 limit 10) t),
    'top_customers', (select coalesce(jsonb_agg(t order by t.orders desc, t.cents desc), '[]') from (
        select p.full_name as name, count(*)::int as orders, sum(o.subtotal_cents)::int as cents
        from public.orders o join public.profiles p on p.id = o.customer_id
        where o.store_id = store and o.status = 'entregue' and o.created_at >= since
        group by p.id, p.full_name order by 2 desc, 3 desc limit 10) t),
    'by_day', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'cents', coalesce(x.cents, 0), 'orders', coalesce(x.n, 0)) order by d.day), '[]')
        from generate_series(app.sp_day(now()) - (least(greatest(days, 1), 31) - 1), app.sp_day(now()), interval '1 day') as d(day)
        left join (select app.sp_day(o.created_at) as day, sum(o.subtotal_cents)::int as cents, count(*)::int as n
                   from public.orders o where o.store_id = store and o.status = 'entregue' and o.created_at >= since group by 1) x
          on x.day = d.day::date),
    'rating', (select round(avg(r.store_rating), 1) from public.reviews r where r.store_id = store and r.store_rating is not null),
    'reviews', (select count(*) from public.reviews r where r.store_id = store and r.store_rating is not null));
end $$;
revoke all on function public.store_dashboard(uuid, integer) from public, anon;
grant execute on function public.store_dashboard(uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Clientes da cidade (lista com filtros)
-- ---------------------------------------------------------------------------
create or replace function public.city_customers(city uuid, search text default null, filter text default 'todos', page integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
  q text := nullif(trim(coalesce(search, '')), '');
begin
  if not app.is_city_staff(city) then raise exception 'Sem acesso a esta cidade'; end if;
  with base as (
    select p.id, p.full_name, p.phone, p.created_at,
           count(o.id) filter (where o.status = 'entregue')::int as orders,
           coalesce(sum(o.total_cents) filter (where o.status = 'entregue'), 0)::int as spent_cents,
           max(o.created_at) filter (where o.status = 'entregue') as last_order_at,
           count(o.id) filter (where o.status::text like 'cancelado%')::int as cancelled
    from public.profiles p
    left join public.orders o on o.customer_id = p.id and o.city_id = city
    -- Quem já pediu na cidade entra sempre; quem só se cadastrou entra se não for da equipe (loja, entregador, cidade)
    where o.id is not null
       or (p.city_id = city and not exists (select 1 from public.user_roles r where r.profile_id = p.id and r.role <> 'cliente'))
    group by p.id
  ), filtered as (
    select * from base b
    where (q is null or b.full_name ilike '%' || q || '%' or b.phone ilike '%' || regexp_replace(q, '\D', '', 'g') || '%' and regexp_replace(q, '\D', '', 'g') <> '')
      and case filter
        when 'sem_pedido' then b.orders = 0
        when 'novos' then b.created_at >= now() - interval '30 days'
        when 'sumidos' then b.orders > 0 and b.last_order_at < now() - interval '30 days'
        when 'fieis' then b.orders >= 5
        else true end
  )
  select jsonb_build_object(
    'total', (select count(*) from filtered),
    'counts', (select jsonb_build_object(
        'todos', count(*), 'sem_pedido', count(*) filter (where orders = 0),
        'novos', count(*) filter (where created_at >= now() - interval '30 days'),
        'sumidos', count(*) filter (where orders > 0 and last_order_at < now() - interval '30 days'),
        'fieis', count(*) filter (where orders >= 5)) from base),
    'rows', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from (
        select * from filtered order by last_order_at desc nulls last, created_at desc
        limit 50 offset greatest(page, 0) * 50) t)
  ) into result;
  return result;
end $$;
revoke all on function public.city_customers(uuid, text, text, integer) from public, anon;
grant execute on function public.city_customers(uuid, text, text, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Equipe da loja: o dono vê, adiciona pelo telefone e remove funcionários
-- ---------------------------------------------------------------------------
create or replace function public.store_team(store uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (app.is_store_owner(store) or app.is_city_staff(app.store_city(store))) then
    raise exception 'Só o dono da loja vê a equipe';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('role_id', r.id, 'profile_id', p.id, 'name', p.full_name, 'phone', p.phone,
                                                       'role', r.role, 'since', r.created_at) order by r.role, p.full_name), '[]')
          from public.user_roles r join public.profiles p on p.id = r.profile_id
          where r.store_id = store and r.role in ('loja_dono', 'loja_funcionario'));
end $$;
revoke all on function public.store_team(uuid) from public, anon;
grant execute on function public.store_team(uuid) to authenticated;

create or replace function public.store_add_staff(store uuid, phone text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  digits text := regexp_replace(coalesce(phone, ''), '\D', '', 'g');
  target public.profiles;
begin
  if not (app.is_store_owner(store) or app.is_city_admin(app.store_city(store))) then
    raise exception 'Só o dono da loja adiciona funcionários';
  end if;
  if length(digits) < 10 then raise exception 'Informe o telefone com DDD'; end if;
  select * into target from public.profiles p
  where regexp_replace(coalesce(p.phone, ''), '\D', '', 'g') like '%' || right(digits, 11) limit 1;
  if target.id is null then
    raise exception 'Não achei ninguém com esse telefone. Peça para a pessoa entrar no app uma vez e tente de novo.';
  end if;
  if exists (select 1 from public.user_roles r where r.profile_id = target.id and r.store_id = store) then
    raise exception 'Essa pessoa já está na equipe';
  end if;
  insert into public.user_roles (profile_id, role, city_id, store_id)
  values (target.id, 'loja_funcionario', app.store_city(store), store);
  return jsonb_build_object('name', target.full_name);
end $$;
revoke all on function public.store_add_staff(uuid, text) from public, anon;
grant execute on function public.store_add_staff(uuid, text) to authenticated;

create or replace function public.store_remove_staff(role_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.user_roles;
begin
  select * into r from public.user_roles where id = role_id;
  if r.id is null or r.role <> 'loja_funcionario' then raise exception 'Só dá para remover funcionários'; end if;
  if not (app.is_store_owner(r.store_id) or app.is_city_admin(r.city_id)) then
    raise exception 'Só o dono da loja remove funcionários';
  end if;
  delete from public.user_roles where id = role_id;
end $$;
revoke all on function public.store_remove_staff(uuid) from public, anon;
grant execute on function public.store_remove_staff(uuid) to authenticated;
