-- Painel da rede, segundo lote (briefing, seção 25): entregadores, clientes, qualidade e marketing,
-- cidade por cidade. Só a conta da rede acessa. São contagens: nenhum dado pessoal de cliente sai daqui.
-- Janela padrão: últimos 30 dias.

create function public.network_details()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  tz text := 'America/Sao_Paulo';
  since timestamptz := now() - interval '30 days';
  result jsonb;
begin
  if not app.is_network_admin() then raise exception 'Só a conta da rede acessa o painel da rede'; end if;

  with cancelled as (
    select unnest(array['cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado']::public.order_status[]) as s
  ), recent as (
    select o.* from public.orders o where o.created_at >= since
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
    'days', 30,
    'partners', (select coalesce(jsonb_agg(x order by x.name), '[]') from (
        select c.id as city_id, c.name,
          (select count(*) from public.partners p where p.city_id = c.id and p.status = 'aprovado') as approved,
          (select count(*) from public.partners p where p.city_id = c.id and p.status = 'aprovado' and p.online) as online,
          (select count(*) from public.partners p where p.city_id = c.id and p.status = 'em_analise') as pending,
          (select count(*) from public.partners p where p.city_id = c.id and p.status = 'suspenso') as suspended,
          (select count(*) from public.partners p where p.city_id = c.id and p.status = 'recusado') as refused,
          (select round(avg(r.partner_rating), 1) from public.reviews r where r.city_id = c.id and r.partner_rating is not null) as rating,
          (select count(*) from recent o where o.city_id = c.id and o.status = 'entregue' and o.partner_id is not null) as deliveries,
          (select round(avg(extract(epoch from app.status_at(o.id, 'entregue') - app.status_at(o.id, 'coletado')) / 60))
             from recent o where o.city_id = c.id and o.status = 'entregue' and o.partner_id is not null) as avg_route_min,
          (select coalesce(sum(o.partner_amount_cents + o.partner_bonus_cents), 0) from recent o
             where o.city_id = c.id and o.status = 'entregue' and o.partner_id is not null) as paid_cents
        from public.cities c) x),
    'customers', (select coalesce(jsonb_agg(x order by x.name), '[]') from (
        select c.id as city_id, c.name,
          (select count(*) from customers p where p.city_id = c.id) as total,
          (select count(*) from customers p where p.city_id = c.id and p.created_at >= since) as new_30d,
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
            (select count(*) from public.reviews r where r.city_id = c.id and r.created_at >= since) as reviews,
            (select count(*) from public.reviews r where r.city_id = c.id and r.created_at >= since and (r.store_rating <= 2 or r.partner_rating <= 2)) as low_reviews,
            (select count(*) from public.reviews r where r.city_id = c.id and r.hidden) as hidden_reviews,
            (select count(*) from public.refunds f join public.payments p on p.id = f.payment_id join public.orders o on o.id = p.order_id
               where o.city_id = c.id and f.created_at >= since) as refunds,
            (select count(*) from recent o where o.city_id = c.id and o.unattended_fee_cents > 0) as unattended,
            (select count(*) from late l where l.city_id = c.id) as late_dispatch
          from public.cities c) x),
      'late_by_hour', (select jsonb_agg(coalesce(t.n, 0) order by h.h) from generate_series(0, 23) h(h)
          left join (select hour, count(*) as n from late group by 1) t on t.hour = h.h)),
    'marketing', jsonb_build_object(
      'cities', (select coalesce(jsonb_agg(x order by x.name), '[]') from (
          select c.id as city_id, c.name,
            (select count(*) from public.campaigns g where g.city_id = c.id and g.active) as campaigns_active,
            (select count(*) from public.campaign_sends s where s.city_id = c.id and s.created_at >= since and s.channel = 'push') as sends_push,
            (select count(*) from public.campaign_sends s where s.city_id = c.id and s.created_at >= since and s.channel = 'whatsapp') as sends_whatsapp,
            (select count(*) from public.campaign_sends s where s.city_id = c.id and s.created_at >= since and s.error is not null) as sends_failed,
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
            (select count(*) from public.campaign_sends s where s.campaign_id = g.id and s.created_at >= since) as sends
          from public.campaigns g join public.cities c on c.id = g.city_id) x))
  ) into result;
  return result;
end $$;
revoke all on function public.network_details() from public, anon;
grant execute on function public.network_details() to authenticated;
