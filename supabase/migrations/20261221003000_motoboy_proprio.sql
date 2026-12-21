-- Motoboy próprio da loja (Danilo, 21/12): a loja pode entregar com motoboy dela. O acerto é entre a
-- loja e o motoboy, e o app não cobra a entrega nesses pedidos: a taxa de entrega que o cliente paga
-- fica com a loja. A comissão dos produtos continua a mesma.
--
-- Como funciona:
-- - stores.own_delivery: a loja liga em "Horários e loja". Vale para os pedidos novos.
-- - orders.own_delivery: copiado da loja quando o pedido é criado (não muda depois).
-- - Esses pedidos não vão para os entregadores do app: a loja marca "saiu" e confirma a entrega com o
--   código do cliente, como já faz na retirada.
-- - Frete grátis da loja nesses pedidos não é cobrado pelo app (a entrega é dela).
-- - No repasse, o dinheiro e a maquininha recebidos pelo motoboy contam como recebidos pela loja.

alter table public.stores add column own_delivery boolean not null default false;
comment on column public.stores.own_delivery is
  'A loja entrega com motoboy próprio: os pedidos não vão para os entregadores do app e a taxa de entrega fica com ela.';
alter table public.orders add column own_delivery boolean not null default false;
comment on column public.orders.own_delivery is
  'Cópia de stores.own_delivery no momento do pedido. Pedido entregue pelo motoboy da loja.';
-- Coluna nova em orders e stores: refaz a lista de colunas reservadas (regra do projeto)
select app.hide_columns('public.orders', array['delivery_code']);
select app.hide_columns('public.stores', array['commission_bp', 'launched_commission_bp', 'unattended_fee_cents',
  'pix_key', 'document', 'gateway_account_id', 'review_note', 'billing_block_prev']);

-- Cópia no pedido e regras que não dependem de quem chama
create function app.orders_own_delivery()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    select s.own_delivery and new.type = 'entrega' into new.own_delivery from public.stores s where s.id = new.store_id;
    new.own_delivery := coalesce(new.own_delivery, false);
    if new.own_delivery then
      new.free_delivery_store_cents := 0;
    end if;
    return new;
  end if;
  if new.own_delivery is distinct from old.own_delivery then
    raise exception 'Quem entrega o pedido é definido na hora da compra';
  end if;
  if new.own_delivery and new.partner_id is not null and old.partner_id is null then
    raise exception 'Este pedido é entregue pelo motoboy da loja';
  end if;
  return new;
end $$;
create trigger orders_own_delivery before insert or update of own_delivery, partner_id, free_delivery_store_cents on public.orders
  for each row execute function app.orders_own_delivery();
revoke all on function app.orders_own_delivery() from public, anon, authenticated;

-- Oferta para entregador do app nunca é criada para esses pedidos
create function app.dispatch_offers_own_delivery()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.orders o where o.id = new.order_id and o.own_delivery) then
    raise exception 'Este pedido é entregue pelo motoboy da loja';
  end if;
  return new;
end $$;
create trigger dispatch_offers_own_delivery before insert on public.dispatch_offers
  for each row execute function app.dispatch_offers_own_delivery();
revoke all on function app.dispatch_offers_own_delivery() from public, anon, authenticated;

-- Despacho: pedido com motoboy da loja não procura entregador nem alerta a central
alter function app.dispatch_order(uuid) rename to dispatch_order_app;
create function app.dispatch_order(p_order uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.orders o where o.id = p_order and o.own_delivery) then
    return null;
  end if;
  return app.dispatch_order_app(p_order);
end $$;
revoke all on function app.dispatch_order(uuid) from public, anon, authenticated;
revoke all on function app.dispatch_order_app(uuid) from public, anon, authenticated;


-- Parte da loja: soma a taxa de entrega quando o motoboy é dela
CREATE OR REPLACE FUNCTION app.order_split(o orders)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  st public.stores;
  commission int;
  store_share int;
begin
  select * into st from public.stores where id = o.store_id;
  commission := o.commission_cents;
  store_share := greatest(0, o.subtotal_cents - commission - o.discount_store_cents - o.free_delivery_store_cents);
  -- Motoboy da loja: a taxa de entrega que o cliente pagou é da loja (o app não cobra a entrega)
  if o.own_delivery then
    store_share := store_share + o.delivery_fee_cents;
  end if;
  return jsonb_build_object('commission_cents', commission, 'store_cents', store_share,
                            'city_cents', o.total_cents - store_share, 'store_wallet', st.gateway_account_id);
end $function$;

-- Repasse: com motoboy da loja, o dinheiro e a maquininha ficam com a loja (não com entregador)
CREATE OR REPLACE FUNCTION app.close_week_base(city uuid, wk date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  n int := 0;
  rec record;
  st record;
  per record;
begin
  -- Lojas: cada uma no seu prazo. O período entra na semana em que fecha.
  for st in select s.id, s.payout_frequency from public.stores s where s.city_id = city loop
    select * into per from app.payout_period_closing(st.payout_frequency, wk);
    continue when per.p_start is null;

    -- A loja trocou de prazo: fechamentos ainda não conferidos que cabem inteiros no período novo entram nele
    delete from public.payouts p
    where p.owner_type = 'loja' and p.owner_id = st.id and p.status = 'aguardando_conferencia'
      and p.week <> per.p_start and p.week >= per.p_start and p.period_end <= per.p_end;

    with done as (
      select o.*, app.order_split(o) as split, app.sp_day(app.status_at(o.id, 'entregue')) as day
      from public.orders o where o.store_id = st.id and o.status = 'entregue'
    ), in_period as (
      select d.*, (d.split->>'store_cents')::int as share,
             case when d.payment_method in ('pix_online', 'cartao_online') then
                    case when (select nullif(p.split->>'store_wallet', '') from public.payments p where p.order_id = d.id) is not null
                         then (d.split->>'store_cents')::int else 0 end
                  when d.payment_method in ('cartao_entrega', 'pix_loja') or d.type = 'retirada' or d.own_delivery then d.total_cents
                  else 0 end as already
      from done d
      where d.day between per.p_start and per.p_end
        -- dia que já está em outro fechamento da loja (prazo antigo) não conta duas vezes
        and not exists (select 1 from public.payouts p where p.owner_type = 'loja' and p.owner_id = st.id
                          and p.week <> per.p_start and d.day between p.week and p.period_end)
    ), fees as (
      select count(*) as unattended_orders, coalesce(sum(o.unattended_fee_cents), 0) as unattended_fee_cents
      from public.orders o
      where o.store_id = st.id and o.status = 'cancelado_loja' and o.unattended_fee_cents > 0
        and app.sp_day(app.status_at(o.id, 'cancelado_loja')) between per.p_start and per.p_end
        and not exists (select 1 from public.payouts p where p.owner_type = 'loja' and p.owner_id = st.id
                          and p.week <> per.p_start
                          and app.sp_day(app.status_at(o.id, 'cancelado_loja')) between p.week and p.period_end)
    ), issues as (
      select count(*) as missing_items, coalesce(sum(i.store_charge_cents), 0) as missing_item_cents
      from public.order_issues i
      where i.store_id = st.id and app.sp_day(i.created_at) between per.p_start and per.p_end
        and not exists (select 1 from public.payouts p where p.owner_type = 'loja' and p.owner_id = st.id
                          and p.week <> per.p_start and app.sp_day(i.created_at) between p.week and p.period_end)
    )
    select count(w.id) as orders,
           coalesce(sum(case when w.payment_method in ('pix_online', 'cartao_online') then w.total_cents else 0 end), 0) as online_cents,
           coalesce(sum(case when w.payment_method not in ('pix_online', 'cartao_online') and (w.payment_method in ('cartao_entrega', 'pix_loja') or w.type = 'retirada' or w.own_delivery)
                    then w.total_cents else 0 end), 0) as store_collected_cents,
           coalesce(sum(case when w.payment_method = 'dinheiro_entrega' and w.type = 'entrega' and not w.own_delivery then w.total_cents else 0 end), 0) as partner_collected_cents,
           coalesce(sum(w.commission_cents), 0) as commission_cents,
           coalesce(sum(w.free_delivery_store_cents), 0) as free_delivery_cents,
           (select f.unattended_orders from fees f) as unattended_orders,
           (select f.unattended_fee_cents from fees f) as unattended_fee_cents,
           (select i.missing_items from issues i) as missing_items,
           (select i.missing_item_cents from issues i) as missing_item_cents,
           coalesce(sum(w.share - w.already), 0) - (select f.unattended_fee_cents from fees f)
             - (select i.missing_item_cents from issues i) as balance
    into rec
    from in_period w;

    if rec.orders = 0 and rec.unattended_orders = 0 and rec.missing_items = 0 then
      delete from public.payouts p where p.owner_type = 'loja' and p.owner_id = st.id and p.week = per.p_start
        and p.status = 'aguardando_conferencia';
      continue;
    end if;

    insert into public.payouts (city_id, owner_type, owner_id, week, period_end, amount_cents, details)
    values (city, 'loja', st.id, per.p_start, per.p_end, rec.balance, jsonb_build_object(
      'orders', rec.orders, 'online_cents', rec.online_cents, 'store_collected_cents', rec.store_collected_cents,
      'partner_collected_cents', rec.partner_collected_cents, 'commission_cents', rec.commission_cents, 'free_delivery_cents', rec.free_delivery_cents,
      'unattended_orders', rec.unattended_orders, 'unattended_fee_cents', rec.unattended_fee_cents,
      'missing_items', rec.missing_items, 'missing_item_cents', rec.missing_item_cents))
    on conflict (owner_type, owner_id, week) do update
      set amount_cents = excluded.amount_cents, details = excluded.details, period_end = excluded.period_end, updated_at = now()
      where public.payouts.status = 'aguardando_conferencia';
    n := n + 1;
  end loop;

  -- Entregadores: sempre por semana
  for rec in
    select w.owner_id, sum(w.amount_cents) as balance,
           sum(w.amount_cents) filter (where w.kind = 'entrega') as fees,
           sum(w.amount_cents) filter (where w.kind in ('bonus', 'meta')) as bonus,
           -sum(w.amount_cents) filter (where w.kind = 'dinheiro_recebido') as cash,
           count(*) filter (where w.kind = 'entrega') as deliveries
    from public.wallet_entries w
    where w.city_id = city and w.owner_type = 'parceiro' and w.week = wk
    group by w.owner_id
  loop
    insert into public.payouts (city_id, owner_type, owner_id, week, period_end, amount_cents, details)
    values (city, 'parceiro', rec.owner_id, wk, wk + 6, rec.balance, jsonb_build_object(
      'deliveries', rec.deliveries, 'fees_cents', coalesce(rec.fees, 0), 'bonus_cents', coalesce(rec.bonus, 0), 'cash_cents', coalesce(rec.cash, 0)))
    on conflict (owner_type, owner_id, week) do update
      set amount_cents = excluded.amount_cents, details = excluded.details, updated_at = now()
      where public.payouts.status = 'aguardando_conferencia';
    n := n + 1;
  end loop;
  return n;
end $function$;

-- Despacho: pedido com motoboy da loja nunca entra junto na oferta de outro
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
      and x.status in ('aceito', 'em_preparo', 'pronto')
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
          app.partner_pay(o.city_id, app.km(st.location, app.order_destination(o))) + o.dispatch_bonus_cents,
          r, gid, now() + make_interval(secs => secs), app.offer_details(o, cand.position));

  if other.id is not null then
    if other.dispatch_round = 0 then
      update public.orders set dispatch_round = 1, dispatch_started_at = now() where id = other.id;
    end if;
    insert into public.dispatch_offers (city_id, order_id, partner_id, amount_cents, round, group_id, expires_at, details)
    values (other.city_id, other.id, cand.id,
            app.partner_pay(other.city_id, app.km((select s.location from public.stores s where s.id = other.store_id), app.order_destination(other)))
              + other.dispatch_bonus_cents,
            greatest(other.dispatch_round, 1), gid, now() + make_interval(secs => secs),
            app.offer_details(other, cand.position));
  end if;
  return gid;
end $function$;

-- App do entregador: "pedidos esperando" não conta os da loja com motoboy próprio
CREATE OR REPLACE FUNCTION public.partner_home()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    'deliveries_today', (select count(*) from public.orders o where o.partner_id = p.id and o.status = 'entregue' and app.sp_day(o.updated_at) = today),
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
      where o.city_id = p.city_id and o.type = 'entrega' and o.partner_id is null and not o.own_delivery
        and o.status in ('aceito', 'em_preparo', 'pronto')));
end $function$;

-- Saúde da operação: pedido pronto com motoboy da loja não é "sem entregador"
CREATE OR REPLACE FUNCTION public.city_health(city uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not app.is_city_staff(city) then raise exception 'Sem permissão nesta cidade'; end if;
  return jsonb_build_object(
    'checked_at', now(),
    -- Comanda esperando impressão há mais de 5 minutos: impressora desligada ou programa fechado
    'printers', (select coalesce(jsonb_agg(d order by d.since), '[]') from (
        select s.id as store_id, s.name as store, count(*) as jobs, min(j.created_at) as since
        from public.print_jobs j join public.stores s on s.id = j.store_id
        where j.city_id = city and j.printed_at is null
          and j.created_at < now() - interval '5 minutes' and j.created_at > now() - interval '24 hours'
        group by s.id, s.name) d),
    -- Pedido esperando a loja aceitar há mais de 3 minutos: som desligado ou painel fechado
    'stores', (select coalesce(jsonb_agg(d order by d.since), '[]') from (
        select s.id as store_id, s.name as store, count(*) as orders, min(app.status_at(o.id, 'enviado_loja')) as since
        from public.orders o join public.stores s on s.id = o.store_id
        where o.city_id = city and o.status = 'enviado_loja'
          and app.status_at(o.id, 'enviado_loja') < now() - interval '3 minutes'
        group by s.id, s.name) d),
    -- Reembolso que falhou, ou que está na fila há mais de 30 minutos, ou esperando aprovação há mais de 2 horas
    'refunds', (select coalesce(jsonb_agg(d order by d.since), '[]') from (
        select r.id, o.id as order_id, o.number, s.name as store, r.amount_cents, r.status, r.reason, r.created_at as since
        from public.refunds r join public.payments p on p.id = r.payment_id
        join public.orders o on o.id = p.order_id join public.stores s on s.id = o.store_id
        where o.city_id = city and (r.status = 'falhou'
          or (r.status = 'pendente' and r.created_at < now() - interval '30 minutes')
          or (r.status = 'aguardando_aprovacao' and r.created_at < now() - interval '2 hours'))) d),
    -- Pagamento confirmado em pedido cancelado e sem nenhuma devolução registrada
    'payments', (select coalesce(jsonb_agg(d order by d.since), '[]') from (
        select o.id as order_id, o.number, s.name as store, p.amount_cents, o.updated_at as since
        from public.payments p join public.orders o on o.id = p.order_id join public.stores s on s.id = o.store_id
        where o.city_id = city and p.status = 'confirmado' and p.method in ('pix_online', 'cartao_online') and p.amount_cents > 0
          and o.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado')
          and not exists (select 1 from public.refunds r where r.payment_id = p.id)) d),
    -- Pedido pronto sem entregador há mais de 10 minutos
    'dispatch', (select coalesce(jsonb_agg(d order by d.since), '[]') from (
        select o.id as order_id, o.number, s.name as store, app.status_at(o.id, 'pronto') as since
        from public.orders o join public.stores s on s.id = o.store_id
        where o.city_id = city and o.type = 'entrega' and o.status = 'pronto' and o.partner_id is null and not o.own_delivery
          and app.status_at(o.id, 'pronto') < now() - interval '10 minutes') d),
    -- Mensagens (WhatsApp, e-mail) que deram erro nas últimas 24 horas
    'messages', (select count(*) from public.campaign_sends m
        where m.city_id = city and m.status = 'falhou' and m.created_at > now() - interval '24 hours'),
    'online_partners', (select count(*) from public.partners pa where pa.city_id = city and pa.online)
  );
end $function$;

-- Pedir pressa é para o entregador do app
CREATE OR REPLACE FUNCTION public.store_rush_order(order_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o public.orders;
  step numeric;
begin
  select * into o from public.orders where id = order_id for update;
  if o.id is null or not (app.store_can(o.store_id, 'pedidos') or app.is_city_staff(o.city_id)) then
    raise exception 'Pedido não encontrado';
  end if;
  if o.own_delivery then
    raise exception 'Este pedido é entregue pelo motoboy da loja';
  end if;
  if o.type <> 'entrega' or o.status <> 'pronto' then
    raise exception 'Pedir pressa vale para pedido de entrega que já está pronto';
  end if;
  if o.rush_at is not null and o.rush_at > now() - interval '5 minutes' then
    raise exception 'Você já pediu pressa neste pedido. Aguarde alguns minutos.';
  end if;
  perform app.as_server();
  if o.partner_id is null then
    -- volta o relógio da busca o bastante para o raio já começar no máximo
    step := greatest(1, app.city_rule(o.city_id, 'dispatch_step_seconds', 30));
    update public.orders set rush_at = now(), dispatch_alert = true,
      dispatch_started_at = least(coalesce(dispatch_started_at, now()),
        now() - make_interval(secs => (step * ceil(greatest(0, app.city_rule(o.city_id, 'dispatch_radius_km', 5) - app.city_rule(o.city_id, 'dispatch_start_radius_km', 2))
                                                   / greatest(0.1, app.city_rule(o.city_id, 'dispatch_radius_step_km', 1))))::double precision))
    where id = o.id;
  else
    update public.orders set rush_at = now() where id = o.id;
  end if;
  insert into public.order_events (order_id, status, by_profile, note)
  values (o.id, o.status, (select auth.uid()),
    case when o.partner_id is null then 'Pediram pressa: pedido pronto sem entregador' else 'Pediram pressa: pedido pronto esperando o entregador' end);
  if o.partner_id is null then
    perform app.run_dispatch();
    return 'sem_entregador';
  end if;
  return 'com_entregador';
end $function$;

-- Extrato: quem recebeu o dinheiro é a loja
CREATE OR REPLACE FUNCTION public.store_statement(store uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not app.store_can(store, 'repasses') and not app.is_city_staff(app.store_city(store)) then
    raise exception 'Sem acesso a esta loja';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'Escolha um período de até 62 dias';
  end if;
  return jsonb_build_object(
    'orders', (select coalesce(jsonb_agg(t order by t.day, t.number), '[]') from (
        select o.id, o.number, x.day, o.type, o.payment_method, o.source, o.subtotal_cents, o.delivery_fee_cents,
               o.discount_cents, o.total_cents, o.own_delivery, o.commission_cents, o.discount_store_cents, o.free_delivery_store_cents,
               (app.order_split(o)->>'store_cents')::int as store_cents,
               case when o.payment_method in ('pix_online', 'cartao_online') then 'operacao'
                    when o.payment_method in ('cartao_entrega', 'pix_loja') or o.type = 'retirada' or o.own_delivery then 'loja'
                    else 'entregador' end as received_by
        from public.orders o
        cross join lateral (select app.sp_day(app.status_at(o.id, 'entregue')) as day) x
        where o.store_id = store and o.status = 'entregue' and x.day between p_from and p_to
          -- só olha pedidos que podem ter terminado no período
          and o.created_at >= (p_from - 2)::timestamp at time zone 'America/Sao_Paulo') t),
    'issues', (select coalesce(jsonb_agg(t order by t.created_at), '[]') from (
        select i.id, o.number, i.resolution, i.items, i.refund_cents, i.store_charge_cents, i.created_at
        from public.order_issues i join public.orders o on o.id = i.order_id
        where i.store_id = store and app.sp_day(i.created_at) between p_from and p_to) t),
    'refunds', (select coalesce(jsonb_agg(t order by t.created_at), '[]') from (
        select r.id, o.number, r.amount_cents, r.reason, r.status, r.created_at, (r.issue_id is not null) as item_only
        from public.refunds r join public.payments p on p.id = r.payment_id join public.orders o on o.id = p.order_id
        where o.store_id = store and app.sp_day(r.created_at) between p_from and p_to) t),
    'unattended', (select coalesce(jsonb_agg(t order by t.number), '[]') from (
        select o.number, o.unattended_fee_cents as fee_cents
        from public.orders o
        where o.store_id = store and o.status = 'cancelado_loja' and o.unattended_fee_cents > 0
          and app.sp_day(app.status_at(o.id, 'cancelado_loja')) between p_from and p_to) t));
end $function$;

