-- Lote 8 da conferência final: relatórios detalhados que faltavam (inventário do Mais Delivery, docs/09).
-- Para a cidade e para a loja, no mesmo formato:
--   options     opções, adicionais e sabores mais vendidos (do que foi copiado no pedido)
--   hours       pedidos por dia da semana e hora (fuso de Brasília)
--   customers   clientes mais fiéis (nome curto; sem telefone nem endereço)
--   coupons     resultado de cada cupom no período e no período anterior de mesmo tamanho
--   months      vendas dos últimos 12 meses e do mesmo mês no ano anterior
-- Só leitura. Nenhuma regra de dinheiro muda.

create function app.reports_detail(p_city uuid, p_store uuid, from_day date, to_day date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  t0 timestamptz := (from_day::timestamp at time zone 'America/Sao_Paulo');
  t1 timestamptz := ((to_day + 1)::timestamp at time zone 'America/Sao_Paulo');
  len int := to_day - from_day + 1;
  p0 timestamptz := ((from_day - len)::timestamp at time zone 'America/Sao_Paulo');
  m0 date := (date_trunc('month', (now() at time zone 'America/Sao_Paulo')) - interval '11 months')::date;
begin
  if from_day is null or to_day is null or to_day < from_day then raise exception 'Período inválido'; end if;
  if to_day - from_day > 92 then raise exception 'Escolha um período de até 3 meses'; end if;

  return (
    with o as materialized (
      select o.id, o.store_id, o.customer_id, o.total_cents, o.discount_cents, o.discount_store_cents, o.coupon_id, o.created_at
      from public.orders o
      where o.city_id = p_city and (p_store is null or o.store_id = p_store)
        and o.created_at >= t0 and o.created_at < t1 and app.is_sale(o.status)
    ),
    prev as materialized (
      select o.coupon_id, o.discount_cents, o.total_cents
      from public.orders o
      where o.city_id = p_city and (p_store is null or o.store_id = p_store)
        and o.created_at >= p0 and o.created_at < t0 and app.is_sale(o.status) and o.coupon_id is not null
    ),
    m as materialized (
      select (date_trunc('month', o.created_at at time zone 'America/Sao_Paulo'))::date as month, o.total_cents
      from public.orders o
      where o.city_id = p_city and (p_store is null or o.store_id = p_store) and app.is_sale(o.status)
        and o.created_at >= ((m0 - interval '12 months')::timestamp at time zone 'America/Sao_Paulo')
    )
    select jsonb_build_object(
      'options', (select coalesce(jsonb_agg(d order by d.quantity desc, d.option), '[]') from (
          select coalesce(nullif(op->>'group', ''), 'Opções') as "group", coalesce(op->>'name', 'Opção') as option, s.name as store,
            sum(i.quantity)::int as quantity, coalesce(sum(i.quantity * coalesce((op->>'price_cents')::int, 0)), 0)::int as extra_cents
          from o join public.order_items i on i.order_id = o.id
          join public.stores s on s.id = o.store_id
          cross join lateral jsonb_array_elements(case when jsonb_typeof(i.options_snapshot) = 'array' then i.options_snapshot else '[]'::jsonb end) op
          group by 1, 2, 3 order by 4 desc limit 200) d),
      'hours', (select coalesce(jsonb_agg(d order by d.weekday, d.hour), '[]') from (
          select extract(dow from o.created_at at time zone 'America/Sao_Paulo')::int as weekday,
            extract(hour from o.created_at at time zone 'America/Sao_Paulo')::int as hour,
            count(*)::int as orders, coalesce(sum(o.total_cents), 0)::int as sold_cents
          from o group by 1, 2) d),
      'customers', (select coalesce(jsonb_agg(d order by d.orders desc, d.sold_cents desc), '[]') from (
          select coalesce(p.full_name, 'Cliente') as name, count(*)::int as orders, coalesce(sum(o.total_cents), 0)::int as sold_cents,
            max(o.created_at) as last_at
          from o left join public.profiles p on p.id = o.customer_id
          group by o.customer_id, p.full_name order by 2 desc, 3 desc limit 50) d),
      'coupons', (select coalesce(jsonb_agg(d order by d.orders desc, d.code), '[]') from (
          select c.code, c.title, c.store_id is not null as store_coupon,
            count(o.id)::int as orders, coalesce(sum(o.discount_cents), 0)::int as discount_cents,
            coalesce(sum(o.total_cents), 0)::int as sold_cents,
            (select count(*) from prev where prev.coupon_id = c.id)::int as prev_orders,
            (select coalesce(sum(prev.discount_cents), 0) from prev where prev.coupon_id = c.id)::int as prev_discount_cents,
            (select coalesce(sum(prev.total_cents), 0) from prev where prev.coupon_id = c.id)::int as prev_sold_cents
          from public.coupons c
          left join o on o.coupon_id = c.id
          where c.id in (select coupon_id from o where coupon_id is not null union select coupon_id from prev)
          group by c.id, c.code, c.title, c.store_id) d),
      'months', (select coalesce(jsonb_agg(d order by d.month), '[]') from (
          select g.month::date as month,
            (select count(*) from m where m.month = g.month)::int as orders,
            (select coalesce(sum(m.total_cents), 0) from m where m.month = g.month)::int as sold_cents,
            (select count(*) from m where m.month = (g.month - interval '12 months')::date)::int as prev_year_orders,
            (select coalesce(sum(m.total_cents), 0) from m where m.month = (g.month - interval '12 months')::date)::int as prev_year_sold_cents
          from generate_series(m0, m0 + interval '11 months', interval '1 month') g(month)) d)
    )
  );
end $$;
revoke all on function app.reports_detail(uuid, uuid, date, date) from public, anon, authenticated;

create function public.city_reports_detail(city uuid, from_day date, to_day date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_city_staff(city) then raise exception 'Sem permissão nesta cidade'; end if;
  return app.reports_detail(city, null, from_day, to_day);
end $$;

-- A loja vê só os próprios números; precisa da tela "numeros" liberada (o dono sempre tem).
create function public.store_reports_detail(store uuid, from_day date, to_day date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  c uuid;
begin
  select s.city_id into c from public.stores s where s.id = store;
  if c is null or not (app.store_can(store, 'numeros') or app.is_city_staff(c)) then
    raise exception 'Sem permissão nesta loja';
  end if;
  return app.reports_detail(c, store, from_day, to_day);
end $$;

revoke all on function public.city_reports_detail(uuid, date, date), public.store_reports_detail(uuid, date, date) from public, anon;
grant execute on function public.city_reports_detail(uuid, date, date), public.store_reports_detail(uuid, date, date) to authenticated;
