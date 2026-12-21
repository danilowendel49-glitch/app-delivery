-- Pedido agendado (docs/02-especificacao.md, seção 3: "Pedido agendado entra na fila da loja
-- no horário marcado menos o tempo de preparo").
--
-- O cliente escolhe dia e hora no fechamento do pedido. O pedido fica com status "agendado"
-- (pago, se o pagamento for online) e só vai para a loja aceitar perto da hora. A loja e a
-- central enxergam os agendados antes, para se organizar. Preço é o do momento da compra.
-- Não há coluna nova: orders.scheduled_for já existia.

-- Hora em que o pedido agendado vai para a loja: a hora marcada menos o preparo da loja e,
-- na entrega, menos 15 minutos de caminho (o meio da estimativa de 10 a 20 que o app já mostra).
create function app.order_release_at(p_store uuid, p_type public.order_type, p_at timestamptz)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select p_at - make_interval(mins => s.prep_minutes + case when p_type = 'entrega' then 15 else 0 end)
  from public.stores s where s.id = p_store;
$$;
revoke all on function app.order_release_at(uuid, public.order_type, timestamptz) from public, anon, authenticated;

-- Por que um horário não pode ser agendado (null = pode).
create function app.schedule_error(p_store uuid, p_type public.order_type, p_at timestamptz)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  lead int;
begin
  select greatest(30, s.prep_minutes + case when p_type = 'entrega' then 15 else 0 end + 10) into lead
  from public.stores s where s.id = p_store;
  if p_at < now() + make_interval(mins => lead) then
    return format('Para agendar, escolha um horário daqui a pelo menos %s minutos', lead);
  end if;
  if p_at > now() + interval '7 days' then
    return 'Dá para agendar com até 7 dias de antecedência';
  end if;
  if not app.store_scheduled_open(p_store, p_at) then
    return 'A loja não atende nesse dia e horário';
  end if;
  return null;
end $$;
revoke all on function app.schedule_error(uuid, public.order_type, timestamptz) from public, anon, authenticated;

create index orders_scheduled_idx on public.orders (scheduled_for) where status = 'agendado';

drop function public.quote_order(uuid, public.order_type, uuid, jsonb, text, boolean);
drop function app.build_quote(uuid, public.order_type, uuid, jsonb, text, boolean);
drop function public.place_order(uuid, public.order_type, uuid, jsonb, public.payment_method, text, integer, text, uuid, text, text, boolean);

CREATE OR REPLACE FUNCTION app.build_quote(p_store uuid, p_type order_type, p_address uuid, p_items jsonb, p_coupon text, p_use_cashback boolean DEFAULT false, p_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := (select auth.uid());
  st public.stores;
  priced jsonb;
  fee jsonb := '{"fee_cents": 0}';
  cpn jsonb;
  errors jsonb;
  subtotal int;
  fee_cents int;
  discount int;
  service int := 0;
  store_share int;
  balance int := 0;
  usable int := 0;
  used int := 0;
  earn int;
  sched text;
begin
  select * into st from public.stores where id = p_store;
  if uid is null then raise exception 'Faça login primeiro'; end if;
  if st.id is null or st.status <> 'ativa' or st.city_id is distinct from app.current_city() then
    raise exception 'Loja não encontrada na sua cidade';
  end if;

  priced := app.price_items(p_store, p_items);
  errors := priced->'errors';
  subtotal := (priced->>'subtotal_cents')::int;

  if p_at is not null then
    -- Pedido agendado: vale o horário de funcionamento do dia marcado, não o de agora
    sched := app.schedule_error(p_store, p_type, p_at);
    if sched is not null then errors := errors || to_jsonb(sched); end if;
  elsif not app.store_open_now(p_store) then
    errors := errors || to_jsonb('A loja está fechada agora'::text);
  end if;
  if subtotal < st.min_order_cents then
    errors := errors || to_jsonb(format('O pedido mínimo da loja é %s', app.brl(st.min_order_cents)));
  end if;
  if p_type = 'entrega' then
    if p_address is null then
      errors := errors || to_jsonb('Escolha o endereço de entrega'::text);
    else
      fee := app.delivery_fee(p_store, p_address, subtotal);
      if fee ? 'error' then errors := errors || to_jsonb(fee->>'error'); end if;
    end if;
  end if;
  fee_cents := coalesce((fee->>'fee_cents')::int, 0);

  cpn := app.apply_coupon(p_coupon, p_store, uid, subtotal, fee_cents);
  discount := least((cpn->>'discount_cents')::int, subtotal + fee_cents + service);

  -- Parte da loja (não pode diminuir com o saldo de cashback)
  store_share := subtotal - round(subtotal * st.commission_bp / 10000.0)::int
                 - app.coupon_store_part(discount, coalesce((cpn->>'store_share_bp')::int, 0));
  balance := greatest(0, app.customer_balance(uid, st.city_id));
  usable := greatest(0, least(balance, subtotal + fee_cents + service - discount - greatest(store_share, 0)));
  if p_use_cashback then used := usable; end if;
  earn := round(greatest(0, subtotal - discount) * st.cashback_bp / 10000.0)::int;

  return jsonb_build_object(
    'store_id', p_store, 'type', p_type, 'scheduled_for', p_at,
    'items', priced->'items',
    'subtotal_cents', subtotal,
    'delivery_fee_cents', fee_cents,
    'free_by_store', coalesce((fee->>'free_by_store')::boolean, false),
    'neighborhood', fee->>'neighborhood',
    'discount_cents', discount,
    'service_fee_cents', service,
    'cashback_balance_cents', balance,
    'cashback_usable_cents', usable,
    'cashback_used_cents', used,
    'cashback_earn_cents', earn,
    'total_cents', subtotal + fee_cents + service - discount - used,
    'coupon', cpn - 'error',
    'coupon_error', cpn->>'error',
    'errors', errors);
end $function$;

revoke all on function app.build_quote(uuid, public.order_type, uuid, jsonb, text, boolean, timestamptz) from public, anon, authenticated;

create function public.quote_order(store uuid, type public.order_type, address uuid, items jsonb, coupon text default null,
  use_cashback boolean default false, scheduled_for timestamptz default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.build_quote(store, type, address, items, coupon, use_cashback, scheduled_for);
$$;
revoke execute on function public.quote_order(uuid, public.order_type, uuid, jsonb, text, boolean, timestamptz) from public, anon;
grant execute on function public.quote_order(uuid, public.order_type, uuid, jsonb, text, boolean, timestamptz) to authenticated;

CREATE OR REPLACE FUNCTION public.place_order(store uuid, type order_type, address uuid, items jsonb, payment_method payment_method, coupon text DEFAULT NULL::text, change_for_cents integer DEFAULT NULL::integer, notes text DEFAULT NULL::text, client_key uuid DEFAULT NULL::uuid, full_name text DEFAULT NULL::text, cpf text DEFAULT NULL::text, use_cashback boolean DEFAULT false, scheduled_for timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := (select auth.uid());
  q jsonb;
  st public.stores;
  ad public.addresses;
  prof public.profiles;
  o public.orders;
  online boolean := payment_method in ('pix_online', 'cartao_online');
  existing uuid;
  digits text := regexp_replace(coalesce(cpf, ''), '\D', '', 'g');
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;

  -- Toque duplo no botão: devolve o mesmo pedido
  if client_key is not null then
    select id into existing from public.orders where customer_id = uid and orders.client_key = place_order.client_key;
    if existing is not null then
      select * into o from public.orders where id = existing;
      return jsonb_build_object('order_id', o.id, 'number', o.number, 'status', o.status, 'needs_payment', o.status = 'aguardando_pagamento');
    end if;
  end if;

  -- Uma pessoa por vez gasta o próprio saldo (dois pedidos ao mesmo tempo não usam o mesmo cashback)
  perform pg_advisory_xact_lock(hashtext('carteira:' || uid::text));

  q := app.build_quote(store, type, address, items, coupon, coalesce(use_cashback, false), scheduled_for);
  if jsonb_array_length(q->'errors') > 0 then
    raise exception '%', q->'errors'->>0;
  end if;
  if q->>'coupon_error' is not null then
    raise exception '%', q->>'coupon_error';
  end if;

  select * into st from public.stores s where s.id = store;
  select * into prof from public.profiles p where p.id = uid;

  if payment_method = 'dinheiro_entrega' and change_for_cents is not null and change_for_cents < (q->>'total_cents')::int then
    raise exception 'O troco precisa ser para um valor maior que o total';
  end if;
  if online then
    if length(digits) > 0 and length(digits) <> 11 then raise exception 'CPF inválido'; end if;
    if coalesce(nullif(digits, ''), prof.cpf) is null then raise exception 'Informe o CPF para pagar online'; end if;
    if coalesce(nullif(trim(full_name), ''), prof.full_name) is null then raise exception 'Informe seu nome para pagar online'; end if;
  end if;

  perform app.as_server();

  if nullif(digits, '') is not null or nullif(trim(full_name), '') is not null then
    update public.profiles p set cpf = coalesce(nullif(digits, ''), p.cpf),
      full_name = coalesce(nullif(trim(place_order.full_name), ''), p.full_name), updated_at = now()
    where p.id = uid;
  end if;

  if type = 'entrega' then
    select * into ad from public.addresses a where a.id = address and a.profile_id = uid;
    if ad.id is null then raise exception 'Escolha o endereço de entrega'; end if;
  end if;

  insert into public.orders (city_id, store_id, customer_id, address_snapshot, type, status,
    subtotal_cents, delivery_fee_cents, discount_cents, service_fee_cents, cashback_used_cents, cashback_earn_cents, total_cents,
    payment_method, change_for_cents, notes, coupon_id, client_key, scheduled_for)
  values (st.city_id, st.id, uid,
    case when type = 'entrega' then jsonb_build_object(
      'street', ad.street, 'number', ad.number, 'complement', ad.complement, 'reference', ad.reference,
      'neighborhood', q->>'neighborhood', 'label', ad.label,
      'lat', extensions.st_y(ad.location::extensions.geometry), 'lng', extensions.st_x(ad.location::extensions.geometry)) end,
    type, 'criado',
    (q->>'subtotal_cents')::int, (q->>'delivery_fee_cents')::int, (q->>'discount_cents')::int,
    (q->>'service_fee_cents')::int, (q->>'cashback_used_cents')::int, (q->>'cashback_earn_cents')::int, (q->>'total_cents')::int,
    payment_method, case when payment_method = 'dinheiro_entrega' then change_for_cents end,
    nullif(left(trim(coalesce(notes, '')), 280), ''),
    (q->'coupon'->>'coupon_id')::uuid, client_key, place_order.scheduled_for)
  returning * into o;

  if o.cashback_used_cents > 0 then
    perform app.customer_credit(uid, st.city_id, 'cashback_usado', -o.cashback_used_cents, o.id, 'cashback_usado:' || o.id);
  end if;

  insert into public.order_items (order_id, product_id, product_snapshot, quantity, options_snapshot, unit_price_cents, total_cents)
  select o.id, (i->>'product_id')::uuid,
         jsonb_build_object('name', i->>'name', 'photo_url', i->>'photo_url', 'notes', i->>'notes'),
         (i->>'quantity')::int, i->'options', (i->>'unit_price_cents')::int, (i->>'total_cents')::int
  from jsonb_array_elements(q->'items') i;

  insert into public.payments (order_id, method, amount_cents, split, expires_at)
  values (o.id, payment_method, o.total_cents, app.order_split(o),
          case when online then now() + interval '10 minutes' end);

  update public.orders set status = (case when online then 'aguardando_pagamento' when o.scheduled_for is not null then 'agendado' else 'enviado_loja' end)::public.order_status
  where id = o.id returning * into o;

  delete from public.carts c where c.profile_id = uid and c.store_id = st.id;

  return jsonb_build_object('order_id', o.id, 'number', o.number, 'status', o.status, 'needs_payment', online, 'scheduled_for', o.scheduled_for);
end $function$;
revoke execute on function public.place_order(uuid, public.order_type, uuid, jsonb, public.payment_method, text, integer, text, uuid, text, text, boolean, timestamptz) from public, anon;
grant execute on function public.place_order(uuid, public.order_type, uuid, jsonb, public.payment_method, text, integer, text, uuid, text, text, boolean, timestamptz) to authenticated;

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
        on conflict (payment_id) do nothing;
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
    on conflict (payment_id) do nothing;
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
    update public.payments set status = 'estornado', updated_at = now() where id = pay.id;
    update public.refunds set status = 'feito', updated_at = now() where payment_id = pay.id;
    return 'estornado';
  end if;
  return 'ignorado';
end $function$;

CREATE OR REPLACE FUNCTION app.can_transition(from_s order_status, to_s order_status, t order_type)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case
    when t = 'entrega' and from_s = 'pronto' and to_s = 'entregue' then false
    when t = 'retirada' and to_s = 'coletado' then false
    else to_s = any (case from_s
      when 'criado' then array['aguardando_pagamento', 'agendado', 'enviado_loja', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema']
      when 'aguardando_pagamento' then array['agendado', 'enviado_loja', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema']
      when 'agendado' then array['enviado_loja', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema']
      when 'enviado_loja' then array['aceito', 'recusado', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema']
      when 'aceito' then array['em_preparo', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema']
      when 'em_preparo' then array['pronto', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema']
      when 'pronto' then array['coletado', 'entregue', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema']
      when 'coletado' then array['entregue', 'cancelado_loja', 'cancelado_sistema']
      else array[]::text[]
    end::public.order_status[])
  end;
$function$;

CREATE OR REPLACE FUNCTION app.orders_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.city_id <> old.city_id or new.store_id <> old.store_id or new.customer_id <> old.customer_id
     or new.number <> old.number or new.delivery_code <> old.delivery_code then
    raise exception 'Cidade, loja, cliente, número e código do pedido não podem ser alterados';
  end if;
  if not app.is_server() and (
       new.subtotal_cents <> old.subtotal_cents or new.delivery_fee_cents <> old.delivery_fee_cents
       or new.discount_cents <> old.discount_cents or new.service_fee_cents <> old.service_fee_cents
       or new.total_cents <> old.total_cents or new.payment_method <> old.payment_method
       or new.coupon_id is distinct from old.coupon_id or new.address_snapshot is distinct from old.address_snapshot) then
    raise exception 'Valores do pedido só podem ser alterados pelo servidor';
  end if;
  if new.status <> old.status and not app.can_transition(old.status, new.status, new.type) then
    raise exception 'Mudança de status inválida: % -> %', old.status, new.status;
  end if;
  if new.status <> old.status and not app.is_server() then
    if new.status in ('aguardando_pagamento', 'agendado', 'enviado_loja', 'cancelado_sistema', 'cancelado_cliente') then
      raise exception 'Este status só o sistema altera';
    end if;
    if new.status = 'entregue' then
      raise exception 'Para marcar como entregue, use o código de entrega';
    end if;
    if not app.is_city_staff(new.city_id) then
      if old.partner_id = (select auth.uid()) and not app.is_store_staff(new.store_id) then
        if new.status <> 'coletado' then
          raise exception 'O entregador só pode marcar coleta e entrega';
        end if;
      elsif not app.is_store_staff(new.store_id) then
        raise exception 'Sem permissão para mudar o status';
      end if;
    end if;
  end if;
  if not app.is_server() and old.partner_id = (select auth.uid())
     and not app.is_store_staff(new.store_id) and not app.is_city_staff(new.city_id)
     and new.partner_id is distinct from old.partner_id then
    raise exception 'O entregador só pode marcar coleta e entrega';
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION app.order_refund_on_cancel()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  pay public.payments;
begin
  if new.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado') and new.status <> old.status then
    select * into pay from public.payments where order_id = new.id;
    if pay.id is null then return new; end if;
    if pay.status = 'confirmado' then
      insert into public.refunds (payment_id, amount_cents, reason, status)
      values (pay.id, pay.amount_cents, coalesce(new.cancel_reason, new.status::text),
              case when old.status in ('criado', 'aguardando_pagamento', 'agendado', 'enviado_loja')
                     or new.status in ('recusado', 'cancelado_sistema') then 'pendente'
                   else 'aguardando_aprovacao' end::public.refund_status)
      on conflict (payment_id) do nothing;
    elsif pay.status = 'pendente' then
      update public.payments set status = 'expirado', updated_at = now() where id = pay.id;
    end if;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.cancel_my_order(order_id uuid, reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o public.orders;
begin
  select * into o from public.orders where id = order_id and customer_id = (select auth.uid()) for update;
  if o.id is null then raise exception 'Pedido não encontrado'; end if;
  if o.status not in ('criado', 'aguardando_pagamento', 'agendado', 'enviado_loja') then
    raise exception 'A loja já aceitou o pedido. Fale com o suporte para cancelar.';
  end if;
  perform app.as_server();
  update public.orders set status = 'cancelado_cliente',
    cancel_reason = coalesce(nullif(left(trim(reason), 140), ''), 'Cancelado pelo cliente'), updated_at = now()
  where id = o.id;
end $function$;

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

  -- Loja não aceitou em 2× o tempo da cidade: cancela (o reembolso sai sozinho)
  update public.orders o set status = 'cancelado_sistema', cancel_reason = 'A loja não aceitou a tempo', updated_at = at_time
  from public.cities c
  where c.id = o.city_id and o.status = 'enviado_loja'
    and (select max(e.at) from public.order_events e where e.order_id = o.id and e.status = 'enviado_loja')
        <= at_time - make_interval(mins => 2 * coalesce((c.rules->>'accept_minutes')::int, 3));
  get diagnostics k = row_count; n := n + k;

  -- Pedido agendado: entra na fila da loja na hora marcada menos o tempo de preparo
  update public.orders o set status = 'enviado_loja', updated_at = at_time
  where o.status = 'agendado' and app.order_release_at(o.store_id, o.type, o.scheduled_for) <= at_time;
  get diagnostics k = row_count; n := n + k;
  return n;
end $function$;
