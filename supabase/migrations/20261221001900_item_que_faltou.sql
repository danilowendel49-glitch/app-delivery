-- Item que faltou: a loja escolhe devolver o valor (estorno no Pix ou cartão) ou mandar o item de novo.
-- Nos dois casos quem paga é a loja (regra do Danilo de 21/12).

-- 1) Um pagamento pode ter o estorno do pedido inteiro (um só) e estornos de itens (vários)
create table public.order_issues (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  city_id uuid not null references public.cities(id),
  store_id uuid not null references public.stores(id),
  resolution text not null check (resolution in ('estorno', 'reenvio')),
  item_ids uuid[] not null check (cardinality(item_ids) > 0),
  items jsonb not null,
  amount_cents integer not null check (amount_cents >= 0),
  refund_cents integer not null default 0 check (refund_cents >= 0),
  store_charge_cents integer not null default 0 check (store_charge_cents >= 0),
  resend_order_id uuid references public.orders(id),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index order_issues_order_idx on public.order_issues (order_id);
create index order_issues_store_idx on public.order_issues (store_id, created_at);
create index order_issues_resend_idx on public.order_issues (resend_order_id) where resend_order_id is not null;
alter table public.order_issues enable row level security;
alter table public.order_issues force row level security;
create policy order_issues_select on public.order_issues for select to authenticated using (
  app.is_store_staff(store_id) or app.is_city_staff(city_id)
  or exists (select 1 from public.orders o where o.id = order_id and o.customer_id = (select auth.uid()))
);
grant select on public.order_issues to authenticated;
create trigger audit_order_issues after insert or update or delete on public.order_issues
  for each row execute function app.audit();

alter table public.refunds add column issue_id uuid references public.order_issues(id);
alter table public.refunds drop constraint refunds_one_per_payment;
create unique index refunds_one_full_per_payment on public.refunds (payment_id) where issue_id is null;
create unique index refunds_one_per_issue on public.refunds (issue_id) where issue_id is not null;
create index refunds_payment_idx on public.refunds (payment_id);

alter table public.orders drop constraint orders_source_check;
alter table public.orders add constraint orders_source_check
  check (source = any (array['app', 'lancado_cidade', 'lancado_loja', 'reenvio']));

-- 2) A loja (ou a central) avisa o item que faltou e escolhe a saída
create or replace function public.store_missing_item(order_id uuid, item_ids uuid[], resolution text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  o public.orders;
  pay public.payments;
  ids uuid[];
  list jsonb;
  amount int;
  refunded int;
  refund int := 0;
  charge int := 0;
  issue uuid;
  n public.orders;
  delivered timestamptz;
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;
  select * into o from public.orders x where x.id = store_missing_item.order_id for update;
  if o.id is null or not (app.is_store_staff(o.store_id) or app.is_city_staff(o.city_id)) then
    raise exception 'Pedido não encontrado';
  end if;
  if resolution is null or resolution not in ('estorno', 'reenvio') then raise exception 'Escolha devolver o valor ou mandar de novo'; end if;
  if o.source = 'reenvio' then raise exception 'Este pedido já é um reenvio. Se faltou de novo, fale com a central.'; end if;
  if o.status not in ('coletado', 'entregue') then
    raise exception 'Só dá para avisar item que faltou depois que o pedido saiu da loja';
  end if;
  delivered := app.status_at(o.id, 'entregue');
  if delivered is not null and delivered < now() - interval '7 days' then
    raise exception 'Este pedido foi entregue há mais de 7 dias. Fale com a central.';
  end if;

  select array_agg(distinct i) into ids from unnest(item_ids) i;
  if ids is null then raise exception 'Marque o item que faltou'; end if;
  if (select count(*) from public.order_items it where it.order_id = o.id and it.id = any (ids)) <> cardinality(ids) then
    raise exception 'Item não encontrado neste pedido';
  end if;
  if exists (select 1 from public.order_issues s where s.order_id = o.id and s.item_ids && ids) then
    raise exception 'Este item já foi resolvido neste pedido';
  end if;
  select coalesce(sum(it.total_cents), 0),
         jsonb_agg(jsonb_build_object('id', it.id, 'name', it.product_snapshot->>'name', 'quantity', it.quantity,
                                      'total_cents', it.total_cents) order by it.product_snapshot->>'name')
    into amount, list
  from public.order_items it where it.order_id = o.id and it.id = any (ids);

  perform app.as_server();

  if resolution = 'estorno' then
    select * into pay from public.payments p where p.order_id = o.id for update;
    if o.payment_method in ('pix_online', 'cartao_online') and pay.id is not null and pay.status = 'confirmado' then
      select coalesce(sum(r.amount_cents), 0) into refunded from public.refunds r
      where r.payment_id = pay.id and r.status <> 'falhou';
      refund := least(amount, pay.amount_cents - refunded);
      if refund <= 0 then raise exception 'O valor pago neste pedido já foi todo devolvido'; end if;
      charge := refund;
    end if;
    -- Pago na entrega ou direto à loja: o app não tem o que estornar, a loja devolve direto ao cliente
    insert into public.order_issues (order_id, city_id, store_id, resolution, item_ids, items, amount_cents, refund_cents, store_charge_cents, created_by)
    values (o.id, o.city_id, o.store_id, 'estorno', ids, list, amount, refund, charge, uid)
    returning id into issue;
    if refund > 0 then
      insert into public.refunds (payment_id, amount_cents, reason, status, issue_id)
      values (pay.id, refund, 'Item que faltou', 'pendente', issue);
    end if;
    insert into public.order_events (order_id, status, note, by_profile)
    values (o.id, o.status, 'Faltou item: ' || case when refund > 0 then app.brl(refund) || ' devolvido ao cliente'
                                                    else 'a loja devolve ' || app.brl(amount) || ' direto ao cliente' end, uid);
    return jsonb_build_object('issue_id', issue, 'resolution', 'estorno', 'amount_cents', amount,
                              'refund_cents', refund, 'store_charge_cents', charge);
  end if;

  -- Mandar de novo: um pedido novo, sem valor para o cliente, que entra direto em preparo.
  if o.type <> 'entrega' then raise exception 'Pedido para retirar na loja não tem reenvio. Devolva o valor ou combine com o cliente.'; end if;
  select coalesce((select nb.delivery_fee_cents from public.neighborhoods nb
                   where nb.city_id = o.city_id and nb.name = o.address_snapshot->>'neighborhood' limit 1),
                  o.delivery_fee_cents) into charge;

  insert into public.orders (city_id, store_id, customer_id, address_snapshot, type, status,
    subtotal_cents, delivery_fee_cents, discount_cents, service_fee_cents, total_cents,
    payment_method, notes, source, launched_by, has_drink)
  values (o.city_id, o.store_id, o.customer_id, o.address_snapshot, 'entrega', 'criado', 0, 0, 0, 0, 0,
    'pix_loja', 'Reenvio do pedido #' || o.number || ': item que faltou. Nada a cobrar do cliente.', 'reenvio', uid, false)
  returning * into n;

  insert into public.order_items (order_id, product_id, product_snapshot, quantity, options_snapshot, unit_price_cents, total_cents)
  select n.id, it.product_id, it.product_snapshot, it.quantity, it.options_snapshot, 0, 0
  from public.order_items it where it.order_id = o.id and it.id = any (ids);

  insert into public.payments (order_id, method, amount_cents, split, status)
  values (n.id, 'pix_loja', 0, app.order_split(n), 'confirmado');

  insert into public.order_issues (order_id, city_id, store_id, resolution, item_ids, items, amount_cents, store_charge_cents, resend_order_id, created_by)
  values (o.id, o.city_id, o.store_id, 'reenvio', ids, list, amount, charge, n.id, uid)
  returning id into issue;

  update public.orders set status = 'enviado_loja' where id = n.id;
  update public.order_events e set note = 'Reenvio do pedido #' || o.number where e.order_id = n.id and e.status = 'enviado_loja';
  update public.orders set status = 'aceito' where id = n.id;
  update public.orders set status = 'em_preparo' where id = n.id;
  insert into public.print_jobs (city_id, store_id, order_id) values (n.city_id, n.store_id, n.id);
  insert into public.order_events (order_id, status, note, by_profile)
  values (o.id, o.status, 'Faltou item: a loja mandou de novo no pedido #' || n.number, uid);

  return jsonb_build_object('issue_id', issue, 'resolution', 'reenvio', 'amount_cents', amount,
                            'store_charge_cents', charge, 'resend_order_id', n.id, 'resend_number', n.number);
end $$;
revoke all on function public.store_missing_item(uuid, uuid[], text) from public, anon;
grant execute on function public.store_missing_item(uuid, uuid[], text) to authenticated;

-- 3) Estorno do pedido inteiro convive com estorno de item; fechamento desconta o que a loja paga

CREATE OR REPLACE FUNCTION app.order_refund_on_cancel()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  pay public.payments;
  rest int;
begin
  if new.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado') and new.status <> old.status then
    select * into pay from public.payments where order_id = new.id;
    if pay.id is null then return new; end if;
    if pay.status = 'confirmado' then
      -- o que já voltou por item que faltou não volta de novo
      rest := pay.amount_cents - coalesce((select sum(r.amount_cents) from public.refunds r
                                           where r.payment_id = pay.id and r.issue_id is not null and r.status <> 'falhou'), 0);
      if rest <= 0 then return new; end if;
      insert into public.refunds (payment_id, amount_cents, reason, status)
      values (pay.id, rest, coalesce(new.cancel_reason, new.status::text),
              case when old.status in ('criado', 'aguardando_pagamento', 'agendado', 'enviado_loja')
                     or new.status in ('recusado', 'cancelado_sistema') then 'pendente'
                   else 'aguardando_aprovacao' end::public.refund_status)
      on conflict (payment_id) where issue_id is null do nothing;
    elsif pay.status = 'pendente' then
      update public.payments set status = 'expirado', updated_at = now() where id = pay.id;
    end if;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.payment_event(gateway_id text, event text, amount_cents integer DEFAULT NULL::integer)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  pay public.payments;
  o public.orders;
begin
  select * into pay from public.payments p where p.gateway_id = payment_event.gateway_id for update;
  if pay.id is null then return 'ignorado'; end if;
  select * into o from public.orders where id = pay.order_id for update;
  perform app.as_server();

  if event in ('PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED') then
    if pay.status = 'confirmado' then return 'repetido'; end if;
    update public.payments set status = 'confirmado', updated_at = now() where id = pay.id;
    if amount_cents is not null and amount_cents <> pay.amount_cents then
      -- o reembolso do valor recebido entra antes do cancelamento, que criaria um do valor esperado
      if amount_cents > 0 then
        insert into public.refunds (payment_id, amount_cents, reason) values (pay.id, amount_cents, 'Valor pago diferente do pedido')
        on conflict (payment_id) where issue_id is null do nothing;
      end if;
      if o.status = 'aguardando_pagamento' then
        update public.orders set status = 'cancelado_sistema', cancel_reason = 'Valor pago diferente do pedido' where id = o.id;
      end if;
      return 'valor_diferente';
    end if;
    if o.status = 'aguardando_pagamento' then
      -- Pedido agendado e pago fica guardado até a hora de ir para a loja
      if o.scheduled_for is not null and app.order_release_at(o.store_id, o.type, o.scheduled_for) > now() then
        update public.orders set status = 'agendado', updated_at = now() where id = o.id;
        return 'agendado';
      end if;
      update public.orders set status = 'enviado_loja', updated_at = now() where id = o.id;
      return 'liberado';
    end if;
    -- Pagou depois de expirar ou cancelar: devolve
    insert into public.refunds (payment_id, amount_cents, reason) values (pay.id, pay.amount_cents, 'Pagamento depois do cancelamento')
    on conflict (payment_id) where issue_id is null do nothing;
    return 'reembolsar';
  elsif event in ('PAYMENT_OVERDUE', 'PAYMENT_DELETED') then
    if pay.status = 'pendente' then
      update public.payments set status = 'expirado', gateway_closed = true, updated_at = now() where id = pay.id;
    end if;
    if o.status = 'aguardando_pagamento' then
      update public.orders set status = 'cancelado_sistema', cancel_reason = 'Pagamento não confirmado' where id = o.id;
    end if;
    return 'expirado';
  elsif event in ('PAYMENT_REPROVED_BY_RISK_ANALYSIS', 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED') then
    if pay.status = 'pendente' then
      update public.payments set status = 'falhou', updated_at = now() where id = pay.id;
    end if;
    if o.status = 'aguardando_pagamento' then
      update public.orders set status = 'cancelado_sistema', cancel_reason = 'Cartão recusado' where id = o.id;
    end if;
    return 'recusado';
  elsif event in ('PAYMENT_REFUNDED', 'PAYMENT_PARTIALLY_REFUNDED') then
    -- Só item que faltou foi devolvido: o pagamento continua valendo, só o que já foi enviado ao gateway fecha
    if not exists (select 1 from public.refunds r where r.payment_id = pay.id and r.issue_id is null) then
      update public.refunds r set status = 'feito', updated_at = now()
      where r.payment_id = pay.id and r.status = 'pendente' and r.gateway_id is not null;
      return 'estornado_parcial';
    end if;
    update public.payments set status = 'estornado', updated_at = now() where id = pay.id;
    update public.refunds set status = 'feito', updated_at = now() where payment_id = pay.id;
    return 'estornado';
  end if;
  return 'ignorado';
end $function$;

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
                  when d.payment_method in ('cartao_entrega', 'pix_loja') or d.type = 'retirada' then d.total_cents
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
           coalesce(sum(case when w.payment_method not in ('pix_online', 'cartao_online') and (w.payment_method in ('cartao_entrega', 'pix_loja') or w.type = 'retirada')
                    then w.total_cents else 0 end), 0) as store_collected_cents,
           coalesce(sum(case when w.payment_method = 'dinheiro_entrega' and w.type = 'entrega' then w.total_cents else 0 end), 0) as partner_collected_cents,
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

-- 4) Telas da central: um pagamento pode ter mais de um estorno. Mostra o do pedido inteiro, se houver.

CREATE OR REPLACE FUNCTION public.order_full(order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o public.orders;
  city_staff boolean;
begin
  select * into o from public.orders where id = order_id;
  if o.id is null then raise exception 'Pedido não encontrado'; end if;
  city_staff := app.is_city_staff(o.city_id);
  if not (city_staff or app.is_store_staff(o.store_id)) then raise exception 'Pedido não encontrado'; end if;

  return jsonb_build_object(
    'id', o.id, 'number', o.number, 'status', o.status, 'type', o.type, 'source', o.source,
    'created_at', o.created_at, 'updated_at', o.updated_at,
    'address', o.address_snapshot,
    'subtotal_cents', o.subtotal_cents, 'delivery_fee_cents', o.delivery_fee_cents, 'service_fee_cents', o.service_fee_cents,
    'discount_cents', o.discount_cents, 'cashback_used_cents', o.cashback_used_cents, 'total_cents', o.total_cents,
    'commission_cents', case when city_staff then o.commission_cents end,
    'payment_method', o.payment_method, 'change_for_cents', o.change_for_cents,
    'notes', o.notes, 'cancel_reason', o.cancel_reason,
    'has_drink', app.order_has_drink(o), 'first_order', app.order_is_first(o),
    'coupon_code', (select c.code from public.coupons c where c.id = o.coupon_id),
    'store', (select jsonb_build_object('id', s.id, 'name', s.name, 'address', s.address,
                'phone', (select p.phone from public.user_roles r join public.profiles p on p.id = r.profile_id
                          where r.store_id = s.id and r.role = 'loja_dono' limit 1))
              from public.stores s where s.id = o.store_id),
    'customer', (select jsonb_build_object('name', coalesce(p.full_name, 'Cliente'), 'phone', case when city_staff then p.phone end,
                   'orders_in_city', (select count(*) from public.orders x where x.customer_id = o.customer_id and x.city_id = o.city_id
                                       and x.status = 'entregue'))
                 from public.profiles p where p.id = o.customer_id),
    'partner', (select jsonb_build_object('id', p.id, 'name', p.full_name, 'phone', p.phone)
                from public.profiles p where p.id = o.partner_id),
    'launched_by', (select p.full_name from public.profiles p where p.id = o.launched_by),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
                'name', i.product_snapshot->>'name', 'notes', i.product_snapshot->>'notes', 'quantity', i.quantity,
                'unit_price_cents', i.unit_price_cents, 'total_cents', i.total_cents, 'options', i.options_snapshot,
                'is_drink', coalesce(pr.is_drink, false)) order by i.id)
              from public.order_items i left join public.products pr on pr.id = i.product_id where i.order_id = o.id), '[]'::jsonb),
    'payment', (select jsonb_build_object('method', p.method, 'status', p.status, 'gateway', p.gateway, 'gateway_id', p.gateway_id,
                  'amount_cents', p.amount_cents, 'invoice_url', p.invoice_url,
                  'refund', (select jsonb_build_object('status', r.status, 'amount_cents', r.amount_cents, 'reason', r.reason, 'at', r.created_at)
                             from public.refunds r where r.payment_id = p.id
                             order by (r.issue_id is null) desc, r.created_at desc limit 1))
                from public.payments p where p.order_id = o.id),
    'events', coalesce((select jsonb_agg(jsonb_build_object('status', e.status, 'at', e.at, 'note', e.note,
                 'by', coalesce(p.full_name, 'Sistema'),
                 'by_role', case when e.by_profile is null then 'sistema'
                                 when e.by_profile = o.customer_id then 'cliente'
                                 when e.by_profile = o.partner_id then 'entregador'
                                 when exists (select 1 from public.user_roles r where r.profile_id = e.by_profile and r.store_id = o.store_id) then 'loja'
                                 else 'central' end) order by e.at, e.id)
               from public.order_events e left join public.profiles p on p.id = e.by_profile where e.order_id = o.id), '[]'::jsonb)
  );
end $function$;

CREATE OR REPLACE FUNCTION public.city_orders_search(city uuid, date_from date DEFAULT NULL::date, date_to date DEFAULT NULL::date, statuses text[] DEFAULT NULL::text[], q text DEFAULT NULL::text, page integer DEFAULT 1, page_size integer DEFAULT 25, store uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  d_from date := coalesce(date_from, app.sp_day(now()));
  d_to date := coalesce(date_to, d_from);
  size int := least(greatest(coalesce(page_size, 25), 1), 5000);
  pg int := greatest(coalesce(page, 1), 1);
  term text := nullif(trim(coalesce(q, '')), '');
  digits text := regexp_replace(coalesce(q, ''), '\D', '', 'g');
  result jsonb;
begin
  perform app.require_city_staff(city);
  if d_to < d_from then raise exception 'A data final é antes da inicial'; end if;
  if d_to - d_from > 92 then raise exception 'Escolha um período de até 3 meses'; end if;

  with base as (
    select o.*, s.name as store_name, cp.full_name as customer_name, cp.phone as customer_phone,
           pp.full_name as partner_name, pay.status as payment_status,
           exists (select 1 from public.refunds r where r.payment_id = pay.id and r.status = 'feito' and r.issue_id is null) as refunded
    from public.orders o
    join public.stores s on s.id = o.store_id
    left join public.profiles cp on cp.id = o.customer_id
    left join public.profiles pp on pp.id = o.partner_id
    left join public.payments pay on pay.order_id = o.id
    where o.city_id = city
      and app.sp_day(o.created_at) between d_from and d_to
      and (store is null or o.store_id = store)
      and (statuses is null or cardinality(statuses) = 0 or o.status::text = any (statuses))
      and (term is null
           or o.number::text = digits
           or s.name ilike '%' || term || '%'
           or cp.full_name ilike '%' || term || '%'
           or pp.full_name ilike '%' || term || '%'
           or (length(digits) >= 4 and cp.phone like '%' || digits || '%')
           or o.address_snapshot->>'neighborhood' ilike '%' || term || '%')
  ), counted as (
    select count(*) as total, coalesce(sum(total_cents) filter (where app.is_sale(status)), 0) as sold_cents from base
  ), paged as (
    select * from base order by created_at desc offset (pg - 1) * size limit size
  )
  select jsonb_build_object(
    'total', (select total from counted),
    'sold_cents', (select sold_cents from counted),
    'page', pg, 'page_size', size,
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'number', p.number, 'status', p.status, 'type', p.type, 'source', p.source,
      'store_id', p.store_id, 'store_name', p.store_name,
      'customer_name', coalesce(p.customer_name, 'Cliente'), 'customer_phone', p.customer_phone,
      'partner_id', p.partner_id, 'partner_name', p.partner_name,
      'neighborhood', p.address_snapshot->>'neighborhood',
      'payment_method', p.payment_method, 'payment_status', p.payment_status,
      'subtotal_cents', p.subtotal_cents, 'delivery_fee_cents', p.delivery_fee_cents,
      'discount_cents', p.discount_cents + p.cashback_used_cents, 'total_cents', p.total_cents,
      'change_for_cents', p.change_for_cents, 'notes', p.notes, 'cancel_reason', p.cancel_reason,
      'created_at', p.created_at, 'updated_at', p.updated_at,
      'has_drink', (select app.order_has_drink(x) from public.orders x where x.id = p.id),
      'first_order', (select app.order_is_first(x) from public.orders x where x.id = p.id),
      'refunded', p.refunded
    ) order by p.created_at desc) from paged p), '[]'::jsonb)
  ) into result;
  return result;
end $function$;
