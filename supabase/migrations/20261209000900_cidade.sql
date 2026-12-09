-- Etapa 8: painel da cidade. Central de pedidos com alertas, dashboard, repasses de segunda,
-- aprovação de lojas e entregadores, e cadastro do entregador com fotos dos documentos.

-- ---------------------------------------------------------------------------
-- Comissão guardada no pedido (snapshot, como o preço): base do fechamento semanal
-- ---------------------------------------------------------------------------
alter table public.orders add column commission_cents integer not null default 0 check (commission_cents >= 0);
update public.orders o set commission_cents = round(o.subtotal_cents * s.commission_bp / 10000.0)::int
from public.stores s where s.id = o.store_id;

create or replace function app.orders_commission_snapshot()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.commission_cents := round(new.subtotal_cents * (select s.commission_bp from public.stores s where s.id = new.store_id) / 10000.0)::int;
  return new;
end $$;
create trigger orders_commission before insert on public.orders for each row execute function app.orders_commission_snapshot();

-- Chave Pix para o repasse e motivo de recusa no cadastro
alter table public.stores add column pix_key text, add column review_note text;
alter table public.partners add column pix_key text, add column review_note text, add column created_at timestamptz not null default now();

-- Repasses: o que entrou na conta, quem conferiu e quando pagou
alter table public.payouts
  add column details jsonb not null default '{}',
  add column paid_at timestamptz,
  add column paid_by uuid references public.profiles (id),
  add column updated_at timestamptz not null default now(),
  add constraint payouts_status_check check (status in ('aguardando_conferencia', 'pago', 'cobranca_enviada', 'recebido'));

-- ---------------------------------------------------------------------------
-- Ajudantes
-- ---------------------------------------------------------------------------
-- Hora em que o pedido chegou a um status (linha do tempo)
create or replace function app.status_at(o uuid, s public.order_status)
returns timestamptz language sql stable set search_path = '' as $$
  select min(e.at) from public.order_events e where e.order_id = o and e.status = s;
$$;

create or replace function app.require_city_staff(c uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if c is null or not app.is_city_staff(c) then raise exception 'Sem acesso a esta cidade'; end if;
end $$;

create or replace function app.require_city_admin(c uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if c is null or not app.is_city_admin(c) then raise exception 'Só o franqueado da cidade pode fazer isso'; end if;
end $$;

-- Pedido que conta como venda (pago ou com pagamento na entrega) e não foi cancelado
create or replace function app.is_sale(s public.order_status)
returns boolean language sql immutable set search_path = '' as $$
  select s in ('enviado_loja', 'aceito', 'em_preparo', 'pronto', 'coletado', 'entregue');
$$;

-- ---------------------------------------------------------------------------
-- Central de pedidos: o que precisa da cidade agora
-- ---------------------------------------------------------------------------
create or replace function public.city_alerts(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  accept_min int := app.city_rule(city, 'accept_minutes', 3);
begin
  perform app.require_city_staff(city);
  return coalesce((select jsonb_agg(a order by a.priority, a.since) from (
    -- Sem entregador depois de várias rodadas (ou ninguém online)
    select 1 as priority, 'sem_entregador' as kind, o.id as order_id, null::uuid as refund_id, o.number,
           s.name as store_name, coalesce(app.status_at(o.id, 'em_preparo'), o.updated_at) as since,
           o.dispatch_round as rounds, o.dispatch_bonus_cents as bonus_cents, null::text as phone, null::int as amount_cents
    from public.orders o join public.stores s on s.id = o.store_id
    where o.city_id = city and o.dispatch_alert and o.partner_id is null and o.status in ('aceito', 'em_preparo', 'pronto')
    union all
    -- Loja não aceitou no tempo da cidade
    select 2, 'loja_parada', o.id, null, o.number, s.name, app.status_at(o.id, 'enviado_loja'), null, null,
           (select p.phone from public.user_roles r join public.profiles p on p.id = r.profile_id
            where r.store_id = s.id and r.role = 'loja_dono' limit 1), null
    from public.orders o join public.stores s on s.id = o.store_id
    where o.city_id = city and o.status = 'enviado_loja'
      and app.status_at(o.id, 'enviado_loja') < now() - make_interval(mins => accept_min)
    union all
    -- Reembolso de pedido já aceito: a cidade decide
    select 3, 'reembolso', o.id, r.id, o.number, s.name, r.created_at, null, null, null, r.amount_cents
    from public.refunds r join public.payments p on p.id = r.payment_id
    join public.orders o on o.id = p.order_id join public.stores s on s.id = o.store_id
    where o.city_id = city and r.status = 'aguardando_aprovacao'
    union all
    -- Em rota há mais de 40 minutos
    select 4, 'atraso', o.id, null, o.number, s.name, app.status_at(o.id, 'coletado'), null, null, null, null
    from public.orders o join public.stores s on s.id = o.store_id
    where o.city_id = city and o.status = 'coletado' and app.status_at(o.id, 'coletado') < now() - interval '40 minutes'
  ) a), '[]');
end $$;

-- "Oferecer bônus": sobe o valor e manda de novo a oferta
create or replace function public.city_dispatch_bonus(order_id uuid, bonus_cents integer default 200)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
begin
  select * into o from public.orders where id = order_id for update;
  perform app.require_city_staff(o.city_id);
  if o.partner_id is not null or o.type <> 'entrega' or o.status not in ('aceito', 'em_preparo', 'pronto') then
    raise exception 'Este pedido não está esperando entregador';
  end if;
  if bonus_cents not between 100 and 2000 then raise exception 'Bônus entre R$ 1,00 e R$ 20,00'; end if;
  perform app.as_server();
  update public.dispatch_offers set responded_at = now(), response = 'cancelado' where dispatch_offers.order_id = o.id and responded_at is null;
  update public.orders set dispatch_bonus_cents = dispatch_bonus_cents + bonus_cents, dispatch_round = dispatch_round + 1
  where id = o.id;
  insert into public.order_events (order_id, status, by_profile, note)
  values (o.id, o.status, (select auth.uid()), 'Central ofereceu bônus de ' || app.brl(bonus_cents) || ' ao entregador');
  perform app.dispatch_order(o.id);
end $$;

-- A central escolhe o entregador na mão
create or replace function public.city_assign_partner(order_id uuid, partner_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  p public.partners;
  st public.stores;
  km numeric;
begin
  select * into o from public.orders where id = order_id for update;
  perform app.require_city_staff(o.city_id);
  if o.partner_id is not null or o.type <> 'entrega' or o.status not in ('aceito', 'em_preparo', 'pronto') then
    raise exception 'Este pedido não está esperando entregador';
  end if;
  select * into p from public.partners where id = partner_id;
  if p.id is null or p.city_id <> o.city_id or p.status <> 'aprovado' then raise exception 'Entregador não encontrado nesta cidade'; end if;
  select * into st from public.stores where id = o.store_id;
  km := app.km(st.location, app.order_destination(o));
  perform app.as_server();
  update public.dispatch_offers set responded_at = now(), response = 'cancelado' where dispatch_offers.order_id = o.id and responded_at is null;
  update public.orders set partner_id = p.id, partner_accepted_at = now(), dispatch_alert = false,
    partner_amount_cents = app.partner_pay(o.city_id, km) + o.dispatch_bonus_cents,
    partner_bonus_cents = o.dispatch_bonus_cents + app.rain_bonus(o.city_id),
    partner_km = coalesce(app.km(p.position, st.location), 0) + coalesce(km, 0), updated_at = now()
  where id = o.id;
  insert into public.order_events (order_id, status, by_profile, note)
  values (o.id, o.status, (select auth.uid()), 'Central passou o pedido para o entregador');
end $$;

-- A central cancela (o reembolso segue a regra do pagamento)
create or replace function public.city_cancel_order(order_id uuid, reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
begin
  select * into o from public.orders where id = order_id for update;
  perform app.require_city_staff(o.city_id);
  if nullif(trim(coalesce(reason, '')), '') is null then raise exception 'Informe o motivo do cancelamento'; end if;
  if o.status in ('entregue', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado') then
    raise exception 'Este pedido já foi encerrado';
  end if;
  perform app.as_server();
  update public.orders set status = 'cancelado_sistema', cancel_reason = 'Central: ' || left(trim(reason), 200), updated_at = now()
  where id = o.id;
end $$;

-- ---------------------------------------------------------------------------
-- Dashboard da cidade
-- ---------------------------------------------------------------------------
create or replace function public.city_dashboard(city uuid, period text default '7d')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
    'partners_online', (select count(*) from public.partners p where p.city_id = city and p.online),
    'partners_free', (select count(*) from public.partners p where p.city_id = city and p.online and app.partner_is_free(p.id)),
    'partners_total', (select count(*) from public.partners p where p.city_id = city and p.status = 'aprovado'),
    'stores_open', (select count(*) from public.stores s where s.city_id = city and s.status = 'ativa' and app.store_open_now(s.id)),
    'stores_total', (select count(*) from public.stores s where s.city_id = city and s.status = 'ativa'),
    'today_sold_cents', (select coalesce(sum(total_cents), 0) from public.orders where city_id = city and app.is_sale(status) and app.sp_day(created_at) = today),
    'today_commission_cents', (select coalesce(sum(commission_cents), 0) from public.orders where city_id = city and app.is_sale(status) and app.sp_day(created_at) = today),
    'today_avg_delivery_min', (select round(avg(extract(epoch from app.status_at(o.id, 'entregue') - o.created_at) / 60)) from public.orders o
        where o.city_id = city and o.status = 'entregue' and o.type = 'entrega' and app.sp_day(o.created_at) = today)
  ) into result;
  return result;
end $$;

-- ---------------------------------------------------------------------------
-- Fechamento semanal (segunda): quanto cada loja e cada entregador recebe ou deve
-- Loja: o que é dela (subtotal − comissão − cupom da loja) menos o que ela já recebeu
--   (split do pagamento online, ou dinheiro/maquininha que ficou com ela).
-- Entregador: soma da carteira da semana (ganhos, bônus, metas − dinheiro de cliente que ficou com ele).
-- ---------------------------------------------------------------------------
create or replace function app.close_week(city uuid, wk date)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  n int := 0;
  rec record;
begin
  -- Lojas
  for rec in
    with done as (
      select o.*, app.order_split(o) as split, app.status_at(o.id, 'entregue') as done_at
      from public.orders o where o.city_id = city and o.status = 'entregue'
    ), wk_orders as (
      select d.*, (d.split->>'store_cents')::int as share,
             case when d.payment_method in ('pix_online', 'cartao_online') then (d.split->>'store_cents')::int
                  when d.payment_method = 'cartao_entrega' or d.type = 'retirada' then d.total_cents
                  else 0 end as already
      from done d where app.week_of(d.done_at) = wk
    )
    select w.store_id, count(*) as orders,
           sum(case when w.payment_method in ('pix_online', 'cartao_online') then w.total_cents else 0 end) as online_cents,
           sum(case when w.payment_method not in ('pix_online', 'cartao_online') and (w.payment_method = 'cartao_entrega' or w.type = 'retirada')
                    then w.total_cents else 0 end) as store_collected_cents,
           sum(case when w.payment_method = 'dinheiro_entrega' and w.type = 'entrega' then w.total_cents else 0 end) as partner_collected_cents,
           sum(w.commission_cents) as commission_cents,
           sum(w.share - w.already) as balance
    from wk_orders w group by w.store_id
  loop
    insert into public.payouts (city_id, owner_type, owner_id, week, amount_cents, details)
    values (city, 'loja', rec.store_id, wk, rec.balance, jsonb_build_object(
      'orders', rec.orders, 'online_cents', rec.online_cents, 'store_collected_cents', rec.store_collected_cents,
      'partner_collected_cents', rec.partner_collected_cents, 'commission_cents', rec.commission_cents))
    on conflict (owner_type, owner_id, week) do update
      set amount_cents = excluded.amount_cents, details = excluded.details, updated_at = now()
      where public.payouts.status = 'aguardando_conferencia';
    n := n + 1;
  end loop;

  -- Entregadores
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
    insert into public.payouts (city_id, owner_type, owner_id, week, amount_cents, details)
    values (city, 'parceiro', rec.owner_id, wk, rec.balance, jsonb_build_object(
      'deliveries', rec.deliveries, 'fees_cents', coalesce(rec.fees, 0), 'bonus_cents', coalesce(rec.bonus, 0), 'cash_cents', coalesce(rec.cash, 0)))
    on conflict (owner_type, owner_id, week) do update
      set amount_cents = excluded.amount_cents, details = excluded.details, updated_at = now()
      where public.payouts.status = 'aguardando_conferencia';
    n := n + 1;
  end loop;
  return n;
end $$;

-- Toda segunda às 00h05 (São Paulo) fecha a semana anterior de todas as cidades
create or replace function app.close_last_week()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  c record;
  n int := 0;
begin
  for c in select id from public.cities loop
    n := n + app.close_week(c.id, app.week_of(now()) - 7);
  end loop;
  return n;
end $$;
select cron.schedule('fechamento-semanal', '5 3 * * 1', 'select app.close_last_week()');

-- Repasses de uma semana para a tela (recalcula o que ainda não foi pago)
create or replace function public.city_payouts(city uuid, week date default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  wk date := coalesce(app.week_of(week::timestamp at time zone 'America/Sao_Paulo'), app.week_of(now()) - 7);
begin
  perform app.require_city_staff(city);
  perform app.close_week(city, wk);
  return jsonb_build_object(
    'week', wk,
    'week_end', wk + 6,
    'can_pay', app.is_city_admin(city),
    'stores', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', s.name, 'pix_key', s.pix_key, 'amount_cents', p.amount_cents,
        'status', p.status, 'paid_at', p.paid_at, 'details', p.details) order by s.name), '[]')
      from public.payouts p join public.stores s on s.id = p.owner_id
      where p.city_id = city and p.owner_type = 'loja' and p.week = wk),
    'partners', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(pf.full_name, 'Entregador'), 'pix_key', pa.pix_key,
        'amount_cents', p.amount_cents, 'status', p.status, 'paid_at', p.paid_at, 'details', p.details) order by pf.full_name), '[]')
      from public.payouts p join public.partners pa on pa.id = p.owner_id join public.profiles pf on pf.id = pa.id
      where p.city_id = city and p.owner_type = 'parceiro' and p.week = wk),
    'commission_cents', (select coalesce(sum(o.commission_cents), 0) from public.orders o
      where o.city_id = city and o.status = 'entregue' and app.week_of(app.status_at(o.id, 'entregue')) = wk));
end $$;

-- Marcar como pago (ou cobrança enviada). O Pix em lote pelo Asaas entra quando a conta estiver pronta.
create or replace function public.city_mark_payouts(ids uuid[], status text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  p public.payouts;
  n int := 0;
begin
  if status not in ('pago', 'cobranca_enviada', 'recebido', 'aguardando_conferencia') then raise exception 'Situação inválida'; end if;
  for p in select * from public.payouts where id = any (ids) for update loop
    perform app.require_city_admin(p.city_id);
    if status = 'pago' and p.amount_cents < 0 then raise exception 'Saldo negativo: envie a cobrança em vez de pagar'; end if;
    update public.payouts set status = city_mark_payouts.status, updated_at = now(),
      paid_at = case when city_mark_payouts.status in ('pago', 'recebido') then now() end,
      paid_by = case when city_mark_payouts.status in ('pago', 'recebido') then (select auth.uid()) end
    where id = p.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- Lojas e entregadores
-- ---------------------------------------------------------------------------
create or replace function public.city_people(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  wk date := app.week_of(now());
begin
  perform app.require_city_staff(city);
  return jsonb_build_object(
    'pending', (select coalesce(jsonb_agg(x order by x.since), '[]') from (
        select 'loja' as kind, s.id, s.name, s.created_at as since,
               concat_ws(' · ', g.name, (select count(*) || ' itens no cardápio' from public.products p where p.store_id = s.id),
                         nullif((select count(*) from public.products p where p.store_id = s.id and p.photo_url is null), 0) || ' sem foto',
                         s.address) as detail,
               '[]'::jsonb as documents
        from public.stores s left join public.segments g on g.id = s.segment_id
        where s.city_id = city and s.status = 'em_analise'
        union all
        select 'entregador', p.id, coalesce(pf.full_name, 'Entregador'), p.created_at,
               concat_ws(' · ', initcap(p.vehicle::text) || coalesce(' ' || p.vehicle_model, ''), p.plate,
                         case when pf.cpf is null then 'sem CPF' else 'CPF informado' end,
                         case when jsonb_typeof(p.documents) = 'object' and (select count(*) from jsonb_object_keys(p.documents)) >= 2
                              then 'documentos enviados' else 'faltam documentos' end),
               (select coalesce(jsonb_agg(jsonb_build_object('label', k, 'path', p.documents->>k)), '[]') from jsonb_object_keys(p.documents) k)
        from public.partners p join public.profiles pf on pf.id = p.id
        where p.city_id = city and p.status = 'em_analise') x),
    'stores', (select coalesce(jsonb_agg(x order by x.sales_cents desc, x.name), '[]') from (
        select s.id, s.name, s.status, g.name as segment, app.store_open_now(s.id) as open_now,
               (select coalesce(sum(o.total_cents), 0) from public.orders o where o.store_id = s.id and app.is_sale(o.status)
                and o.created_at > now() - interval '7 days') as sales_cents,
               (select count(*) from public.orders o where o.store_id = s.id and o.status in ('cancelado_loja', 'recusado')
                and o.created_at > now() - interval '30 days') as cancels_30d,
               (select count(*) from public.products p where p.store_id = s.id and p.photo_url is null) as no_photo
        from public.stores s left join public.segments g on g.id = s.segment_id
        where s.city_id = city and s.status <> 'em_analise') x),
    'partners', (select coalesce(jsonb_agg(x order by x.deliveries desc, x.name), '[]') from (
        select p.id, coalesce(pf.full_name, 'Entregador') as name, p.status, p.online, p.rating, p.accept_rate,
               app.partner_level(p) as level, not app.partner_is_free(p.id) and p.online as busy,
               (select count(*) from public.orders o where o.partner_id = p.id and o.status = 'entregue'
                and app.week_of(o.updated_at) = wk) as deliveries,
               (select round(avg(extract(epoch from app.status_at(o.id, 'entregue') - o.partner_accepted_at) / 60))
                from public.orders o where o.partner_id = p.id and o.status = 'entregue' and o.partner_accepted_at > now() - interval '30 days') as avg_min
        from public.partners p join public.profiles pf on pf.id = p.id
        where p.city_id = city and p.status <> 'em_analise') x));
end $$;

create or replace function public.city_review_store(store_id uuid, approve boolean, note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.stores;
begin
  select * into s from public.stores where id = store_id for update;
  perform app.require_city_admin(s.city_id);
  if not approve and nullif(trim(coalesce(note, '')), '') is null then raise exception 'Informe o motivo da recusa'; end if;
  update public.stores set status = case when approve then 'ativa' else 'bloqueada' end::public.store_status,
    review_note = nullif(trim(coalesce(note, '')), '')
  where id = s.id;
end $$;

create or replace function public.city_review_partner(partner_id uuid, approve boolean, note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.partners;
begin
  select * into p from public.partners where id = partner_id for update;
  perform app.require_city_admin(p.city_id);
  if not approve and nullif(trim(coalesce(note, '')), '') is null then raise exception 'Informe o motivo da recusa'; end if;
  perform app.as_server();
  update public.partners set status = case when approve then 'aprovado' else 'recusado' end::public.partner_status,
    review_note = nullif(trim(coalesce(note, '')), ''), online = false
  where id = p.id;
  if approve then
    insert into public.user_roles (profile_id, role, city_id, store_id, permissions)
    select p.id, 'parceiro', p.city_id, null, '{}'
    where not exists (select 1 from public.user_roles r where r.profile_id = p.id and r.role = 'parceiro' and r.city_id = p.city_id);
  end if;
end $$;

-- Suspender ou reativar um entregador já aprovado
create or replace function public.city_set_partner_status(partner_id uuid, status public.partner_status, note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.partners;
begin
  select * into p from public.partners where id = partner_id for update;
  perform app.require_city_admin(p.city_id);
  if status not in ('aprovado', 'suspenso') then raise exception 'Use aprovar ou suspender'; end if;
  perform app.as_server();
  if status = 'suspenso' then perform app.set_partner_offline(p.id); end if;
  update public.partners set status = city_set_partner_status.status, review_note = nullif(trim(coalesce(note, '')), '') where id = p.id;
end $$;

-- ---------------------------------------------------------------------------
-- Cadastro do entregador pelo app (fica "em análise" até a cidade aprovar)
-- ---------------------------------------------------------------------------
create or replace function public.partner_sign_up(
  city uuid, full_name text, cpf text, vehicle public.vehicle_type, vehicle_model text, plate text,
  pix_key text, documents jsonb, accept_contract boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  digits text := regexp_replace(coalesce(cpf, ''), '\D', '', 'g');
  existing public.partners;
begin
  if uid is null then raise exception 'Entre com seu telefone primeiro'; end if;
  if not exists (select 1 from public.cities c where c.id = city and c.status = 'ativa') then raise exception 'Cidade não atendida'; end if;
  if length(trim(coalesce(full_name, ''))) < 5 or position(' ' in trim(full_name)) = 0 then raise exception 'Informe o nome completo'; end if;
  if length(digits) <> 11 or not app.valid_cpf(digits) then raise exception 'CPF inválido'; end if;
  if vehicle <> 'bicicleta' and nullif(trim(coalesce(plate, '')), '') is null then raise exception 'Informe a placa do veículo'; end if;
  if nullif(trim(coalesce(pix_key, '')), '') is null then raise exception 'Informe a chave Pix para receber'; end if;
  if not coalesce(accept_contract, false) then raise exception 'É preciso aceitar o contrato de parceiro'; end if;
  if jsonb_typeof(documents) <> 'object' or documents->>'cnh' is null or documents->>'selfie' is null
     or (vehicle <> 'bicicleta' and documents->>'veiculo' is null) then
    raise exception 'Envie as fotos dos documentos';
  end if;
  if exists (select 1 from jsonb_each_text(documents) d where d.value not like uid::text || '/%') then
    raise exception 'Documentos inválidos';
  end if;
  select * into existing from public.partners where id = uid;
  if existing.id is not null and existing.status not in ('recusado', 'em_analise') then raise exception 'Você já é parceiro'; end if;

  perform app.as_server();
  update public.profiles set full_name = trim(partner_sign_up.full_name), cpf = digits, city_id = city where id = uid;
  insert into public.partners (id, city_id, vehicle, vehicle_model, plate, documents, status, pix_key, contract_accepted_at, created_at)
  values (uid, city, vehicle, nullif(trim(vehicle_model), ''), upper(nullif(trim(plate), '')), documents, 'em_analise',
          trim(pix_key), now(), now())
  on conflict (id) do update set city_id = excluded.city_id, vehicle = excluded.vehicle, vehicle_model = excluded.vehicle_model,
    plate = excluded.plate, documents = excluded.documents, status = 'em_analise', pix_key = excluded.pix_key,
    contract_accepted_at = now(), review_note = null, created_at = now();
end $$;

-- CPF com dígitos verificadores
create or replace function app.valid_cpf(d text)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  s int; r int; i int;
begin
  if d !~ '^\d{11}$' or d ~ '^(\d)\1{10}$' then return false; end if;
  for k in 9..10 loop
    s := 0;
    for i in 1..k loop s := s + substr(d, i, 1)::int * (k + 2 - i); end loop;
    r := (s * 10) % 11;
    if r = 10 then r := 0; end if;
    if r <> substr(d, k + 1, 1)::int then return false; end if;
  end loop;
  return true;
end $$;

-- Fotos dos documentos (privadas). Caminho: <id do entregador>/<arquivo>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('partner-docs', 'partner-docs', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create or replace function app.path_owner(name text)
returns uuid language plpgsql immutable set search_path = '' as $$
begin
  return split_part(name, '/', 1)::uuid;
exception when others then
  return null;
end $$;

create policy partner_docs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'partner-docs' and app.path_owner(name) = (select auth.uid()));
create policy partner_docs_update on storage.objects for update to authenticated
  using (bucket_id = 'partner-docs' and app.path_owner(name) = (select auth.uid()))
  with check (bucket_id = 'partner-docs' and app.path_owner(name) = (select auth.uid()));
create policy partner_docs_select on storage.objects for select to authenticated
  using (bucket_id = 'partner-docs' and (app.path_owner(name) = (select auth.uid())
    or exists (select 1 from public.partners p where p.id = app.path_owner(name) and app.is_city_staff(p.city_id))));

-- Cidades onde dá para se cadastrar
create or replace function public.active_cities()
returns table (id uuid, name text, state char(2)) language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.state from public.cities c where c.status = 'ativa' order by c.name;
$$;

-- Início do entregador: agora também mostra o motivo da recusa (para corrigir e reenviar)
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
      where w.owner_type = 'parceiro' and w.owner_id = p.id and w.amount_cents > 0 and app.sp_day(w.created_at) = today),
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
      group by 1 having count(*) >= 3 order by count(*) desc limit 1));
end $$;

-- ---------------------------------------------------------------------------
-- Permissões e tempo real
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array['city_alerts(uuid)', 'city_dispatch_bonus(uuid, integer)', 'city_assign_partner(uuid, uuid)',
                           'city_cancel_order(uuid, text)', 'city_dashboard(uuid, text)', 'city_payouts(uuid, date)',
                           'city_mark_payouts(uuid[], text)', 'city_people(uuid)', 'city_review_store(uuid, boolean, text)',
                           'city_review_partner(uuid, boolean, text)', 'city_set_partner_status(uuid, public.partner_status, text)',
                           'partner_sign_up(uuid, text, text, public.vehicle_type, text, text, text, jsonb, boolean)', 'active_cities()'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['close_week(uuid, date)', 'close_last_week()'] loop
    execute format('revoke execute on function app.%s from public, anon, authenticated', f);
  end loop;
end $$;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.refunds;
  end if;
end $$;
