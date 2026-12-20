-- Painel da rede (briefing, seção 25): visão de todas as cidades para o dono da rede.
-- Um único retrato com indicadores, cidades, lojas, financeiro e alertas. Só a conta da rede acessa.
-- Tudo sai do mesmo banco das cidades, no momento em que o pedido acontece: nada de exportação manual.

-- A loja deveria estar aberta agora pelo horário cadastrado? (não olha o interruptor nem a pausa)
create function app.store_scheduled_open(s uuid, at_time timestamptz default now())
returns boolean language sql stable security definer set search_path = '' as $$
  with st as (
    select (at_time at time zone c.time_zone) as local
    from public.stores st join public.cities c on c.id = st.city_id where st.id = s
  )
  select coalesce((select exists (
    select 1 from public.store_hours h
    where h.store_id = s and (
      (h.weekday = extract(dow from st.local) and (
         (h.opens_at < h.closes_at and st.local::time >= h.opens_at and st.local::time < h.closes_at)
         or (h.opens_at >= h.closes_at and st.local::time >= h.opens_at)))
      or (h.weekday = (extract(dow from st.local)::int + 6) % 7 and h.opens_at >= h.closes_at
          and st.local::time < h.closes_at))
  ) from st), false);
$$;
revoke all on function app.store_scheduled_open(uuid, timestamptz) from public, anon, authenticated;

create function public.network_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  tz text := 'America/Sao_Paulo';
  today date := app.sp_day(now());
  day_start timestamptz := app.sp_day(now())::timestamp at time zone 'America/Sao_Paulo';
  month_start timestamptz := date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  prev_month_start timestamptz := (date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '1 month') at time zone 'America/Sao_Paulo';
  result jsonb;
begin
  if not app.is_network_admin() then raise exception 'Só a conta da rede acessa o painel da rede'; end if;

  with cancelled as (
    select unnest(array['cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado']::public.order_status[]) as s
  ), month_orders as (
    select o.* from public.orders o where o.created_at >= month_start
  ), prev_month_orders as (
    -- mês passado até o mesmo ponto do mês, para comparar igual com igual
    select o.* from public.orders o where o.created_at >= prev_month_start and o.created_at < prev_month_start + (now() - month_start)
  )
  select jsonb_build_object(
    'generated_at', now(),
    'indicators', jsonb_build_object(
      'cities', (select jsonb_build_object(
          'ativa', count(*) filter (where c.status = 'ativa'),
          'implantacao', count(*) filter (where c.status = 'implantacao'),
          'pausada', count(*) filter (where c.status = 'pausada')) from public.cities c),
      'stores', (select jsonb_build_object(
          'ativa', count(*) filter (where s.status = 'ativa'),
          'aberta_agora', count(*) filter (where s.status = 'ativa' and app.store_open_now(s.id)),
          'em_analise', count(*) filter (where s.status = 'em_analise'),
          'pausada', count(*) filter (where s.status = 'pausada'),
          'bloqueada', count(*) filter (where s.status = 'bloqueada')) from public.stores s),
      'partners', (select jsonb_build_object(
          'aprovado', count(*) filter (where p.status = 'aprovado'),
          'online', count(*) filter (where p.status = 'aprovado' and p.online),
          'em_analise', count(*) filter (where p.status = 'em_analise'),
          'suspenso', count(*) filter (where p.status = 'suspenso')) from public.partners p),
      'orders_today', (select count(*) from public.orders o where o.created_at >= day_start and app.is_sale(o.status)),
      'orders_yesterday_same_time', (select count(*) from public.orders o
          where o.created_at >= day_start - interval '1 day' and o.created_at < now() - interval '1 day' and app.is_sale(o.status)),
      'sold_today_cents', (select coalesce(sum(o.total_cents), 0) from public.orders o where o.created_at >= day_start and app.is_sale(o.status)),
      'sold_yesterday_same_time_cents', (select coalesce(sum(o.total_cents), 0) from public.orders o
          where o.created_at >= day_start - interval '1 day' and o.created_at < now() - interval '1 day' and app.is_sale(o.status)),
      'sold_month_cents', (select coalesce(sum(total_cents), 0) from month_orders where app.is_sale(status)),
      'sold_prev_month_cents', (select coalesce(sum(total_cents), 0) from prev_month_orders where app.is_sale(status)),
      'orders_month', (select count(*) from month_orders where app.is_sale(status)),
      'orders_prev_month', (select count(*) from prev_month_orders where app.is_sale(status)),
      'cancelled_month', (select count(*) from month_orders where status in (select s from cancelled)),
      'cancelled_prev_month', (select count(*) from prev_month_orders where status in (select s from cancelled)),
      'avg_delivery_min', (select round(avg(extract(epoch from app.status_at(o.id, 'entregue') - o.created_at) / 60)) from month_orders o
          where o.status = 'entregue' and o.type = 'entrega'),
      'avg_delivery_prev_min', (select round(avg(extract(epoch from app.status_at(o.id, 'entregue') - o.created_at) / 60)) from prev_month_orders o
          where o.status = 'entregue' and o.type = 'entrega'),
      'rating', (select round(avg(r.store_rating)::numeric, 1) from public.reviews r where r.store_rating is not null and not r.hidden),
      'reviews', (select count(*) from public.reviews r where r.store_rating is not null and not r.hidden),
      'commission_month_cents', (select coalesce(sum(commission_cents), 0) from month_orders where app.is_sale(status)),
      'commission_prev_month_cents', (select coalesce(sum(commission_cents), 0) from prev_month_orders where app.is_sale(status))
    ),
    -- Vendas por dia, últimos 14 dias, todas as cidades
    'days', (select jsonb_agg(jsonb_build_object('day', d.day, 'cents', coalesce(t.cents, 0), 'orders', coalesce(t.n, 0)) order by d.day)
        from (select (today - g)::date as day from generate_series(0, 13) g) d
        left join (select app.sp_day(o.created_at) as day, sum(o.total_cents) as cents, count(*) as n from public.orders o
                   where app.is_sale(o.status) and o.created_at >= (today - 13)::timestamp at time zone tz group by 1) t on t.day = d.day),
    -- Faturamento mês a mês: este ano x ano passado
    'months', (select jsonb_agg(jsonb_build_object('this', coalesce(t.cents, 0), 'last', coalesce(l.cents, 0)) order by m.n)
        from generate_series(1, 12) m(n)
        left join (select extract(month from created_at at time zone tz)::int as n, sum(total_cents) as cents from public.orders
                   where app.is_sale(status) and extract(year from created_at at time zone tz) = extract(year from now() at time zone tz)
                   group by 1) t on t.n = m.n
        left join (select extract(month from created_at at time zone tz)::int as n, sum(total_cents) as cents from public.orders
                   where app.is_sale(status) and extract(year from created_at at time zone tz) = extract(year from now() at time zone tz) - 1
                   group by 1) l on l.n = m.n),
    'cities', (select coalesce(jsonb_agg(x order by x.name), '[]') from (
        select c.id, c.name, c.state, c.status,
          (select count(*) from public.stores s where s.city_id = c.id and s.status = 'ativa') as stores_active,
          (select count(*) from public.stores s where s.city_id = c.id and s.status = 'em_analise') as stores_pending,
          (select count(*) from public.partners p where p.city_id = c.id and p.status = 'aprovado') as partners_approved,
          (select count(*) from public.partners p where p.city_id = c.id and p.status = 'em_analise') as partners_pending,
          (select count(*) from public.orders o where o.city_id = c.id and app.is_sale(o.status) and o.created_at >= now() - interval '24 hours') as orders_24h,
          (select coalesce(sum(o.total_cents), 0) from month_orders o where o.city_id = c.id and app.is_sale(o.status)) as sold_month_cents,
          (select coalesce(sum(o.commission_cents), 0) from month_orders o where o.city_id = c.id and app.is_sale(o.status)) as commission_month_cents,
          (select count(*) from month_orders o where o.city_id = c.id and app.is_sale(o.status)) as orders_month,
          (select count(*) from month_orders o where o.city_id = c.id and o.status in (select s from cancelled)) as cancelled_month,
          (select coalesce(jsonb_agg(distinct p.full_name) filter (where p.full_name is not null), '[]')
             from public.user_roles r join public.profiles p on p.id = r.profile_id
             where r.city_id = c.id and r.role = 'cidade_admin') as managers,
          coalesce(c.rules->>'payment_gateway', 'asaas') as payment_gateway,
          app.city_rule(c.id, 'auto_dispatch', 0) = 1 as auto_dispatch,
          -- Repasses: o que a cidade ainda tem a pagar (saldo positivo) e a receber (saldo negativo)
          (select coalesce(sum(p.amount_cents), 0) from public.payouts p where p.city_id = c.id and p.amount_cents > 0 and p.status not in ('pago', 'recebido')) as payouts_to_pay_cents,
          (select count(*) from public.payouts p where p.city_id = c.id and p.amount_cents > 0 and p.status not in ('pago', 'recebido')) as payouts_to_pay,
          (select coalesce(-sum(p.amount_cents), 0) from public.payouts p where p.city_id = c.id and p.amount_cents < 0 and p.status not in ('pago', 'recebido')) as payouts_to_receive_cents,
          (select count(*) from public.payouts p where p.city_id = c.id and p.amount_cents < 0 and p.status not in ('pago', 'recebido')) as payouts_to_receive,
          (select coalesce(sum(pay.amount_cents), 0) from public.payments pay join month_orders o on o.id = pay.order_id
             where o.city_id = c.id and pay.status = 'confirmado' and pay.method in ('pix_online', 'cartao_online')) as online_month_cents
        from public.cities c) x),
    'stores', (select coalesce(jsonb_agg(x order by x.city, x.name), '[]') from (
        select s.id, s.name, c.name as city, c.id as city_id, g.name as segment, s.status, s.is_open,
          app.store_open_now(s.id) as open_now,
          s.commission_bp, s.payout_frequency,
          (select count(*) from public.products p where p.store_id = s.id) as products,
          exists (select 1 from public.store_hours h where h.store_id = s.id) as has_hours,
          exists (select 1 from public.user_roles r where r.store_id = s.id and r.role = 'loja_dono') as has_owner,
          (select count(*) from month_orders o where o.store_id = s.id and app.is_sale(o.status)) as orders_month,
          (select coalesce(sum(o.total_cents), 0) from month_orders o where o.store_id = s.id and app.is_sale(o.status)) as sold_month_cents
        from public.stores s join public.cities c on c.id = s.city_id left join public.segments g on g.id = s.segment_id) x),
    -- Alertas: 1 = agir agora, 2 = olhar hoje, 3 = acompanhar
    'alerts', (select coalesce(jsonb_agg(a order by a.priority, a.city, a.title), '[]') from (
        select 1 as priority, 'sem_entregador' as kind, c.name as city, c.id as city_id,
               'Pedido #' || o.number || ' sem entregador' as title,
               s.name || ' · esperando desde ' || to_char(o.created_at at time zone tz, 'HH24:MI') as detail
        from public.orders o join public.cities c on c.id = o.city_id join public.stores s on s.id = o.store_id
        where o.dispatch_alert and o.partner_id is null and o.type = 'entrega' and o.status in ('aceito', 'em_preparo', 'pronto')
        union all
        select 1, 'pico_cancelamento', c.name, c.id,
               'Pico de cancelamento hoje',
               t.cancelled || ' de ' || t.total || ' pedidos cancelados hoje'
        from public.cities c join lateral (
          select count(*) filter (where o.status in (select s from cancelled)) as cancelled,
                 count(*) filter (where app.is_sale(o.status) or o.status in (select s from cancelled)) as total
          from public.orders o where o.city_id = c.id and o.created_at >= day_start) t on true
        where t.total >= 5 and t.cancelled * 5 >= t.total
        union all
        select 2, 'loja_fechada', c.name, c.id,
               s.name || ' fechada no horário de funcionamento',
               case when s.is_open then 'Em pausa' else 'Interruptor desligado' end
        from public.stores s join public.cities c on c.id = s.city_id
        where s.status = 'ativa' and app.store_scheduled_open(s.id) and not app.store_open_now(s.id)
        union all
        select 2, 'entregador_pendente', c.name, c.id,
               'Entregador esperando aprovação há ' || (today - app.sp_day(p.created_at)) || ' dias',
               coalesce(pr.full_name, 'Sem nome')
        from public.partners p join public.cities c on c.id = p.city_id join public.profiles pr on pr.id = p.id
        where p.status = 'em_analise' and p.created_at < now() - interval '30 days'
        union all
        select 3, 'loja_em_analise', c.name, c.id,
               s.name || ' esperando liberação', 'Cadastro de loja em análise'
        from public.stores s join public.cities c on c.id = s.city_id
        where s.status = 'em_analise'
        union all
        select 3, 'loja_sem_cardapio', c.name, c.id,
               s.name || ' ativa sem produtos ou sem horário', 'Cadastro incompleto'
        from public.stores s join public.cities c on c.id = s.city_id
        where s.status = 'ativa' and (not exists (select 1 from public.products p where p.store_id = s.id)
                                      or not exists (select 1 from public.store_hours h where h.store_id = s.id))
      ) a)
  ) into result;
  return result;
end $$;
revoke all on function public.network_overview() from public, anon;
grant execute on function public.network_overview() to authenticated;
