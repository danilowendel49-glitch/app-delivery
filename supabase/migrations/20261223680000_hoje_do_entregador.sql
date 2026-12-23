-- "Hoje" do entregador contava pela última alteração do pedido (updated_at): uma avaliação
-- ou ajuste depois da entrega mudava o dia. Agora conta pela hora da entrega (evento 'entregue'),
-- igual ao assistente do entregador. O resto da função fica igual.
create or replace function public.partner_home()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  today date := app.sp_day(now());
begin
  return jsonb_build_object(
    'online', p.online,
    'status', p.status,
    'review_note', p.review_note,
    'vehicle', p.vehicle,
    'level', app.partner_level(p),
    'rating', p.rating,
    'accept_rate', p.accept_rate,
    'city', (select c.name from public.cities c where c.id = p.city_id),
    'earned_today_cents', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w
      where w.owner_type = 'parceiro' and w.owner_id = p.id and w.kind in ('entrega', 'bonus', 'meta') and app.sp_day(w.created_at) = today),
    'deliveries_today', (select count(*) from public.orders o where o.partner_id = p.id and o.status = 'entregue'
      and exists (select 1 from public.order_events e where e.order_id = o.id and e.status = 'entregue' and app.sp_day(e.at) = today)),
    'online_minutes_today', (select coalesce(sum(extract(epoch from (coalesce(s.ended_at, now()) - greatest(s.started_at, (today::timestamp at time zone 'America/Sao_Paulo')))) / 60), 0)::int
      from public.partner_sessions s where s.partner_id = p.id and coalesce(s.ended_at, now()) > (today::timestamp at time zone 'America/Sao_Paulo')),
    'active_orders', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'number', o.number, 'status', o.status,
        'store_name', s.name, 'neighborhood', o.address_snapshot->>'neighborhood') order by o.partner_accepted_at, o.number), '[]')
      from public.orders o join public.stores s on s.id = o.store_id
      where o.partner_id = p.id and o.status in ('aceito', 'em_preparo', 'pronto', 'coletado')),
    'rain_bonus_cents', app.rain_bonus(p.city_id),
    'busy_neighborhood', (select o.address_snapshot->>'neighborhood' from public.orders o
      where o.city_id = p.city_id and o.type = 'entrega' and o.created_at > now() - interval '1 hour'
      group by 1 having count(*) >= 3 order by count(*) desc limit 1),
    'nearest_store_km', (select min(app.km(p.position, s.location)) from public.stores s
      where s.city_id = p.city_id and s.status = 'ativa' and s.location is not null),
    'radius_km', app.city_rule(p.city_id, 'dispatch_radius_km', 5),
    'city_center', app.city_center(p.city_id),
    'waiting_orders', (select count(*) from public.orders o
      where o.city_id = p.city_id and o.type = 'entrega' and o.partner_id is null
        and o.status in ('aceito', 'em_preparo', 'pronto')));
end $$;

create or replace function public.partner_wallet(period text default 'semana')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  since timestamptz;
  wk date := app.week_of(now());
begin
  since := case period
    when 'hoje' then app.sp_day(now())::timestamp at time zone 'America/Sao_Paulo'
    when 'mes' then date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'
    else wk::timestamp at time zone 'America/Sao_Paulo' end;
  return jsonb_build_object(
    'payout_date', wk + 7,
    'balance_cents', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w
      where w.owner_type = 'parceiro' and w.owner_id = p.id and w.week = wk),
    'cash_cents', (select coalesce(-sum(w.amount_cents), 0) from public.wallet_entries w
      where w.owner_type = 'parceiro' and w.owner_id = p.id and w.week = wk and w.kind in ('dinheiro_recebido', 'dinheiro_entregue')),
    'adjustments_cents', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w
      where w.owner_type = 'parceiro' and w.owner_id = p.id and w.week = wk and w.kind in ('vale', 'bonificacao', 'desconto')),
    'earned_cents', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w
      where w.owner_type = 'parceiro' and w.owner_id = p.id and w.created_at >= since and w.kind = 'entrega'),
    'bonus_cents', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w
      where w.owner_type = 'parceiro' and w.owner_id = p.id and w.created_at >= since and w.kind in ('bonus', 'meta')),
    'deliveries', (select count(*) from public.orders o where o.partner_id = p.id and o.status = 'entregue' and o.updated_at >= since),
    'km', (select coalesce(sum(o.partner_km), 0) from public.orders o where o.partner_id = p.id and o.status = 'entregue' and o.updated_at >= since),
    'week_days', (select jsonb_agg(coalesce(x.total, 0) order by d.n) from generate_series(0, 6) d(n)
      left join (select app.sp_day(w.created_at) - wk as n, sum(w.amount_cents) as total from public.wallet_entries w
                 where w.owner_type = 'parceiro' and w.owner_id = p.id and w.week = wk and w.kind in ('entrega', 'bonus', 'meta') group by 1) x on x.n = d.n),
    'recent', (select coalesce(jsonb_agg(r order by r.at desc), '[]') from (
      select o.id, o.number, o.updated_at as at, s.name as store_name, o.address_snapshot->>'neighborhood' as neighborhood,
             o.partner_km as km, o.partner_amount_cents as amount_cents, o.partner_bonus_cents as bonus_cents
      from public.orders o join public.stores s on s.id = o.store_id
      where o.partner_id = p.id and o.status = 'entregue' and o.updated_at >= since
      order by o.updated_at desc limit 15) r));
end $$;

