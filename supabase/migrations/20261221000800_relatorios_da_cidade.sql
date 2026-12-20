-- Relatórios essenciais do painel da cidade (briefing 4.1 e seção 8): vendas, cancelamentos,
-- tempo de entrega, entregadores, cupons, produtos e forma de pagamento, por período.
-- Só a equipe da cidade lê, e só da própria cidade. Não sai nome, telefone nem endereço de cliente.
-- Os dias seguem o fuso de Brasília. O período vai até 92 dias para a consulta ficar leve.

create function public.city_reports(city uuid, from_day date, to_day date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  t0 timestamptz := (from_day::timestamp at time zone 'America/Sao_Paulo');
  t1 timestamptz := ((to_day + 1)::timestamp at time zone 'America/Sao_Paulo');
begin
  if not app.is_city_staff(city) then raise exception 'Sem permissão nesta cidade'; end if;
  if from_day is null or to_day is null or to_day < from_day then raise exception 'Período inválido'; end if;
  if to_day - from_day > 92 then raise exception 'Escolha um período de até 3 meses'; end if;

  return (
    with o as materialized (
      select o.*, (o.created_at at time zone 'America/Sao_Paulo')::date as day, app.is_sale(o.status) as sale,
        o.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado') as lost
      from public.orders o
      where o.city_id = city and o.created_at >= t0 and o.created_at < t1
    ),
    ev as materialized (
      select e.order_id,
        min(e.at) filter (where e.status = 'aceito') as accepted_at,
        min(e.at) filter (where e.status = 'pronto') as ready_at,
        min(e.at) filter (where e.status = 'coletado') as picked_at,
        min(e.at) filter (where e.status = 'entregue') as delivered_at
      from public.order_events e join o on o.id = e.order_id
      group by e.order_id
    ),
    t as (
      select o.id, o.day, o.store_id, o.partner_id, o.type,
        extract(epoch from (ev.ready_at - ev.accepted_at)) / 60 as prep_min,
        extract(epoch from (ev.delivered_at - ev.picked_at)) / 60 as route_min,
        extract(epoch from (ev.delivered_at - o.created_at)) / 60 as total_min
      from o join ev on ev.order_id = o.id
      where o.status = 'entregue'
    )
    select jsonb_build_object(
      'from_day', from_day, 'to_day', to_day,
      'totals', (select jsonb_build_object(
          'orders', count(*) filter (where sale), 'sold_cents', coalesce(sum(total_cents) filter (where sale), 0),
          'commission_cents', coalesce(sum(commission_cents) filter (where sale), 0),
          'delivery_fee_cents', coalesce(sum(delivery_fee_cents) filter (where sale), 0),
          'discount_cents', coalesce(sum(discount_cents) filter (where sale), 0),
          'lost', count(*) filter (where lost), 'lost_cents', coalesce(sum(total_cents) filter (where lost), 0),
          'avg_prep_min', (select round(avg(prep_min)::numeric, 1) from t),
          'avg_route_min', (select round(avg(route_min)::numeric, 1) from t where type = 'entrega'),
          'avg_total_min', (select round(avg(total_min)::numeric, 1) from t)) from o),
      'days', (select coalesce(jsonb_agg(d order by d.day), '[]') from (
          select o.day, count(*) filter (where sale) as orders, coalesce(sum(total_cents) filter (where sale), 0) as sold_cents,
            coalesce(sum(commission_cents) filter (where sale), 0) as commission_cents,
            coalesce(sum(delivery_fee_cents) filter (where sale), 0) as delivery_fee_cents,
            coalesce(sum(discount_cents) filter (where sale), 0) as discount_cents,
            count(*) filter (where lost) as lost,
            (select round(avg(total_min)::numeric, 1) from t where t.day = o.day) as avg_total_min
          from o group by o.day) d),
      'stores', (select coalesce(jsonb_agg(d order by d.sold_cents desc, d.name), '[]') from (
          select s.id, s.name, count(*) filter (where sale) as orders, coalesce(sum(o.total_cents) filter (where sale), 0) as sold_cents,
            coalesce(sum(o.subtotal_cents) filter (where sale), 0) as subtotal_cents,
            coalesce(sum(o.commission_cents) filter (where sale), 0) as commission_cents,
            coalesce(sum(o.discount_store_cents) filter (where sale), 0) as discount_store_cents,
            count(*) filter (where o.status in ('cancelado_loja', 'recusado')) as lost_by_store,
            count(*) filter (where o.status in ('cancelado_cliente', 'cancelado_sistema')) as lost_other,
            (select round(avg(prep_min)::numeric, 1) from t where t.store_id = s.id) as avg_prep_min
          from o join public.stores s on s.id = o.store_id group by s.id, s.name) d),
      'cancellations', (select coalesce(jsonb_agg(d order by d.orders desc, d.reason), '[]') from (
          select o.status, coalesce(nullif(trim(o.cancel_reason), ''), 'Sem motivo informado') as reason,
            count(*) as orders, coalesce(sum(o.total_cents), 0) as lost_cents,
            coalesce(sum(o.unattended_fee_cents), 0) as unattended_fee_cents
          from o where lost group by 1, 2) d),
      'partners', (select coalesce(jsonb_agg(d order by d.deliveries desc, d.name), '[]') from (
          select p.id, coalesce(pf.full_name, 'Entregador') as name, count(*) as deliveries,
            coalesce(sum(coalesce(o.partner_amount_cents, 0) + o.partner_bonus_cents), 0) as paid_cents,
            round(sum(coalesce(o.partner_km, 0)), 1) as km,
            (select round(avg(route_min)::numeric, 1) from t where t.partner_id = p.id) as avg_route_min
          from o join public.partners p on p.id = o.partner_id join public.profiles pf on pf.id = p.id
          where o.status = 'entregue' group by p.id, pf.full_name) d),
      'coupons', (select coalesce(jsonb_agg(d order by d.orders desc, d.code), '[]') from (
          select c.code, c.title, c.store_id is not null as store_coupon, count(*) as orders,
            coalesce(sum(o.discount_cents), 0) as discount_cents,
            coalesce(sum(o.discount_store_cents), 0) as discount_store_cents,
            coalesce(sum(o.total_cents), 0) as sold_cents
          from o join public.coupons c on c.id = o.coupon_id where sale group by c.id, c.code, c.title, c.store_id) d),
      'products', (select coalesce(jsonb_agg(d order by d.quantity desc, d.name), '[]') from (
          select coalesce(i.product_snapshot->>'name', 'Produto') as name, s.name as store,
            sum(i.quantity) as quantity, coalesce(sum(i.total_cents), 0) as total_cents
          from o join public.order_items i on i.order_id = o.id join public.stores s on s.id = o.store_id
          where sale group by 1, 2 order by 3 desc limit 200) d),
      'payments', (select coalesce(jsonb_agg(d order by d.sold_cents desc), '[]') from (
          select o.payment_method as method, o.source, count(*) as orders, coalesce(sum(o.total_cents), 0) as sold_cents
          from o where sale group by 1, 2) d)
    )
  );
end $$;

revoke all on function public.city_reports(uuid, date, date) from public, anon;
grant execute on function public.city_reports(uuid, date, date) to authenticated;
