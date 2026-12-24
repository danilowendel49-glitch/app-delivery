-- Encomendas, etapa 3: relatório da cidade (para o painel) e quantos entregadores podem pegar agora.

-- Relatório dos últimos N dias (fuso de Goiás): quantas, quanto girou, parte do app e imprevistos
create function public.city_ride_report(city uuid, kind text default 'encomenda', days integer default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  since timestamptz := (app.sp_today() - greatest(1, least(coalesce(days, 30), 365)) + 1)::timestamp at time zone 'America/Sao_Paulo';
begin
  if city is null or not app.is_city_staff(city) then raise exception 'Sem acesso a esta cidade'; end if;
  return (select jsonb_build_object(
    'since', since,
    'total', count(*),
    'done', count(*) filter (where r.status = 'finalizada'),
    'returned', count(*) filter (where r.status = 'devolvida'),
    'cancelled', count(*) filter (where r.status = 'cancelada'),
    'no_partner', count(*) filter (where r.status = 'cancelada' and r.cancelled_by = 'sistema'),
    'problems', count(*) filter (where r.problem is not null),
    'gross_cents', coalesce(sum(r.price_cents + r.extra_cents) filter (where r.status in ('finalizada', 'devolvida')), 0),
    'commission_cents', coalesce(sum(r.commission_cents) filter (where r.status in ('finalizada', 'devolvida')), 0),
    'avg_km', coalesce(round(avg(r.distance_km) filter (where r.status in ('finalizada', 'devolvida')), 1), 0),
    'avg_minutes', coalesce(round(avg(extract(epoch from r.finished_at - r.created_at) / 60) filter (where r.status = 'finalizada')), 0),
    'rating', round(avg(r.customer_rating), 1),
    'by_day', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'count', d.n, 'commission_cents', d.c) order by d.day), '[]')
      from (select (x.created_at at time zone 'America/Sao_Paulo')::date as day, count(*) as n,
                   coalesce(sum(x.commission_cents) filter (where x.status in ('finalizada', 'devolvida')), 0) as c
            from public.rides x where x.city_id = city and x.kind = city_ride_report.kind and x.created_at >= since group by 1) d),
    'top_routes', (select coalesce(jsonb_agg(jsonb_build_object('from', t.a, 'to', t.b, 'count', t.n) order by t.n desc), '[]')
      from (select x.pickup->>'neighborhood' as a, x.dropoff->>'neighborhood' as b, count(*) as n
            from public.rides x where x.city_id = city and x.kind = city_ride_report.kind and x.created_at >= since
            group by 1, 2 order by count(*) desc limit 5) t),
    'partners', (select coalesce(jsonb_agg(jsonb_build_object('name', t.name, 'count', t.n, 'earned_cents', t.e) order by t.n desc), '[]')
      from (select pf.full_name as name, count(*) as n, sum(x.partner_cents + x.extra_cents) as e
            from public.rides x join public.profiles pf on pf.id = x.partner_id
            where x.city_id = city and x.kind = city_ride_report.kind and x.created_at >= since and x.status in ('finalizada', 'devolvida')
            group by pf.full_name order by count(*) desc limit 10) t))
    from public.rides r where r.city_id = city and r.kind = city_ride_report.kind and r.created_at >= since);
end $$;
revoke all on function public.city_ride_report(uuid, text, integer) from public, anon;
grant execute on function public.city_ride_report(uuid, text, integer) to authenticated;
