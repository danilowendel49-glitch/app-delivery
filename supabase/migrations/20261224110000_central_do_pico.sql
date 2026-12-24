-- Central do pico (bateria de 24/12): o gestor vê comida, encomendas e mototáxi num lugar só.
-- 1. "Faltam entregadores: X online" contava os mototaxistas, que não levam comida.
-- 2. Horários de pico mostrava "99 entregas" para o mototaxista (marcador interno) e misturava os dois.
-- 3. city_pulse: o que está acontecendo agora em cada serviço, lojas em cozinha cheia e entregadores
--    perto do limite de dinheiro. Só leitura, sem mudar regra nem dinheiro.

create or replace function app.city_capacity(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  waiting int;
  ready int;
  oldest timestamptz;
  free int;
  online int;
  b public.city_busy;
  mode text;
  auto_on boolean;
  active boolean;
  extra int;
begin
  select count(*), count(*) filter (where o.status = 'pronto'),
         min(coalesce(app.status_at(o.id, 'pronto'), o.dispatch_started_at, o.updated_at))
    into waiting, ready, oldest
  from public.orders o
  where o.city_id = city and o.type = 'entrega' and not o.own_delivery and o.partner_id is null
    and o.status in ('aceito', 'em_preparo', 'pronto') and o.scheduled_for is null and app.dispatch_due(o);
  -- online conta só quem está nas entregas (mototaxista não leva comida)
  select count(*) filter (where app.partner_can_take(p.id, city, 1)), count(*) into free, online
  from public.partners p
  where p.city_id = city and p.status = 'aprovado' and p.online and p.work_mode = 'entregas'
    and p.position_updated_at > now() - interval '5 minutes';
  select * into b from public.city_busy where city_id = city;
  mode := case when b.city_id is null or b.mode = 'auto' or (b.until is not null and b.until <= now()) then 'auto' else b.mode end;
  auto_on := waiting >= greatest(1, app.city_rule(city, 'busy_min_waiting', 3)::int) and waiting > free;
  active := case mode when 'ligado' then true when 'desligado' then false else auto_on end;
  extra := least(60, greatest(5, coalesce(case when mode <> 'auto' or b.until is null or b.until > now() then b.extra_minutes end,
                                          app.city_rule(city, 'busy_extra_minutes', 10)::int)));
  return jsonb_build_object(
    'waiting', waiting, 'waiting_ready', ready, 'oldest_since', oldest,
    'free_partners', free, 'online_partners', online,
    'mode', mode, 'until', case when mode <> 'auto' then b.until end,
    'auto_on', auto_on, 'active', active, 'extra_minutes', extra,
    'dispatch_when', coalesce(nullif((select c.rules->>'dispatch_when' from public.cities c where c.id = city), ''), 'pronto'),
    'auto_dispatch', app.city_rule(city, 'auto_dispatch', 0) = 1);
end $$;

revoke all on function app.city_capacity(uuid) from public, anon, authenticated;

create or replace function public.city_peak(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare w public.peak_windows;
begin
  if not app.city_can(city, 'pico') then raise exception 'Sem permissão nesta cidade'; end if;
  w := app.peak_now(city);
  return jsonb_build_object(
    'bonus_enabled', app.city_rule(city, 'peak_bonus_enabled', 0) = 1,
    'bonus_cents', greatest(app.city_rule(city, 'peak_bonus_cents', 100), 0)::int,
    'now', case when w.id is null then null else jsonb_build_object('id', w.id, 'end_time', w.end_time, 'max_partners', w.max_partners) end,
    'windows', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'weekday', p.weekday, 'start_time', p.start_time, 'end_time', p.end_time, 'max_partners', p.max_partners) order by p.weekday, p.start_time), '[]')
      from public.peak_windows p where p.city_id = city),
    'online', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(pf.full_name, 'Entregador'), 'since', s.started_at,
        'work_mode', p.work_mode,
        -- pedidos + encomendas/corridas, cada um contando 1 (o 99 do mototáxi é só marcador do despacho)
        'active_orders', (select count(*)::int from public.orders o where o.partner_id = p.id and o.status in ('aceito', 'em_preparo', 'pronto', 'coletado'))
                       + (select count(*)::int from public.rides r where r.partner_id = p.id and r.status in ('a_caminho', 'coletado', 'em_viagem', 'devolvendo')),
        'waiting', case when p.work_mode = 'moto' then false else app.peak_waiting(p.id, city) end) order by p.work_mode, s.started_at), '[]')
      from public.partners p join public.profiles pf on pf.id = p.id
      join public.partner_sessions s on s.partner_id = p.id and s.ended_at is null
      where p.city_id = city and p.online and p.status = 'aprovado'));
end $$;

create function public.city_pulse(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  lim int;
  w public.peak_windows;
begin
  perform app.require_city_staff(city);
  lim := app.cash_limit_cents(city);
  w := app.peak_now(city);
  return jsonb_build_object(
    'rides', (select coalesce(jsonb_object_agg(k.kind, jsonb_build_object(
        'enabled', coalesce(rs.enabled, false), 'paused', coalesce(rs.paused, false), 'search_minutes', coalesce(rs.search_minutes, 15),
        'searching', (select count(*)::int from public.rides r where r.city_id = city and r.kind = k.kind and r.status = 'procurando'),
        'oldest_since', (select min(coalesce(r.dispatch_started_at, r.created_at)) from public.rides r
                         where r.city_id = city and r.kind = k.kind and r.status = 'procurando'),
        'active', (select count(*)::int from public.rides r where r.city_id = city and r.kind = k.kind
                   and r.status in ('a_caminho', 'coletado', 'em_viagem', 'devolvendo')),
        'done_hour', (select count(*)::int from public.rides r where r.city_id = city and r.kind = k.kind
                      and r.status in ('finalizada', 'devolvida') and r.finished_at > now() - interval '1 hour'),
        'cancelled_hour', (select count(*)::int from public.rides r where r.city_id = city and r.kind = k.kind
                           and r.status = 'cancelada' and r.cancelled_at > now() - interval '1 hour'))), '{}')
      from (values ('encomenda'), ('moto')) k (kind)
      left join public.ride_settings rs on rs.city_id = city and rs.kind = k.kind),
    'pilots', (select jsonb_build_object('online', count(*)::int,
        'free', count(*) filter (where not exists (select 1 from public.rides r where r.partner_id = p.id
                                                   and r.status in ('a_caminho', 'coletado', 'em_viagem', 'devolvendo')))::int)
      from public.partners p where p.city_id = city and p.status = 'aprovado' and p.online and p.work_mode = 'moto'),
    'kitchens', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'extra_minutes', s.busy_extra_minutes,
        'until', s.busy_until, 'auto', s.kitchen_auto_kind, 'paused_until', case when s.paused_until > now() then s.paused_until end) order by s.name), '[]')
      from public.stores s where s.city_id = city and (s.busy_extra_minutes > 0 or s.paused_until > now())),
    'cash_limit_cents', lim,
    'cash_near_limit', case when lim > 0 then (select count(*)::int from public.partners p
        where p.city_id = city and p.status = 'aprovado' and p.online and p.work_mode = 'entregas'
          and app.partner_cash_in_hand(p.id) >= lim * 0.8 and app.partner_cash_in_hand(p.id) < lim) else 0 end,
    'cash_at_limit', case when lim > 0 then (select count(*)::int from public.partners p
        where p.city_id = city and p.status = 'aprovado' and p.online and p.work_mode = 'entregas'
          and app.partner_cash_in_hand(p.id) >= lim) else 0 end,
    'peak_now', w.id is not null,
    'peak_bonus', app.city_rule(city, 'peak_bonus_enabled', 0) = 1,
    'rain', coalesce((select (c.rules->>'rain_until')::timestamptz > now() from public.cities c where c.id = city), false));
end $$;
revoke all on function public.city_pulse(uuid) from public, anon;
grant execute on function public.city_pulse(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Encomendas e corridas fora do limite de dinheiro na mão e do Caixa (decisão do Danilo, 24/12):
--    o valor (dinheiro ou Pix direto) já é do entregador; a parte do app sai no fechamento da semana.
--    O extrato do entregador continua mostrando tudo, porque o fechamento desconta a parte do app.
create or replace function app.partner_cash_in_hand(pid uuid)
returns int language sql stable security definer set search_path = '' as $$
  select coalesce(-sum(w.amount_cents), 0)::int from public.wallet_entries w
  where w.owner_type = 'parceiro' and w.owner_id = pid and w.week = app.week_of(now())
    and w.kind in ('dinheiro_recebido', 'dinheiro_entregue') and w.ride_id is null;
$$;

create or replace function public.city_cash_day(city uuid, day date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  d date := coalesce(day, app.sp_day(now()));
begin
  perform app.require_city_screen(city, 'caixa');
  return jsonb_build_object(
    'day', d,
    'today', app.sp_day(now()),
    'can_adjust', app.is_city_admin(city),
    'pix_key', (select s.pix_key from public.city_cash_settings s where s.city_id = city),
    'pix_holder', (select s.pix_holder from public.city_cash_settings s where s.city_id = city),
    'note', (select n.note from public.cash_day_notes n where n.city_id = city and n.day = d),
    'older_open', (select jsonb_build_object('orders', count(*), 'cents', coalesce(sum(-w.amount_cents - coalesce(c.returned_cents, 0)), 0),
                          'last_day', max(app.sp_day(w.created_at)))
      from public.wallet_entries w left join public.cash_checks c on c.order_id = w.order_id
      where w.city_id = city and w.owner_type = 'parceiro' and w.kind = 'dinheiro_recebido' and w.ride_id is null
        and app.sp_day(w.created_at) < d and w.created_at > now() - interval '30 days'
        and coalesce(c.status, 'aguardando') in ('aguardando', 'problema')
        and not app.partner_week_locked(w.owner_id, w.week)),
    'partners', (select coalesce(jsonb_agg(x order by x.name), '[]') from (
      select pa.id, coalesce(pf.full_name, 'Entregador') as name, app.mask_phone(pf.phone) as phone,
             sum(-w.amount_cents)::int as received_cents,
             sum(coalesce(c.returned_cents, 0))::int as returned_cents,
             bool_or(app.partner_week_locked(pa.id, w.week)) as locked,
             max(c.messaged_at) as messaged_at,
             jsonb_agg(jsonb_build_object('id', w.order_id, 'number', o.number, 'store_name', s.name, 'total_cents', -w.amount_cents,
                       'change_for_cents', o.change_for_cents, 'at', w.created_at, 'status', coalesce(c.status, 'aguardando'),
                       'returned_cents', coalesce(c.returned_cents, 0), 'note', c.note) order by w.created_at) as orders
      from public.wallet_entries w
      join public.partners pa on pa.id = w.owner_id
      join public.profiles pf on pf.id = pa.id
      left join public.orders o on o.id = w.order_id
      left join public.stores s on s.id = o.store_id
      left join public.cash_checks c on c.order_id = w.order_id
      where w.city_id = city and w.owner_type = 'parceiro' and w.kind = 'dinheiro_recebido' and w.ride_id is null and app.sp_day(w.created_at) = d
      group by pa.id, pf.full_name, pf.phone) x));
end $$
;

create or replace function public.city_check_cash_all(city uuid, partner uuid, day date)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  o uuid;
  n int := 0;
begin
  perform app.require_city_screen(city, 'caixa');
  for o in select w.order_id from public.wallet_entries w
           left join public.cash_checks c on c.order_id = w.order_id
           where w.city_id = city and w.owner_type = 'parceiro' and w.owner_id = partner and w.kind = 'dinheiro_recebido' and w.ride_id is null
             and app.sp_day(w.created_at) = day and coalesce(c.status, 'aguardando') = 'aguardando' loop
    perform public.city_check_cash(o, 'entregou');
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.city_cash_messaged(city uuid, partner uuid, day date)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  perform app.require_city_screen(city, 'caixa');
  insert into public.cash_checks (order_id, city_id, partner_id, expected_cents, messaged_at)
  select w.order_id, w.city_id, w.owner_id, -w.amount_cents, now()
  from public.wallet_entries w left join public.cash_checks c on c.order_id = w.order_id
  where w.city_id = city and w.owner_type = 'parceiro' and w.owner_id = partner and w.kind = 'dinheiro_recebido' and w.ride_id is null
    and app.sp_day(w.created_at) = day and coalesce(c.status, 'aguardando') in ('aguardando', 'parcial', 'problema')
  on conflict on constraint cash_checks_pkey do update set messaged_at = now();
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Mapa: encomendas e corridas aparecem; mototaxista com a conta certa (não "99 entregas")
-- ---------------------------------------------------------------------------
create or replace function public.city_map(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.city_can(city, 'mapa') then raise exception 'Sem permissão nesta cidade'; end if;
  return jsonb_build_object(
    'center', app.city_center(city),
    'stores', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'lat', app.lat(s.location), 'lng', app.lng(s.location),
        'open', app.store_open_now(s.id)) order by s.name), '[]')
      from public.stores s where s.city_id = city and s.status = 'ativa' and s.location is not null),
    'partners', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(pf.full_name, 'Entregador'),
        'lat', app.lat(p.position), 'lng', app.lng(p.position), 'online', p.online, 'updated_at', p.position_updated_at,
        'work_mode', p.work_mode,
        'active_orders', (select count(*)::int from public.orders o where o.partner_id = p.id and o.status in ('aceito', 'em_preparo', 'pronto', 'coletado'))
                       + (select count(*)::int from public.rides r where r.partner_id = p.id and r.status in ('a_caminho', 'coletado', 'em_viagem', 'devolvendo')),
        'on_shift', app.partner_on_shift(p.id, city)) order by pf.full_name), '[]')
      from public.partners p join public.profiles pf on pf.id = p.id
      where p.city_id = city and p.status = 'aprovado' and p.position is not null
        and (p.online or app.partner_active_orders(p.id) > 0)),
    'orders', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'number', o.number, 'status', o.status, 'store', s.name,
        'partner_id', o.partner_id, 'lat', app.lat(app.order_destination(o)), 'lng', app.lng(app.order_destination(o)),
        'waiting_partner', o.partner_id is null and o.dispatch_started_at is not null) order by o.number), '[]')
      from public.orders o join public.stores s on s.id = o.store_id
      where o.city_id = city and o.type = 'entrega' and o.status in ('aceito', 'em_preparo', 'pronto', 'coletado')
        and app.order_destination(o) is not null),
    -- procurando ou indo buscar: ponto da coleta; já coletado / em viagem: ponto do destino
    'rides', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'number', r.number, 'kind', r.kind, 'status', r.status,
        'lat', app.lat(case when r.status in ('procurando', 'a_caminho') then r.pickup_point else r.dropoff_point end),
        'lng', app.lng(case when r.status in ('procurando', 'a_caminho') then r.pickup_point else r.dropoff_point end),
        'waiting_partner', r.status = 'procurando') order by r.number), '[]')
      from public.rides r
      where r.city_id = city and r.status in ('procurando', 'a_caminho', 'coletado', 'em_viagem', 'devolvendo')
        and r.pickup_point is not null and r.dropoff_point is not null));
end $$;
