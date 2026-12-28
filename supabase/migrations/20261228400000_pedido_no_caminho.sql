-- Pedido no caminho (pedido do Danilo de 28/12: "esse pedido é rota, está sofrendo atraso, pode ser seu").
--
-- Hoje o despacho oferece o pedido ao entregador com vaga mais perto da LOJA. No pico isso manda o pedido atrasado
-- para quem está perto da loja mas vai para o outro lado, enquanto outro entregador passa pela loja e entrega
-- no mesmo bairro. Com a ferramenta ligada, o pedido PRONTO que já espera (os minutos do automático) olha a ROTA
-- de quem já está com entrega: se buscar e entregar este pedido aumenta pouco o caminho dele (desvio de até 800 m
-- em linha reta, regra on_route_detour_m da cidade), é esse desvio que conta no lugar da distância até a loja.
--
-- O que NÃO muda: o limite de entregas por entregador (só recebe quem tem vaga), o livre a até 500 m da loja
-- continua na frente, a espera de quem recusou, o valor pago e o aceite (o entregador aceita ou recusa como sempre).
-- A ferramenta é uma das do automático ('caminho'): começa desligada e só o franqueado liga.

-- ------------------------------------------------------------------------------------------------ 1. a conta da rota
-- Tamanho, em metros e em linha reta, de um caminho que sai de "start", passa pelas coletas (da mais perto para a
-- mais longe) e depois pelas entregas (idem). Não é rota de rua: serve para comparar "com" e "sem" um pedido.
create function app.route_length_m(start extensions.geography, picks extensions.geography[], drops extensions.geography[])
returns numeric language plpgsql immutable set search_path = '' as $$
declare
  here extensions.geography := start;
  pts extensions.geography[];
  total numeric := 0;
  best int;
  best_d numeric;
  d numeric;
begin
  if here is null then return null; end if;
  for pass in 1..2 loop
    pts := case pass when 1 then picks else drops end;
    loop
      best := null;
      for i in 1..coalesce(array_length(pts, 1), 0) loop
        continue when pts[i] is null;
        d := extensions.st_distance(here, pts[i]);
        if best is null or d < best_d then best := i; best_d := d; end if;
      end loop;
      exit when best is null;
      total := total + best_d;
      here := pts[best];
      pts[best] := null;
    end loop;
  end loop;
  return total;
end $$;
revoke all on function app.route_length_m(extensions.geography, extensions.geography[], extensions.geography[]) from public, anon, authenticated;

-- Desvio máximo, em metros, para um pedido contar como "no caminho" (regra on_route_detour_m da cidade, de 50 m a 3 km).
create function app.on_route_max_m(city uuid)
returns integer language sql stable set search_path = '' as $$
  select least(greatest(app.city_rule(city, 'on_route_detour_m', 800), 50), 3000)::int;
$$;
revoke all on function app.on_route_max_m(uuid) from public, anon, authenticated;

-- Quantos metros a rota do entregador aumenta se ele levar também este pedido. Nulo quando ele está livre (aí é
-- oferta comum, não "no caminho"), quando falta ponto no mapa ou quando o desvio passa do limite da cidade.
create function app.on_route_detour_m(pid uuid, pos extensions.geography, o public.orders)
returns integer language plpgsql stable security definer set search_path = '' as $$
declare
  picks extensions.geography[];
  drops extensions.geography[];
  ride_picks extensions.geography[];
  ride_drops extensions.geography[];
  n int;
  m int;
  s extensions.geography;
  d extensions.geography;
  detour numeric;
begin
  if pos is null or pid is null then return null; end if;
  -- entregas dele: loja de quem ainda não coletou e o destino de todas
  select array_agg(st.location) filter (where x.status <> 'coletado'), array_agg(app.order_destination(x)), count(*)
    into picks, drops, n
  from public.orders x join public.stores st on st.id = x.store_id
  where x.partner_id = pid and x.status in ('aceito', 'em_preparo', 'pronto', 'coletado');
  -- encomendas dele: a coleta de quem ainda vai buscar e a entrega (ou a volta, quando está devolvendo)
  select array_agg(r.pickup_point) filter (where r.status = 'a_caminho'),
         array_agg(case when r.status = 'devolvendo' then r.pickup_point else r.dropoff_point end), count(*)
    into ride_picks, ride_drops, m
  from public.rides r
  where r.partner_id = pid and r.kind <> 'moto' and r.status in ('a_caminho', 'coletado', 'em_viagem', 'devolvendo');
  if n + m = 0 then return null; end if;
  picks := coalesce(picks, '{}'::extensions.geography[]) || coalesce(ride_picks, '{}'::extensions.geography[]);
  drops := coalesce(drops, '{}'::extensions.geography[]) || coalesce(ride_drops, '{}'::extensions.geography[]);
  select st.location into s from public.stores st where st.id = o.store_id;
  d := app.order_destination(o);
  if s is null or d is null then return null; end if;
  detour := greatest(0, app.route_length_m(pos, picks || s, drops || d) - app.route_length_m(pos, picks, drops));
  if detour > app.on_route_max_m(o.city_id) then return null; end if;
  return round(detour)::int;
end $$;
revoke all on function app.on_route_detour_m(uuid, extensions.geography, public.orders) from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------ 2. quando vale
alter table public.city_autopilot drop constraint city_autopilot_tools_check;
alter table public.city_autopilot add constraint city_autopilot_tools_check
  check (tools <@ array['limite', 'chamar', 'encomendas', 'pilotos', 'caminho']);

-- Vale para este pedido? Só entrega pronta, sem entregador, esperando há pelo menos os minutos do automático,
-- em cidade com o automático ligado e a ferramenta "Pedido no caminho" marcada.
create function app.on_route_for(o public.orders)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  a public.city_autopilot;
begin
  if o.id is null or o.status <> 'pronto' or o.type <> 'entrega' or o.partner_id is not null then return false; end if;
  a := app.autopilot_of(o.city_id);
  if not a.enabled or not ('caminho' = any (a.tools)) then return false; end if;
  return coalesce(app.status_at(o.id, 'pronto'), o.updated_at) <= now() - make_interval(mins => a.wait_minutes);
end $$;
revoke all on function app.on_route_for(public.orders) from public, anon, authenticated;

create or replace function public.city_autopilot_save(city uuid, changes jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  a public.city_autopilot;
  before public.city_autopilot;
  t text[];
begin
  if city is null or not app.is_city_admin(city) then
    raise exception 'Só o franqueado muda o que o sistema faz sozinho';
  end if;
  if changes is null or jsonb_typeof(changes) <> 'object' then raise exception 'Nada para salvar'; end if;
  a := app.autopilot_of(city);
  before := a;
  if changes ? 'enabled' then a.enabled := coalesce((changes->>'enabled')::boolean, false); end if;
  if changes ? 'tools' then
    if jsonb_typeof(changes->'tools') <> 'array' then raise exception 'Lista de ferramentas inválida'; end if;
    select coalesce(array_agg(distinct v order by v), '{}') into t from jsonb_array_elements_text(changes->'tools') v;
    if not (t <@ array['limite', 'chamar', 'encomendas', 'pilotos', 'caminho']) then raise exception 'Ferramenta desconhecida'; end if;
    a.tools := t;
  end if;
  if changes ? 'min_waiting' then a.min_waiting := (changes->>'min_waiting')::int; end if;
  if changes ? 'wait_minutes' then a.wait_minutes := (changes->>'wait_minutes')::int; end if;
  if changes ? 'max_limit' then a.max_limit := (changes->>'max_limit')::int; end if;
  if a.min_waiting is null or a.min_waiting not between 2 and 30 then raise exception 'Escolha de 2 a 30 pedidos esperando'; end if;
  if a.wait_minutes is null or a.wait_minutes not between 1 and 20 then raise exception 'Escolha de 1 a 20 minutos de espera'; end if;
  if a.max_limit is null or a.max_limit not between 2 and 5 then raise exception 'O teto de entregas por entregador vai de 2 a 5'; end if;
  insert into public.city_autopilot (city_id, enabled, tools, min_waiting, wait_minutes, max_limit, updated_at, updated_by)
  values (city, a.enabled, a.tools, a.min_waiting, a.wait_minutes, a.max_limit, now(), (select auth.uid()))
  on conflict (city_id) do update set enabled = excluded.enabled, tools = excluded.tools, min_waiting = excluded.min_waiting,
    wait_minutes = excluded.wait_minutes, max_limit = excluded.max_limit, updated_at = now(), updated_by = excluded.updated_by;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (city, (select auth.uid()), 'city_autopilot', city::text, 'automatico_do_pico',
          jsonb_build_object('enabled', before.enabled, 'tools', before.tools, 'min_waiting', before.min_waiting,
                             'wait_minutes', before.wait_minutes, 'max_limit', before.max_limit),
          jsonb_build_object('enabled', a.enabled, 'tools', a.tools, 'min_waiting', a.min_waiting,
                             'wait_minutes', a.wait_minutes, 'max_limit', a.max_limit));
  return jsonb_build_object('enabled', a.enabled, 'tools', a.tools, 'min_waiting', a.min_waiting,
                            'wait_minutes', a.wait_minutes, 'max_limit', a.max_limit);
end $$;
revoke all on function public.city_autopilot_save(uuid, jsonb) from public, anon;
grant execute on function public.city_autopilot_save(uuid, jsonb) to authenticated;

-- ------------------------------------------------------------------------------------------------ 3. o despacho
-- Mesma função de 20261228080000 com três acréscimos: a variável on_route, o desvio no lugar da distância até a loja
-- na ordem dos candidatos (só quando on_route vale) e a chave "on_route" nos detalhes da oferta.
CREATE OR REPLACE FUNCTION app.dispatch_order_nearest(p_order uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o public.orders;
  other public.orders;
  st public.stores;
  cand record;
  r int;
  per_round int;
  gid uuid := gen_random_uuid();
  secs int;
  radius numeric;
  max_radius numeric;
  tried int := 0;
  on_route boolean := false;
  via int;
begin
  -- Pedido sendo mexido agora (loja, entregador): fica para a próxima volta em vez de esperar
  select * into o from public.orders where id = p_order for update skip locked;
  if o.id is null or o.type <> 'entrega' or o.partner_id is not null
     or o.status not in ('aceito', 'em_preparo', 'pronto') then
    return null;
  end if;
  if exists (select 1 from public.dispatch_offers d where d.order_id = o.id and d.responded_at is null) then
    return null;
  end if;
  select * into st from public.stores where id = o.store_id;
  secs := app.city_rule(o.city_id, 'offer_seconds', 30);
  per_round := app.city_rule(o.city_id, 'dispatch_bonus_rounds', 3);
  max_radius := app.city_rule(o.city_id, 'dispatch_radius_km', 5) * 1000;
  r := greatest(o.dispatch_round, 1);

  perform app.as_server();
  if o.dispatch_round = 0 then
    update public.orders set dispatch_round = 1, dispatch_started_at = now() where id = o.id returning * into o;
  end if;
  radius := app.dispatch_radius_m(o);
  -- Pedido no caminho: pedido pronto que já espera, com a ferramenta ligada no automático da cidade
  on_route := app.on_route_for(o);

  loop
    -- Online, aprovado, com GPS recente, dentro da área de agora, com vaga e que ainda não recebeu nesta rodada.
    -- Primeiro quem está livre (sem entrega) até dispatch_free_first_m da loja (padrão 500 m; 0 desliga),
    -- para não juntar tudo em quem já está parado na loja. Depois o mais perto; empate: quem está sem entrega,
    -- a nota e a taxa de aceite.
    -- Pedido no caminho (on_route): para quem já está com entrega e passa perto, conta o desvio na rota dele
    -- em vez da distância até a loja. Assim o pedido atrasado vai para quem o encaixa com menos volta.
    select p.id, p.position into cand
    from public.partners p
    where p.city_id = o.city_id and p.status = 'aprovado' and p.online
      and p.position is not null and p.position_updated_at > now() - interval '5 minutes'
      and st.location is not null and extensions.st_dwithin(p.position, st.location, radius)
      and app.partner_can_take(p.id, o.city_id, 1)
      and app.partner_allowed(p.id, o)
      and not exists (select 1 from public.dispatch_offers d where d.order_id = o.id and d.partner_id = p.id and d.round = r)
      -- Quem recusou este pedido fica alguns minutos sem recebê-lo de novo (regra da cidade, padrão 5 min)
      and not exists (select 1 from public.dispatch_offers d
                      where d.order_id = o.id and d.partner_id = p.id and d.response = 'recusou'
                        and d.responded_at > now() - make_interval(mins => app.city_rule(o.city_id, 'decline_cooldown_min', 5)::int))
    order by case when app.partner_active_orders(p.id) = 0
                    and extensions.st_dwithin(p.position, st.location, app.city_rule(o.city_id, 'dispatch_free_first_m', 500))
                  then 0 else 1 end,
             round(coalesce(case when on_route then app.on_route_detour_m(p.id, p.position, o) end,
                            extensions.st_distance(p.position, st.location)) / 100),
             app.partner_active_orders(p.id),
             p.rating desc nulls last, p.accept_rate desc nulls last,
             extensions.st_distance(p.position, st.location)
    limit 1;

    exit when cand.id is not null;

    -- Ninguém novo nesta rodada. Se a área ainda vai crescer, espera o próximo passo do relógio.
    if not exists (select 1 from public.dispatch_offers d where d.order_id = o.id and d.round = r)
       or tried > 0 or radius < max_radius then
      -- Ninguém aceitou ainda: alerta a cidade se já passou de 2 minutos
      if coalesce(o.dispatch_started_at, now()) < now() - interval '2 minutes' and not o.dispatch_alert then
        update public.orders set dispatch_alert = true where id = o.id;
      end if;
      return null;
    end if;
    -- Área já no máximo e todos recusaram ou deixaram passar: nova rodada; a cada N rodadas sobe o valor e alerta a cidade
    r := r + 1;
    tried := tried + 1;
    update public.orders set dispatch_round = r where id = o.id;
    if (r - 1) % per_round = 0 and o.dispatch_bonus_cents < 3 * app.city_rule(o.city_id, 'dispatch_bonus_cents', 200) then
      update public.orders
        set dispatch_bonus_cents = dispatch_bonus_cents + app.city_rule(o.city_id, 'dispatch_bonus_cents', 200)::int,
            dispatch_alert = true
        where id = o.id returning * into o;
    end if;
  end loop;

  if on_route then
    via := app.on_route_detour_m(cand.id, cand.position, o);
  end if;

  -- Junta outro pedido parecido (mesma loja ou loja a até 300 m, destino perto), só para quem tem vaga para os dois
  if app.partner_can_take(cand.id, o.city_id, 2) then
    select x.* into other
    from public.orders x join public.stores xs on xs.id = x.store_id
    where x.city_id = o.city_id and x.id <> o.id and x.type = 'entrega' and x.partner_id is null and not x.own_delivery
      and x.status in ('aceito', 'em_preparo', 'pronto') and app.dispatch_due(x)
      and app.partner_allowed(cand.id, x)
      and not exists (select 1 from public.dispatch_offers d where d.order_id = x.id and d.responded_at is null)
      and (x.store_id = o.store_id or extensions.st_dwithin(xs.location, st.location, app.city_rule(o.city_id, 'group_store_m', 300)))
      and ((x.address_snapshot->>'neighborhood') = (o.address_snapshot->>'neighborhood')
           or extensions.st_dwithin(app.order_destination(x), app.order_destination(o), app.city_rule(o.city_id, 'group_dest_m', 1500)))
    order by x.created_at
    limit 1
    for update of x skip locked;
  end if;

  insert into public.dispatch_offers (city_id, order_id, partner_id, amount_cents, round, group_id, expires_at, details)
  values (o.city_id, o.id, cand.id,
          app.partner_pay(o.city_id, app.km(st.location, app.order_destination(o))) + app.offer_bonus_for(o, cand.id) + o.delivery_surcharge_cents,
          r, gid, now() + make_interval(secs => secs),
          app.offer_details(o, cand.position) || jsonb_build_object('dispatch_bonus_cents', app.offer_bonus_for(o, cand.id))
            -- o celular do entregador mostra "No seu caminho", o desvio e há quanto tempo o pedido espera
            || case when via is not null then jsonb_build_object('on_route', jsonb_build_object('detour_m', via,
                 'waiting_min', greatest(0, floor(extract(epoch from now() - coalesce(app.status_at(o.id, 'pronto'), now())) / 60))::int))
               else '{}'::jsonb end);

  if other.id is not null then
    if other.dispatch_round = 0 then
      update public.orders set dispatch_round = 1, dispatch_started_at = now() where id = other.id;
    end if;
    insert into public.dispatch_offers (city_id, order_id, partner_id, amount_cents, round, group_id, expires_at, details)
    values (other.city_id, other.id, cand.id,
            app.partner_pay(other.city_id, app.km((select s.location from public.stores s where s.id = other.store_id), app.order_destination(other)))
              + app.offer_bonus_for(other, cand.id) + other.delivery_surcharge_cents,
            greatest(other.dispatch_round, 1), gid, now() + make_interval(secs => secs),
            app.offer_details(other, cand.position) || jsonb_build_object('dispatch_bonus_cents', app.offer_bonus_for(other, cand.id)));
  end if;
  return gid;
end $function$;

-- ------------------------------------------------------------------------------------------------ 4. a página
-- O que a página das Ferramentas mostra na linha "Pedido no caminho": quantos pedidos prontos já esperam, em quantos
-- deles há agora um entregador com vaga passando perto e o que aconteceu hoje.
create function app.on_route_now(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  a public.city_autopilot := app.autopilot_of(city);
  o public.orders;
  late int := 0;
  fit int := 0;
  day_start timestamptz := date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
begin
  for o in
    select x.* from public.orders x
    where x.city_id = city and x.type = 'entrega' and x.status = 'pronto' and x.partner_id is null and not x.own_delivery
      and x.scheduled_for is null
      and coalesce(app.status_at(x.id, 'pronto'), x.updated_at) <= now() - make_interval(mins => a.wait_minutes)
    order by x.created_at
    limit 30
  loop
    late := late + 1;
    if exists (select 1 from public.partners p
               where p.city_id = city and p.status = 'aprovado' and p.online and p.position is not null
                 and p.position_updated_at > now() - interval '5 minutes'
                 and app.partner_can_take(p.id, city, 1)
                 and app.on_route_detour_m(p.id, p.position, o) is not null) then
      fit := fit + 1;
    end if;
  end loop;
  return jsonb_build_object(
    'auto_dispatch', app.city_rule(city, 'auto_dispatch', 0) = 1,
    'max_detour_m', app.on_route_max_m(city),
    'late', late, 'fit', fit,
    'today_offered', (select count(*) from public.dispatch_offers d
                      where d.city_id = city and d.sent_at >= day_start and d.details ? 'on_route'),
    'today_accepted', (select count(*) from public.dispatch_offers d
                       where d.city_id = city and d.sent_at >= day_start and d.details ? 'on_route' and d.response = 'aceitou'));
end $$;
revoke all on function app.on_route_now(uuid) from public, anon, authenticated;

create or replace function public.city_peak_tools(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  cur public.monitor_actions;
  pk public.partner_calls;
  a public.city_autopilot;
begin
  perform app.require_city_staff(city);
  cur := app.city_mode_now(city);
  pk := app.pilot_call_recent(city);
  a := app.autopilot_of(city);
  return jsonb_build_object(
    'mode', case when cur.id is null then jsonb_build_object('key', 'normal')
      else jsonb_build_object('key', substr(cur.cause_key, 6), 'since', cur.created_at, 'until', cur.created_at + interval '2 hours',
        'steps', cur.steps,
        'by', case when cur.created_by is not null then
          (select split_part(coalesce(nullif(trim(p.full_name), ''), 'Alguém da central'), ' ', 1) from public.profiles p where p.id = cur.created_by) end) end,
    'presets', jsonb_build_object('pico', app.city_mode_preset(city, 'pico'), 'pico_forte', app.city_mode_preset(city, 'pico_forte'),
                                  'chuva', app.city_mode_preset(city, 'chuva')),
    'rain', public.city_rain(city),
    'short_radius', public.city_short_radius(city),
    'pilot_call', case when pk.id is not null then
      jsonb_build_object('at', pk.created_at, 'called', pk.called, 'next_at', pk.created_at + interval '30 minutes') end,
    'autopilot', jsonb_build_object('enabled', a.enabled, 'tools', to_jsonb(a.tools), 'min_waiting', a.min_waiting,
      'wait_minutes', a.wait_minutes, 'max_limit', a.max_limit, 'plan', app.autopilot_plan(city),
      'today', (select count(*) from public.monitor_actions m
                where m.city_id = city and m.source = 'automatico'
                  and m.created_at >= date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')),
    'on_route', app.on_route_now(city),
    'can', jsonb_build_object('admin', app.is_city_admin(city), 'network', app.is_network_admin(),
                              'rain', app.city_can(city, 'taxas'), 'peak', app.city_can(city, 'pico')));
end $$;
revoke all on function public.city_peak_tools(uuid) from public, anon;
grant execute on function public.city_peak_tools(uuid) to authenticated;
