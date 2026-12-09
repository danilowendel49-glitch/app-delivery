-- Etapa 6: pedidos no painel da loja e fila de impressão.
-- A loja trabalha por ações (aceitar, recusar, pronto, saiu, entregue), cada uma conferida no banco.

-- ---------------------------------------------------------------------------
-- "Modo servidor" vale só durante o comando que o ligou: guarda a hora de início do comando,
-- então não sobra ligado para os comandos seguintes da mesma transação.
-- ---------------------------------------------------------------------------
create or replace function app.as_server()
returns void language sql volatile set search_path = '' as $$
  select set_config('app.server', statement_timestamp()::text, true);
$$;
revoke execute on function app.as_server() from public, anon, authenticated;

create or replace function app.is_server()
returns boolean language sql stable set search_path = '' as $$
  select (select auth.uid()) is null or coalesce(current_setting('app.server', true), '') = statement_timestamp()::text;
$$;

-- ---------------------------------------------------------------------------
-- Pausa rápida ("Pausar 30 min") e loja aberta considerando a pausa
-- ---------------------------------------------------------------------------
alter table public.stores add column paused_until timestamptz;

create or replace function app.store_open_now(s uuid, at_time timestamptz default now())
returns boolean language sql stable security definer set search_path = '' as $$
  with st as (
    select st.is_open, st.paused_until, (at_time at time zone c.time_zone) as local
    from public.stores st join public.cities c on c.id = st.city_id where st.id = s
  )
  select coalesce((select st.is_open and (st.paused_until is null or st.paused_until <= at_time) and exists (
    select 1 from public.store_hours h
    where h.store_id = s and (
      (h.weekday = extract(dow from st.local) and (
         (h.opens_at < h.closes_at and st.local::time >= h.opens_at and st.local::time < h.closes_at)
         or (h.opens_at >= h.closes_at and st.local::time >= h.opens_at)))
      or (h.weekday = (extract(dow from st.local)::int + 6) % 7 and h.opens_at >= h.closes_at
          and st.local::time < h.closes_at))
  ) from st), false);
$$;

create or replace function public.set_store_open(store uuid, open boolean, pause_minutes integer default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (app.is_store_staff(store) or app.is_city_staff(app.store_city(store))) then
    raise exception 'Sem permissão';
  end if;
  if pause_minutes is not null and (pause_minutes < 0 or pause_minutes > 240) then
    raise exception 'Pausa de no máximo 4 horas';
  end if;
  perform app.as_server();
  update public.stores set is_open = open,
    paused_until = case when pause_minutes > 0 then now() + make_interval(mins => pause_minutes) else null end
  where id = store;
end $$;
revoke execute on function public.set_store_open(uuid, boolean, integer) from public, anon;
grant execute on function public.set_store_open(uuid, boolean, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Fila de impressão: o app da impressora busca o que falta imprimir
-- ---------------------------------------------------------------------------
create table public.print_jobs (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  store_id uuid not null references public.stores (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  reason text not null default 'aceito' check (reason in ('aceito', 'reimpressao')),
  created_at timestamptz not null default now(),
  printed_at timestamptz,
  printer text
);
create index on public.print_jobs (store_id, created_at) where printed_at is null;
alter table public.print_jobs enable row level security;
alter table public.print_jobs force row level security;

create policy print_jobs_select on public.print_jobs for select to authenticated
  using (app.is_store_staff(store_id) or app.is_city_staff(city_id));
create policy print_jobs_insert on public.print_jobs for insert to authenticated
  with check (app.is_store_staff(store_id) and reason = 'reimpressao' and printed_at is null
              and exists (select 1 from public.orders o where o.id = order_id and o.store_id = print_jobs.store_id and o.city_id = print_jobs.city_id));
-- A impressora só marca como impresso
create policy print_jobs_update on public.print_jobs for update to authenticated
  using (app.is_store_staff(store_id)) with check (app.is_store_staff(store_id));

create or replace function app.print_jobs_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.order_id <> old.order_id or new.store_id <> old.store_id or new.city_id <> old.city_id or new.reason <> old.reason then
    raise exception 'Só dá para marcar como impresso';
  end if;
  return new;
end $$;
create trigger print_jobs_guard before update on public.print_jobs for each row execute function app.print_jobs_guard();

-- ---------------------------------------------------------------------------
-- Quem marca o quê. "Entregue" só pelas funções abaixo (com o código de entrega).
-- ---------------------------------------------------------------------------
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
       or new.total_cents <> old.total_cents or new.payment_method <> old.payment_method
       or new.coupon_id is distinct from old.coupon_id or new.address_snapshot is distinct from old.address_snapshot) then
    raise exception 'Valores do pedido só podem ser alterados pelo servidor';
  end if;
  if new.status <> old.status and not app.can_transition(old.status, new.status, new.type) then
    raise exception 'Mudança de status inválida: % -> %', old.status, new.status;
  end if;
  if new.status <> old.status and not app.is_server() then
    if new.status in ('aguardando_pagamento', 'enviado_loja', 'cancelado_sistema', 'cancelado_cliente') then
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
end $$;

-- ---------------------------------------------------------------------------
-- Ações da loja
-- ---------------------------------------------------------------------------
create or replace function app.store_order_for_update(p_order uuid)
returns public.orders language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null or not (app.is_store_staff(o.store_id) or app.is_city_staff(o.city_id)) then
    raise exception 'Pedido não encontrado';
  end if;
  return o;
end $$;

-- Aceitar já coloca em preparo e manda imprimir (botão "Aceitar e imprimir")
create or replace function public.store_accept_order(order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.orders := app.store_order_for_update(order_id);
begin
  if o.status <> 'enviado_loja' then raise exception 'Este pedido não está esperando aceite'; end if;
  update public.orders set status = 'aceito', updated_at = now() where id = o.id;
  update public.orders set status = 'em_preparo', updated_at = now() where id = o.id;
  insert into public.print_jobs (city_id, store_id, order_id) values (o.city_id, o.store_id, o.id);
end $$;

create or replace function public.store_reject_order(order_id uuid, reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.orders := app.store_order_for_update(order_id);
begin
  if o.status <> 'enviado_loja' then raise exception 'Só dá para recusar antes de aceitar'; end if;
  if nullif(trim(coalesce(reason, '')), '') is null then raise exception 'Diga o motivo para o cliente'; end if;
  update public.orders set status = 'recusado', cancel_reason = left(trim(reason), 140), updated_at = now() where id = o.id;
end $$;

-- Cancelar depois de aceito: o reembolso (se pagou online) espera a aprovação da cidade
create or replace function public.store_cancel_order(order_id uuid, reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.orders := app.store_order_for_update(order_id);
begin
  if o.status not in ('aceito', 'em_preparo', 'pronto') then raise exception 'Este pedido não pode mais ser cancelado pela loja'; end if;
  if nullif(trim(coalesce(reason, '')), '') is null then raise exception 'Diga o motivo para o cliente'; end if;
  update public.orders set status = 'cancelado_loja', cancel_reason = left(trim(reason), 140), updated_at = now() where id = o.id;
end $$;

-- Pronto -> (entrega) saiu com o entregador
create or replace function public.store_advance_order(order_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  o public.orders := app.store_order_for_update(order_id);
  next_status public.order_status;
begin
  next_status := case
    when o.status = 'aceito' then 'em_preparo'
    when o.status = 'em_preparo' then 'pronto'
    when o.status = 'pronto' and o.type = 'entrega' then 'coletado'
    else null end;
  if next_status is null then
    raise exception 'Para concluir, use o código de entrega';
  end if;
  update public.orders set status = next_status, updated_at = now() where id = o.id;
  return next_status::text;
end $$;

-- Entregue: só com o código de 4 números do cliente (loja, entregador do pedido ou cidade)
create or replace function public.complete_order(order_id uuid, code text)
returns void language plpgsql security definer set search_path = '' as $$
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
  if regexp_replace(coalesce(code, ''), '\D', '', 'g') <> o.delivery_code then
    raise exception 'Código de entrega errado. Peça o código ao cliente.';
  end if;
  perform app.as_server();
  update public.orders set status = 'entregue', updated_at = now() where id = o.id;
end $$;

-- Nome e telefone do cliente para a loja (sem CPF), com o número de pedidos na loja
create or replace function public.order_customer(order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  o public.orders;
  p public.profiles;
begin
  select * into o from public.orders where id = order_id;
  if o.id is null or not (app.is_store_staff(o.store_id) or app.is_city_staff(o.city_id) or coalesce(o.partner_id = (select auth.uid()), false)) then
    raise exception 'Pedido não encontrado';
  end if;
  select * into p from public.profiles where id = o.customer_id;
  return jsonb_build_object(
    'name', coalesce(p.full_name, 'Cliente'),
    'phone', p.phone,
    'orders_here', (select count(*) from public.orders x where x.customer_id = o.customer_id and x.store_id = o.store_id
                    and x.created_at <= o.created_at
                    and x.status not in ('criado', 'aguardando_pagamento', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado')));
end $$;

do $$
declare f text;
begin
  foreach f in array array['store_accept_order(uuid)', 'store_reject_order(uuid, text)', 'store_cancel_order(uuid, text)',
                           'store_advance_order(uuid)', 'complete_order(uuid, text)', 'order_customer(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke execute on function app.store_order_for_update(uuid) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.print_jobs;
  end if;
end $$;
