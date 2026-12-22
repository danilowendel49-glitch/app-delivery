-- Lote E: vender mais. Só funções de leitura para a loja, mais o cupom de "volte a pedir".
-- Nada aqui muda valor de pedido. O cupom de volta é pago pela loja (store_share_bp = 10000).

-- ------------------------------------------------------------------------------------------------ saúde da loja
create or replace function public.store_health(store uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  since timestamptz := now() - interval '30 days';
  s public.stores;
  total int; cancelled int; late int; timed int; issues int;
  accept_min numeric; prep_min numeric; rating numeric; reviews int;
  cancel_pct numeric; late_pct numeric; issue_pct numeric; score int;
begin
  if not app.can_edit_store(store, 'numeros') then raise exception 'Sem acesso a esta loja'; end if;
  select * into s from public.stores where id = store;

  select count(*), count(*) filter (where o.status in ('cancelado_loja', 'recusado'))
  into total, cancelled
  from public.orders o
  where o.store_id = store and o.created_at >= since and o.status not in ('criado', 'aguardando_pagamento');

  -- Preparo: do aceite até o pronto. Atrasado = passou do prazo da loja em mais de 10 minutos.
  select count(*), count(*) filter (where x.ready - x.accepted > make_interval(mins => s.prep_minutes + 10)),
         round(avg(extract(epoch from (x.ready - x.accepted)) / 60)::numeric, 0),
         round(avg(extract(epoch from (x.accepted - x.sent)) / 60) filter (where x.sent is not null and x.accepted > x.sent)::numeric, 1)
  into timed, late, prep_min, accept_min
  from (select app.status_at(o.id, 'enviado_loja') as sent, app.status_at(o.id, 'aceito') as accepted, app.status_at(o.id, 'pronto') as ready
        from public.orders o where o.store_id = store and o.created_at >= since) x
  where x.accepted is not null and x.ready is not null and x.ready > x.accepted;

  select count(*) into issues from public.order_issues i where i.store_id = store and i.created_at >= since;
  select round(avg(r.store_rating), 1), count(*) into rating, reviews
  from public.reviews r where r.store_id = store and r.store_rating is not null and r.created_at >= since;

  cancel_pct := case when total > 0 then round(100.0 * cancelled / total, 1) else 0 end;
  late_pct := case when timed > 0 then round(100.0 * late / timed, 1) else 0 end;
  issue_pct := case when total > 0 then round(100.0 * issues / total, 1) else 0 end;
  -- Nota de 0 a 100. Só aparece com pelo menos 5 pedidos no período.
  if total >= 5 then
    score := greatest(0, round(100
      - least(40, cancel_pct * 2)
      - least(25, late_pct * 0.5)
      - least(10, issue_pct)
      - case when rating is null then 0 else least(25, (5 - rating) * 10) end)::int);
  end if;
  return jsonb_build_object('days', 30, 'orders', total, 'score', score,
    'cancel_pct', cancel_pct, 'cancelled', cancelled,
    'late_pct', late_pct, 'prep_min', prep_min, 'prep_goal_min', s.prep_minutes - s.busy_extra_minutes,
    'accept_min', accept_min, 'issues', issues, 'issue_pct', issue_pct,
    'rating', rating, 'reviews', reviews);
end $$;
revoke execute on function public.store_health(uuid) from public, anon;
grant execute on function public.store_health(uuid) to authenticated;

-- ------------------------------------------------------------------------------------------------ primeiros passos
create or replace function public.store_first_steps(store uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  s public.stores;
begin
  if not (app.store_can(store, 'pedidos') or app.store_can(store, 'dados') or app.is_city_staff(app.store_city(store))) then
    raise exception 'Sem acesso a esta loja';
  end if;
  select * into s from public.stores where id = store;
  return jsonb_build_object(
    'logo', s.logo_url is not null,
    'cover', s.cover_url is not null,
    'hours', exists (select 1 from public.store_hours h where h.store_id = store),
    'products', (select count(*) from public.products p where p.store_id = store and p.active),
    'photos', (select count(*) from public.products p where p.store_id = store and p.active and p.photo_url is not null),
    'pix_key', s.pix_key is not null,
    'printed', exists (select 1 from public.print_jobs j where j.store_id = store and j.printed_at is not null),
    'first_order', exists (select 1 from public.orders o where o.store_id = store and o.status = 'entregue'));
end $$;
revoke execute on function public.store_first_steps(uuid) from public, anon;
grant execute on function public.store_first_steps(uuid) to authenticated;

-- ------------------------------------------------------------------------------------------------ de onde vêm os clientes
create or replace function public.store_customer_origin(store uuid, days int default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(days, 30), 365)));
begin
  if not app.can_edit_store(store, 'numeros') then raise exception 'Sem acesso a esta loja'; end if;
  return jsonb_build_object(
    'neighborhoods', (select coalesce(jsonb_agg(t order by t.orders desc, t.name), '[]') from (
        select coalesce(o.address_snapshot->>'neighborhood', 'Retirada no balcão') as name, count(*)::int as orders,
               sum(o.subtotal_cents)::int as cents, count(distinct o.customer_id)::int as customers
        from public.orders o
        where o.store_id = store and o.status = 'entregue' and o.created_at >= since
        group by 1 order by 2 desc, 1 limit 12) t),
    -- novo = o primeiro pedido entregue dele nesta loja caiu dentro do período
    'new_customers', (select count(*)::int from (
        select o.customer_id from public.orders o where o.store_id = store and o.status = 'entregue' and o.customer_id is not null
        group by 1 having min(o.created_at) >= since) n),
    'returning_customers', (select count(*)::int from (
        select o.customer_id from public.orders o where o.store_id = store and o.status = 'entregue' and o.customer_id is not null
        group by 1 having min(o.created_at) < since and max(o.created_at) >= since) r),
    'repeat_orders', (select count(*)::int from public.orders o
        where o.store_id = store and o.status = 'entregue' and o.created_at >= since and exists (
          select 1 from public.orders b where b.store_id = store and b.customer_id = o.customer_id and b.status = 'entregue' and b.created_at < o.created_at)));
end $$;
revoke execute on function public.store_customer_origin(uuid, int) from public, anon;
grant execute on function public.store_customer_origin(uuid, int) to authenticated;

-- ------------------------------------------------------------------------------------------------ clientes sumidos
-- Quem já comprou na loja e parou: último pedido entregue há 30, 60 ou 90 dias. A loja vê só o primeiro nome.
create or replace function app.store_lost(store uuid)
returns table (customer_id uuid, last_at timestamptz, orders int, bucket int)
language sql stable security definer set search_path = '' as $$
  select x.customer_id, x.last_at, x.orders,
         case when x.last_at < now() - interval '90 days' then 90 when x.last_at < now() - interval '60 days' then 60 else 30 end
  from (select o.customer_id, max(o.created_at) as last_at, count(*)::int as orders
        from public.orders o where o.store_id = store and o.status = 'entregue' and o.customer_id is not null group by 1) x
  where x.last_at < now() - interval '30 days';
$$;

create or replace function public.store_lost_customers(store uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can_edit_store(store, 'cupons') then raise exception 'Sem acesso a esta loja'; end if;
  return (select coalesce(jsonb_agg(b order by b.bucket), '[]') from (
    select g.bucket,
           count(l.customer_id)::int as customers,
           count(l.customer_id) filter (where p.marketing_consent)::int as reachable,
           count(l.customer_id) filter (where exists (
             select 1 from public.coupons c where c.store_id = store and c.profile_id = l.customer_id and c.active
               and c.rules->>'origin' = 'volta' and (c.valid_to is null or c.valid_to > now())))::int as with_coupon,
           coalesce((select jsonb_agg(jsonb_build_object('name', split_part(trim(coalesce(pp.full_name, 'Cliente')), ' ', 1), 'orders', t.orders,
                       'last_at', t.last_at) order by t.orders desc)
             from (select * from app.store_lost(store) z where z.bucket = g.bucket order by z.orders desc limit 8) t
             left join public.profiles pp on pp.id = t.customer_id), '[]') as top
    from (values (30), (60), (90)) g(bucket)
    left join app.store_lost(store) l on l.bucket = g.bucket
    left join public.profiles p on p.id = l.customer_id
    group by g.bucket) b);
end $$;
revoke execute on function public.store_lost_customers(uuid) from public, anon;
grant execute on function public.store_lost_customers(uuid) to authenticated;

-- Cupom "volte a pedir": um cupom pessoal para cada cliente sumido que aceita receber promoções.
-- Pago pela loja, vale só nela, um uso, e não repete enquanto o anterior estiver valendo.
create or replace function public.store_winback_coupon(store uuid, bucket int, percent int, valid_days int default 7)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.stores;
  c record;
  new_code text;
  made int := 0;
  skipped int := 0;
  until timestamptz;
begin
  if not app.can_edit_store(store, 'cupons') then raise exception 'Sem acesso a esta loja'; end if;
  if bucket not in (30, 60, 90) then raise exception 'Escolha 30, 60 ou 90 dias'; end if;
  if percent is null or percent < 5 or percent > 50 then raise exception 'O desconto vai de 5%% a 50%%'; end if;
  if valid_days is null or valid_days < 1 or valid_days > 30 then raise exception 'A validade vai de 1 a 30 dias'; end if;
  select * into s from public.stores where id = store;
  until := now() + make_interval(days => valid_days);

  for c in
    select l.customer_id, p.marketing_consent from app.store_lost(store) l join public.profiles p on p.id = l.customer_id
    where l.bucket = store_winback_coupon.bucket
  loop
    if not c.marketing_consent or exists (
      select 1 from public.coupons k where k.store_id = store and k.profile_id = c.customer_id and k.active
        and k.rules->>'origin' = 'volta' and (k.valid_to is null or k.valid_to > now())) then
      skipped := skipped + 1;
      continue;
    end if;
    loop
      new_code := 'VOLTA' || upper(encode(extensions.gen_random_bytes(3), 'hex'));
      begin
        insert into public.coupons (city_id, store_id, code, title, type, value, rules, valid_from, valid_to, usage_limit, active, profile_id, store_share_bp)
        values (s.city_id, store, new_code, percent || '% para você voltar · ' || s.name, 'percentual', percent * 100, -- percentual é guardado em centésimos de %
                jsonb_build_object('per_customer_limit', 1, 'origin', 'volta'), now(), until, 1, true, c.customer_id, 10000);
        exit;
      exception when unique_violation then null;
      end;
    end loop;
    made := made + 1;
    -- Aviso no celular de quem tem o app instalado (a fila de mensagens cuida do envio)
    if exists (select 1 from public.push_tokens t where t.profile_id = c.customer_id and t.target = 'cliente') then
      insert into public.campaign_sends (campaign_id, city_id, profile_id, channel, message, ref)
      values (null, s.city_id, c.customer_id, 'push',
              s.name || ' sentiu sua falta: ' || percent || '% de desconto no próximo pedido, por ' || valid_days || ' dias.',
              format('volta:%s:%s', store, app.sp_day(now())))
      on conflict (profile_id, ref) where campaign_id is null do nothing;
    end if;
  end loop;
  return jsonb_build_object('created', made, 'skipped', skipped, 'valid_to', until);
end $$;
revoke execute on function public.store_winback_coupon(uuid, int, int, int) from public, anon;
grant execute on function public.store_winback_coupon(uuid, int, int, int) to authenticated;
