-- Três decisões do Danilo sobre o relatório da bateria de testes (28/12, por cartão):
--   1. Pix direto em encomenda e mototáxi: vale a chave Pix de gorjeta e, sem ela, a chave Pix do cadastro do
--      entregador. O app do cliente só mostra o Pix direto quando há entregador online com chave (pix_direto_ok
--      na cotação).
--   2. Royalties: vencem no dia de sempre (padrão 10) ou 5 dias depois de gerados, o que vier por último.
--   3. Despacho: o entregador livre até 500 m da loja (ou da coleta) recebe antes de juntar pedido em quem já tem
--      entrega (regra da cidade dispatch_free_first_m; 0 desliga).

create function app.partner_direct_pix_key(pid uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(trim(p.tip_pix_key), ''), nullif(trim(p.pix_key), ''))
  from public.partners p where p.id = pid;
$$;
revoke all on function app.partner_direct_pix_key(uuid) from public, anon, authenticated;

alter table public.cities add constraint cities_dispatch_free_first_check
  check (coalesce((rules->>'dispatch_free_first_m')::numeric, 500) between 0 and 3000);

-- 1. Pix direto -------------------------------------------------------------------------------------------
-- Copiada de 20261228070000 (mais a ordem do item 3)
CREATE OR REPLACE FUNCTION app.dispatch_ride(p_ride uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.rides;
  cand record;
  rnd int;
  secs int;
  radius numeric;
  max_radius numeric;
  tried int := 0;
  gid uuid := gen_random_uuid();
  free_only boolean;
begin
  select * into r from public.rides where id = p_ride for update;
  if r.id is null or r.status <> 'procurando' or r.partner_id is not null then return null; end if;
  if exists (select 1 from public.dispatch_offers d where d.ride_id = r.id and d.responded_at is null) then return null; end if;
  perform app.as_server();
  -- Despacho automático desligado na cidade: a central passa na mão
  if app.city_rule(r.city_id, 'auto_dispatch', 0) <> 1 then
    if not r.dispatch_alert then update public.rides set dispatch_alert = true where id = r.id; end if;
    return null;
  end if;
  secs := app.city_rule(r.city_id, 'offer_seconds', 30);
  max_radius := app.city_rule(r.city_id, 'dispatch_radius_km', 5) * 1000;
  if r.dispatch_round = 0 then
    update public.rides set dispatch_round = 1, dispatch_started_at = now() where id = r.id returning * into r;
  end if;
  rnd := r.dispatch_round;
  free_only := r.kind = 'encomenda' and app.parcel_free_only(r.city_id);
  radius := least(max_radius, (app.city_rule(r.city_id, 'dispatch_start_radius_km', 2)
    + app.city_rule(r.city_id, 'dispatch_radius_step_km', 1)
      * floor(greatest(0, extract(epoch from now() - r.dispatch_started_at)) / greatest(1, app.city_rule(r.city_id, 'dispatch_step_seconds', 30)))) * 1000);

  loop
    select p.id, p.position into cand
    from public.partners p
    where p.city_id = r.city_id and p.status = 'aprovado' and p.online
      and p.work_mode = case r.kind when 'moto' then 'moto' else 'entregas' end
      and (r.kind = 'moto' or r.package->>'size' <> 'G' or p.vehicle <> 'bicicleta')
      -- Pix direto: só quem tem chave Pix (a de gorjeta ou, sem ela, a do cadastro)
      and (r.payment_method <> 'pix_direto' or app.partner_direct_pix_key(p.id) is not null)
      and p.position is not null and p.position_updated_at > now() - interval '5 minutes'
      and extensions.st_dwithin(p.position, r.pickup_point, radius)
      and app.partner_can_take(p.id, r.city_id, case r.kind when 'moto' then 99 else 1 end)
      -- No pico (horário de pico ou movimento alto) a encomenda só vai para quem não está levando comida
      and (not free_only or app.partner_active_orders(p.id) = 0)
      -- Mototáxi: cadastro aprovado, piloto mulher quando pedido e 1ª corrida só com piloto bem avaliado (nos 2 primeiros minutos)
      and (r.kind <> 'moto' or exists (select 1 from public.moto_pilots m where m.partner_id = p.id and m.status = 'aprovado'
             and (not r.women_only or m.is_woman)))
      and (r.kind <> 'moto' or not r.first_ride or r.dispatch_started_at < now() - interval '2 minutes' or coalesce(p.rating, 0) >= 4.7)
      -- Quem o cliente pediu para não receber de novo
      and not exists (select 1 from public.partner_blocks b where b.customer_id = r.customer_id and b.partner_id = p.id)
      and not exists (select 1 from public.dispatch_offers d where d.ride_id = r.id and d.partner_id = p.id and d.round = rnd)
      -- Quem recusou esta corrida ou encomenda fica alguns minutos sem recebê-la de novo (regra da cidade, padrão 5 min)
      and not exists (select 1 from public.dispatch_offers d
                      where d.ride_id = r.id and d.partner_id = p.id and d.response = 'recusou'
                        and d.responded_at > now() - make_interval(mins => app.city_rule(r.city_id, 'decline_cooldown_min', 5)::int))
    order by case when app.partner_active_orders(p.id) = 0
                    and extensions.st_dwithin(p.position, r.pickup_point, app.city_rule(r.city_id, 'dispatch_free_first_m', 500))
                  then 0 else 1 end,
             round(extensions.st_distance(p.position, r.pickup_point) / 100),
             app.partner_active_orders(p.id),
             p.rating desc nulls last, p.accept_rate desc nulls last,
             extensions.st_distance(p.position, r.pickup_point)
    limit 1;
    exit when cand.id is not null;
    if not exists (select 1 from public.dispatch_offers d where d.ride_id = r.id and d.round = rnd)
       or tried > 0 or radius < max_radius then
      if r.dispatch_started_at < now() - interval '3 minutes' and not r.dispatch_alert then
        update public.rides set dispatch_alert = true where id = r.id;
      end if;
      return null;
    end if;
    -- Área no máximo e todos já receberam: nova rodada para os mesmos entregadores
    rnd := rnd + 1;
    tried := tried + 1;
    update public.rides set dispatch_round = rnd where id = r.id;
  end loop;

  insert into public.dispatch_offers (city_id, ride_id, partner_id, amount_cents, round, group_id, expires_at, details)
  values (r.city_id, r.id, cand.id, r.partner_cents, rnd, gid, now() + make_interval(secs => secs),
          app.ride_offer_details(r, cand.position));
  return gid;
end $function$;
revoke all on function app.dispatch_ride(uuid) from public, anon, authenticated;

-- Copiada de 20261226140000: moto_pix_key com a chave de reserva
create or replace function app.ride_detail_extra(r public.rides)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('wait_cents', r.wait_cents, 'return_cents', r.return_cents, 'problem', r.problem,
    'returned_at', r.returned_at, 'total_cents', r.price_cents + r.extra_cents + r.prior_fee_cents,
    'wait_free_minutes', s.wait_free_minutes, 'wait_per_minute_cents', s.wait_per_minute_cents, 'return_bp', s.return_bp,
    'sos_at', r.sos_at, 'women_only', r.women_only,
    'moto_pix_key', case when r.kind = 'moto' and r.payment_method = 'pix_direto' and r.status = 'em_viagem'
      and (select auth.uid()) in (r.customer_id, r.partner_id) then app.partner_direct_pix_key(r.partner_id) end,
    'pickup_code_required', r.kind = 'encomenda' and coalesce(s.pickup_code, true),
    'photo_required', r.kind = 'encomenda' and coalesce(s.photo_proof, true),
    'pickup_code', case when r.kind = 'encomenda' and coalesce(s.pickup_code, true) and r.customer_id = (select auth.uid())
      and r.status in ('procurando', 'a_caminho') then r.pickup_code end,
    'pickup_photo', r.pickup_photo, 'dropoff_photo', r.dropoff_photo,
    'chat_open', r.partner_id is not null and r.status in ('a_caminho', 'coletado', 'em_viagem', 'devolvendo'),
    'quiet', r.quiet, 'first_ride', r.kind = 'moto' and r.first_ride,
    'stop_check', r.customer_id = (select auth.uid()) and r.status = 'em_viagem' and r.stop_alert_at is not null and r.stop_answer is null,
    'blocked', case when r.customer_id = (select auth.uid()) and r.partner_id is not null then
      exists (select 1 from public.partner_blocks b where b.customer_id = r.customer_id and b.partner_id = r.partner_id) end,
    'share', case when r.customer_id = (select auth.uid()) and r.kind = 'moto' then jsonb_build_object(
      'mode', coalesce(sp.share_mode, 'nunca'),
      'now', app.share_now(coalesce(sp.share_mode, 'nunca')),
      'contacts', coalesce((select jsonb_agg(jsonb_build_object('name', t.name, 'phone', t.phone) order by t.position)
                            from public.trusted_contacts t where t.profile_id = r.customer_id), '[]')) end,
    -- Lote 4
    'prior_fee_cents', r.prior_fee_cents,
    'cancel_fee_cents', case when r.customer_id = (select auth.uid()) then coalesce(app.ride_cancel_fee(r), 0) end,
    'cancel_free_minutes', s.cancel_free_minutes,
    'cancel_free_until', case when r.status = 'a_caminho' and r.accepted_at is not null then r.accepted_at + make_interval(mins => s.cancel_free_minutes) end,
    'charged_fee_cents', case when r.customer_id = (select auth.uid()) then (select f.amount_cents from public.ride_fees f where f.ride_id = r.id) end,
    -- Lote 4b
    'stops', r.stops, 'stops_cents', r.stops_cents, 'round_trip', r.round_trip, 'round_trip_cents', r.round_trip_cents,
    'next_stop', (select min(o.i)::int - 1 from jsonb_array_elements(r.stops) with ordinality o(x, i) where o.x->>'done_at' is null),
    'destination_changes', r.destination_changes, 'round_trip_bp', s.round_trip_bp, 'stop_cents_each', s.stop_cents,
    'can_change_destination', r.kind = 'moto' and r.customer_id = (select auth.uid()) and r.status in ('a_caminho', 'em_viagem') and r.destination_changes < 3)
  from (select 1) one
  left join public.ride_settings s on s.city_id = r.city_id and s.kind = r.kind
  left join public.safety_prefs sp on sp.profile_id = r.customer_id;
$$;
revoke all on function app.ride_detail_extra(public.rides) from public, anon, authenticated;

-- A chave da encomenda vem do detalhe antigo (ride_detail_base, partner.pix_key): completa com a do cadastro
create or replace function public.ride_detail(ride uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  base jsonb := public.ride_detail_base(ride);
  r public.rides;
begin
  select * into r from public.rides x where x.id = ride;
  if base ? 'partner' and jsonb_typeof(base->'partner') = 'object' and (base #>> '{partner,pix_key}') is null
     and r.payment_method = 'pix_direto' and r.status in ('a_caminho', 'coletado')
     and (select auth.uid()) in (r.customer_id, r.partner_id) then
    base := jsonb_set(base, '{partner,pix_key}', to_jsonb(app.partner_direct_pix_key(r.partner_id)));
  end if;
  return base || app.ride_detail_extra(r);
end $$;
revoke all on function public.ride_detail(uuid) from public, anon;
grant execute on function public.ride_detail(uuid) to authenticated;

-- Cotação: diz se há entregador ou piloto online com chave Pix agora (o app esconde o Pix direto se não houver)
create or replace function public.ride_quote(kind text, from_address uuid, to_address uuid, size text default 'P',
                                  stops uuid[] default null, round_trip boolean default false)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  q jsonb := app.ride_route_check(kind, from_address, to_address, size, stops, round_trip);
begin
  return q || jsonb_build_object('pix_direto_ok', exists (
    select 1 from public.partners p
    where p.city_id = (q->>'city_id')::uuid and p.status = 'aprovado' and p.online
      and p.work_mode = case ride_quote.kind when 'moto' then 'moto' else 'entregas' end
      and p.position_updated_at > now() - interval '5 minutes'
      and app.partner_direct_pix_key(p.id) is not null));
end $$;
revoke all on function public.ride_quote(text, uuid, uuid, text, uuid[], boolean) from public, anon;
grant execute on function public.ride_quote(text, uuid, uuid, text, uuid[], boolean) to authenticated;

-- 2. Royalties --------------------------------------------------------------------------------------------
-- Copiada de 20261223400000
create or replace function app.close_royalties(p_month date)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  m date := date_trunc('month', p_month)::date;
  ms timestamptz := m::timestamp at time zone 'America/Sao_Paulo';
  me timestamptz := (m + interval '1 month')::timestamp at time zone 'America/Sao_Paulo';
  n integer;
begin
  if m >= date_trunc('month', app.sp_today())::date then raise exception 'Só dá para fechar mês que já acabou'; end if;
  insert into public.city_royalties (city_id, month, sold_cents, royalty_bp, royalty_cents, support_cents, amount_cents, due_date)
  select y.id, m, y.sold, y.bp, y.roy, y.sup, y.roy + y.sup,
         -- Vence no dia de sempre (padrão 10) ou, se a cobrança sair atrasada, alguns dias depois de gerada
         -- (royalty_min_days, padrão 5): nunca nasce vencida.
         greatest((m + interval '1 month')::date + (y.due_day - 1), app.sp_today() + y.min_days)
  from (
    select x.*, round(x.sold * x.bp / 10000.0)::bigint as roy from (
      select c.id, app.city_rule(c.id, 'royalty_bp', 100)::int as bp, app.city_rule(c.id, 'royalty_due_day', 10)::int as due_day,
        app.city_rule(c.id, 'royalty_min_days', 5)::int as min_days,
        (select coalesce(sum(o.total_cents), 0) from public.orders o
          where o.city_id = c.id and app.is_sale(o.status) and o.created_at >= ms and o.created_at < me) as sold,
        case when c.status = 'ativa' then coalesce(k.support_fee_cents, 0) else 0 end as sup
      from public.cities c left join public.city_controls k on k.city_id = c.id
    ) x
  ) y
  where y.roy + y.sup > 0
  on conflict (city_id, month) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function app.close_royalties(date) from public, anon, authenticated;

alter table public.cities add constraint cities_royalty_min_days_check
  check (coalesce((rules->>'royalty_min_days')::numeric, 5) between 0 and 30);

-- 3. Despacho de comida ----------------------------------------------------------------------------------
-- Copiada de 20261228060000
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

  loop
    -- Online, aprovado, com GPS recente, dentro da área de agora, com vaga e que ainda não recebeu nesta rodada.
    -- Primeiro quem está livre (sem entrega) até dispatch_free_first_m da loja (padrão 500 m; 0 desliga),
    -- para não juntar tudo em quem já está parado na loja. Depois o mais perto; empate: quem está sem entrega,
    -- a nota e a taxa de aceite.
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
             round(extensions.st_distance(p.position, st.location) / 100),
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
          app.partner_pay(o.city_id, app.km(st.location, app.order_destination(o))) + app.offer_bonus_for(o, cand.id) + o.delivery_surcharge_cents,
          r, gid, now() + make_interval(secs => secs),
          app.offer_details(o, cand.position) || jsonb_build_object('dispatch_bonus_cents', app.offer_bonus_for(o, cand.id)));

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
revoke all on function app.dispatch_order_nearest(uuid) from public, anon, authenticated;
