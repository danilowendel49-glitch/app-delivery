-- Bateria de testes de 24/12 (encomendas e mototáxi ligando e desligando com o cliente usando o app)
--
-- 1. Serviço desligado depois de já ter funcionado na cidade: o cliente via "Encomendas ainda não chegaram na sua
--    cidade", o que parece que nunca existiu. Agora diz que está desligado agora. Cidade que nunca teve segue igual.
-- 2. Corrida de mototáxi cancelada por falta de piloto dizia "Nenhum entregador disponível agora". Agora diz piloto.
-- 3. Pico com muita fila: o despacho rodava dentro do "entreguei" do entregador (para oferecer o próximo pedido na
--    hora) e, com 130 pedidos esperando, levava 4 a 12 s e travava em pedidos que a loja estava mexendo. No teste,
--    16 "entreguei" e "finalizei" deram erro de tempo esgotado. Agora: um despacho por vez, cada volta curta
--    (os pedidos mais antigos primeiro, o resto na volta seguinte) e pedido ocupado fica para a próxima volta.
--    As regras de quem recebe a oferta não mudam.
-- 4. Dashboard da cidade contava os mototaxistas como entregadores online e "livres": no pico a central via
--    entregador livre que não pega comida. Agora conta só quem está no modo entregas (o mototáxi tem a tela dele).
-- Nada de dinheiro muda.

create or replace function app.ride_check(k text, from_address uuid, to_address uuid, size text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  a public.addresses;
  b public.addresses;
  s public.ride_settings;
  pa extensions.geography;
  pb extensions.geography;
  km numeric;
  c public.cities;
begin
  if me is null then raise exception 'Faça login primeiro'; end if;
  if k not in ('encomenda', 'moto') then raise exception 'Serviço desconhecido'; end if;
  if coalesce(size, 'P') not in ('P', 'M', 'G') then raise exception 'Tamanho inválido'; end if;
  select * into a from public.addresses x where x.id = from_address and x.profile_id = me;
  select * into b from public.addresses x where x.id = to_address and x.profile_id = me;
  if a.id is null or b.id is null then raise exception 'Escolha os dois endereços'; end if;
  if a.id = b.id then raise exception 'A coleta e a entrega precisam ser em endereços diferentes'; end if;
  if a.city_id <> b.city_id then raise exception 'Por enquanto a coleta e a entrega precisam ser na mesma cidade'; end if;
  select * into s from public.ride_settings x where x.city_id = a.city_id and x.kind = k;
  if s.city_id is null or not s.enabled then
    -- Já funcionou na cidade e foi desligado: diz que está desligado agora (não que "ainda não chegou")
    if exists (select 1 from public.rides x where x.city_id = a.city_id and x.kind = k) then
      raise exception '%', case k when 'moto' then 'O mototáxi está desligado agora na sua cidade' else 'As encomendas estão desligadas agora na sua cidade' end;
    end if;
    raise exception '%', case k when 'moto' then 'Mototáxi ainda não chegou na sua cidade' else 'Encomendas ainda não chegaram na sua cidade' end;
  end if;
  if s.paused then raise exception '%', coalesce(s.pause_note, 'Serviço pausado agora. Tente daqui a pouco.'); end if;
  pa := app.address_point(a);
  pb := app.address_point(b);
  if pa is null or pb is null then raise exception 'Marque no mapa o ponto dos dois endereços'; end if;
  select * into c from public.cities x where x.id = a.city_id;
  if c.area is not null and not extensions.st_covers(c.area, pa) then
    raise exception 'A coleta fica fora da área atendida pela cidade';
  end if;
  km := app.ride_km(pa, pb);
  if km > s.max_km then raise exception 'Distância maior que o limite da cidade (% km)', s.max_km; end if;
  return app.ride_price(s, km, coalesce(size, 'P')) || jsonb_build_object(
    'city_id', a.city_id, 'minutes', ceil(km / 25.0 * 60 + 5)::int, 'max_declared_cents', s.max_declared_cents,
    'loss_paid_by', s.loss_paid_by);
end $$;
revoke all on function app.ride_check(text, uuid, uuid, text) from public, anon, authenticated;

create or replace function app.run_dispatch()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  rec record;
  n int := 0;
  t0 timestamptz;
begin
  -- Um despacho por vez: o relógio (a cada 10 s) e o gatilho de "entregador ficou livre" não brigam pelos mesmos
  -- pedidos. Se já tem um rodando, este sai na hora (o que está rodando ou o próximo do relógio cuida).
  if not pg_try_advisory_xact_lock(hashtext('app.run_dispatch')) then return 0; end if;
  perform app.as_server();
  -- GPS parado há 15 min: fica offline (app fechado, celular desligado)
  for rec in select id from public.partners where online and (position_updated_at is null or position_updated_at < now() - interval '15 minutes') loop
    perform app.set_partner_offline(rec.id);
  end loop;

  t0 := clock_timestamp();
  for rec in
    update public.dispatch_offers set responded_at = now(), response = 'expirou'
    where responded_at is null and expires_at < now()
    returning partner_id
  loop
    perform app.refresh_accept_rate(rec.partner_id);
  end loop;

  for rec in
    select o.id from public.orders o
    where o.type = 'entrega' and o.partner_id is null and o.status in ('aceito', 'em_preparo', 'pronto')
      and not exists (select 1 from public.dispatch_offers d where d.order_id = o.id and d.responded_at is null)
    order by o.created_at
  loop
    -- No pico com muita fila, cada volta fica curta (os mais antigos primeiro); o resto vai na próxima volta.
    -- Antes uma volta com 130 pedidos esperando levava 4 a 12 s e travava o "entreguei" do entregador.
    exit when clock_timestamp() - t0 > interval '1500 milliseconds';
    if app.dispatch_order(rec.id) is not null then n := n + 1; end if;
  end loop;

  -- Ninguém pegou no tempo da cidade: cancela sem custo e avisa o cliente
  update public.rides r set status = 'cancelada', cancelled_at = now(), cancelled_by = 'sistema',
         cancel_reason = case r.kind when 'moto' then 'Nenhum piloto disponível agora' else 'Nenhum entregador disponível agora' end, updated_at = now()
  from public.ride_settings s
  where s.city_id = r.city_id and s.kind = r.kind and r.status = 'procurando' and r.partner_id is null
    and r.created_at < now() - make_interval(mins => s.search_minutes);

  for rec in
    select r.id from public.rides r
    where r.status = 'procurando' and r.partner_id is null
      and not exists (select 1 from public.dispatch_offers d where d.ride_id = r.id and d.responded_at is null)
    order by r.created_at
  loop
    exit when clock_timestamp() - t0 > interval '2500 milliseconds';
    if app.dispatch_ride(rec.id) is not null then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function app.run_dispatch() from public, anon, authenticated;


CREATE OR REPLACE FUNCTION public.city_dashboard(city uuid, period text DEFAULT '7d'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  tz text := 'America/Sao_Paulo';
  today date := app.sp_day(now());
  from_ts timestamptz;
  span interval;
  prev_from timestamptz;
  wk date := app.week_of(now());
  result jsonb;
begin
  perform app.require_city_staff(city);
  from_ts := case period
    when 'hoje' then today::timestamp at time zone tz
    when 'mes' then date_trunc('month', now() at time zone tz) at time zone tz
    when 'ano' then (today - interval '12 months')::timestamp at time zone tz
    else (today - 6)::timestamp at time zone tz end;
  span := now() - from_ts;
  prev_from := from_ts - case period when 'hoje' then interval '7 days' when 'mes' then interval '1 month'
                                     when 'ano' then interval '12 months' else interval '7 days' end;

  with cur as (
    select * from public.orders o where o.city_id = city and o.created_at >= from_ts
  ), prev as (
    select * from public.orders o where o.city_id = city and o.created_at >= prev_from and o.created_at < prev_from + span
  )
  select jsonb_build_object(
    'sold_cents', (select coalesce(sum(total_cents), 0) from cur where app.is_sale(status)),
    'sold_prev_cents', (select coalesce(sum(total_cents), 0) from prev where app.is_sale(status)),
    'commission_cents', (select coalesce(sum(commission_cents), 0) from cur where app.is_sale(status)),
    'commission_prev_cents', (select coalesce(sum(commission_cents), 0) from prev where app.is_sale(status)),
    'orders', (select count(*) from cur where app.is_sale(status)),
    'orders_prev', (select count(*) from prev where app.is_sale(status)),
    'cancelled', (select count(*) from cur where status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado')),
    'cancelled_cents', (select coalesce(sum(total_cents), 0) from cur where status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado')),
    'top_canceller', (select jsonb_build_object('name', s.name, 'cents', sum(c.total_cents)) from cur c join public.stores s on s.id = c.store_id
                      where c.status in ('cancelado_loja', 'recusado') group by s.name order by sum(c.total_cents) desc limit 1),
    'top_stores', (select coalesce(jsonb_agg(x), '[]') from (
        select s.name, sum(c.total_cents) as cents, count(*) as orders from cur c join public.stores s on s.id = c.store_id
        where app.is_sale(c.status) group by s.name order by 2 desc limit 5) x),
    'top_neighborhoods', (select coalesce(jsonb_agg(x), '[]') from (
        select c.address_snapshot->>'neighborhood' as name, count(*) as orders from cur c
        where app.is_sale(c.status) and c.type = 'entrega' group by 1 order by 2 desc limit 5) x),
    'by_hour', (select jsonb_agg(coalesce(h.n, 0) order by g.h) from generate_series(0, 23) g(h)
        left join (select extract(hour from created_at at time zone tz)::int as h, count(*) as n from cur
                   where app.is_sale(status) group by 1) h on h.h = g.h),
    -- Vendas por dia: esta semana x semana anterior (segunda a domingo)
    'week', (select jsonb_agg(jsonb_build_object('this', coalesce(t.cents, 0), 'last', coalesce(l.cents, 0)) order by d.n)
        from generate_series(0, 6) d(n)
        left join (select app.sp_day(created_at) - wk as n, sum(total_cents) as cents from public.orders
                   where city_id = city and app.is_sale(status) and app.week_of(created_at) = wk group by 1) t on t.n = d.n
        left join (select app.sp_day(created_at) - (wk - 7) as n, sum(total_cents) as cents from public.orders
                   where city_id = city and app.is_sale(status) and app.week_of(created_at) = wk - 7 group by 1) l on l.n = d.n),
    -- Faturamento mês a mês: este ano x ano passado
    'months', (select jsonb_agg(jsonb_build_object('this', coalesce(t.cents, 0), 'last', coalesce(l.cents, 0)) order by m.n)
        from generate_series(1, 12) m(n)
        left join (select extract(month from created_at at time zone tz)::int as n, sum(total_cents) as cents from public.orders
                   where city_id = city and app.is_sale(status) and extract(year from created_at at time zone tz) = extract(year from now() at time zone tz)
                   group by 1) t on t.n = m.n
        left join (select extract(month from created_at at time zone tz)::int as n, sum(total_cents) as cents from public.orders
                   where city_id = city and app.is_sale(status) and extract(year from created_at at time zone tz) = extract(year from now() at time zone tz) - 1
                   group by 1) l on l.n = m.n),
    -- Saúde da operação
    'avg_delivery_min', (select round(avg(extract(epoch from app.status_at(c.id, 'entregue') - c.created_at) / 60)) from cur c
        where c.status = 'entregue' and c.type = 'entrega'),
    'avg_accept_min', (select round(avg(extract(epoch from app.status_at(c.id, 'aceito') - app.status_at(c.id, 'enviado_loja')) / 60)::numeric, 1)
        from cur c where app.status_at(c.id, 'aceito') is not null),
    'partners_online', (select count(*) from public.partners p where p.city_id = city and p.online and p.work_mode = 'entregas'),
    'partners_free', (select count(*) from public.partners p where p.city_id = city and p.online and p.work_mode = 'entregas' and app.partner_is_free(p.id)),
    'partners_total', (select count(*) from public.partners p where p.city_id = city and p.status = 'aprovado' and not p.moto_only),
    'stores_open', (select count(*) from public.stores s where s.city_id = city and s.status = 'ativa' and app.store_open_now(s.id)),
    'stores_total', (select count(*) from public.stores s where s.city_id = city and s.status = 'ativa'),
    'today_sold_cents', (select coalesce(sum(total_cents), 0) from public.orders where city_id = city and app.is_sale(status) and app.sp_day(created_at) = today),
    'today_commission_cents', (select coalesce(sum(commission_cents), 0) from public.orders where city_id = city and app.is_sale(status) and app.sp_day(created_at) = today),
    'today_avg_delivery_min', (select round(avg(extract(epoch from app.status_at(o.id, 'entregue') - o.created_at) / 60)) from public.orders o
        where o.city_id = city and o.status = 'entregue' and o.type = 'entrega' and app.sp_day(o.created_at) = today)
  ) into result;
  return result;
end $function$;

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
end $function$;
