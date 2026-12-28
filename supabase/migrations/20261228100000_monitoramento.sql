-- Monitoramento da cidade (pedido do Danilo em 28/12; desenho aprovado por voz às 17h de Brasília: "Sim, quero").
--
-- A tela junta os atrasos de delivery, encomendas e mototáxi pela causa, mostra quem mais está sentindo e
-- aplica uma "solução pronta" com um clique. A conta de quem está atrasado continua a mesma da Central
-- (packages/shared/order-watch.ts); o banco entrega os dados numa chamada só e executa os passos.
--
--   public.city_monitor(city)                           tudo que a tela lê, numa chamada
--   public.city_monitor_apply(city, cause, steps, ...)  aplica os passos escolhidos e registra
--   public.city_monitor_undo(action)                    desfaz o que dá para desfazer
--   public.city_monitor_claim(city, cause, take)        "Assumir" uma causa
--   public.city_set_partner_limit(city, n, minutes)     entregas por entregador, por um tempo
--   public.city_pause_service(city, kind, minutes)      pausa encomendas ou mototáxi por um tempo
--   public.city_reassign_order(order, partner)          troca o entregador que ficou sem sinal, antes da coleta
--
-- Regras de dinheiro não mudam: os passos chamam as funções que já existiam (cozinha cheia, aviso de atraso,
-- prazo da cidade, chamar desligados, bônus do pico, passar pedido). A troca de entregador paga ao novo
-- a mesma conta do "Passar" (city_assign_partner).

-- ------------------------------------------------------------------------------------------------ 1. entregas por entregador, na hora
-- A central sobe ou desce o limite por um tempo (cities.rules.partner_max_orders_now + _until). Passado o tempo,
-- volta sozinho para a regra da cidade (2 no normal, 3 nos horários de pico). O limite próprio do entregador
-- (partner_restrictions.max_orders) continua valendo acima de tudo.
create function app.partner_limit_now(city uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select case when nullif(c.rules->>'partner_max_orders_now_until', '')::timestamptz > now()
              then least(5, greatest(1, nullif(c.rules->>'partner_max_orders_now', '')::int)) end
  from public.cities c where c.id = city;
$$;
revoke all on function app.partner_limit_now(uuid) from public, anon, authenticated;

create function app.city_partner_limit(city uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select least(5, greatest(1, coalesce(
    app.partner_limit_now(city),
    case when (app.peak_now(city)).id is not null
         then app.city_rule(city, 'partner_max_orders_peak', greatest(3, app.city_rule(city, 'partner_max_orders', 2)))
         else app.city_rule(city, 'partner_max_orders', 2) end)::int));
$$;
revoke all on function app.city_partner_limit(uuid) from public, anon, authenticated;

create or replace function app.partner_max_orders(pid uuid, city uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select least(5, greatest(1, coalesce(
    (select r.max_orders from public.partner_restrictions r where r.partner_id = pid),
    app.city_partner_limit(city))::int));
$$;

create function public.city_set_partner_limit(city uuid, max_orders integer, minutes integer default 120)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  before_n int;
  until_at timestamptz;
begin
  perform app.require_city_staff(city);
  before_n := app.city_partner_limit(city);
  if max_orders is null then
    update public.cities set rules = coalesce(rules, '{}') - 'partner_max_orders_now' - 'partner_max_orders_now_until' where id = city;
  else
    if max_orders < 1 or max_orders > 5 then raise exception 'O limite de entregas ao mesmo tempo vai de 1 a 5'; end if;
    if minutes is null or minutes < 15 or minutes > 360 then raise exception 'Escolha de 15 minutos a 6 horas'; end if;
    until_at := now() + make_interval(mins => minutes);
    update public.cities set rules = coalesce(rules, '{}')
      || jsonb_build_object('partner_max_orders_now', max_orders, 'partner_max_orders_now_until', until_at) where id = city;
  end if;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (city, (select auth.uid()), 'cities', city::text, 'limite_de_entregas_agora',
          jsonb_build_object('limit', before_n), jsonb_build_object('limit', max_orders, 'until', until_at));
  return jsonb_build_object('before', before_n, 'now', app.city_partner_limit(city), 'until', until_at);
end $$;
revoke all on function public.city_set_partner_limit(uuid, integer, integer) from public, anon;
grant execute on function public.city_set_partner_limit(uuid, integer, integer) to authenticated;

-- ------------------------------------------------------------------------------------------------ 2. pausar encomendas ou mototáxi por um tempo
-- Pausa com hora para voltar. Quem está na central pausa e volta; ligar e desligar o serviço continua com o
-- franqueado (e, no mototáxi, ligar continua só com a rede). Pausa sem hora, feita pelo franqueado nos
-- ajustes, só ele desfaz.
alter table public.ride_settings add column paused_until timestamptz;

create function app.ride_settings_pause_timer()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- Quem muda a pausa sem mexer na hora de voltar (os ajustes do franqueado) apaga o relógio
  if new.paused is distinct from old.paused and new.paused_until is not distinct from old.paused_until then
    new.paused_until := null;
  end if;
  return new;
end $$;
create trigger ride_settings_pause_timer before update on public.ride_settings
  for each row execute function app.ride_settings_pause_timer();

create function public.city_pause_service(city uuid, kind text, minutes integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.ride_settings;
  until_at timestamptz;
begin
  perform app.require_city_staff(city);
  select * into s from public.ride_settings x where x.city_id = city and x.kind = city_pause_service.kind for update;
  if s.city_id is null then raise exception 'Serviço desconhecido'; end if;
  if not s.enabled then raise exception 'Este serviço está desligado nesta cidade'; end if;
  if coalesce(minutes, 0) = 0 then
    if s.paused and s.paused_until is null and not app.is_city_admin(city) then
      raise exception 'Este serviço foi pausado pelo franqueado. Só ele volta.';
    end if;
    update public.ride_settings x set paused = false, paused_until = null, pause_note = null,
      updated_at = now(), updated_by = (select auth.uid())
    where x.city_id = city and x.kind = city_pause_service.kind;
  else
    if minutes < 10 or minutes > 180 then raise exception 'Escolha de 10 minutos a 3 horas'; end if;
    if s.paused and s.paused_until is null and not app.is_city_admin(city) then
      raise exception 'Este serviço já está pausado pelo franqueado';
    end if;
    until_at := now() + make_interval(mins => minutes);
    update public.ride_settings x set paused = true, paused_until = until_at,
      pause_note = 'Muito movimento agora. Voltamos por volta das ' || to_char(until_at at time zone 'America/Sao_Paulo', 'HH24:MI') || '.',
      updated_at = now(), updated_by = (select auth.uid())
    where x.city_id = city and x.kind = city_pause_service.kind;
  end if;
  return jsonb_build_object('paused', until_at is not null, 'until', until_at);
end $$;
revoke all on function public.city_pause_service(uuid, text, integer) from public, anon;
grant execute on function public.city_pause_service(uuid, text, integer) to authenticated;

create function app.ride_pauses_end()
returns void language sql security definer set search_path = '' as $$
  update public.ride_settings set paused = false, paused_until = null, pause_note = null
  where paused and paused_until is not null and paused_until <= now();
$$;
revoke all on function app.ride_pauses_end() from public, anon, authenticated;
select cron.schedule('pausa-de-servico-acaba', '* * * * *', 'select app.ride_pauses_end()');

-- ------------------------------------------------------------------------------------------------ 3. trocar o entregador que ficou sem sinal
-- Só antes da coleta e só quando o entregador do pedido está sem sinal há mais tempo que a regra da cidade
-- (watch_gps_minutes, padrão 5). O novo recebe a mesma conta do "Passar" da central.
create function public.city_reassign_order(order_id uuid, partner_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  old public.partners;
  p public.partners;
  st public.stores;
  km numeric;
  silent int;
begin
  select * into o from public.orders where id = order_id for update;
  perform app.require_city_staff(o.city_id);
  if o.partner_id is null then raise exception 'Este pedido ainda não tem entregador'; end if;
  if o.type <> 'entrega' or o.status not in ('aceito', 'em_preparo', 'pronto') then
    raise exception 'Só dá para trocar o entregador antes da coleta';
  end if;
  if o.partner_id = city_reassign_order.partner_id then raise exception 'O pedido já está com este entregador'; end if;
  select * into old from public.partners x where x.id = o.partner_id;
  silent := greatest(1, app.city_rule(o.city_id, 'watch_gps_minutes', 5)::int);
  if old.position_updated_at is not null and old.position_updated_at > now() - make_interval(mins => silent) then
    raise exception 'O entregador deste pedido está com sinal. A troca só vale depois de % min sem sinal.', silent;
  end if;
  select * into p from public.partners x where x.id = city_reassign_order.partner_id;
  if p.id is null or p.city_id <> o.city_id or p.status <> 'aprovado' then raise exception 'Entregador não encontrado nesta cidade'; end if;
  if not app.partner_allowed(p.id, o) then
    raise exception 'Este entregador tem uma restrição que não deixa pegar este pedido (%). Escolha outro.', app.partner_block_reason(p.id, o);
  end if;
  select * into st from public.stores where id = o.store_id;
  km := app.km(st.location, app.order_destination(o));
  perform app.as_server();
  update public.dispatch_offers set responded_at = now(), response = 'cancelado' where dispatch_offers.order_id = o.id and responded_at is null;
  update public.orders set partner_id = p.id, partner_accepted_at = now(), partner_at_store_at = null, dispatch_alert = false,
    partner_amount_cents = app.partner_pay(o.city_id, km) + o.dispatch_bonus_cents + o.delivery_surcharge_cents,
    partner_bonus_cents = o.dispatch_bonus_cents + app.rain_bonus(o.city_id) + app.peak_bonus(o.city_id),
    partner_km = coalesce(app.km(p.position, st.location), 0) + coalesce(km, 0), updated_at = now()
  where id = o.id;
  insert into public.order_events (order_id, status, by_profile, note)
  values (o.id, o.status, (select auth.uid()), 'Central trocou o entregador: o anterior ficou sem sinal');
end $$;
revoke all on function public.city_reassign_order(uuid, uuid) from public, anon;
grant execute on function public.city_reassign_order(uuid, uuid) to authenticated;

-- Entregador livre mais perto da loja para este pedido (a mesma conta de city_nearest_partners, um só)
create function app.order_nearest_free(o public.orders)
returns table (partner_id uuid, meters numeric) language sql stable security definer set search_path = '' as $$
  select p.id, round(extensions.st_distance(p.position, st.location)::numeric)
  from public.partners p join public.stores st on st.id = o.store_id
  where p.city_id = o.city_id and p.status = 'aprovado' and p.online and p.work_mode = 'entregas'
    and p.id is distinct from o.partner_id
    and p.position is not null and p.position_updated_at > now() - interval '5 minutes'
    and app.partner_can_take(p.id, o.city_id, 1)
    and app.partner_allowed(p.id, o)
  order by extensions.st_distance(p.position, st.location)
  limit 1;
$$;
revoke all on function app.order_nearest_free(public.orders) from public, anon, authenticated;

-- Entregador (encomenda) ou piloto (mototáxi) livre mais perto da coleta, com as mesmas travas do despacho:
-- modo certo, bicicleta não leva pacote grande, Pix direto só com chave, no pico a encomenda só para quem não
-- leva comida, piloto aprovado (mulher quando pedido) e quem o cliente bloqueou fica de fora.
create function app.ride_nearest_free(r public.rides)
returns table (partner_id uuid, meters numeric) language sql stable security definer set search_path = '' as $$
  select p.id, round(extensions.st_distance(p.position, r.pickup_point)::numeric)
  from public.partners p
  where p.city_id = r.city_id and p.status = 'aprovado' and p.online
    and p.id is distinct from r.partner_id
    and p.work_mode = case r.kind when 'moto' then 'moto' else 'entregas' end
    and (r.kind = 'moto' or r.package->>'size' <> 'G' or p.vehicle <> 'bicicleta')
    and (r.payment_method <> 'pix_direto' or app.partner_direct_pix_key(p.id) is not null)
    and p.position is not null and p.position_updated_at > now() - interval '5 minutes'
    and app.partner_can_take(p.id, r.city_id, case r.kind when 'moto' then 99 else 1 end)
    -- No pico a encomenda só vai para quem não está levando comida (a mesma regra do despacho)
    and (r.kind <> 'encomenda' or not app.parcel_free_only(r.city_id) or app.partner_active_orders(p.id) = 0)
    and (r.kind <> 'moto' or exists (select 1 from public.moto_pilots m where m.partner_id = p.id and m.status = 'aprovado'
           and (not r.women_only or m.is_woman)))
    and not exists (select 1 from public.partner_blocks b where b.customer_id = r.customer_id and b.partner_id = p.id)
  order by extensions.st_distance(p.position, r.pickup_point)
  limit 1;
$$;
revoke all on function app.ride_nearest_free(public.rides) from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------ 4. registro das soluções e "Assumir"
create table public.monitor_actions (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id) on delete cascade,
  cause text not null check (cause in ('cozinha', 'sem_entregador', 'loja_nao_aceitou', 'sem_sinal', 'coleta_parada',
    'entrega_demorando', 'corrida_sem_piloto', 'encomenda_sem_entregador', 'corrida_demorando', 'encomenda_demorando',
    'emergencia', 'ajuste')),
  cause_key text not null check (length(cause_key) between 1 and 80),
  title text not null check (length(title) between 1 and 80),
  steps jsonb not null default '[]',
  subject jsonb not null default '{}',
  before_count integer not null default 0 check (before_count between 0 and 100000),
  source text not null default 'manual' check (source in ('manual', 'automatico')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  undone_at timestamptz,
  undone_by uuid references public.profiles (id) on delete set null
);
comment on table public.monitor_actions is 'Soluções aplicadas pelo Monitoramento da cidade (o que foi feito, por quem e quantos atrasos havia). Escrita só pelas funções.';
create index monitor_actions_city_idx on public.monitor_actions (city_id, created_at desc);
create index monitor_actions_created_by_idx on public.monitor_actions (created_by);
create index monitor_actions_undone_by_idx on public.monitor_actions (undone_by);
alter table public.monitor_actions enable row level security;
alter table public.monitor_actions force row level security;
revoke all on public.monitor_actions from anon, authenticated;
grant select on public.monitor_actions to authenticated;
create policy monitor_actions_select on public.monitor_actions for select to authenticated using (app.is_city_staff(city_id));

create table public.monitor_claims (
  city_id uuid not null references public.cities (id) on delete cascade,
  cause_key text not null check (length(cause_key) between 1 and 80),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  claimed_at timestamptz not null default now(),
  primary key (city_id, cause_key)
);
comment on table public.monitor_claims is 'Quem da central assumiu cada causa de atraso no Monitoramento. Vale por 2 horas.';
create index monitor_claims_profile_idx on public.monitor_claims (profile_id);
alter table public.monitor_claims enable row level security;
alter table public.monitor_claims force row level security;
revoke all on public.monitor_claims from anon, authenticated;
grant select on public.monitor_claims to authenticated;
create policy monitor_claims_select on public.monitor_claims for select to authenticated using (app.is_city_staff(city_id));

create function public.city_monitor_claim(city uuid, cause_key text, take boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_city_staff(city);
  if cause_key is null or length(cause_key) not between 1 and 80 then raise exception 'Causa desconhecida'; end if;
  delete from public.monitor_claims c where c.city_id = city and c.claimed_at < now() - interval '2 hours';
  if coalesce(take, true) then
    insert into public.monitor_claims (city_id, cause_key, profile_id) values (city, city_monitor_claim.cause_key, (select auth.uid()))
    on conflict on constraint monitor_claims_pkey do update set profile_id = excluded.profile_id, claimed_at = now();
  else
    delete from public.monitor_claims c where c.city_id = city and c.cause_key = city_monitor_claim.cause_key;
  end if;
end $$;
revoke all on function public.city_monitor_claim(uuid, text, boolean) from public, anon;
grant execute on function public.city_monitor_claim(uuid, text, boolean) to authenticated;

-- ------------------------------------------------------------------------------------------------ 5. o que a tela lê
-- Do cliente não sai nada além do bairro. De entregador e piloto sai o nome curto ("João S.").
create function public.city_monitor(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  r jsonb;
  me uuid := (select auth.uid());
begin
  perform app.require_city_staff(city);
  select coalesce(c.rules, '{}'::jsonb) into r from public.cities c where c.id = city;
  return jsonb_build_object(
    'checked_at', now(),
    'rules', (select coalesce(jsonb_object_agg(k, r -> k), '{}'::jsonb) from unnest(array[
        'accept_minutes', 'watch_prep_warn_pct', 'watch_ready_warn', 'watch_ready_late', 'watch_pickup_warn',
        'watch_pickup_late', 'watch_route_warn', 'watch_route_late', 'watch_gps_minutes']) k where r ? k),
    'orders', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', o.id, 'number', o.number, 'status', o.status, 'type', o.type, 'own_delivery', o.own_delivery,
        'store_id', o.store_id, 'store_name', s.name, 'prep_minutes', s.prep_minutes,
        'busy_extra_minutes', s.busy_extra_minutes, 'busy_until', s.busy_until,
        'scheduled_for', o.scheduled_for,
        'sent_at', app.status_at(o.id, 'enviado_loja'),
        'accepted_at', coalesce(app.status_at(o.id, 'aceito'), app.status_at(o.id, 'em_preparo')),
        'ready_at', app.status_at(o.id, 'pronto'),
        'picked_at', app.status_at(o.id, 'coletado'),
        'partner_id', o.partner_id,
        'partner_name', case when o.partner_id is not null then app.short_name(pf.full_name) end,
        'partner_accepted_at', o.partner_accepted_at, 'partner_at_store_at', o.partner_at_store_at,
        'gps_at', pa.position_updated_at,
        'neighborhood', o.address_snapshot->>'neighborhood',
        'dispatch_alert', o.dispatch_alert
      ) order by o.created_at), '[]'::jsonb)
      from public.orders o
      join public.stores s on s.id = o.store_id
      left join public.profiles pf on pf.id = o.partner_id
      left join public.partners pa on pa.id = o.partner_id
      where o.city_id = city and o.status in ('enviado_loja', 'aceito', 'em_preparo', 'pronto', 'coletado')),
    'rides', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', x.id, 'number', x.number, 'kind', x.kind, 'status', x.status,
        'created_at', x.created_at, 'accepted_at', x.accepted_at, 'picked_at', x.picked_at,
        'pickup', x.pickup->>'neighborhood', 'dropoff', x.dropoff->>'neighborhood',
        'partner_id', x.partner_id,
        'partner_name', case when x.partner_id is not null then app.short_name(pp.full_name) end,
        'gps_at', pa.position_updated_at,
        'dispatch_alert', x.dispatch_alert, 'sos_at', x.sos_at,
        'nearest', case when x.status = 'procurando' then
          (select jsonb_build_object('id', n.partner_id, 'name', app.short_name(pn.full_name), 'meters', n.meters)
           from app.ride_nearest_free(x) n join public.profiles pn on pn.id = n.partner_id) end
      ) order by x.created_at), '[]'::jsonb)
      from public.rides x
      left join public.profiles pp on pp.id = x.partner_id
      left join public.partners pa on pa.id = x.partner_id
      where x.city_id = city and x.status in ('procurando', 'a_caminho', 'coletado', 'em_viagem', 'devolvendo')),
    -- Pedidos parados com entregador sem sinal antes da coleta: já vem quem está livre mais perto da loja
    'swaps', (select coalesce(jsonb_agg(jsonb_build_object('order_id', o.id, 'partner_id', n.partner_id,
        'name', app.short_name(pn.full_name), 'meters', n.meters)), '[]'::jsonb)
      from public.orders o
      join public.partners pa on pa.id = o.partner_id
      cross join lateral app.order_nearest_free(o) n
      join public.profiles pn on pn.id = n.partner_id
      where o.city_id = city and o.type = 'entrega' and o.status in ('aceito', 'em_preparo', 'pronto')
        and (pa.position_updated_at is null
             or pa.position_updated_at <= now() - make_interval(mins => greatest(1, app.city_rule(city, 'watch_gps_minutes', 5)::int)))),
    'partners', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', app.short_name(pf.full_name), 'mode', p.work_mode,
        'active', (select count(*)::int from public.orders o where o.partner_id = p.id and o.status in ('aceito', 'em_preparo', 'pronto', 'coletado'))
                + (select count(*)::int from public.rides x where x.partner_id = p.id and x.status in ('a_caminho', 'coletado', 'em_viagem', 'devolvendo')),
        'free', p.position_updated_at > now() - interval '5 minutes'
                and app.partner_can_take(p.id, city, case p.work_mode when 'moto' then 99 else 1 end),
        'gps_at', p.position_updated_at) order by p.work_mode, pf.full_name), '[]'::jsonb)
      from public.partners p join public.profiles pf on pf.id = p.id
      where p.city_id = city and p.status = 'aprovado' and p.online),
    'offline', jsonb_build_object(
      'couriers', (select count(*)::int from public.partners p where p.city_id = city and p.status = 'aprovado' and not p.online and not p.moto_only),
      'pilots', (select count(*)::int from public.partners p join public.moto_pilots m on m.partner_id = p.id
                 where p.city_id = city and p.status = 'aprovado' and m.status = 'aprovado' and not p.online)),
    'capacity', app.city_capacity(city),
    'limit', jsonb_build_object(
      'now', app.city_partner_limit(city),
      'normal', least(5, greatest(1, app.city_rule(city, 'partner_max_orders', 2)::int)),
      'until', case when app.partner_limit_now(city) is not null then (r->>'partner_max_orders_now_until')::timestamptz end),
    'services', (select coalesce(jsonb_object_agg(s.kind, jsonb_build_object(
        'enabled', s.enabled, 'paused', s.paused, 'paused_until', s.paused_until)), '{}'::jsonb)
      from public.ride_settings s where s.city_id = city),
    'call', public.city_last_call(city),
    'late_pending', public.city_late_pending(city),
    'peak_boost_until', app.peak_boost_until(city),
    'peak_bonus_cents', greatest(app.city_rule(city, 'peak_bonus_cents', 100), 0)::int,
    'can_peak', app.city_can(city, 'pico'),
    'actions', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', a.id, 'cause', a.cause, 'cause_key', a.cause_key, 'title', a.title, 'steps', a.steps, 'subject', a.subject,
        'before_count', a.before_count, 'source', a.source, 'created_at', a.created_at, 'undone_at', a.undone_at,
        'by', case when a.created_by is not null then split_part(coalesce(nullif(trim(ap.full_name), ''), 'Alguém da central'), ' ', 1) end
      ) order by a.created_at desc), '[]'::jsonb)
      from (select * from public.monitor_actions m where m.city_id = city and m.created_at > now() - interval '6 hours'
            order by m.created_at desc limit 20) a
      left join public.profiles ap on ap.id = a.created_by),
    'claims', (select coalesce(jsonb_agg(jsonb_build_object(
        'cause_key', c.cause_key, 'by', split_part(coalesce(nullif(trim(cp.full_name), ''), 'Alguém da central'), ' ', 1),
        'by_me', c.profile_id = me, 'claimed_at', c.claimed_at)), '[]'::jsonb)
      from public.monitor_claims c left join public.profiles cp on cp.id = c.profile_id
      where c.city_id = city and c.claimed_at > now() - interval '2 hours'));
end $$;
revoke all on function public.city_monitor(uuid) from public, anon;
grant execute on function public.city_monitor(uuid) to authenticated;

-- ------------------------------------------------------------------------------------------------ 6. aplicar a solução
-- Cada passo roda separado: um que não pode ser feito agora (ex.: já chamaram há menos de 30 min) volta com o
-- motivo e não derruba os outros. Cada passo usa a função de sempre, com as permissões de sempre.
create function public.city_monitor_apply(city uuid, cause text, cause_key text, title text, steps text[],
                                          subject jsonb default '{}', before_count integer default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  step text;
  done jsonb := '[]';
  ok boolean;
  detail text;
  res jsonb;
  sid uuid;
  oid uuid;
  n int;
  mins int;
  lim int;
  o public.orders;
  x public.rides;
  pick record;
  names text[];
  aid uuid;
  prev_until timestamptz;
  sub jsonb := coalesce(subject, '{}');
begin
  perform app.require_city_staff(city);
  if steps is null or cardinality(steps) = 0 then raise exception 'Escolha pelo menos um passo'; end if;
  if cardinality(steps) > 12 then raise exception 'Passos demais'; end if;
  if cause is null or cause not in ('cozinha', 'sem_entregador', 'loja_nao_aceitou', 'sem_sinal', 'coleta_parada', 'entrega_demorando',
       'corrida_sem_piloto', 'encomenda_sem_entregador', 'corrida_demorando', 'encomenda_demorando', 'emergencia', 'ajuste')
     or cause_key is null or length(cause_key) not between 1 and 80
     or title is null or length(trim(title)) = 0 then
    raise exception 'Causa desconhecida';
  end if;
  if length(sub::text) > 6000 then raise exception 'Pedidos demais de uma vez. Aplique em partes.'; end if;
  foreach step in array steps loop
    ok := true;
    detail := null;
    begin
      case step
        when 'cozinha_cheia' then
          n := 0;
          for sid in
            select s.id from public.stores s
            where s.city_id = city and coalesce(s.busy_extra_minutes, 0) = 0
              and s.id in (select v::uuid from jsonb_array_elements_text(coalesce(sub->'store_ids', '[]')) v)
          loop
            perform public.store_set_busy(sid, 20, 2);
            n := n + 1;
          end loop;
          if n = 0 then raise exception 'As lojas já estavam marcadas como cozinha cheia'; end if;
          detail := case n when 1 then '1 loja com + 20 min no prazo' else n || ' lojas com + 20 min no prazo' end;
        when 'avisar_clientes' then
          res := public.city_notify_late(city);
          n := coalesce((res->>'sent')::int, 0);
          detail := case when n = 0 then 'Todos os atrasados já tinham sido avisados'
                         when n = 1 then '1 cliente avisado da nova previsão' else n || ' clientes avisados da nova previsão' end;
        when 'prazo_cidade' then
          perform public.city_set_busy(city, 'ligado', 10);
          detail := 'Prazo do app com + 10 min por 2 horas';
        when 'chamar_desligados' then
          res := public.city_call_partners(city);
          n := coalesce((res->>'called')::int, 0);
          if n = 0 then raise exception 'Não há entregador desligado para chamar'; end if;
          detail := case n when 1 then '1 entregador chamado' else n || ' entregadores chamados' end;
        when 'bonus_pico' then
          res := public.city_peak_boost(city, true);
          detail := 'Bônus de ' || app.brl((res->>'bonus_cents')::int) || ' por entrega até '
            || to_char((res->>'until')::timestamptz at time zone 'America/Sao_Paulo', 'HH24:MI');
        when 'limite' then
          lim := coalesce(nullif(sub->>'limit', '')::int, least(5, app.city_partner_limit(city) + 1));
          mins := coalesce(nullif(sub->>'limit_minutes', '')::int, 120);
          prev_until := case when app.partner_limit_now(city) is not null then
            (select nullif(c.rules->>'partner_max_orders_now_until', '')::timestamptz from public.cities c where c.id = city) end;
          res := public.city_set_partner_limit(city, lim, mins);
          if (res->>'before')::int = lim then raise exception 'O limite já era de % por entregador', lim; end if;
          sub := sub || jsonb_build_object('limit', lim, 'limit_before', (res->>'before')::int, 'limit_before_until', prev_until);
          detail := 'Entregas por entregador: ' || (res->>'before') || ' para ' || lim || ', até '
            || to_char((res->>'until')::timestamptz at time zone 'America/Sao_Paulo', 'HH24:MI');
        when 'limite_normal' then
          res := public.city_set_partner_limit(city, null);
          detail := 'Entregas por entregador de volta para ' || (res->>'now');
        when 'pausar_encomendas', 'pausar_mototaxi' then
          mins := coalesce(nullif(sub->>'minutes', '')::int, 30);
          res := public.city_pause_service(city, case step when 'pausar_encomendas' then 'encomenda' else 'moto' end, mins);
          detail := case step when 'pausar_encomendas' then 'Encomendas novas' else 'Corridas novas' end || ' em pausa até '
            || to_char((res->>'until')::timestamptz at time zone 'America/Sao_Paulo', 'HH24:MI');
        when 'voltar_encomendas', 'voltar_mototaxi' then
          perform public.city_pause_service(city, case step when 'voltar_encomendas' then 'encomenda' else 'moto' end, 0);
          detail := case step when 'voltar_encomendas' then 'Encomendas' else 'Mototáxi' end || ' recebendo de novo';
        when 'passar_pedido' then
          n := 0;
          names := '{}';
          for oid in select v::uuid from jsonb_array_elements_text(coalesce(sub->'order_ids', '[]')) v loop
            select * into o from public.orders t where t.id = oid and t.city_id = city;
            continue when o.id is null;
            select f.partner_id, f.meters into pick from app.order_nearest_free(o) f;
            continue when pick.partner_id is null;
            if o.partner_id is null then perform public.city_assign_partner(o.id, pick.partner_id);
            else perform public.city_reassign_order(o.id, pick.partner_id); end if;
            n := n + 1;
            names := array_append(names, '#' || o.number || ' com ' || (select app.short_name(pf.full_name) from public.profiles pf where pf.id = pick.partner_id));
          end loop;
          if n = 0 then raise exception 'Ninguém livre por perto agora'; end if;
          detail := array_to_string(names, ', ');
        when 'passar_corrida' then
          n := 0;
          names := '{}';
          for oid in select v::uuid from jsonb_array_elements_text(coalesce(sub->'ride_ids', '[]')) v loop
            select * into x from public.rides t where t.id = oid and t.city_id = city;
            continue when x.id is null;
            select f.partner_id, f.meters into pick from app.ride_nearest_free(x) f;
            continue when pick.partner_id is null;
            perform public.city_assign_ride(x.id, pick.partner_id);
            n := n + 1;
            names := array_append(names, '#' || x.number || ' com ' || (select app.short_name(pf.full_name) from public.profiles pf where pf.id = pick.partner_id));
          end loop;
          if n = 0 then raise exception 'Ninguém livre por perto agora'; end if;
          detail := array_to_string(names, ', ');
        else
          raise exception 'Passo desconhecido';
      end case;
    exception when others then
      ok := false;
      if sqlstate = 'P0001' then
        detail := sqlerrm;
      else
        detail := 'Não deu para fazer este passo agora';
        raise warning 'city_monitor_apply: passo % falhou: % (%)', step, sqlerrm, sqlstate;
      end if;
    end;
    done := done || jsonb_build_array(jsonb_build_object('key', step, 'ok', ok, 'detail', detail));
  end loop;
  insert into public.monitor_actions (city_id, cause, cause_key, title, steps, subject, before_count, created_by)
  values (city, cause, left(cause_key, 80), left(trim(title), 80), done, sub, least(100000, greatest(0, coalesce(before_count, 0))), (select auth.uid()))
  returning id into aid;
  return jsonb_build_object('id', aid, 'steps', done);
end $$;
revoke all on function public.city_monitor_apply(uuid, text, text, text, text[], jsonb, integer) from public, anon;
grant execute on function public.city_monitor_apply(uuid, text, text, text, text[], jsonb, integer) to authenticated;

-- Desfazer: volta o que tem volta (limite, pausa, bônus do pico, cozinha cheia, prazo da cidade).
-- Aviso enviado, chamado feito e pedido passado não têm volta e ficam como estão.
create function public.city_monitor_undo(action uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  a public.monitor_actions;
  s jsonb;
  sid uuid;
  left_min int;
  back text[] := '{}';
  failed text[] := '{}';
begin
  select * into a from public.monitor_actions m where m.id = action for update;
  if a.id is null or not app.is_city_staff(a.city_id) then raise exception 'Registro não encontrado'; end if;
  if a.undone_at is not null then raise exception 'Isso já foi desfeito'; end if;
  for s in select v from jsonb_array_elements(a.steps) v where (v->>'ok')::boolean loop
    begin
      case s->>'key'
        when 'limite' then
          -- Se antes já havia um limite com hora marcada, volta para ele pelo tempo que faltava
          left_min := ceil(extract(epoch from (nullif(a.subject->>'limit_before_until', '')::timestamptz - now())) / 60);
          if left_min >= 15 then
            perform public.city_set_partner_limit(a.city_id, (a.subject->>'limit_before')::int, least(360, left_min));
          else
            perform public.city_set_partner_limit(a.city_id, null);
          end if;
          back := array_append(back, 'limite de entregas');
        when 'pausar_encomendas' then
          perform public.city_pause_service(a.city_id, 'encomenda', 0);
          back := array_append(back, 'pausa das encomendas');
        when 'pausar_mototaxi' then
          perform public.city_pause_service(a.city_id, 'moto', 0);
          back := array_append(back, 'pausa do mototáxi');
        when 'bonus_pico' then
          perform public.city_peak_boost(a.city_id, false);
          back := array_append(back, 'bônus do pico');
        when 'prazo_cidade' then
          perform public.city_set_busy(a.city_id, 'auto');
          back := array_append(back, 'prazo do app');
        when 'cozinha_cheia' then
          for sid in
            select st.id from public.stores st
            where st.city_id = a.city_id and coalesce(st.busy_extra_minutes, 0) > 0
              and st.id in (select v::uuid from jsonb_array_elements_text(coalesce(a.subject->'store_ids', '[]')) v)
          loop
            perform public.store_set_busy(sid, 0, 1);
          end loop;
          back := array_append(back, 'cozinha cheia');
        else null;
      end case;
    exception when others then
      failed := array_append(failed, s->>'key');
      raise warning 'city_monitor_undo: passo % não voltou: % (%)', s->>'key', sqlerrm, sqlstate;
    end;
  end loop;
  if cardinality(back) = 0 then
    if cardinality(failed) > 0 then raise exception 'Não deu para desfazer agora. Tente de novo.'; end if;
    raise exception 'Nada aqui tem como desfazer';
  end if;
  update public.monitor_actions m set undone_at = now(), undone_by = (select auth.uid()) where m.id = a.id;
  return jsonb_build_object('undone', to_jsonb(back), 'failed', to_jsonb(failed));
end $$;
revoke all on function public.city_monitor_undo(uuid) from public, anon;
grant execute on function public.city_monitor_undo(uuid) to authenticated;
