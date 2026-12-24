-- Bônus do pico com 1 clique (decisão do Danilo por card, 24/12): no pico sem hora marcada, o gestor liga o
-- bônus por entrega da cidade (peak_bonus_cents, padrão R$ 1,00) por 1 hora, mesmo fora dos horários
-- cadastrados e mesmo com o bônus dos horários desligado. Pode desligar antes. Referência: pico dinâmico do DoorDash.
-- Guarda o fim em cities.rules.peak_boost_until (como rain_until). Só o bônus muda: fila de espera e
-- limite de entregas do pico continuam presos aos horários cadastrados.

create function app.peak_boost_until(c uuid, at_time timestamptz default now())
returns timestamptz language sql stable security definer set search_path = '' as $$
  select case when (rules->>'peak_boost_until') is not null and (rules->>'peak_boost_until')::timestamptz > at_time
              then (rules->>'peak_boost_until')::timestamptz end
  from public.cities where id = c;
$$;
revoke all on function app.peak_boost_until(uuid, timestamptz) from public, anon, authenticated;

create or replace function app.peak_bonus(c uuid, at_time timestamptz default now())
returns integer language sql stable security definer set search_path = '' as $$
  select case when (app.city_rule(c, 'peak_bonus_enabled', 0) = 1 and (app.peak_now(c, at_time)).id is not null)
                or app.peak_boost_until(c, at_time) is not null
              then greatest(app.city_rule(c, 'peak_bonus_cents', 100), 0)::int else 0 end;
$$;
revoke all on function app.peak_bonus(uuid, timestamptz) from public, anon, authenticated;

-- Liga (por 1 hora a partir de agora) ou desliga o bônus. Quem tem a tela Horários de pico.
create function public.city_peak_boost(city uuid, turn_on boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  before timestamptz;
  after timestamptz := case when turn_on then now() + interval '1 hour' end;
begin
  perform app.require_city_screen(city, 'pico');
  before := app.peak_boost_until(city);
  update public.cities
     set rules = case when after is null then coalesce(rules, '{}') - 'peak_boost_until'
                      else coalesce(rules, '{}') || jsonb_build_object('peak_boost_until', after) end
   where id = city;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (city, (select auth.uid()), 'cities', city::text, case when turn_on then 'bonus_pico_ligado' else 'bonus_pico_desligado' end,
          jsonb_build_object('peak_boost_until', before), jsonb_build_object('peak_boost_until', after));
  return jsonb_build_object('until', after, 'bonus_cents', greatest(app.city_rule(city, 'peak_bonus_cents', 100), 0)::int);
end $$;
revoke all on function public.city_peak_boost(uuid, boolean) from public, anon;
grant execute on function public.city_peak_boost(uuid, boolean) to authenticated;

-- App do entregador: o cartão "Horário de pico agora" também aparece com o bônus ligado na hora.
create or replace function public.partner_peak()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me public.partners := app.me_partner(); w public.peak_windows; boost timestamptz;
begin
  w := app.peak_now(me.city_id);
  boost := app.peak_boost_until(me.city_id);
  return jsonb_build_object(
    'bonus_cents', case when app.city_rule(me.city_id, 'peak_bonus_enabled', 0) = 1 or boost is not null
                        then greatest(app.city_rule(me.city_id, 'peak_bonus_cents', 100), 0)::int else 0 end,
    'active', w.id is not null or boost is not null,
    'until', case when boost is not null and (w.id is null or to_char(boost at time zone 'America/Sao_Paulo', 'HH24:MI:SS') > w.end_time::text)
                  then to_char(boost at time zone 'America/Sao_Paulo', 'HH24:MI:SS') else w.end_time::text end,
    'max_partners', w.max_partners,
    'waiting', me.online and app.peak_waiting(me.id, me.city_id),
    'ahead', case when me.online then app.peak_ahead(me.id, me.city_id) else null end,
    'windows', (select coalesce(jsonb_agg(jsonb_build_object('weekday', p.weekday, 'start_time', p.start_time, 'end_time', p.end_time) order by p.weekday, p.start_time), '[]')
      from public.peak_windows p where p.city_id = me.city_id));
end $$;
revoke all on function public.partner_peak() from public, anon;
grant execute on function public.partner_peak() to authenticated;

-- Horários de pico e Central: mostram até quando vai o bônus ligado na hora
create or replace function public.city_peak(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare w public.peak_windows;
begin
  if not app.city_can(city, 'pico') then raise exception 'Sem permissão nesta cidade'; end if;
  w := app.peak_now(city);
  return jsonb_build_object(
    'bonus_enabled', app.city_rule(city, 'peak_bonus_enabled', 0) = 1,
    'bonus_cents', greatest(app.city_rule(city, 'peak_bonus_cents', 100), 0)::int,
    'boost_until', app.peak_boost_until(city),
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

create or replace function public.city_pulse(city uuid)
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
    'peak_bonus', app.peak_bonus(city) > 0,
    'peak_bonus_cents', greatest(app.city_rule(city, 'peak_bonus_cents', 100), 0)::int,
    'boost_until', app.peak_boost_until(city),
    'rain', coalesce((select (c.rules->>'rain_until')::timestamptz > now() from public.cities c where c.id = city), false));
end $$;
revoke all on function public.city_pulse(uuid) from public, anon;
grant execute on function public.city_pulse(uuid) to authenticated;
