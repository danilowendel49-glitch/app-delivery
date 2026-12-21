-- Funcionários da loja com permissão por tela (briefing, seção 7: "Cada um vê só as telas liberadas").
-- O dono escolhe as telas de cada funcionário. O dono vê tudo. Equipe e chave Pix seguem só do dono.
-- Telas: pedidos, cardapio, numeros (dashboard), cupons, avaliacoes, repasses, dados (horários e loja).
-- Suporte fica liberado para toda a equipe. A lista de telas também está em packages/shared/src/store-screens.ts.

create function app.store_screens() returns text[] language sql immutable set search_path = '' as $$
  select array['pedidos', 'cardapio', 'numeros', 'cupons', 'avaliacoes', 'repasses', 'dados'];
$$;

-- Quem já era funcionário fica com o que a tela de Equipe prometia: pedidos e cardápio.
update public.user_roles set permissions = array['pedidos', 'cardapio']
where role = 'loja_funcionario' and permissions = '{}';

-- A pessoa logada pode usar esta tela desta loja? (dono: todas; funcionário: só as liberadas)
create function app.store_can(s uuid, screen text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles r
    where r.profile_id = (select auth.uid()) and r.store_id = s
      and (r.role = 'loja_dono' or (r.role = 'loja_funcionario' and screen = any (r.permissions))));
$$;
-- A mesma pergunta, valendo também para a equipe da cidade da loja
create function app.can_edit_store(s uuid, screen text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.store_can(s, screen) or app.is_city_staff(app.store_city(s));
$$;
revoke all on function app.store_can(uuid, text), app.can_edit_store(uuid, text), app.store_screens() from public;
grant execute on function app.store_can(uuid, text), app.can_edit_store(uuid, text), app.store_screens() to authenticated, anon;

-- 1) Regras de acesso das tabelas
alter policy menu_categories_write on public.menu_categories
  using (app.can_edit_store(store_id, 'cardapio'))
  with check (app.can_edit_store(store_id, 'cardapio'));
alter policy products_write on public.products
  using (app.can_edit_store(store_id, 'cardapio'))
  with check (app.can_edit_store(store_id, 'cardapio'));
alter policy option_groups_write on public.option_groups
  using ((EXISTS ( SELECT 1
   FROM products p
  WHERE ((p.id = option_groups.product_id) AND app.can_edit_store(p.store_id, 'cardapio')))))
  with check ((EXISTS ( SELECT 1
   FROM products p
  WHERE ((p.id = option_groups.product_id) AND app.can_edit_store(p.store_id, 'cardapio')))));
alter policy options_write on public.options
  using ((EXISTS ( SELECT 1
   FROM (option_groups g
     JOIN products p ON ((p.id = g.product_id)))
  WHERE ((g.id = options.group_id) AND app.can_edit_store(p.store_id, 'cardapio')))))
  with check ((EXISTS ( SELECT 1
   FROM (option_groups g
     JOIN products p ON ((p.id = g.product_id)))
  WHERE ((g.id = options.group_id) AND app.can_edit_store(p.store_id, 'cardapio')))));
alter policy product_components_write on public.product_components
  using ((EXISTS ( SELECT 1
   FROM products p
  WHERE ((p.id = product_components.product_id) AND app.can_edit_store(p.store_id, 'cardapio')))))
  with check ((EXISTS ( SELECT 1
   FROM products p
  WHERE ((p.id = product_components.product_id) AND app.can_edit_store(p.store_id, 'cardapio')))));
alter policy store_hours_write on public.store_hours
  using (app.can_edit_store(store_id, 'dados'))
  with check (app.can_edit_store(store_id, 'dados'));
alter policy stores_update on public.stores
  using (app.can_edit_store(id, 'dados'))
  with check (app.can_edit_store(id, 'dados'));
alter policy coupons_select on public.coupons
  using ((app.is_city_staff(city_id) OR ((store_id IS NOT NULL) AND app.store_can(store_id, 'cupons'))));
alter policy coupons_write on public.coupons
  using ((app.is_city_staff(city_id) OR ((store_id IS NOT NULL) AND app.store_can(store_id, 'cupons'))))
  with check ((app.is_city_staff(city_id) OR ((store_id IS NOT NULL) AND app.store_can(store_id, 'cupons') AND (app.store_city(store_id) = city_id))));
alter policy reviews_update on public.reviews
  using ((app.store_can(store_id, 'avaliacoes') OR app.is_city_staff(city_id)))
  with check ((app.store_can(store_id, 'avaliacoes') OR app.is_city_staff(city_id)));
alter policy payouts_select on public.payouts
  using ((app.is_city_staff(city_id) OR ((owner_type = 'loja'::wallet_owner_type) AND app.store_can(owner_id, 'repasses')) OR ((owner_type = 'parceiro'::wallet_owner_type) AND (owner_id = ( SELECT auth.uid() AS uid)))));
alter policy wallet_entries_select on public.wallet_entries
  using ((app.is_city_staff(city_id) OR ((owner_type = 'loja'::wallet_owner_type) AND app.store_can(owner_id, 'repasses')) OR ((owner_type = ANY (ARRAY['parceiro'::wallet_owner_type, 'cliente'::wallet_owner_type])) AND (owner_id = ( SELECT auth.uid() AS uid)))));
alter policy orders_update on public.orders
  using ((app.store_can(store_id, 'pedidos') OR app.is_city_staff(city_id) OR (partner_id = ( SELECT auth.uid() AS uid))))
  with check ((app.store_can(store_id, 'pedidos') OR app.is_city_staff(city_id) OR (partner_id = ( SELECT auth.uid() AS uid))));
alter policy print_jobs_insert on public.print_jobs
  with check ((app.store_can(store_id, 'pedidos') AND (reason = 'reimpressao'::text) AND (printed_at IS NULL) AND (EXISTS ( SELECT 1
   FROM orders o
  WHERE ((o.id = print_jobs.order_id) AND (o.store_id = print_jobs.store_id) AND (o.city_id = print_jobs.city_id))))));
alter policy print_jobs_update on public.print_jobs
  using (app.store_can(store_id, 'pedidos'))
  with check (app.store_can(store_id, 'pedidos'));

-- 2) Funções: as ações de pedido pedem a tela Pedidos; o dashboard pede Dashboard; responder avaliação pede Avaliações
CREATE OR REPLACE FUNCTION app.store_order_for_update(p_order uuid)
 RETURNS orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null or not (app.store_can(o.store_id, 'pedidos') or app.is_city_staff(o.city_id)) then
    raise exception 'Pedido não encontrado';
  end if;
  return o;
end $function$;
CREATE OR REPLACE FUNCTION public.launch_order(store uuid, phone text, full_name text, type order_type, neighborhood uuid DEFAULT NULL::uuid, street text DEFAULT NULL::text, number text DEFAULT NULL::text, complement text DEFAULT NULL::text, reference text DEFAULT NULL::text, subtotal_cents integer DEFAULT 0, delivery_fee_cents integer DEFAULT NULL::integer, payment_method payment_method DEFAULT 'dinheiro_entrega'::payment_method, change_for_cents integer DEFAULT NULL::integer, has_drink boolean DEFAULT false, notes text DEFAULT NULL::text, confirmed boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := (select auth.uid());
  st public.stores;
  nb public.neighborhoods;
  by_city boolean;
  cust uuid;
  fee int;
  o public.orders;
  day_limit int;
  max_cents int;
  launched_today int;
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;
  select * into st from public.stores s where s.id = store;
  if st.id is null then raise exception 'Loja não encontrada'; end if;
  by_city := app.is_city_staff(st.city_id);
  if not (by_city or app.store_can(st.id, 'pedidos')) then raise exception 'Loja não encontrada'; end if;
  if st.status <> 'ativa' then raise exception 'Esta loja não está ativa'; end if;

  if coalesce(subtotal_cents, 0) <= 0 then raise exception 'Informe o valor do pedido'; end if;
  if subtotal_cents > 500000 then raise exception 'Valor do pedido muito alto. Confira.'; end if;
  -- Limites que a cidade define para o pedido lançado pela loja (a central lança sem esses limites)
  if not by_city then
    max_cents := app.city_rule(st.city_id, 'launch_max_cents', 0);
    if max_cents > 0 and subtotal_cents > max_cents then
      raise exception 'A cidade aceita pedido lançado pela loja de até %. Para um valor maior, fale com a central.', app.brl(max_cents);
    end if;
    day_limit := app.city_rule(st.city_id, 'launch_daily_limit', 0);
    if day_limit > 0 then
      perform pg_advisory_xact_lock(hashtext('lancado:' || st.id::text));
      select count(*) into launched_today from public.orders x
      where x.store_id = st.id and x.source = 'lancado_loja'
        and x.created_at >= ((now() at time zone 'America/Sao_Paulo')::date::timestamp at time zone 'America/Sao_Paulo');
      if launched_today >= day_limit then
        raise exception 'A loja já lançou % pedidos hoje, que é o limite da cidade. Para lançar mais, fale com a central.', launched_today;
      end if;
    end if;
  end if;
  if payment_method in ('pix_online', 'cartao_online') then
    raise exception 'Pedido lançado não cobra pelo app. Use dinheiro, maquininha ou Pix já pago à loja.';
  end if;

  if type = 'entrega' then
    select * into nb from public.neighborhoods n where n.id = neighborhood and n.city_id = st.city_id;
    if nb.id is null then raise exception 'Escolha o bairro da entrega'; end if;
    if nullif(trim(coalesce(street, '')), '') is null then raise exception 'Informe a rua da entrega'; end if;
    fee := coalesce(delivery_fee_cents, nb.delivery_fee_cents);
  else
    fee := 0;
  end if;
  if fee < 0 or fee > 10000 then raise exception 'Taxa de entrega inválida'; end if;
  if payment_method = 'dinheiro_entrega' and change_for_cents is not null and change_for_cents < subtotal_cents + fee then
    raise exception 'O troco precisa ser para um valor maior que o total';
  end if;

  cust := app.customer_by_phone(phone, full_name, st.city_id);
  perform app.as_server();

  insert into public.orders (city_id, store_id, customer_id, address_snapshot, type, status,
    subtotal_cents, delivery_fee_cents, discount_cents, service_fee_cents, total_cents,
    payment_method, change_for_cents, notes, source, launched_by, has_drink)
  values (st.city_id, st.id, cust,
    case when type = 'entrega' then jsonb_build_object(
      'street', left(trim(street), 120), 'number', nullif(left(trim(coalesce(number, '')), 20), ''),
      'complement', nullif(left(trim(coalesce(complement, '')), 120), ''),
      'reference', nullif(left(trim(coalesce(reference, '')), 160), ''),
      'neighborhood', nb.name, 'lat', null, 'lng', null) end,
    type, 'criado', subtotal_cents, fee, 0, 0, subtotal_cents + fee,
    payment_method, case when payment_method = 'dinheiro_entrega' then change_for_cents end,
    nullif(left(trim(coalesce(notes, '')), 500), ''),
    case when by_city then 'lancado_cidade' else 'lancado_loja' end, uid, coalesce(has_drink, false))
  returning * into o;

  -- Sem itens do cardápio: uma linha com o valor; o que o cliente pediu fica na observação (vai na comanda)
  insert into public.order_items (order_id, product_id, product_snapshot, quantity, options_snapshot, unit_price_cents, total_cents)
  values (o.id, null, jsonb_build_object('name', 'Pedido por telefone/WhatsApp'), 1, '[]', subtotal_cents, subtotal_cents);

  insert into public.payments (order_id, method, amount_cents, split, status)
  values (o.id, payment_method, o.total_cents, app.order_split(o),
          (case when payment_method = 'pix_loja' then 'confirmado' else 'pendente' end)::public.payment_status);

  update public.orders set status = 'enviado_loja' where id = o.id;
  update public.order_events e set note = case when by_city then 'Pedido lançado pela central' else 'Pedido lançado pela loja' end
  where e.order_id = o.id and e.status = 'enviado_loja';

  -- Lançado pela loja (ou já combinado com ela): entra direto em preparo e imprime
  if not by_city or confirmed then
    update public.orders set status = 'aceito' where id = o.id;
    update public.orders set status = 'em_preparo' where id = o.id;
    insert into public.print_jobs (city_id, store_id, order_id) values (o.city_id, o.store_id, o.id);
  end if;

  select * into o from public.orders where id = o.id;
  return jsonb_build_object('order_id', o.id, 'number', o.number, 'status', o.status);
end $function$;
CREATE OR REPLACE FUNCTION public.store_missing_item(order_id uuid, item_ids uuid[], resolution text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if o.id is null or not (app.store_can(o.store_id, 'pedidos') or app.is_city_staff(o.city_id)) then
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
end $function$;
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
CREATE OR REPLACE FUNCTION public.complete_order(order_id uuid, code text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o public.orders;
begin
  select * into o from public.orders where id = order_id for update;
  if o.id is null or not (app.store_can(o.store_id, 'pedidos') or app.is_city_staff(o.city_id) or coalesce(o.partner_id = (select auth.uid()), false)) then
    raise exception 'Pedido não encontrado';
  end if;
  if not ((o.type = 'entrega' and o.status = 'coletado') or (o.type = 'retirada' and o.status = 'pronto')) then
    raise exception 'O pedido ainda não está pronto para ser entregue';
  end if;
  if o.code_attempts >= 5 and not app.is_city_staff(o.city_id) then
    raise exception 'Muitas tentativas com o código errado. Peça à central para confirmar a entrega.';
  end if;
  perform app.as_server();
  if regexp_replace(coalesce(code, ''), '\D', '', 'g') <> o.delivery_code then
    update public.orders set code_attempts = code_attempts + 1 where id = o.id;
    return false;
  end if;
  update public.orders set status = 'entregue', updated_at = now() where id = o.id;
  return true;
end $function$;
CREATE OR REPLACE FUNCTION public.set_store_open(store uuid, open boolean, pause_minutes integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (app.store_can(store, 'pedidos') or app.is_city_staff(app.store_city(store))) then
    raise exception 'Sem permissão';
  end if;
  if pause_minutes is not null and (pause_minutes < 0 or pause_minutes > 240) then
    raise exception 'Pausa de no máximo 4 horas';
  end if;
  perform app.as_server();
  update public.stores set is_open = open,
    paused_until = case when pause_minutes > 0 then now() + make_interval(mins => pause_minutes) else null end
  where id = store;
end $function$;
CREATE OR REPLACE FUNCTION public.store_dashboard(store uuid, days integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  since timestamptz := now() - make_interval(days => greatest(1, least(days, 365)));
  prev timestamptz := now() - make_interval(days => 2 * greatest(1, least(days, 365)));
  result jsonb;
begin
  if not app.can_edit_store(store, 'numeros') then raise exception 'Sem acesso a esta loja'; end if;
  select jsonb_build_object(
    'sold_cents', coalesce(sum(o.subtotal_cents) filter (where o.status = 'entregue' and o.created_at >= since), 0),
    'sold_prev_cents', coalesce(sum(o.subtotal_cents) filter (where o.status = 'entregue' and o.created_at < since), 0),
    'orders', count(*) filter (where o.status = 'entregue' and o.created_at >= since),
    'orders_prev', count(*) filter (where o.status = 'entregue' and o.created_at < since),
    'cancelled', count(*) filter (where o.status::text like 'cancelado%' and o.created_at >= since),
    'commission_cents', coalesce(sum(o.commission_cents) filter (where o.status = 'entregue' and o.created_at >= since), 0)
  ) into result
  from public.orders o where o.store_id = store and o.created_at >= prev;

  return result || jsonb_build_object(
    'top_products', (select coalesce(jsonb_agg(t order by t.qty desc, t.name), '[]') from (
        select i.product_snapshot->>'name' as name, sum(i.quantity)::int as qty, sum(i.total_cents)::int as cents
        from public.order_items i join public.orders o on o.id = i.order_id
        where o.store_id = store and o.status = 'entregue' and o.created_at >= since
        group by 1 order by 2 desc, 1 limit 10) t),
    'top_customers', (select coalesce(jsonb_agg(t order by t.orders desc, t.cents desc), '[]') from (
        select p.full_name as name, count(*)::int as orders, sum(o.subtotal_cents)::int as cents
        from public.orders o join public.profiles p on p.id = o.customer_id
        where o.store_id = store and o.status = 'entregue' and o.created_at >= since
        group by p.id, p.full_name order by 2 desc, 3 desc limit 10) t),
    'by_day', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'cents', coalesce(x.cents, 0), 'orders', coalesce(x.n, 0)) order by d.day), '[]')
        from generate_series(app.sp_day(now()) - (least(greatest(days, 1), 31) - 1), app.sp_day(now()), interval '1 day') as d(day)
        left join (select app.sp_day(o.created_at) as day, sum(o.subtotal_cents)::int as cents, count(*)::int as n
                   from public.orders o where o.store_id = store and o.status = 'entregue' and o.created_at >= since group by 1) x
          on x.day = d.day::date),
    'rating', (select round(avg(r.store_rating), 1) from public.reviews r where r.store_id = store and r.store_rating is not null),
    'reviews', (select count(*) from public.reviews r where r.store_id = store and r.store_rating is not null));
end $function$;
CREATE OR REPLACE FUNCTION app.reviews_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if app.is_server() then return new; end if;
  if tg_op = 'INSERT' then
    new.hidden := false;
    new.store_reply := null;
    return new;
  end if;
  if new.order_id <> old.order_id or new.store_id <> old.store_id or new.city_id <> old.city_id
     or new.customer_id <> old.customer_id or new.created_at <> old.created_at
     or new.store_rating is distinct from old.store_rating or new.partner_rating is distinct from old.partner_rating
     or new.comment is distinct from old.comment then
    raise exception 'A avaliação do cliente não pode ser alterada';
  end if;
  if new.hidden <> old.hidden and not app.is_city_staff(old.city_id) then
    raise exception 'Só a cidade esconde uma avaliação';
  end if;
  if new.store_reply is distinct from old.store_reply and not app.store_can(old.store_id, 'avaliacoes') then
    raise exception 'Só a loja responde a avaliação';
  end if;
  return new;
end $function$;

-- 3) Equipe: a lista traz as telas de cada um, e o dono escolhe as telas
create or replace function public.store_team(store uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (app.is_store_owner(store) or app.is_city_staff(app.store_city(store))) then
    raise exception 'Só o dono da loja vê a equipe';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('role_id', r.id, 'profile_id', p.id, 'name', p.full_name, 'phone', p.phone,
                                                       'role', r.role, 'since', r.created_at, 'screens', to_jsonb(r.permissions)) order by r.role, p.full_name), '[]')
          from public.user_roles r join public.profiles p on p.id = r.profile_id
          where r.store_id = store and r.role in ('loja_dono', 'loja_funcionario'));
end $$;

create function public.store_set_staff_screens(role_id uuid, screens text[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.user_roles;
  list text[];
begin
  select * into r from public.user_roles x where x.id = store_set_staff_screens.role_id;
  if r.id is null or r.role <> 'loja_funcionario'
     or not (app.is_store_owner(r.store_id) or app.is_city_admin(app.store_city(r.store_id))) then
    raise exception 'Só o dono da loja muda as telas de um funcionário';
  end if;
  if exists (select 1 from unnest(coalesce(screens, '{}')) x where x <> all (app.store_screens())) then
    raise exception 'Tela desconhecida';
  end if;
  select coalesce(array_agg(x order by array_position(app.store_screens(), x)), '{}') into list
  from (select distinct x from unnest(coalesce(screens, '{}')) x) d;
  update public.user_roles set permissions = list where id = r.id;
end $$;
revoke all on function public.store_set_staff_screens(uuid, text[]) from public, anon;
grant execute on function public.store_set_staff_screens(uuid, text[]) to authenticated;

-- Funcionário novo começa com Pedidos e Cardápio
CREATE OR REPLACE FUNCTION public.store_add_staff(store uuid, phone text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  digits text := regexp_replace(coalesce(phone, ''), '\D', '', 'g');
  target public.profiles;
begin
  if not (app.is_store_owner(store) or app.is_city_admin(app.store_city(store))) then
    raise exception 'Só o dono da loja adiciona funcionários';
  end if;
  if length(digits) < 10 then raise exception 'Informe o telefone com DDD'; end if;
  select * into target from public.profiles p
  where regexp_replace(coalesce(p.phone, ''), '\D', '', 'g') like '%' || right(digits, 11) limit 1;
  if target.id is null then
    raise exception 'Não achei ninguém com esse telefone. Peça para a pessoa entrar no app uma vez e tente de novo.';
  end if;
  if exists (select 1 from public.user_roles r where r.profile_id = target.id and r.store_id = store) then
    raise exception 'Essa pessoa já está na equipe';
  end if;
  insert into public.user_roles (profile_id, role, city_id, store_id, permissions)
  values (target.id, 'loja_funcionario', app.store_city(store), store, array['pedidos', 'cardapio']);
  return jsonb_build_object('name', target.full_name);
end $function$;
