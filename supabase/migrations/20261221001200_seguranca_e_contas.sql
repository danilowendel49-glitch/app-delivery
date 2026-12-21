-- Correções da verificação geral (21/12): segurança dos valores do pedido, código de entrega,
-- dados reservados da loja e da cidade, avaliações, e contas de repasse, cobrança e reembolso.
-- Nada aqui muda regra de negócio combinada: fecha brechas e acerta contas que saíam erradas.

-- ---------------------------------------------------------------------------
-- 1. Valores do pedido: só as funções do servidor alteram
-- ---------------------------------------------------------------------------
-- A trava antiga protegia subtotal, taxa, desconto e total. Os campos criados depois (corrida do
-- entregador, cashback, parte do cupom paga pela loja, comissão, origem) ficaram de fora.
-- Esta trava olha quem está executando: alteração direta pelo app (papel "authenticated") não passa;
-- as funções do banco (que rodam como dono) continuam podendo.
alter table public.orders add column code_attempts integer not null default 0 check (code_attempts >= 0);

create function app.orders_direct_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') and (
       new.partner_amount_cents is distinct from old.partner_amount_cents
       or new.partner_bonus_cents is distinct from old.partner_bonus_cents
       or new.partner_km is distinct from old.partner_km
       or new.dispatch_bonus_cents is distinct from old.dispatch_bonus_cents
       or new.cashback_used_cents is distinct from old.cashback_used_cents
       or new.cashback_earn_cents is distinct from old.cashback_earn_cents
       or new.discount_store_cents is distinct from old.discount_store_cents
       or new.commission_cents is distinct from old.commission_cents
       or new.unattended_fee_cents is distinct from old.unattended_fee_cents
       or new.source is distinct from old.source
       or new.launched_by is distinct from old.launched_by
       or new.type is distinct from old.type
       or new.change_for_cents is distinct from old.change_for_cents
       or new.scheduled_for is distinct from old.scheduled_for
       or new.code_attempts is distinct from old.code_attempts
       or new.created_at is distinct from old.created_at) then
    raise exception 'Valores do pedido só podem ser alterados pelo servidor';
  end if;
  return new;
end $$;
create trigger orders_direct_guard before update on public.orders
  for each row execute function app.orders_direct_guard();

-- Entregador do pedido: só alguém aprovado e da mesma cidade
create function app.orders_partner_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.partner_id is not null and new.partner_id is distinct from old.partner_id and not exists (
       select 1 from public.partners p
       where p.id = new.partner_id and p.city_id = new.city_id and p.status = 'aprovado') then
    raise exception 'Entregador não encontrado nesta cidade';
  end if;
  return new;
end $$;
create trigger orders_partner_guard before update of partner_id on public.orders
  for each row execute function app.orders_partner_guard();

-- ---------------------------------------------------------------------------
-- 2. Colunas reservadas: o app só enxerga o que pode
-- ---------------------------------------------------------------------------
-- Esconde as colunas da lista para quem está logado e libera todas as outras.
-- ATENÇÃO: ao criar coluna nova em orders ou stores, chame esta função de novo na mesma
-- migração (o teste 28 falha se alguma coluna ficar sem liberação).
create function app.hide_columns(tbl regclass, hidden text[])
returns void language plpgsql set search_path = '' as $$
declare
  cols text;
begin
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into cols
  from pg_catalog.pg_attribute a
  where a.attrelid = tbl and a.attnum > 0 and not a.attisdropped and a.attname <> all (hidden);
  execute format('revoke select on %s from anon, authenticated', tbl);
  -- o visitante sem login continua como antes: pode consultar e as regras de acesso não devolvem nada
  execute format('grant select (%s) on %s to anon, authenticated', cols, tbl);
end $$;
revoke execute on function app.hide_columns(regclass, text[]) from public, anon, authenticated;

-- Código de entrega: só o cliente vê (pela função abaixo). Loja, entregador e central pedem a ele.
select app.hide_columns('public.orders', array['delivery_code']);
-- Loja: comissão, taxas, chave Pix, documento e conta de pagamento não aparecem para o cliente.
select app.hide_columns('public.stores', array['commission_bp', 'launched_commission_bp', 'unattended_fee_cents',
  'pix_key', 'document', 'gateway_account_id', 'review_note', 'billing_block_prev']);
create function public.my_order_code(order_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select o.delivery_code::text from public.orders o
  where o.id = my_order_code.order_id and o.customer_id = (select auth.uid());
$$;
revoke execute on function public.my_order_code(uuid) from public, anon;
grant execute on function public.my_order_code(uuid) to authenticated;

-- Dados reservados da loja para a própria loja e para a cidade
create function public.store_private(store uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  s public.stores;
begin
  select * into s from public.stores st where st.id = store;
  if s.id is null or not (app.is_store_staff(s.id) or app.is_city_staff(s.city_id)) then
    raise exception 'Loja não encontrada';
  end if;
  return jsonb_build_object('pix_key', s.pix_key, 'can_edit_pix', app.is_store_owner(s.id) or app.is_city_staff(s.city_id));
end $$;
revoke execute on function public.store_private(uuid) from public, anon;
grant execute on function public.store_private(uuid) to authenticated;

create function public.city_store_fees(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_city_staff(city);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'commission_bp', s.commission_bp,
      'launched_commission_bp', s.launched_commission_bp, 'unattended_fee_cents', s.unattended_fee_cents,
      'payout_frequency', s.payout_frequency, 'status', s.status) order by s.name), '[]'::jsonb)
    from public.stores s where s.city_id = city);
end $$;
revoke execute on function public.city_store_fees(uuid) from public, anon;
grant execute on function public.city_store_fees(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Entrega: código errado conta tentativa; depois de 5, só a central confirma
-- ---------------------------------------------------------------------------
-- Devolve verdadeiro quando entregou e falso quando o código está errado (a tentativa fica gravada;
-- se a função desse erro, o banco desfaria a contagem).
drop function public.complete_order(uuid, text);
create function public.complete_order(order_id uuid, code text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
begin
  select * into o from public.orders where id = order_id for update;
  if o.id is null or not (app.is_store_staff(o.store_id) or app.is_city_staff(o.city_id) or coalesce(o.partner_id = (select auth.uid()), false)) then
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
end $$;
revoke execute on function public.complete_order(uuid, text) from public, anon;
grant execute on function public.complete_order(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Loja: cashback só a cidade; chave Pix só o dono ou a cidade
-- ---------------------------------------------------------------------------
create or replace function app.stores_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.city_id <> old.city_id and not app.is_network_admin() and not app.is_server() then
    raise exception 'Só a rede pode mudar a loja de cidade';
  end if;
  if not app.is_server() and not app.is_city_staff(old.city_id) and (
       new.commission_bp <> old.commission_bp or new.status <> old.status
       or new.launched_commission_bp is distinct from old.launched_commission_bp
       or new.unattended_fee_cents <> old.unattended_fee_cents
       or new.gateway_account_id is distinct from old.gateway_account_id or new.rating is distinct from old.rating) then
    raise exception 'Comissão, situação e conta de pagamento da loja só a cidade altera';
  end if;
  if not app.is_server() and not app.is_city_staff(old.city_id) and new.cashback_bp is distinct from old.cashback_bp then
    raise exception 'O cashback da loja só a cidade altera';
  end if;
  if not app.is_server() and new.pix_key is distinct from old.pix_key
     and not (app.is_store_owner(old.id) or app.is_city_staff(old.city_id)) then
    raise exception 'A chave Pix da loja só o dono ou a cidade altera';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Avaliações, franquia da cidade e cadastro do cliente
-- ---------------------------------------------------------------------------
-- A loja só responde; a cidade só esconde; ninguém mexe na nota nem no comentário do cliente.
create function app.reviews_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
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
  if new.store_reply is distinct from old.store_reply and not app.is_store_staff(old.store_id) then
    raise exception 'Só a loja responde a avaliação';
  end if;
  return new;
end $$;
create trigger reviews_guard before insert or update on public.reviews
  for each row execute function app.reviews_guard();

create function app.cities_franchise_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.franchise_id is distinct from old.franchise_id and not app.is_server() and not app.is_network_admin() then
    raise exception 'Só a rede muda a franquia da cidade';
  end if;
  return new;
end $$;
create trigger cities_franchise_guard before update on public.cities
  for each row execute function app.cities_franchise_guard();

create or replace function app.profiles_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_server() and new.phone is distinct from old.phone then
    raise exception 'O telefone é o do login e não pode ser alterado aqui';
  end if;
  if not app.is_server() and new.gateway_customer_id is distinct from old.gateway_customer_id then
    raise exception 'O cadastro no banco de pagamento só o servidor altera';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 6. Parte da loja no pedido: comissão do dia da compra e cupom da cidade sem tirar da loja
-- ---------------------------------------------------------------------------
-- Antes: a comissão era refeita com a taxa de hoje, e a parte da loja era limitada ao que o cliente
-- pagou. Com um cupom grande pago pela cidade, a loja recebia menos do que tinha direito.
-- Agora: a comissão é a gravada no pedido, e o cupom da cidade sai da parte da cidade (que pode
-- ficar negativa naquele pedido: é a cidade pagando a promoção).
create or replace function app.order_split(o public.orders)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  st public.stores;
  commission int;
  store_share int;
begin
  select * into st from public.stores where id = o.store_id;
  commission := o.commission_cents;
  store_share := greatest(0, o.subtotal_cents - commission - o.discount_store_cents);
  return jsonb_build_object('commission_cents', commission, 'store_cents', store_share,
                            'city_cents', o.total_cents - store_share, 'store_wallet', st.gateway_account_id);
end $$;

-- ---------------------------------------------------------------------------
-- 8. Cobrança das lojas: confere a conta antes de avisar e bloquear; desbloqueia quando a dívida some
-- ---------------------------------------------------------------------------
create function app.unblock_paid_stores(today date default app.sp_day(now()))
returns integer language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  update public.stores st
  set status = coalesce(st.billing_block_prev, 'ativa'), billing_blocked_at = null, billing_block_prev = null
  where st.billing_blocked_at is not null and st.status = 'bloqueada'
    and not exists (select 1 from public.payouts p where p.owner_type = 'loja' and p.owner_id = st.id
                      and app.is_open_charge(p) and p.due_date < today);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function app.unblock_paid_stores(date) from public, anon, authenticated;

create or replace function app.run_store_billing(today date default app.sp_day(now()))
returns integer language plpgsql security definer set search_path = '' as $$
declare
  n int := 0;
  s record;
  r record;
begin
  -- 0) refaz a conta dos fechamentos ainda não conferidos que estão para vencer: o saldo pode ter sido
  --    calculado antes do fim do período (alguém abriu a tela de Repasses no meio da semana)
  for r in
    select distinct p.city_id, app.week_of(p.period_end::timestamp at time zone 'America/Sao_Paulo') as wk
    from public.payouts p
    where p.owner_type = 'loja' and p.status = 'aguardando_conferencia' and p.amount_cents < 0
      and p.due_date <= today and p.period_end < today and p.details ? 'orders'
  loop
    perform app.close_week(r.city_id, r.wk);
  end loop;
  -- a dívida sumiu (recebida, refeita ou apagada): a loja volta
  perform app.unblock_paid_stores(today);
  -- 1) bloqueia quem foi avisado em um dia anterior, já passou do vencimento e continua devendo
  for s in
    select distinct st.id, st.status from public.payouts p join public.stores st on st.id = p.owner_id
    where app.is_open_charge(p) and p.due_date < today and p.warned_at is not null and app.sp_day(p.warned_at) < today
      and st.status in ('ativa', 'pausada')
  loop
    update public.stores set status = 'bloqueada', billing_blocked_at = now(), billing_block_prev = s.status, is_open = false
    where id = s.id;
    n := n + 1;
  end loop;
  -- 2) avisa quem chegou ao vencimento
  update public.payouts p set warned_at = now()
  where app.is_open_charge(p) and p.due_date <= today and p.warned_at is null;
  return n;
end $$;
revoke all on function app.run_store_billing(date) from public, anon, authenticated;

-- O fechamento negativo foi apagado num recálculo: a loja bloqueada por ele volta na hora
create function app.payouts_unblock_on_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.owner_type = 'loja' and old.amount_cents < 0 then
    perform app.unblock_paid_stores();
  end if;
  return old;
end $$;
create trigger payouts_unblock_on_delete after delete on public.payouts
  for each row execute function app.payouts_unblock_on_delete();

-- ---------------------------------------------------------------------------
-- 9. Pagamento com valor diferente: devolve o que o cliente pagou de verdade
-- ---------------------------------------------------------------------------
alter table public.refunds add column attempts integer not null default 0 check (attempts >= 0);
comment on column public.refunds.attempts is
  'Quantas vezes o reembolso foi tentado no gateway. Depois de 5 falhas fica "falhou" para a central resolver.';

create or replace function public.payment_event(gateway_id text, event text, amount_cents integer default null)
returns text language plpgsql volatile security definer set search_path = '' as $$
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
end $$;
revoke execute on function public.payment_event(text, text, integer) from public, anon, authenticated;
grant execute on function public.payment_event(text, text, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 10. Cupom com limite de uso: dois pedidos ao mesmo tempo não passam do limite
-- ---------------------------------------------------------------------------
create function app.orders_coupon_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  cp public.coupons;
begin
  if new.coupon_id is null then return new; end if;
  -- trava o cupom: o segundo pedido espera o primeiro terminar e conta de novo
  select * into cp from public.coupons c where c.id = new.coupon_id for update;
  if cp.usage_limit is not null and (
       select count(*) from public.orders o where o.coupon_id = cp.id
       and o.status not in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado')) >= cp.usage_limit then
    raise exception 'Este cupom já esgotou';
  end if;
  return new;
end $$;
create trigger orders_coupon_limit before insert on public.orders
  for each row execute function app.orders_coupon_limit();
