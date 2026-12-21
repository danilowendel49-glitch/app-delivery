-- A loja não vê o telefone do cliente (decisão do Danilo em 21/12).
-- Só a central da cidade vê o número inteiro; o entregador continua vendo o número mascarado.
-- Se a loja precisar falar com o cliente, fala com a central.

CREATE OR REPLACE FUNCTION public.order_customer(order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o public.orders;
  p public.profiles;
  staff boolean;
  city boolean;
begin
  select * into o from public.orders where id = order_id;
  if o.id is null then raise exception 'Pedido não encontrado'; end if;
  city := app.is_city_staff(o.city_id);
  staff := city or app.is_store_staff(o.store_id);
  if not (staff or coalesce(o.partner_id = (select auth.uid()), false)) then
    raise exception 'Pedido não encontrado';
  end if;
  select * into p from public.profiles where id = o.customer_id;
  return jsonb_build_object(
    'name', case when staff then coalesce(p.full_name, 'Cliente')
                 else split_part(coalesce(p.full_name, 'Cliente'), ' ', 1)
                      || coalesce(' ' || left(nullif(split_part(p.full_name, ' ', 2), ''), 1) || '.', '') end,
    'phone', case when city then p.phone
                  when staff then null
                  when p.phone is null then null
                  else (select '(' || substr(d, 3, 2) || ') ' || substr(d, 5, 1) || '****-' || right(d, 4)
                        from (select regexp_replace(p.phone, '\D', '', 'g') as d) x) end,
    'orders_here', case when staff then (select count(*) from public.orders x where x.customer_id = o.customer_id and x.store_id = o.store_id
                    and x.created_at <= o.created_at
                    and x.status not in ('criado', 'aguardando_pagamento', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado')) end);
end $function$;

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
                             from public.refunds r where r.payment_id = p.id))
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
