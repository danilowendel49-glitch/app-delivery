-- Dashboard da cidade refeito (22/12, pedido do Danilo: "muito simples, com cara de IA").
-- Referências: Uber Eats Manager (vendas, operação e clientes com comparação e recomendações),
-- iFood Portal do Parceiro (pedidos por dia e horário, mais vendidos, avaliações, cancelamentos),
-- Stripe e Shopify (gráfico principal com o período anterior pontilhado e indicadores com mini gráfico).
--
-- city_dashboard (antiga) continua igual. Esta função traz o que faltava para a tela nova:
-- série do período (atual × anterior), mapa de calor dia × hora, pedidos em andamento agora,
-- clientes novos × que voltaram, lojas com comparação, mais vendidos, notas, formas de pagamento,
-- origem do pedido e motivos de cancelamento. Só números da cidade, sem dado pessoal.

create or replace function public.city_dashboard_more(city uuid, period text default '7d')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  tz text := 'America/Sao_Paulo';
  today date := app.sp_day(now());
  step interval;
  shift interval;
  n int;
  start_local timestamp;
  from_ts timestamptz;
  to_ts timestamptz;
  prev_from timestamptz;
  prev_to timestamptz;
  result jsonb;
begin
  perform app.require_city_staff(city);
  if period not in ('hoje', '7d', 'mes', 'ano') then period := '7d'; end if;

  -- Cada período vira "baldes": horas de hoje, dias da semana/mês ou meses do ano
  case period
    when 'hoje' then step := interval '1 hour'; shift := interval '7 days'; n := 24; start_local := today::timestamp;
    when 'mes' then step := interval '1 day'; shift := interval '1 month';
      start_local := date_trunc('month', today::timestamp);
      n := extract(day from (start_local + interval '1 month' - interval '1 day'))::int;
    when 'ano' then step := interval '1 month'; shift := interval '12 months'; n := 12;
      start_local := date_trunc('month', today::timestamp) - interval '11 months';
    else step := interval '1 day'; shift := interval '7 days'; n := 7; start_local := (today - 6)::timestamp;
  end case;
  from_ts := start_local at time zone tz;
  to_ts := now();
  prev_from := (start_local - shift) at time zone tz;
  prev_to := prev_from + (to_ts - from_ts);

  with win as (
    select o.id, o.store_id, o.customer_id, o.status, o.type, o.source, o.payment_method, o.total_cents, o.commission_cents,
           o.cancel_reason, o.address_snapshot->>'neighborhood' as hood, o.created_at,
           (o.created_at at time zone tz) as local_at, app.is_sale(o.status) as sale,
           o.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado') as cancelled
    from public.orders o
    where o.city_id = city and o.created_at >= least(prev_from, from_ts) and o.created_at <= to_ts
  ), cur as (
    select * from win where created_at >= from_ts
  ), prev as (
    select * from win where created_at >= prev_from and created_at < prev_to
  ), buckets as (
    select g.i, start_local + step * g.i as b0, start_local + step * (g.i + 1) as b1
    from generate_series(0, n - 1) g(i)
  )
  select jsonb_build_object(
    'period', period,
    -- Série principal: cada balde com o atual e o mesmo balde do período anterior
    'series', (select jsonb_agg(jsonb_build_object(
        'at', to_char(b.b0, 'YYYY-MM-DD"T"HH24:MI'),
        'sold', coalesce(c.sold, 0), 'orders', coalesce(c.orders, 0), 'commission', coalesce(c.commission, 0),
        'prev_sold', coalesce(p.sold, 0), 'prev_orders', coalesce(p.orders, 0), 'prev_commission', coalesce(p.commission, 0),
        'future', b.b0 > (now() at time zone tz)) order by b.i)
      from buckets b
      left join lateral (select sum(total_cents) as sold, count(*) as orders, sum(commission_cents) as commission
                         from win w where w.sale and w.local_at >= b.b0 and w.local_at < b.b1) c on true
      left join lateral (select sum(total_cents) as sold, count(*) as orders, sum(commission_cents) as commission
                         from win w where w.sale and w.local_at >= b.b0 - shift and w.local_at < b.b1 - shift) p on true),
    -- Mapa de calor: pedidos das últimas 4 semanas por dia da semana (0 = segunda) e hora
    'heat', (select jsonb_agg(row_vals order by d) from (
        select d.d, (select jsonb_agg(coalesce(h.cnt, 0) order by hh.h) from generate_series(0, 23) hh(h)
                      left join (select extract(hour from o.created_at at time zone tz)::int as h, count(*) as cnt
                                 from public.orders o
                                 where o.city_id = city and app.is_sale(o.status) and o.created_at >= now() - interval '28 days'
                                   and (extract(isodow from o.created_at at time zone tz)::int - 1) = d.d
                                 group by 1) h on h.h = hh.h) as row_vals
        from generate_series(0, 6) d(d)) x),
    -- Agora: pedidos abertos por etapa e o mais antigo em aberto
    'live', (select jsonb_build_object(
        'na_loja', count(*) filter (where o.status = 'enviado_loja'),
        'preparando', count(*) filter (where o.status in ('aceito', 'em_preparo')),
        'prontos', count(*) filter (where o.status = 'pronto'),
        'a_caminho', count(*) filter (where o.status = 'coletado'),
        'oldest_min', round(max(extract(epoch from now() - o.created_at) / 60)),
        'today_sold', (select coalesce(sum(t.total_cents), 0) from public.orders t where t.city_id = city and app.is_sale(t.status) and app.sp_day(t.created_at) = today),
        'today_orders', (select count(*) from public.orders t where t.city_id = city and app.is_sale(t.status) and app.sp_day(t.created_at) = today),
        'last_week_same_time', (select coalesce(sum(t.total_cents), 0) from public.orders t where t.city_id = city and app.is_sale(t.status)
                                 and t.created_at >= (today - 7)::timestamp at time zone tz and t.created_at < now() - interval '7 days'))
      from public.orders o
      where o.city_id = city and o.status in ('enviado_loja', 'aceito', 'em_preparo', 'pronto', 'coletado')
        and coalesce(o.scheduled_for, o.created_at) <= now() + interval '30 minutes'),
    -- Clientes: quem comprou no período, quantos foi a primeira vez
    'customers', (select jsonb_build_object(
        'total', count(*), 'new', count(*) filter (where first_at >= from_ts),
        'prev_total', (select count(distinct customer_id) from prev where sale))
      from (select c.customer_id, (select min(o.created_at) from public.orders o where o.customer_id = c.customer_id
                                   and o.city_id = city and app.is_sale(o.status)) as first_at
            from cur c where c.sale group by c.customer_id) x),
    -- Lojas com o período anterior, nota e cancelamentos
    'stores', (select coalesce(jsonb_agg(x order by x.cents desc), '[]') from (
        select s.name, coalesce(c.cents, 0) as cents, coalesce(c.orders, 0) as orders, coalesce(p.cents, 0) as prev_cents,
               coalesce(c.cancelled, 0) as cancelled,
               (select round(avg(r.store_rating)::numeric, 1) from public.reviews r
                 where r.store_id = s.id and not r.hidden and r.store_rating is not null and r.created_at >= now() - interval '90 days') as rating
        from public.stores s
        left join (select store_id, sum(total_cents) filter (where sale) as cents, count(*) filter (where sale) as orders,
                          count(*) filter (where cancelled) as cancelled from cur group by store_id) c on c.store_id = s.id
        left join (select store_id, sum(total_cents) as cents from prev where sale group by store_id) p on p.store_id = s.id
        where s.city_id = city and (c.orders > 0 or c.cancelled > 0 or p.cents > 0)
        order by coalesce(c.cents, 0) desc limit 8) x),
    'neighborhoods', (select coalesce(jsonb_agg(x order by x.orders desc), '[]') from (
        select c.hood as name, count(*) as orders,
               (select count(*) from prev p where p.sale and p.type = 'entrega' and p.hood is not distinct from c.hood) as prev_orders
        from cur c where c.sale and c.type = 'entrega' group by c.hood order by 2 desc limit 6) x),
    'products', (select coalesce(jsonb_agg(x order by x.qty desc), '[]') from (
        select i.product_snapshot->>'name' as name, s.name as store, sum(i.quantity) as qty, sum(i.total_cents) as cents
        from cur c join public.order_items i on i.order_id = c.id join public.stores s on s.id = c.store_id
        where c.sale group by 1, 2 order by 3 desc, 4 desc limit 5) x),
    'rating', (select jsonb_build_object('avg', round(avg(r.store_rating)::numeric, 1), 'count', count(r.store_rating),
                                         'partner_avg', round(avg(r.partner_rating)::numeric, 1),
                                         'low', count(*) filter (where r.store_rating <= 2))
      from public.reviews r where r.city_id = city and not r.hidden and r.created_at >= from_ts),
    'payments', (select coalesce(jsonb_object_agg(m, jsonb_build_object('orders', orders, 'cents', cents)), '{}') from (
        select payment_method::text as m, count(*) as orders, sum(total_cents) as cents from cur where sale group by 1) x),
    'sources', (select coalesce(jsonb_object_agg(source, orders), '{}') from (
        select source, count(*) as orders from cur where sale group by 1) x),
    'cancel_reasons', (select coalesce(jsonb_agg(x order by x.orders desc), '[]') from (
        select coalesce(nullif(trim(regexp_replace(cancel_reason, '^Central:\s*', '')), ''), 'Sem motivo') as reason, count(*) as orders
        from cur where cancelled group by 1 order by 2 desc limit 4) x)
  ) into result;
  return result;
end $$;

revoke execute on function public.city_dashboard_more(uuid, text) from public, anon;
grant execute on function public.city_dashboard_more(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Painel da rede: o mesmo jeito de olhar, somando todas as cidades
-- (30 dias × 30 dias antes, mapa de calor, cidades lado a lado, lojas que mais vendem na rede, agora)
-- ---------------------------------------------------------------------------
create or replace function public.network_dashboard_more()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  tz text := 'America/Sao_Paulo';
  today date := app.sp_day(now());
  start_local timestamp := (app.sp_day(now()) - 29)::timestamp;
  from_ts timestamptz := (app.sp_day(now()) - 29)::timestamp at time zone 'America/Sao_Paulo';
  prev_from timestamptz := (app.sp_day(now()) - 59)::timestamp at time zone 'America/Sao_Paulo';
  result jsonb;
begin
  if not app.is_network_admin() then raise exception 'Só a conta da rede acessa o painel da rede'; end if;

  with win as (
    select o.id, o.city_id, o.store_id, o.status, o.total_cents, o.commission_cents, o.created_at,
           (o.created_at at time zone tz) as local_at, app.is_sale(o.status) as sale,
           o.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado') as cancelled
    from public.orders o where o.created_at >= prev_from
  ), cur as (select * from win where created_at >= from_ts)
  select jsonb_build_object(
    'series', (select jsonb_agg(jsonb_build_object(
        'at', to_char(start_local + make_interval(days => g.i), 'YYYY-MM-DD"T"HH24:MI'),
        'sold', coalesce(c.sold, 0), 'orders', coalesce(c.orders, 0), 'commission', coalesce(c.commission, 0),
        'prev_sold', coalesce(p.sold, 0), 'prev_orders', coalesce(p.orders, 0), 'prev_commission', coalesce(p.commission, 0), 'future', false) order by g.i)
      from generate_series(0, 29) g(i)
      left join lateral (select sum(total_cents) as sold, count(*) as orders, sum(commission_cents) as commission from win w
                         where w.sale and w.local_at >= start_local + make_interval(days => g.i) and w.local_at < start_local + make_interval(days => g.i + 1)) c on true
      left join lateral (select sum(total_cents) as sold, count(*) as orders, sum(commission_cents) as commission from win w
                         where w.sale and w.local_at >= start_local + make_interval(days => g.i - 30) and w.local_at < start_local + make_interval(days => g.i - 29)) p on true),
    'totals', (select jsonb_build_object(
        'sold', coalesce(sum(total_cents) filter (where sale), 0), 'orders', count(*) filter (where sale),
        'commission', coalesce(sum(commission_cents) filter (where sale), 0), 'cancelled', count(*) filter (where cancelled),
        'prev_sold', (select coalesce(sum(total_cents), 0) from win w where w.sale and w.created_at >= prev_from and w.created_at < from_ts),
        'prev_orders', (select count(*) from win w where w.sale and w.created_at >= prev_from and w.created_at < from_ts),
        'prev_commission', (select coalesce(sum(commission_cents), 0) from win w where w.sale and w.created_at >= prev_from and w.created_at < from_ts))
      from cur),
    'heat', (select jsonb_agg(row_vals order by d) from (
        select d.d, (select jsonb_agg(coalesce(h.cnt, 0) order by hh.h) from generate_series(0, 23) hh(h)
                      left join (select extract(hour from o.created_at at time zone tz)::int as h, count(*) as cnt from public.orders o
                                 where app.is_sale(o.status) and o.created_at >= now() - interval '28 days'
                                   and (extract(isodow from o.created_at at time zone tz)::int - 1) = d.d group by 1) h on h.h = hh.h) as row_vals
        from generate_series(0, 6) d(d)) x),
    'cities', (select coalesce(jsonb_agg(x order by x.cents desc), '[]') from (
        select c.id, c.name, c.state, c.status,
               coalesce(sum(w.total_cents) filter (where w.sale and w.created_at >= from_ts), 0) as cents,
               coalesce(sum(w.total_cents) filter (where w.sale and w.created_at < from_ts), 0) as prev_cents,
               count(*) filter (where w.sale and w.created_at >= from_ts) as orders,
               count(*) filter (where w.cancelled and w.created_at >= from_ts) as cancelled,
               (select round(avg(r.store_rating)::numeric, 1) from public.reviews r where r.city_id = c.id and not r.hidden and r.created_at >= from_ts) as rating
        from public.cities c left join win w on w.city_id = c.id
        group by c.id, c.name, c.state, c.status) x),
    'stores', (select coalesce(jsonb_agg(x order by x.cents desc), '[]') from (
        select s.name, ci.name as city, sum(c.total_cents) as cents, count(*) as orders,
               (select coalesce(sum(p.total_cents), 0) from win p where p.sale and p.store_id = s.id and p.created_at < from_ts) as prev_cents
        from cur c join public.stores s on s.id = c.store_id join public.cities ci on ci.id = s.city_id
        where c.sale group by s.id, s.name, ci.name order by 3 desc limit 6) x),
    'live', (select jsonb_build_object(
        'na_loja', count(*) filter (where o.status = 'enviado_loja'),
        'preparando', count(*) filter (where o.status in ('aceito', 'em_preparo')),
        'prontos', count(*) filter (where o.status = 'pronto'),
        'a_caminho', count(*) filter (where o.status = 'coletado'),
        'oldest_min', round(max(extract(epoch from now() - o.created_at) / 60)))
      from public.orders o where o.status in ('enviado_loja', 'aceito', 'em_preparo', 'pronto', 'coletado')
        and coalesce(o.scheduled_for, o.created_at) <= now() + interval '30 minutes')
  ) into result;
  return result;
end $$;

revoke execute on function public.network_dashboard_more() from public, anon;
grant execute on function public.network_dashboard_more() to authenticated;
