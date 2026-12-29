-- Painel da rede (29/12): um período só para todas as telas, escolhido no topo.
-- 1) As contas da rede aceitam from_day e to_day (sem nada = 30 dias, como antes).
-- 2) network_sales: vendas de cada cidade e de cada loja no período, para Cidades, Lojas e Financeiro.
-- 3) Marketing: o total de envios só conta campanha. Aviso de pedido e resumo do dia usam a mesma fila
--    (campaign_sends sem campanha) e entravam na soma; agora aparecem à parte, em "notices".
-- Os nomes com _30d ficaram para não quebrar quem já lê; valem para o período escolhido.

create function app.network_period(from_day date, to_day date,
  out from_d date, out to_d date, out len integer, out cur_s timestamptz, out cur_e timestamptz, out prev_s timestamptz)
language plpgsql stable set search_path = '' as $$
declare
  tz text := 'America/Sao_Paulo';
begin
  to_d := coalesce(to_day, app.sp_day(now()));
  from_d := coalesce(from_day, to_d - 29);
  if to_d < from_d then raise exception 'Período inválido'; end if;
  len := to_d - from_d + 1;
  if len > 400 then raise exception 'Escolha um período de até 400 dias'; end if;
  cur_s := from_d::timestamp at time zone tz;
  cur_e := (to_d + 1)::timestamp at time zone tz;
  prev_s := (from_d - len)::timestamp at time zone tz;
end $$;
revoke all on function app.network_period(date, date) from public;

create function public.network_sales(from_day date default null, to_day date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  per record;
  result jsonb;
begin
  if not app.is_network_admin() then raise exception 'Só a conta da rede acessa o painel da rede'; end if;
  select * into per from app.network_period(from_day, to_day);

  with o as (
    select x.id, x.city_id, x.store_id, x.total_cents, x.commission_cents, x.created_at >= per.cur_s as cur, app.is_sale(x.status) as sale,
           x.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado') as canc
    from public.orders x where x.created_at >= per.prev_s and x.created_at < per.cur_e
  ), online as (
    select o.city_id, sum(p.amount_cents) as cents from public.payments p join o on o.id = p.order_id
    where o.cur and p.status = 'confirmado' and p.method in ('pix_online', 'cartao_online') group by 1
  )
  select jsonb_build_object(
    'from', per.from_d, 'to', per.to_d, 'days', per.len,
    'cities', (select coalesce(jsonb_agg(x), '[]') from (
        select c.id,
          count(*) filter (where o.cur and o.sale) as orders,
          count(*) filter (where o.cur and o.canc) as cancelled,
          coalesce(sum(o.total_cents) filter (where o.cur and o.sale), 0) as sold_cents,
          coalesce(sum(o.commission_cents) filter (where o.cur and o.sale), 0) as commission_cents,
          coalesce(sum(o.commission_cents) filter (where not o.cur and o.sale), 0) as prev_commission_cents,
          coalesce((select n.cents from online n where n.city_id = c.id), 0) as online_cents
        from public.cities c left join o on o.city_id = c.id group by c.id) x),
    'stores', (select coalesce(jsonb_agg(x), '[]') from (
        select o.store_id as id, count(*) as orders, sum(o.total_cents) as sold_cents
        from o where o.cur and o.sale and o.store_id is not null group by 1) x)
  ) into result;
  return result;
end $$;
revoke all on function public.network_sales(date, date) from public, anon;
grant execute on function public.network_sales(date, date) to authenticated;

drop function public.network_details();
create function public.network_details(from_day date default null, to_day date default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  tz text := 'America/Sao_Paulo';
  per record;
  since timestamptz;
  until_at timestamptz;
  result jsonb;
begin
  if not app.is_network_admin() then raise exception 'Só a conta da rede acessa o painel da rede'; end if;
  select * into per from app.network_period(from_day, to_day);
  since := per.cur_s; until_at := per.cur_e;

  with cancelled as (
    select unnest(array['cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado']::public.order_status[]) as s
  ), recent as (
    select o.* from public.orders o where o.created_at >= since and o.created_at < until_at
  ), customers as (
    select distinct p.id, p.city_id, p.created_at, p.referred_by, p.email, p.marketing_consent
    from public.profiles p join public.user_roles r on r.profile_id = p.id and r.role = 'cliente'
  ), buys as (
    select o.customer_id, o.city_id, count(*) as n from recent o where app.is_sale(o.status) and o.customer_id is not null group by 1, 2
  ), late as (
    -- pedido de entrega que ficou mais de 2 minutos procurando entregador (ou ainda está sem)
    select o.city_id, extract(hour from o.dispatch_started_at at time zone tz)::int as hour
    from recent o
    where o.dispatch_started_at is not null
      and coalesce(o.partner_accepted_at, now()) - o.dispatch_started_at > interval '2 minutes'
  )
  select jsonb_build_object(
    'days', per.len, 'from', per.from_d, 'to', per.to_d,
    'partners', (select coalesce(jsonb_agg(x order by x.name), '[]') from (
        select c.id as city_id, c.name,
          (select count(*) from public.partners p where p.city_id = c.id and p.status = 'aprovado') as approved,
          (select count(*) from public.partners p where p.city_id = c.id and p.status = 'aprovado' and p.online) as online,
          (select count(*) from public.partners p where p.city_id = c.id and p.status = 'em_analise') as pending,
          (select count(*) from public.partners p where p.city_id = c.id and p.status = 'suspenso') as suspended,
          (select count(*) from public.partners p where p.city_id = c.id and p.status = 'recusado') as refused,
          (select round(avg(r.partner_rating), 1) from public.reviews r where r.city_id = c.id and r.partner_rating is not null and r.created_at >= since and r.created_at < until_at) as rating,
          (select count(*) from recent o where o.city_id = c.id and o.status = 'entregue' and o.partner_id is not null) as deliveries,
          (select round(avg(extract(epoch from app.status_at(o.id, 'entregue') - app.status_at(o.id, 'coletado')) / 60))
             from recent o where o.city_id = c.id and o.status = 'entregue' and o.partner_id is not null) as avg_route_min,
          (select coalesce(sum(o.partner_amount_cents + o.partner_bonus_cents), 0) from recent o
             where o.city_id = c.id and o.status = 'entregue' and o.partner_id is not null) as paid_cents
        from public.cities c) x),
    'customers', (select coalesce(jsonb_agg(x order by x.name), '[]') from (
        select c.id as city_id, c.name,
          (select count(*) from customers p where p.city_id = c.id) as total,
          (select count(*) from customers p where p.city_id = c.id and p.created_at >= since and p.created_at < until_at) as new_30d,
          (select count(*) from buys b where b.city_id = c.id) as active_30d,
          (select count(*) from buys b where b.city_id = c.id and b.n >= 2) as repeat_30d,
          (select count(*) from customers p where p.city_id = c.id and p.referred_by is not null) as referred,
          (select count(*) from customers p where p.city_id = c.id and p.email is not null) as with_email,
          (select count(*) from customers p where p.city_id = c.id and p.marketing_consent) as marketing_consent,
          (select count(*) from recent o where o.city_id = c.id and app.is_sale(o.status) and o.source = 'app') as orders_app,
          (select count(*) from recent o where o.city_id = c.id and app.is_sale(o.status) and o.source <> 'app') as orders_launched
        from public.cities c) x),
    'customers_without_city', (select count(*) from customers p where p.city_id is null),
    'quality', jsonb_build_object(
      'cancel_reasons', (select coalesce(jsonb_agg(x order by x.n desc, x.reason), '[]') from (
          select c.id as city_id, c.name as city, o.status, coalesce(nullif(trim(o.cancel_reason), ''), 'Sem motivo informado') as reason, count(*) as n
          from recent o join public.cities c on c.id = o.city_id
          where o.status in (select s from cancelled) group by 1, 2, 3, 4) x),
      'cities', (select coalesce(jsonb_agg(x order by x.name), '[]') from (
          select c.id as city_id, c.name,
            (select count(*) from recent o where o.city_id = c.id and app.is_sale(o.status)) as orders,
            (select count(*) from recent o where o.city_id = c.id and o.status in (select s from cancelled)) as cancelled,
            (select count(*) from public.reviews r where r.city_id = c.id and r.created_at >= since and r.created_at < until_at) as reviews,
            (select count(*) from public.reviews r where r.city_id = c.id and r.created_at >= since and r.created_at < until_at and (r.store_rating <= 2 or r.partner_rating <= 2)) as low_reviews,
            (select count(*) from public.reviews r where r.city_id = c.id and r.hidden and r.created_at >= since and r.created_at < until_at) as hidden_reviews,
            (select count(*) from public.refunds f join public.payments p on p.id = f.payment_id join public.orders o on o.id = p.order_id
               where o.city_id = c.id and f.created_at >= since and f.created_at < until_at) as refunds,
            (select count(*) from recent o where o.city_id = c.id and o.unattended_fee_cents > 0) as unattended,
            (select count(*) from late l where l.city_id = c.id) as late_dispatch
          from public.cities c) x),
      'late_by_hour', (select jsonb_agg(coalesce(t.n, 0) order by h.h) from generate_series(0, 23) h(h)
          left join (select hour, count(*) as n from late group by 1) t on t.hour = h.h)),
    'marketing', jsonb_build_object(
      'cities', (select coalesce(jsonb_agg(x order by x.name), '[]') from (
          select c.id as city_id, c.name,
            (select count(*) from public.campaigns g where g.city_id = c.id and g.active) as campaigns_active,
            (select count(*) from public.campaign_sends s where s.city_id = c.id and s.campaign_id is not null and s.created_at >= since and s.created_at < until_at and s.channel = 'push') as sends_push,
            (select count(*) from public.campaign_sends s where s.city_id = c.id and s.campaign_id is not null and s.created_at >= since and s.created_at < until_at and s.channel = 'whatsapp') as sends_whatsapp,
            (select count(*) from public.campaign_sends s where s.city_id = c.id and s.campaign_id is not null and s.created_at >= since and s.created_at < until_at and s.channel = 'email') as sends_email,
            (select count(*) from public.campaign_sends s where s.city_id = c.id and s.campaign_id is not null and s.created_at >= since and s.created_at < until_at and s.error is not null) as sends_failed,
            -- avisos do pedido, resumos e lembretes: saem sozinhos, não são campanha
            (select count(*) from public.campaign_sends s where s.city_id = c.id and s.campaign_id is null and s.created_at >= since and s.created_at < until_at) as notices,
            (select count(*) from public.coupons k where k.city_id = c.id and k.active and k.profile_id is null
               and (k.valid_to is null or k.valid_to > now())) as coupons_active,
            (select count(*) from recent o where o.city_id = c.id and app.is_sale(o.status) and o.coupon_id is not null) as coupon_orders,
            (select coalesce(sum(o.discount_cents), 0) from recent o where o.city_id = c.id and app.is_sale(o.status) and o.coupon_id is not null) as discount_cents,
            (select coalesce(sum(o.discount_store_cents), 0) from recent o where o.city_id = c.id and app.is_sale(o.status) and o.coupon_id is not null) as discount_store_cents,
            (select coalesce(sum(o.cashback_earn_cents), 0) from recent o where o.city_id = c.id and o.status = 'entregue') as cashback_cents,
            (select count(*) from public.banners b where b.city_id = c.id and b.active
               and (b.starts_at is null or b.starts_at <= now()) and (b.ends_at is null or b.ends_at > now())) as banners_active
          from public.cities c) x),
      'campaigns', (select coalesce(jsonb_agg(x order by x.city, x.title), '[]') from (
          select g.id, c.id as city_id, c.name as city, coalesce(g.title, g.trigger) as title, g.channel, g.active, g.last_run_at,
            (select count(*) from public.campaign_sends s where s.campaign_id = g.id and s.created_at >= since and s.created_at < until_at) as sends
          from public.campaigns g join public.cities c on c.id = g.city_id) x))
  ) into result;
  return result;
end $$;
revoke all on function public.network_details(date, date) from public, anon;
grant execute on function public.network_details(date, date) to authenticated;

drop function public.network_support();
create function public.network_support(from_day date default null, to_day date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  per record;
  since timestamptz;
  until_at timestamptz;
  result jsonb;
begin
  if not app.is_network_admin() then raise exception 'Só a conta da rede acessa o painel da rede'; end if;
  select * into per from app.network_period(from_day, to_day);
  since := per.cur_s; until_at := per.cur_e;
  select coalesce(jsonb_agg(x order by x.name), '[]') into result from (
    select c.id as city_id, c.name,
      (select count(*) from public.support_tickets t where t.city_id = c.id and t.status = 'aberto') as open,
      (select count(*) from public.support_tickets t where t.city_id = c.id and t.status = 'respondido') as answered,
      (select count(*) from public.support_tickets t where t.city_id = c.id and t.status = 'fechado' and t.closed_at >= since and t.closed_at < until_at) as closed_30d,
      (select count(*) from public.support_tickets t where t.city_id = c.id and t.created_at >= since and t.created_at < until_at) as created_30d,
      (select count(*) from public.support_tickets t where t.city_id = c.id and t.created_at >= since and t.created_at < until_at and t.category = 'duvida') as duvida,
      (select count(*) from public.support_tickets t where t.city_id = c.id and t.created_at >= since and t.created_at < until_at and t.category = 'sugestao') as sugestao,
      (select count(*) from public.support_tickets t where t.city_id = c.id and t.created_at >= since and t.created_at < until_at and t.category = 'problema') as problema,
      (select round(avg(extract(epoch from t.replied_at - t.created_at) / 60)) from public.support_tickets t
         where t.city_id = c.id and t.created_at >= since and t.created_at < until_at and t.replied_at is not null) as avg_reply_min,
      (select min(t.created_at) from public.support_tickets t where t.city_id = c.id and t.status = 'aberto') as oldest_open_at
    from public.cities c) x;
  return result;
end $$;
revoke all on function public.network_support(date, date) from public, anon;
grant execute on function public.network_support(date, date) to authenticated;

drop function public.network_dashboard_more();
create function public.network_dashboard_more(from_day date default null, to_day date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  tz text := 'America/Sao_Paulo';
  per record;
  -- até dois meses, um ponto por dia; período maior, um ponto por semana (contada de trás para a frente)
  step integer;
  result jsonb;
begin
  if not app.is_network_admin() then raise exception 'Só a conta da rede acessa o painel da rede'; end if;
  select * into per from app.network_period(from_day, to_day);
  step := case when per.len <= 62 then 1 else 7 end;

  with win as (
    select o.id, o.city_id, o.store_id, o.status, o.total_cents, o.commission_cents, o.created_at,
           (o.created_at at time zone tz) as local_at, app.is_sale(o.status) as sale, o.created_at >= per.cur_s as cur,
           o.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado') as cancelled
    from public.orders o where o.created_at >= per.prev_s and o.created_at < per.cur_e
  ), pts as (
    select w.cur, ((case when w.cur then per.to_d else per.from_d - 1 end) - w.local_at::date) / step as k,
           sum(w.total_cents) as sold, count(*) as orders, sum(w.commission_cents) as commission
    from win w where w.sale group by 1, 2
  )
  select jsonb_build_object(
    'from', per.from_d, 'to', per.to_d, 'days', per.len, 'step', step,
    'series', (select jsonb_agg(jsonb_build_object(
        'at', to_char(greatest(per.from_d, per.to_d - g.k * step - step + 1), 'YYYY-MM-DD"T"HH24:MI'), 'end', per.to_d - g.k * step,
        'sold', coalesce(c.sold, 0), 'orders', coalesce(c.orders, 0), 'commission', coalesce(c.commission, 0),
        'prev_sold', coalesce(p.sold, 0), 'prev_orders', coalesce(p.orders, 0), 'prev_commission', coalesce(p.commission, 0), 'future', false) order by g.k desc)
      from generate_series(0, (per.len - 1) / step) g(k)
      left join pts c on c.cur and c.k = g.k
      left join pts p on not p.cur and p.k = g.k),
    'totals', (select jsonb_build_object(
        'sold', coalesce(sum(total_cents) filter (where cur and sale), 0), 'orders', count(*) filter (where cur and sale),
        'commission', coalesce(sum(commission_cents) filter (where cur and sale), 0), 'cancelled', count(*) filter (where cur and cancelled),
        'prev_sold', coalesce(sum(total_cents) filter (where not cur and sale), 0), 'prev_orders', count(*) filter (where not cur and sale),
        'prev_commission', coalesce(sum(commission_cents) filter (where not cur and sale), 0)) from win),
    'health', jsonb_build_object(
        'avg_delivery_min', (select round(avg(extract(epoch from app.status_at(w.id, 'entregue') - w.created_at) / 60)) from win w where w.cur and w.status = 'entregue'),
        'rating', (select round(avg(r.store_rating)::numeric, 1) from public.reviews r where r.store_rating is not null and not r.hidden and r.created_at >= per.cur_s and r.created_at < per.cur_e),
        'reviews', (select count(*) from public.reviews r where r.store_rating is not null and not r.hidden and r.created_at >= per.cur_s and r.created_at < per.cur_e)),
    'heat', (select jsonb_agg(row_vals order by d) from (
        select d.d, (select jsonb_agg(coalesce(h.cnt, 0) order by hh.h) from generate_series(0, 23) hh(h)
                      left join (select extract(hour from w.local_at)::int as h, count(*) as cnt from win w
                                 where w.cur and w.sale and (extract(isodow from w.local_at)::int - 1) = d.d group by 1) h on h.h = hh.h) as row_vals
        from generate_series(0, 6) d(d)) x),
    'cities', (select coalesce(jsonb_agg(x order by x.cents desc, x.name), '[]') from (
        select c.id, c.name, c.state, c.status,
               coalesce(sum(w.total_cents) filter (where w.sale and w.cur), 0) as cents,
               coalesce(sum(w.total_cents) filter (where w.sale and not w.cur), 0) as prev_cents,
               count(*) filter (where w.sale and w.cur) as orders,
               count(*) filter (where w.cancelled and w.cur) as cancelled,
               (select round(avg(r.store_rating)::numeric, 1) from public.reviews r where r.city_id = c.id and not r.hidden and r.created_at >= per.cur_s and r.created_at < per.cur_e) as rating
        from public.cities c left join win w on w.city_id = c.id
        group by c.id, c.name, c.state, c.status) x),
    'stores', (select coalesce(jsonb_agg(x order by x.cents desc), '[]') from (
        select s.id, s.name, ci.name as city, sum(w.total_cents) filter (where w.cur) as cents, count(*) filter (where w.cur) as orders,
               coalesce(sum(w.total_cents) filter (where not w.cur), 0) as prev_cents
        from win w join public.stores s on s.id = w.store_id join public.cities ci on ci.id = s.city_id
        where w.sale group by s.id, s.name, ci.name having count(*) filter (where w.cur) > 0 order by 4 desc limit 6) x),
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
revoke all on function public.network_dashboard_more(date, date) from public, anon;
grant execute on function public.network_dashboard_more(date, date) to authenticated;
