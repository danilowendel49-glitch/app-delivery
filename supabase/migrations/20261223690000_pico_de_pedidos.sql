-- Pico de pedidos (simulação de 23/12 e respostas do Danilo, uma por uma, no mesmo dia).
--
-- 1. Hora de chamar o entregador: a cidade escolhe (cities.rules.dispatch_when).
--      'pronto' (padrão): só quando a loja marca pronto
--      'antes':  faltando dispatch_lead_minutes (padrão 10) para o fim do preparo previsto
--      'aceite': como era antes, logo que a loja aceita
--    Vale só com o despacho automático ligado. "Pedir pressa" chama na hora.
--    Na simulação, chamar no pronto baixou os avisos da central de 73 para 11 e a espera do
--    entregador na porta da loja de 6,1 para 2,6 min.
-- 2. Cozinha cheia: a cidade escolhe (kitchen_full_mode): 'prazo' (padrão) soma minutos ao prazo da loja,
--    'pausa' tira a loja da vitrine por alguns minutos, 'nada' deixa com a loja. Liga sozinho com
--    kitchen_full_orders (padrão 8) pedidos na cozinha e desliga quando cai para a metade.
-- 3. Cancelamento sem aceite: a cidade define o tempo (auto_cancel_minutes, padrão 6, de 3 a 30).
--    A loja vê a contagem (store_pace).
-- 4. Entregas ao mesmo tempo: 2 no horário normal e 3 nos horários de pico (partner_max_orders_peak).
-- 5. Movimento alto: com pedidos esperando entregador e ninguém livre, o prazo do cliente sobe sozinho
--    (busy_extra_minutes, padrão 10). A central vê o aviso e pode desligar, ligar ou ajustar (city_set_busy).
-- E: juntar dois pedidos na mesma oferta só quando os dois já podem ser chamados (prontos em tempos parecidos),
--    e a atendente de IA parou de somar duas vezes o tempo extra da cozinha cheia.

-- ------------------------------------------------------------------------------------------------ 1. hora de chamar
create function app.dispatch_due(o public.orders)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  mode text;
  lead int;
  prep int;
  started timestamptz;
begin
  if o.status = 'pronto' or o.rush_at is not null then return true; end if;
  if o.status not in ('aceito', 'em_preparo') then return false; end if;
  mode := coalesce(nullif((select c.rules->>'dispatch_when' from public.cities c where c.id = o.city_id), ''), 'pronto');
  if mode = 'aceite' then return true; end if;
  if mode = 'antes' then
    lead := least(60, greatest(1, app.city_rule(o.city_id, 'dispatch_lead_minutes', 10)::int));
    select s.prep_minutes into prep from public.stores s where s.id = o.store_id;
    -- conta do aceite da loja (updated_at muda a cada rodada do despacho)
    started := coalesce((select min(e.at) from public.order_events e where e.order_id = o.id and e.status in ('aceito', 'em_preparo')), o.created_at);
    return started + make_interval(mins => greatest(0, coalesce(prep, 0) - lead)) <= now();
  end if;
  return false;
end $$;
revoke all on function app.dispatch_due(public.orders) from public, anon, authenticated;

create or replace function app.dispatch_order(p_order uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
begin
  select * into o from public.orders where id = p_order;
  if o.id is null or o.own_delivery then
    return null;
  end if;
  -- Ainda não é hora de chamar: o despacho (a cada 10 s) tenta de novo
  if app.city_rule(o.city_id, 'auto_dispatch', 0) = 1 and not app.dispatch_due(o) then
    return null;
  end if;
  return app.dispatch_order_app(p_order);
end $$;
revoke all on function app.dispatch_order(uuid) from public, anon, authenticated;

alter table public.cities add constraint cities_dispatch_when_check
  check (coalesce(rules->>'dispatch_when', 'pronto') in ('pronto', 'antes', 'aceite'));
alter table public.cities add constraint cities_kitchen_full_mode_check
  check (coalesce(rules->>'kitchen_full_mode', 'prazo') in ('prazo', 'pausa', 'nada'));

-- ------------------------------------------------------------------------------------------------ 4. entregas ao mesmo tempo
create or replace function app.partner_max_orders(pid uuid, city uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select least(5, greatest(1, coalesce(
    (select r.max_orders from public.partner_restrictions r where r.partner_id = pid),
    case when (app.peak_now(city)).id is not null
         then app.city_rule(city, 'partner_max_orders_peak', greatest(3, app.city_rule(city, 'partner_max_orders', 2)))
         else app.city_rule(city, 'partner_max_orders', 2) end)::int));
$$;

-- ------------------------------------------------------------------------------------------------ 3. cancelamento sem aceite
create function app.auto_cancel_minutes(city uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select least(30, greatest(3, coalesce(
    (select nullif(c.rules->>'auto_cancel_minutes', '')::numeric from public.cities c where c.id = city),
    6)))::int;
$$;
revoke all on function app.auto_cancel_minutes(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------ 2. cozinha cheia automática
alter table public.stores
  add column kitchen_auto_at timestamptz,
  add column kitchen_auto_kind text check (kitchen_auto_kind in ('prazo', 'pausa'));
comment on column public.stores.kitchen_auto_at is 'Quando a cidade ligou sozinha a cozinha cheia (prazo maior ou pausa). Só o servidor altera.';
-- Coluna nova em stores: refaz a lista de colunas reservadas (regra do projeto)
select app.hide_columns('public.stores', array['commission_bp', 'launched_commission_bp', 'unattended_fee_cents',
  'pix_key', 'document', 'gateway_account_id', 'review_note', 'billing_block_prev']);

create function app.kitchen_load(store uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.orders o where o.store_id = store and o.status in ('aceito', 'em_preparo');
$$;
revoke all on function app.kitchen_load(uuid) from public, anon, authenticated;

create function app.kitchen_auto()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  st record;
  mode text;
  lim int;
  extra int;
  pause int;
  n int := 0;
begin
  perform app.as_server();
  for st in
    select s.id, s.city_id, s.prep_minutes, s.busy_extra_minutes, s.paused_until, s.kitchen_auto_at, s.kitchen_auto_kind,
           c.rules, app.kitchen_load(s.id) as load
    from public.stores s join public.cities c on c.id = s.city_id
    where s.status = 'ativa'
      and (s.kitchen_auto_at is not null
           or s.id in (select o.store_id from public.orders o where o.status in ('aceito', 'em_preparo') group by 1 having count(*) >= 2))
  loop
    mode := coalesce(nullif(st.rules->>'kitchen_full_mode', ''), 'prazo');
    lim := least(50, greatest(2, coalesce(nullif(st.rules->>'kitchen_full_orders', '')::int, 8)));
    if st.kitchen_auto_at is not null then
      -- Já ligado pela cidade: desliga quando a cozinha cai para a metade (ou a cidade mudou a regra)
      if st.kitchen_auto_kind = 'prazo' and (st.load <= lim / 2 or mode <> 'prazo') then
        update public.stores set prep_minutes = greatest(1, prep_minutes - busy_extra_minutes), busy_extra_minutes = 0,
          busy_until = null, kitchen_auto_at = null, kitchen_auto_kind = null where id = st.id;
        n := n + 1;
      elsif st.kitchen_auto_kind = 'pausa' and (st.load <= lim / 2 or mode <> 'pausa'
                                               or st.paused_until is null or st.paused_until <= now()) then
        update public.stores set paused_until = case when paused_until > now() and st.load <= lim / 2 or mode <> 'pausa' then null else paused_until end,
          kitchen_auto_at = null, kitchen_auto_kind = null where id = st.id;
        n := n + 1;
      end if;
    elsif mode <> 'nada' and st.load >= lim then
      if mode = 'prazo' and st.busy_extra_minutes = 0 then
        extra := case when coalesce(nullif(st.rules->>'kitchen_full_extra_minutes', '')::int, 10) >= 30 then 30
                      when coalesce(nullif(st.rules->>'kitchen_full_extra_minutes', '')::int, 10) >= 20 then 20 else 10 end;
        update public.stores set prep_minutes = prep_minutes + extra, busy_extra_minutes = extra,
          busy_until = now() + interval '2 hours', kitchen_auto_at = now(), kitchen_auto_kind = 'prazo' where id = st.id;
        n := n + 1;
      elsif mode = 'pausa' and (st.paused_until is null or st.paused_until <= now()) and app.store_open_now(st.id) then
        pause := least(60, greatest(5, coalesce(nullif(st.rules->>'kitchen_full_pause_minutes', '')::int, 10)));
        update public.stores set paused_until = now() + make_interval(mins => pause),
          kitchen_auto_at = now(), kitchen_auto_kind = 'pausa' where id = st.id;
        n := n + 1;
      end if;
    end if;
  end loop;
  return n;
end $$;
revoke all on function app.kitchen_auto() from public, anon, authenticated;
select cron.schedule('cozinha-cheia-automatica', '* * * * *', $$select app.kitchen_auto()$$);

-- A loja escolheu na mão: o automático sai de cena
create or replace function public.store_set_busy(store uuid, extra_minutes int, hours int default 2)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.stores;
  extra int := coalesce(extra_minutes, 0);
begin
  if not (app.store_can(store, 'pedidos') or app.is_city_staff(app.store_city(store))) then
    raise exception 'Sem acesso a esta loja';
  end if;
  if extra not in (0, 10, 20, 30) then raise exception 'Escolha 10, 20 ou 30 minutos'; end if;
  if hours is null or hours < 1 or hours > 6 then raise exception 'Escolha de 1 a 6 horas'; end if;
  select * into s from public.stores where id = store for update;
  update public.stores set
    prep_minutes = greatest(1, s.prep_minutes - s.busy_extra_minutes + extra),
    busy_extra_minutes = extra,
    busy_until = case when extra > 0 then now() + make_interval(hours => hours) end,
    kitchen_auto_at = case when s.kitchen_auto_kind = 'prazo' then null else s.kitchen_auto_at end,
    kitchen_auto_kind = case when s.kitchen_auto_kind = 'prazo' then null else s.kitchen_auto_kind end
  where id = store returning * into s;
  return jsonb_build_object('extra_minutes', s.busy_extra_minutes, 'until', s.busy_until, 'prep_minutes', s.prep_minutes);
end $$;

create or replace function app.busy_expire()
returns void language sql security definer set search_path = '' as $$
  update public.stores set prep_minutes = greatest(1, prep_minutes - busy_extra_minutes), busy_extra_minutes = 0, busy_until = null,
    kitchen_auto_at = case when kitchen_auto_kind = 'prazo' then null else kitchen_auto_at end,
    kitchen_auto_kind = case when kitchen_auto_kind = 'prazo' then null else kitchen_auto_kind end
  where busy_extra_minutes > 0 and busy_until is not null and busy_until <= now();
$$;

-- Para a loja: tempo para aceitar, quando cancela sozinho e como está a cozinha
create function public.store_pace(store uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  s public.stores;
  r jsonb;
begin
  if not (app.store_can(store, 'pedidos') or app.is_city_staff(app.store_city(store))) then
    raise exception 'Sem acesso a esta loja';
  end if;
  select * into s from public.stores where id = store;
  select c.rules into r from public.cities c where c.id = s.city_id;
  return jsonb_build_object(
    'accept_minutes', greatest(1, coalesce(nullif(r->>'accept_minutes', '')::int, 3)),
    'auto_cancel_minutes', app.auto_cancel_minutes(s.city_id),
    'kitchen_mode', coalesce(nullif(r->>'kitchen_full_mode', ''), 'prazo'),
    'kitchen_limit', least(50, greatest(2, coalesce(nullif(r->>'kitchen_full_orders', '')::int, 8))),
    'kitchen_load', app.kitchen_load(store),
    'kitchen_auto_kind', s.kitchen_auto_kind,
    'kitchen_auto_at', s.kitchen_auto_at);
end $$;
revoke execute on function public.store_pace(uuid) from public, anon;
grant execute on function public.store_pace(uuid) to authenticated;

-- ------------------------------------------------------------------------------------------------ 5. movimento alto
create table public.city_busy (
  city_id uuid primary key references public.cities(id) on delete cascade,
  mode text not null default 'auto' check (mode in ('auto', 'ligado', 'desligado')),
  extra_minutes integer check (extra_minutes between 5 and 60),
  until timestamptz,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
comment on table public.city_busy is 'Movimento alto da cidade: a central liga, desliga ou deixa no automático. Só por city_set_busy.';
alter table public.city_busy enable row level security;
create policy city_busy_select on public.city_busy for select to authenticated using (app.is_city_staff(city_id));

-- Fila de entregas que já podem ser chamadas e entregadores livres
create function app.city_capacity(city uuid)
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
  select count(*) filter (where app.partner_can_take(p.id, city, 1)), count(*) into free, online
  from public.partners p
  where p.city_id = city and p.status = 'aprovado' and p.online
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

create function public.city_capacity(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_city_staff(city);
  return app.city_capacity(city);
end $$;
revoke execute on function public.city_capacity(uuid) from public, anon;
grant execute on function public.city_capacity(uuid) to authenticated;

-- Para o app do cliente: minutos a somar no prazo (0 quando o movimento está normal). Não tem dado pessoal.
create function public.city_busy_now(city uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select case when (x->>'active')::boolean then (x->>'extra_minutes')::int else 0 end
  from (select app.city_capacity(city) as x) t
  where exists (select 1 from public.cities c where c.id = city);
$$;
grant execute on function public.city_busy_now(uuid) to anon, authenticated;

-- A central liga ou desliga por 2 horas, ou volta para o automático; minutos de 5 a 60
create function public.city_set_busy(city uuid, mode text, extra_minutes integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_city_staff(city);
  if mode not in ('auto', 'ligado', 'desligado') then raise exception 'Escolha automático, ligado ou desligado'; end if;
  if extra_minutes is not null and (extra_minutes < 5 or extra_minutes > 60) then
    raise exception 'Escolha de 5 a 60 minutos';
  end if;
  insert into public.city_busy (city_id, mode, extra_minutes, until, updated_by, updated_at)
  values (city, mode, extra_minutes, case when mode = 'auto' then null else now() + interval '2 hours' end, (select auth.uid()), now())
  on conflict (city_id) do update set mode = excluded.mode, extra_minutes = excluded.extra_minutes,
    until = excluded.until, updated_by = excluded.updated_by, updated_at = now();
  return app.city_capacity(city);
end $$;
revoke execute on function public.city_set_busy(uuid, text, integer) from public, anon;
grant execute on function public.city_set_busy(uuid, text, integer) to authenticated;

-- ------------------------------------------------------------------------------------------------ juntar só pedidos que já podem ser chamados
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
begin
  select * into o from public.orders where id = p_order for update;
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

  loop
    -- Online, aprovado, com GPS recente, dentro da área de agora, com vaga e que ainda não recebeu nesta rodada.
    -- O mais perto primeiro; empate: quem está sem entrega, depois a nota e a taxa de aceite.
    select p.id, p.position into cand
    from public.partners p
    where p.city_id = o.city_id and p.status = 'aprovado' and p.online
      and p.position is not null and p.position_updated_at > now() - interval '5 minutes'
      and st.location is not null and extensions.st_dwithin(p.position, st.location, radius)
      and app.partner_can_take(p.id, o.city_id, 1)
      and app.partner_allowed(p.id, o)
      and not exists (select 1 from public.dispatch_offers d where d.order_id = o.id and d.partner_id = p.id and d.round = r)
    order by round(extensions.st_distance(p.position, st.location) / 100),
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
          app.partner_pay(o.city_id, app.km(st.location, app.order_destination(o))) + o.dispatch_bonus_cents + o.delivery_surcharge_cents,
          r, gid, now() + make_interval(secs => secs), app.offer_details(o, cand.position));

  if other.id is not null then
    if other.dispatch_round = 0 then
      update public.orders set dispatch_round = 1, dispatch_started_at = now() where id = other.id;
    end if;
    insert into public.dispatch_offers (city_id, order_id, partner_id, amount_cents, round, group_id, expires_at, details)
    values (other.city_id, other.id, cand.id,
            app.partner_pay(other.city_id, app.km((select s.location from public.stores s where s.id = other.store_id), app.order_destination(other)))
              + other.dispatch_bonus_cents + other.delivery_surcharge_cents,
            greatest(other.dispatch_round, 1), gid, now() + make_interval(secs => secs),
            app.offer_details(other, cand.position));
  end if;
  return gid;
end $function$

;

-- ------------------------------------------------------------------------------------------------ cancelamento: tempo da cidade
CREATE OR REPLACE FUNCTION app.run_order_timers(at_time timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  n int := 0;
  k int;
begin
  perform app.as_server();
  -- Pix/cartão sem confirmação em 10 minutos
  update public.orders o set status = 'cancelado_sistema', cancel_reason = 'Pagamento não confirmado em 10 minutos', updated_at = at_time
  from public.payments p
  where p.order_id = o.id and o.status = 'aguardando_pagamento' and p.status = 'pendente' and p.expires_at <= at_time;
  get diagnostics k = row_count; n := n + k;

  -- Loja não aceitou no tempo da cidade (auto_cancel_minutes, padrão 6): cancela (o reembolso sai sozinho)
  update public.orders o set status = 'cancelado_sistema', cancel_reason = 'A loja não aceitou a tempo', updated_at = at_time
  from public.cities c
  where c.id = o.city_id and o.status = 'enviado_loja'
    and (select max(e.at) from public.order_events e where e.order_id = o.id and e.status = 'enviado_loja')
        <= at_time - make_interval(mins => app.auto_cancel_minutes(c.id));
  get diagnostics k = row_count; n := n + k;

  -- Pedido agendado: entra na fila da loja na hora marcada menos o tempo de preparo
  update public.orders o set status = 'enviado_loja', updated_at = at_time
  where o.status = 'agendado' and app.order_release_at(o.store_id, o.type, o.scheduled_for) <= at_time;
  get diagnostics k = row_count; n := n + k;
  return n;
end $function$

;

-- ------------------------------------------------------------------------------------------------ IA: prep_minutes já inclui a cozinha cheia
CREATE OR REPLACE FUNCTION public.assistant_orders(p_chat uuid, p_number bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with chat as (select profile_id, city_id from public.assistant_chats where id = p_chat),
  picked as (
    select o.* from public.orders o, chat
    where o.customer_id = chat.profile_id and o.city_id = chat.city_id
      -- na lista, pedido que nem chegou a ser enviado para a loja não conta
      and (case when p_number is null then o.status <> 'criado' else o.number = p_number end)
    order by o.created_at desc limit case when p_number is null then 5 else 1 end
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'number', o.number, 'status', o.status, 'type', o.type,
    'store', (select s.name from public.stores s where s.id = o.store_id),
    'created_at', o.created_at, 'scheduled_for', o.scheduled_for,
    'total_cents', o.total_cents, 'payment_method', o.payment_method,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('name', left(i.product_snapshot ->> 'name', 80), 'quantity', i.quantity)), '[]'::jsonb)
              from public.order_items i where i.order_id = o.id)
  ) || case when p_number is null then '{}'::jsonb else jsonb_build_object(
    'subtotal_cents', o.subtotal_cents, 'delivery_fee_cents', o.delivery_fee_cents,
    'discount_cents', o.discount_cents + o.cashback_used_cents, 'cashback_earn_cents', o.cashback_earn_cents,
    'cancel_reason', left(o.cancel_reason, 160),
    'store_prep_minutes', (select s.prep_minutes
                           from public.stores s where s.id = o.store_id),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('status', e.status, 'at', e.at) order by e.id), '[]'::jsonb)
               from public.order_events e where e.order_id = o.id),
    'refunds', (select coalesce(jsonb_agg(jsonb_build_object('amount_cents', r.amount_cents, 'status', r.status) order by r.created_at), '[]'::jsonb)
                from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = o.id),
    'open_tickets', (select count(*) from public.support_tickets t where t.order_id = o.id and t.status = 'aberto')
  ) end order by o.created_at desc), '[]'::jsonb)
  from picked o;
$function$

;

CREATE OR REPLACE FUNCTION public.assistant_stores(p_chat uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'name', s.name, 'segment', (select g.name from public.segments g where g.id = s.segment_id),
    'open', app.store_open_now(s.id),
    'prep_minutes', s.prep_minutes
  ) order by s.name), '[]'::jsonb)
  from (select st.* from public.stores st
        where st.city_id = (select city_id from public.assistant_chats where id = p_chat) and st.status = 'ativa'
        order by st.name limit 60) s;
$function$

;

