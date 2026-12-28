-- Auditoria do mototaxista no app empresarial (28/12). Nada aqui muda preço, comissão ou quem recebe pedido.
--   1. Conserto de dinheiro: a meta da cidade por valor somava também o ganho de corrida de passageiro e de
--      encomenda. A regra aprovada conta só o que o entregador ganhou com ENTREGAS de pedidos, como a meta
--      por número de entregas sempre contou. (As metas novas nascem desligadas: nada foi pago errado.)
--   2. O Início, a Carteira e o Extrato passam a enxergar corridas de passageiro e encomendas: quantas foram
--      feitas, os km, a lista das últimas e o nome certo de cada lançamento. Antes o mototaxista fazia uma
--      corrida e a Carteira dizia "0 entregas" e "Nenhuma entrega neste período".
--   3. A meta pessoal (só marcador, não paga) conta também corridas e encomendas finalizadas.

create or replace function app.partner_delivery_earned(pid uuid, period text, day date, wk date)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce(sum(w.amount_cents), 0)::int from public.wallet_entries w
  where w.owner_type = 'parceiro' and w.owner_id = pid and w.kind = 'entrega' and w.order_id is not null
    and case period when 'dia' then app.sp_day(w.created_at) = day else app.week_of(w.created_at) = wk end;
$$;

-- Corridas de passageiro e encomendas finalizadas no dia ou na semana
create or replace function app.partner_rides_done(pid uuid, period text, day date, wk date)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.rides r
  where r.partner_id = pid and r.status = 'finalizada'
    and case period when 'dia' then app.sp_day(r.finished_at) = day else app.week_of(r.finished_at) = wk end;
$$;
revoke all on function app.partner_rides_done(uuid, text, date, date) from public, anon, authenticated;

create or replace function app.partner_personal_goal(pid uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('kind', g.kind, 'period', g.period, 'target', g.target,
    'done', case g.kind
      when 'entregas' then app.partner_delivered_count(pid, g.period, app.sp_day(now()), app.week_of(now()))
                         + app.partner_rides_done(pid, g.period, app.sp_day(now()), app.week_of(now()))
      else app.partner_earned(pid, g.period) end)
  from public.partner_personal_goals g where g.partner_id = pid;
$$;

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
    -- Modo de trabalho e o que foi feito hoje fora dos pedidos de loja (corridas de passageiro e encomendas)
    'work_mode', p.work_mode,
    'rides_today', (select count(*) from public.rides r where r.partner_id = p.id and r.kind = 'moto' and r.status = 'finalizada' and app.sp_day(r.finished_at) = today),
    'parcels_today', (select count(*) from public.rides r where r.partner_id = p.id and r.kind = 'encomenda' and r.status = 'finalizada' and app.sp_day(r.finished_at) = today),
    'waiting_rides', (select count(*) from public.rides r where r.city_id = p.city_id and r.kind = 'moto' and r.status = 'procurando'),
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
  return (
    with done as (
      -- Entregas do período, pela hora em que o pedido foi marcado como entregue
      select o.id, o.number, o.store_id, o.address_snapshot, o.partner_km, o.partner_amount_cents, o.partner_bonus_cents, d.at
      from public.orders o
      cross join lateral (select max(e.at) as at from public.order_events e
                          where e.order_id = o.id and e.status = 'entregue') d
      where o.partner_id = p.id and o.status = 'entregue' and d.at >= since
    ), trips as (
      -- Corridas de passageiro e encomendas finalizadas no período
      select r.id, r.number, r.kind, r.dropoff->>'neighborhood' as neighborhood, r.distance_km, r.partner_cents + r.extra_cents as amount_cents, r.finished_at as at
      from public.rides r
      where r.partner_id = p.id and r.status = 'finalizada' and r.finished_at >= since
    )
    select jsonb_build_object(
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
      'deliveries', (select count(*) from done),
      'rides', (select count(*) from trips t where t.kind = 'moto'),
      'parcels', (select count(*) from trips t where t.kind = 'encomenda'),
      'km', (select coalesce(sum(d.partner_km), 0) from done d) + (select coalesce(sum(t.distance_km), 0) from trips t),
      'week_days', (select jsonb_agg(coalesce(x.total, 0) order by d.n) from generate_series(0, 6) d(n)
        left join (select app.sp_day(w.created_at) - wk as n, sum(w.amount_cents) as total from public.wallet_entries w
                   where w.owner_type = 'parceiro' and w.owner_id = p.id and w.week = wk and w.kind in ('entrega', 'bonus', 'meta') group by 1) x on x.n = d.n),
      'recent', (select coalesce(jsonb_agg(r order by r.at desc), '[]') from (
        select * from (
          select d.id, d.number, d.at, 'pedido' as kind, s.name as store_name, d.address_snapshot->>'neighborhood' as neighborhood,
                 d.partner_km as km, d.partner_amount_cents as amount_cents, d.partner_bonus_cents as bonus_cents
          from done d join public.stores s on s.id = d.store_id
          union all
          select t.id, t.number, t.at, t.kind, case t.kind when 'moto' then 'Corrida de passageiro' else 'Encomenda' end, t.neighborhood,
                 t.distance_km, t.amount_cents, 0
          from trips t) u
        order by u.at desc limit 15) r)));
end $$;

create or replace function public.partner_statement(week date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  current_wk date := app.week_of(now());
  wk date := coalesce(app.week_of(partner_statement.week::timestamp at time zone 'America/Sao_Paulo'), current_wk);
  pay public.payouts;
begin
  if p.id is null then raise exception 'Só para entregadores'; end if;
  if wk > current_wk then wk := current_wk; end if;
  select * into pay from public.payouts x where x.owner_type = 'parceiro' and x.owner_id = p.id and x.week = wk;

  return jsonb_build_object(
    'week', wk,
    'week_end', wk + 6,
    'payout_date', wk + 7,
    'current', wk = current_wk,
    'payout_status', coalesce(pay.status, case when wk = current_wk then 'aberta' else 'aguardando_conferencia' end),
    'paid_at', pay.paid_at,
    'payout_cents', pay.amount_cents,
    'total_cents', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w
      where w.owner_type = 'parceiro' and w.owner_id = p.id and w.week = wk),
    'lines', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', w.id, 'kind', w.kind, 'amount_cents', w.amount_cents, 'at', w.created_at,
        'order_number', o.number, 'store_name', s.name,
        'ride_kind', rd.kind, 'ride_number', rd.number,
        'note', a.note,
        'installment', case when a.id is not null and a.installments > 1 then split_part(w.ref, ':', 3) || ' de ' || a.installments end)
        order by w.created_at, w.id), '[]')
      from public.wallet_entries w
      left join public.orders o on o.id = w.order_id
      left join public.stores s on s.id = o.store_id
      left join public.rides rd on rd.id = w.ride_id
      left join public.partner_adjustments a on w.ref like 'ajuste:%' and a.id::text = split_part(w.ref, ':', 2)
      where w.owner_type = 'parceiro' and w.owner_id = p.id and w.week = wk),
    -- Últimas 12 semanas com movimento (para escolher o período)
    'weeks', (select coalesce(jsonb_agg(jsonb_build_object('week', x.week, 'total_cents', x.total,
        'status', coalesce(py.status, case when x.week = current_wk then 'aberta' else 'aguardando_conferencia' end)) order by x.week desc), '[]')
      from (select w.week, sum(w.amount_cents)::int as total from public.wallet_entries w
            where w.owner_type = 'parceiro' and w.owner_id = p.id and w.week <= current_wk
            group by w.week order by w.week desc limit 12) x
      left join public.payouts py on py.owner_type = 'parceiro' and py.owner_id = p.id and py.week = x.week));
end $$;
