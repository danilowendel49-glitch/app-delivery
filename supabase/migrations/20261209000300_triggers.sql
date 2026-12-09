-- Etapa 2: gatilhos (perfil no cadastro, linha do tempo do pedido, campos protegidos e auditoria)

-- Quem é "servidor": chamadas sem usuário logado (service_role, migrações, seed)
create or replace function app.is_server()
returns boolean language sql stable set search_path = '' as $$
  select (select auth.uid()) is null;
$$;

-- ---------------------------------------------------------------------------
-- Novo login por telefone cria o perfil e o papel de cliente
-- ---------------------------------------------------------------------------
create or replace function app.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, phone, full_name)
  values (new.id, new.phone, new.raw_user_meta_data ->> 'full_name')
  on conflict (id) do nothing;
  insert into public.user_roles (profile_id, role) values (new.id, 'cliente')
  on conflict do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function app.handle_new_user();

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------
create or replace function app.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger profiles_touch before update on public.profiles for each row execute function app.touch_updated_at();
create trigger orders_touch before update on public.orders for each row execute function app.touch_updated_at();
create trigger payments_touch before update on public.payments for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Ciclo do pedido: mesma regra de packages/shared/src/order-status.ts
-- ---------------------------------------------------------------------------
create or replace function app.can_transition(from_s public.order_status, to_s public.order_status, t public.order_type)
returns boolean language sql immutable set search_path = '' as $$
  select case
    when t = 'entrega' and from_s = 'pronto' and to_s = 'entregue' then false
    when t = 'retirada' and to_s = 'coletado' then false
    else to_s = any (case from_s
      when 'criado' then array['aguardando_pagamento', 'enviado_loja', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema']
      when 'aguardando_pagamento' then array['enviado_loja', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema']
      when 'enviado_loja' then array['aceito', 'recusado', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema']
      when 'aceito' then array['em_preparo', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema']
      when 'em_preparo' then array['pronto', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema']
      when 'pronto' then array['coletado', 'entregue', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema']
      when 'coletado' then array['entregue', 'cancelado_sistema']
      else array[]::text[]
    end::public.order_status[])
  end;
$$;

create or replace function app.orders_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.city_id <> old.city_id or new.store_id <> old.store_id or new.customer_id <> old.customer_id
     or new.number <> old.number or new.delivery_code <> old.delivery_code then
    raise exception 'Cidade, loja, cliente, número e código do pedido não podem ser alterados';
  end if;
  if not app.is_server() and (
       new.subtotal_cents <> old.subtotal_cents or new.delivery_fee_cents <> old.delivery_fee_cents
       or new.discount_cents <> old.discount_cents or new.service_fee_cents <> old.service_fee_cents
       or new.total_cents <> old.total_cents or new.payment_method <> old.payment_method) then
    raise exception 'Valores do pedido só podem ser alterados pelo servidor';
  end if;
  if new.status <> old.status and not app.can_transition(old.status, new.status, new.type) then
    raise exception 'Mudança de status inválida: % -> %', old.status, new.status;
  end if;
  -- O entregador só pode marcar coleta e entrega do pedido dele
  if not app.is_server() and old.partner_id = (select auth.uid())
     and not app.is_store_staff(new.store_id) and not app.is_city_staff(new.city_id) then
    if new.partner_id is distinct from old.partner_id or (new.status <> old.status and new.status not in ('coletado', 'entregue')) then
      raise exception 'O entregador só pode marcar coleta e entrega';
    end if;
  end if;
  return new;
end $$;

create trigger orders_guard before update on public.orders for each row execute function app.orders_guard();

-- Toda mudança de status grava um evento (linha do tempo e auditoria)
create or replace function app.log_order_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.status <> old.status then
    insert into public.order_events (order_id, status, by_profile) values (new.id, new.status, (select auth.uid()));
  end if;
  return new;
end $$;

create trigger orders_event after insert or update of status on public.orders
  for each row execute function app.log_order_event();

-- ---------------------------------------------------------------------------
-- Campos que só a cidade (ou o servidor) pode mudar
-- ---------------------------------------------------------------------------
create or replace function app.stores_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.city_id <> old.city_id and not app.is_network_admin() and not app.is_server() then
    raise exception 'Só a rede pode mudar a loja de cidade';
  end if;
  if not app.is_server() and not app.is_city_staff(old.city_id) and (
       new.commission_bp <> old.commission_bp or new.status <> old.status
       or new.gateway_account_id is distinct from old.gateway_account_id or new.rating is distinct from old.rating) then
    raise exception 'Comissão, situação e conta de pagamento da loja só a cidade altera';
  end if;
  return new;
end $$;

create trigger stores_guard before update on public.stores for each row execute function app.stores_guard();

create or replace function app.partners_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_server() and not app.is_city_staff(old.city_id) and (
       new.city_id <> old.city_id or new.status <> old.status or new.rating is distinct from old.rating
       or new.accept_rate is distinct from old.accept_rate) then
    raise exception 'Cidade, situação e nota do parceiro só a cidade altera';
  end if;
  if new.online and new.status <> 'aprovado' then
    raise exception 'Parceiro precisa estar aprovado para ficar online';
  end if;
  return new;
end $$;

create trigger partners_guard before update on public.partners for each row execute function app.partners_guard();

create or replace function app.dispatch_offers_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_server() and not app.is_city_staff(old.city_id) and (
       new.partner_id <> old.partner_id or new.amount_cents <> old.amount_cents
       or new.order_id is distinct from old.order_id or new.ride_id is distinct from old.ride_id) then
    raise exception 'O parceiro só pode responder a oferta';
  end if;
  return new;
end $$;

create trigger dispatch_offers_guard before update on public.dispatch_offers for each row execute function app.dispatch_offers_guard();

-- O cliente pode mudar de cidade (GPS), mas não o telefone, que vem do login
create or replace function app.profiles_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_server() and new.phone is distinct from old.phone then
    raise exception 'O telefone é o do login e não pode ser alterado aqui';
  end if;
  return new;
end $$;

create trigger profiles_guard before update on public.profiles for each row execute function app.profiles_guard();

-- ---------------------------------------------------------------------------
-- Auditoria: quem mudou taxa, comissão, papéis ou repasse
-- ---------------------------------------------------------------------------
create or replace function app.audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  rec jsonb := to_jsonb(coalesce(new, old));
  c uuid;
begin
  c := case when tg_table_name = 'cities' then (rec ->> 'id')::uuid else (rec ->> 'city_id')::uuid end;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (c, (select auth.uid()), tg_table_name, rec ->> 'id', lower(tg_op),
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

create trigger audit_cities after insert or update or delete on public.cities for each row execute function app.audit();
create trigger audit_stores after insert or update or delete on public.stores for each row execute function app.audit();
create trigger audit_fee_rules after insert or update or delete on public.delivery_fee_rules for each row execute function app.audit();
create trigger audit_neighborhoods after insert or update or delete on public.neighborhoods for each row execute function app.audit();
create trigger audit_user_roles after insert or update or delete on public.user_roles for each row execute function app.audit();
create trigger audit_payouts after insert or update or delete on public.payouts for each row execute function app.audit();
create trigger audit_refunds after insert or update or delete on public.refunds for each row execute function app.audit();
