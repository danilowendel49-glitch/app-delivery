-- Ideias do relatório da verificação geral aprovadas pelo Danilo em 21/12 (primeira leva):
-- confirmar entrega sem código pela central e ranking de pedidos perdidos por falta de aceite.

-- 1) A central confirma a entrega sem o código, com o motivo gravado no histórico.
--    Serve para não cancelar um pedido que foi entregue (cliente sem o app à mão, pedido por telefone).
create or replace function public.city_confirm_delivery(order_id uuid, reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  o public.orders;
  why text := nullif(left(trim(coalesce(reason, '')), 200), '');
begin
  select * into o from public.orders x where x.id = city_confirm_delivery.order_id for update;
  if o.id is null or not app.is_city_staff(o.city_id) then raise exception 'Pedido não encontrado'; end if;
  if not ((o.type = 'entrega' and o.status = 'coletado') or (o.type = 'retirada' and o.status = 'pronto')) then
    raise exception 'O pedido ainda não está pronto para ser entregue';
  end if;
  if why is null or char_length(why) < 5 then raise exception 'Escreva o motivo de confirmar sem o código'; end if;
  perform app.as_server();
  update public.orders set status = 'entregue', updated_at = now() where id = o.id;
  update public.order_events e set note = 'Entrega confirmada pela central sem o código: ' || why, by_profile = uid
  where e.id = (select max(x.id) from public.order_events x where x.order_id = o.id and x.status = 'entregue');
end $$;
revoke all on function public.city_confirm_delivery(uuid, text) from public, anon;
grant execute on function public.city_confirm_delivery(uuid, text) to authenticated;

-- 2) Relatório: lojas que mais perderam pedido porque não aceitaram a tempo
CREATE OR REPLACE FUNCTION public.city_reports(city uuid, from_day date, to_day date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  t0 timestamptz := (from_day::timestamp at time zone 'America/Sao_Paulo');
  t1 timestamptz := ((to_day + 1)::timestamp at time zone 'America/Sao_Paulo');
begin
  if not app.is_city_staff(city) then raise exception 'Sem permissão nesta cidade'; end if;
  if from_day is null or to_day is null or to_day < from_day then raise exception 'Período inválido'; end if;
  if to_day - from_day > 92 then raise exception 'Escolha um período de até 3 meses'; end if;

  return (
    with o as materialized (
      select o.*, (o.created_at at time zone 'America/Sao_Paulo')::date as day, app.is_sale(o.status) as sale,
        o.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado') as lost
      from public.orders o
      where o.city_id = city and o.created_at >= t0 and o.created_at < t1
    ),
    ev as materialized (
      select e.order_id,
        min(e.at) filter (where e.status = 'aceito') as accepted_at,
        min(e.at) filter (where e.status = 'pronto') as ready_at,
        min(e.at) filter (where e.status = 'coletado') as picked_at,
        min(e.at) filter (where e.status = 'entregue') as delivered_at
      from public.order_events e join o on o.id = e.order_id
      group by e.order_id
    ),
    t as (
      select o.id, o.day, o.store_id, o.partner_id, o.type,
        extract(epoch from (ev.ready_at - ev.accepted_at)) / 60 as prep_min,
        extract(epoch from (ev.delivered_at - ev.picked_at)) / 60 as route_min,
        extract(epoch from (ev.delivered_at - o.created_at)) / 60 as total_min
      from o join ev on ev.order_id = o.id
      where o.status = 'entregue'
    )
    select jsonb_build_object(
      'from_day', from_day, 'to_day', to_day,
      'totals', (select jsonb_build_object(
          'orders', count(*) filter (where sale), 'sold_cents', coalesce(sum(total_cents) filter (where sale), 0),
          'commission_cents', coalesce(sum(commission_cents) filter (where sale), 0),
          'delivery_fee_cents', coalesce(sum(delivery_fee_cents) filter (where sale), 0),
          'discount_cents', coalesce(sum(discount_cents) filter (where sale), 0),
          'lost', count(*) filter (where lost), 'lost_cents', coalesce(sum(total_cents) filter (where lost), 0),
          'avg_prep_min', (select round(avg(prep_min)::numeric, 1) from t),
          'avg_route_min', (select round(avg(route_min)::numeric, 1) from t where type = 'entrega'),
          'avg_total_min', (select round(avg(total_min)::numeric, 1) from t)) from o),
      'days', (select coalesce(jsonb_agg(d order by d.day), '[]') from (
          select o.day, count(*) filter (where sale) as orders, coalesce(sum(total_cents) filter (where sale), 0) as sold_cents,
            coalesce(sum(commission_cents) filter (where sale), 0) as commission_cents,
            coalesce(sum(delivery_fee_cents) filter (where sale), 0) as delivery_fee_cents,
            coalesce(sum(discount_cents) filter (where sale), 0) as discount_cents,
            count(*) filter (where lost) as lost,
            (select round(avg(total_min)::numeric, 1) from t where t.day = o.day) as avg_total_min
          from o group by o.day) d),
      'stores', (select coalesce(jsonb_agg(d order by d.sold_cents desc, d.name), '[]') from (
          select s.id, s.name, count(*) filter (where sale) as orders, coalesce(sum(o.total_cents) filter (where sale), 0) as sold_cents,
            coalesce(sum(o.subtotal_cents) filter (where sale), 0) as subtotal_cents,
            coalesce(sum(o.commission_cents) filter (where sale), 0) as commission_cents,
            coalesce(sum(o.discount_store_cents) filter (where sale), 0) as discount_store_cents,
            count(*) filter (where o.status in ('cancelado_loja', 'recusado')) as lost_by_store,
            count(*) filter (where o.status in ('cancelado_cliente', 'cancelado_sistema')) as lost_other,
            (select round(avg(prep_min)::numeric, 1) from t where t.store_id = s.id) as avg_prep_min
          from o join public.stores s on s.id = o.store_id group by s.id, s.name) d),
      'missed', (select coalesce(jsonb_agg(d order by d.missed desc, d.missed_cents desc, d.name), '[]') from (
          select s.id, s.name,
            count(*) filter (where o.status = 'cancelado_sistema' and o.cancel_reason = 'A loja não aceitou a tempo') as missed,
            coalesce(sum(o.total_cents) filter (where o.status = 'cancelado_sistema' and o.cancel_reason = 'A loja não aceitou a tempo'), 0) as missed_cents,
            count(*) filter (where o.status not in ('criado', 'aguardando_pagamento', 'agendado')
                               and coalesce(o.cancel_reason, '') not like 'Pagamento%') as received
          from o join public.stores s on s.id = o.store_id group by s.id, s.name) d where d.missed > 0),
      'cancellations', (select coalesce(jsonb_agg(d order by d.orders desc, d.reason), '[]') from (
          select o.status, coalesce(nullif(trim(o.cancel_reason), ''), 'Sem motivo informado') as reason,
            count(*) as orders, coalesce(sum(o.total_cents), 0) as lost_cents,
            coalesce(sum(o.unattended_fee_cents), 0) as unattended_fee_cents
          from o where lost group by 1, 2) d),
      'partners', (select coalesce(jsonb_agg(d order by d.deliveries desc, d.name), '[]') from (
          select p.id, coalesce(pf.full_name, 'Entregador') as name, count(*) as deliveries,
            coalesce(sum(coalesce(o.partner_amount_cents, 0) + o.partner_bonus_cents), 0) as paid_cents,
            round(sum(coalesce(o.partner_km, 0)), 1) as km,
            (select round(avg(route_min)::numeric, 1) from t where t.partner_id = p.id) as avg_route_min
          from o join public.partners p on p.id = o.partner_id join public.profiles pf on pf.id = p.id
          where o.status = 'entregue' group by p.id, pf.full_name) d),
      'coupons', (select coalesce(jsonb_agg(d order by d.orders desc, d.code), '[]') from (
          select c.code, c.title, c.store_id is not null as store_coupon, count(*) as orders,
            coalesce(sum(o.discount_cents), 0) as discount_cents,
            coalesce(sum(o.discount_store_cents), 0) as discount_store_cents,
            coalesce(sum(o.total_cents), 0) as sold_cents
          from o join public.coupons c on c.id = o.coupon_id where sale group by c.id, c.code, c.title, c.store_id) d),
      'products', (select coalesce(jsonb_agg(d order by d.quantity desc, d.name), '[]') from (
          select coalesce(i.product_snapshot->>'name', 'Produto') as name, s.name as store,
            sum(i.quantity) as quantity, coalesce(sum(i.total_cents), 0) as total_cents
          from o join public.order_items i on i.order_id = o.id join public.stores s on s.id = o.store_id
          where sale group by 1, 2 order by 3 desc limit 200) d),
      'payments', (select coalesce(jsonb_agg(d order by d.sold_cents desc), '[]') from (
          select o.payment_method as method, o.source, count(*) as orders, coalesce(sum(o.total_cents), 0) as sold_cents
          from o where sale group by 1, 2) d)
    )
  );
end $function$;

-- 3) "Ajuda com este pedido" (cliente) e "Tive um problema" (entregador): abre chamado no Suporte da cidade.
create or replace function public.order_help(order_id uuid, kind text, note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  o public.orders;
  who text;
  label text;
  subj text;
  ticket uuid;
  txt text := nullif(left(trim(coalesce(note, '')), 500), '');
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;
  select * into o from public.orders x where x.id = order_help.order_id for update;
  if o.id is null then raise exception 'Pedido não encontrado'; end if;
  if o.customer_id = uid then
    who := 'Cliente';
    label := case kind when 'atrasado' then 'Pedido atrasado' when 'item_errado' then 'Veio errado ou faltou item'
                       when 'nao_recebi' then 'Não recebi o pedido' when 'pagamento' then 'Problema no pagamento'
                       when 'outro' then 'Outro assunto' end;
  elsif o.partner_id = uid then
    who := 'Entregador';
    label := case kind when 'cliente_ausente' then 'Cliente não atende ou não está no local' when 'endereco_errado' then 'Endereço errado ou não encontrado'
                       when 'loja_atrasada' then 'Loja atrasada com o pedido' when 'outro' then 'Outro problema' end;
  else
    raise exception 'Pedido não encontrado';
  end if;
  if label is null then raise exception 'Escolha o que aconteceu'; end if;
  if kind = 'outro' and txt is null then raise exception 'Conte em poucas palavras o que aconteceu'; end if;
  if o.created_at < now() - interval '7 days' then raise exception 'Este pedido é antigo. Fale com a central pelo WhatsApp.'; end if;

  subj := who || ' · pedido #' || o.number || ': ' || label;
  -- Tocar duas vezes no mesmo assunto não abre dois chamados
  select t.id into ticket from public.support_tickets t
  where t.order_id = o.id and t.author_id = uid and t.subject = subj and t.status = 'aberto';
  if ticket is not null then return ticket; end if;
  if (select count(*) from public.support_tickets t where t.order_id = o.id and t.author_id = uid and t.status = 'aberto') >= 3 then
    raise exception 'Você já tem chamados abertos para este pedido. A central vai responder.';
  end if;

  insert into public.support_tickets (city_id, order_id, author_id, subject, category, body)
  values (o.city_id, o.id, uid, subj, 'problema', coalesce(txt, ''))
  returning id into ticket;
  -- Problema do entregador com pedido em andamento acende o aviso do pedido na central
  if who = 'Entregador' and o.status in ('aceito', 'em_preparo', 'pronto', 'coletado') then
    perform app.as_server();
    update public.orders set dispatch_alert = true where id = o.id;
  end if;
  return ticket;
end $$;
revoke all on function public.order_help(uuid, text, text) from public, anon;
grant execute on function public.order_help(uuid, text, text) to authenticated;

-- 4) Saúde da operação: o que está parado na cidade e precisa de alguém olhar.
create or replace function public.city_health(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
        where o.city_id = city and o.type = 'entrega' and o.status = 'pronto' and o.partner_id is null
          and app.status_at(o.id, 'pronto') < now() - interval '10 minutes') d),
    -- Mensagens (WhatsApp, e-mail) que deram erro nas últimas 24 horas
    'messages', (select count(*) from public.campaign_sends m
        where m.city_id = city and m.status = 'falhou' and m.created_at > now() - interval '24 hours'),
    'online_partners', (select count(*) from public.partners pa where pa.city_id = city and pa.online)
  );
end $$;
revoke all on function public.city_health(uuid) from public, anon;
grant execute on function public.city_health(uuid) to authenticated;
