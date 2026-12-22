-- Lote 2 da conferência final (22/12):
--   1) A central altera o valor dos produtos (subtotal) de um pedido em andamento.
--   2) A central entra no painel de qualquer loja da cidade com um clique, com registro.
--
-- Regras do item 1 (nenhuma regra nova de dinheiro; só aplica as que já existem ao valor novo):
--   - só a central da cidade, com motivo;
--   - só enquanto o pedido está em andamento (entregue, cancelado ou recusado não muda: o dinheiro já foi lançado);
--   - só pedido pago na entrega ou direto à loja. Pedido pago pelo app não muda, porque não há como cobrar a
--     diferença nem devolver parte por aqui (para devolver existe o "Faltou item");
--   - taxa de entrega, cupom e saldo usado continuam os mesmos; comissão e cashback a ganhar acompanham o valor
--     novo na mesma proporção que o pedido já tinha;
--   - cada alteração fica em order_adjustments, no histórico do pedido (order_events) e no audit_log.

create table public.order_adjustments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  city_id uuid not null references public.cities (id),
  store_id uuid not null references public.stores (id),
  old_subtotal_cents integer not null check (old_subtotal_cents >= 0),
  new_subtotal_cents integer not null check (new_subtotal_cents >= 0),
  old_total_cents integer not null check (old_total_cents >= 0),
  new_total_cents integer not null check (new_total_cents >= 0),
  old_commission_cents integer not null check (old_commission_cents >= 0),
  new_commission_cents integer not null check (new_commission_cents >= 0),
  reason text not null check (char_length(reason) between 3 and 200),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  check (new_subtotal_cents <> old_subtotal_cents)
);
create index order_adjustments_order_idx on public.order_adjustments (order_id, created_at);
create index order_adjustments_city_idx on public.order_adjustments (city_id, created_at desc);
comment on table public.order_adjustments is 'Alterações do valor dos produtos de um pedido feitas pela central. Escrita só por public.city_change_subtotal.';

alter table public.order_adjustments enable row level security;
alter table public.order_adjustments force row level security;
create policy order_adjustments_select on public.order_adjustments for select to authenticated
  using (app.is_city_staff(city_id) or app.is_store_staff(store_id));
grant select on public.order_adjustments to authenticated;
create trigger audit_order_adjustments after insert or update or delete on public.order_adjustments
  for each row execute function app.audit();

create function public.city_change_subtotal(order_id uuid, new_subtotal_cents integer, reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  o public.orders;
  why text := left(trim(coalesce(reason, '')), 200);
  new_total int;
  new_commission int;
  new_cashback int;
  before public.orders;
begin
  select * into o from public.orders x where x.id = city_change_subtotal.order_id for update;
  if o.id is null then raise exception 'Pedido não encontrado'; end if;
  perform app.require_city_staff(o.city_id);
  if char_length(why) < 3 then raise exception 'Informe o motivo da alteração'; end if;
  if new_subtotal_cents is null or new_subtotal_cents < 0 or new_subtotal_cents > 100000000 then
    raise exception 'Informe o novo valor dos produtos';
  end if;
  if o.status in ('entregue', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado') then
    raise exception 'Este pedido já foi encerrado';
  end if;
  if o.payment_method in ('pix_online', 'cartao_online') then
    raise exception 'Pedido pago pelo app não pode ter o valor alterado';
  end if;
  if o.source = 'reenvio' then raise exception 'Reenvio de item não tem valor para alterar'; end if;
  if new_subtotal_cents = o.subtotal_cents then raise exception 'O valor novo é igual ao atual'; end if;

  new_total := new_subtotal_cents + o.delivery_fee_cents + o.service_fee_cents - o.discount_cents - o.cashback_used_cents;
  if new_total < 0 or new_subtotal_cents < o.discount_store_cents then
    raise exception 'O valor novo fica menor que o desconto do pedido';
  end if;

  -- mesma proporção que o pedido já tinha (a comissão é copiada no pedido na hora da compra)
  if o.subtotal_cents > 0 then
    new_commission := round(new_subtotal_cents::numeric * o.commission_cents / o.subtotal_cents)::int;
    new_cashback := round(new_subtotal_cents::numeric * o.cashback_earn_cents / o.subtotal_cents)::int;
  else
    new_commission := round(new_subtotal_cents
      * (select app.commission_bp_for(s, o.source) from public.stores s where s.id = o.store_id) / 10000.0)::int;
    new_cashback := o.cashback_earn_cents;
  end if;

  before := o;
  perform app.as_server();
  update public.orders x
  set subtotal_cents = new_subtotal_cents, total_cents = new_total,
      commission_cents = new_commission, cashback_earn_cents = new_cashback,
      -- troco combinado que não cobre mais o total deixa de valer
      change_for_cents = case when x.change_for_cents is not null and x.change_for_cents < new_total then null else x.change_for_cents end
  where x.id = o.id
  returning * into o;

  -- pedido lançado tem uma linha só ("Pedido por telefone/WhatsApp"): ela acompanha o valor novo
  if o.source in ('lancado_cidade', 'lancado_loja') and (select count(*) from public.order_items i where i.order_id = o.id) = 1 then
    update public.order_items i set unit_price_cents = o.subtotal_cents, total_cents = o.subtotal_cents
    where i.order_id = o.id and i.product_id is null and i.quantity = 1;
  end if;

  update public.payments p set amount_cents = o.total_cents, split = app.order_split(o)
  where p.order_id = o.id and p.status in ('pendente', 'confirmado');

  insert into public.order_adjustments (order_id, city_id, store_id, old_subtotal_cents, new_subtotal_cents,
    old_total_cents, new_total_cents, old_commission_cents, new_commission_cents, reason, created_by)
  values (o.id, o.city_id, o.store_id, before.subtotal_cents, o.subtotal_cents, before.total_cents, o.total_cents,
          before.commission_cents, o.commission_cents, why, (select auth.uid()));

  insert into public.order_events (order_id, status, by_profile, note)
  values (o.id, o.status, (select auth.uid()),
          'Valor dos produtos alterado de ' || app.brl(before.subtotal_cents) || ' para ' || app.brl(o.subtotal_cents) || ': ' || why);

  return jsonb_build_object('order_id', o.id, 'subtotal_cents', o.subtotal_cents, 'total_cents', o.total_cents,
                            'old_subtotal_cents', before.subtotal_cents, 'old_total_cents', before.total_cents);
end $$;
revoke all on function public.city_change_subtotal(uuid, integer, text) from public, anon;
grant execute on function public.city_change_subtotal(uuid, integer, text) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- 2) Entrar no painel de qualquer loja
-- A central abre uma "visita" de 2 horas a uma loja da cidade. Enquanto a visita vale, a pessoa é tratada como
-- funcionário da loja com todas as telas (nunca como dono: Equipe e chave Pix continuam só do dono).
-- Cada entrada fica gravada em store_visits e no audit_log.

create table public.store_visits (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  city_id uuid not null references public.cities (id),
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ended_at timestamptz,
  check (expires_at > started_at)
);
create index store_visits_open_idx on public.store_visits (profile_id, store_id) where ended_at is null;
create index store_visits_city_idx on public.store_visits (city_id, started_at desc);
create index store_visits_store_idx on public.store_visits (store_id, started_at desc);
comment on table public.store_visits is 'Entradas da central no painel de uma loja. Escrita só por public.city_enter_store e public.city_leave_store.';

alter table public.store_visits enable row level security;
alter table public.store_visits force row level security;
create policy store_visits_select on public.store_visits for select to authenticated
  using (profile_id = (select auth.uid()) or app.is_city_admin(city_id) or app.is_store_owner(store_id));
grant select on public.store_visits to authenticated;

-- A visita só vale enquanto a pessoa continua sendo da central daquela cidade
create function app.visiting_store(s uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.store_visits v
    where v.profile_id = (select auth.uid()) and v.store_id = s and v.ended_at is null and v.expires_at > now()
      and app.is_city_staff(v.city_id));
$$;
revoke all on function app.visiting_store(uuid) from public;
grant execute on function app.visiting_store(uuid) to authenticated;

create or replace function app.is_store_staff(s uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles
    where profile_id = (select auth.uid()) and store_id = s and role in ('loja_dono', 'loja_funcionario')
  ) or app.visiting_store(s);
$$;

create or replace function app.store_can(s uuid, screen text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles r
    where r.profile_id = (select auth.uid()) and r.store_id = s
      and (r.role = 'loja_dono' or (r.role = 'loja_funcionario' and screen = any (r.permissions)))
  ) or app.visiting_store(s);
$$;

create function public.city_enter_store(store_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  st public.stores;
  v public.store_visits;
begin
  select * into st from public.stores s where s.id = city_enter_store.store_id;
  if st.id is null then raise exception 'Loja não encontrada'; end if;
  perform app.require_city_staff(st.city_id);
  -- uma loja por vez: a visita anterior desta pessoa termina
  update public.store_visits x set ended_at = now()
  where x.profile_id = (select auth.uid()) and x.ended_at is null;
  insert into public.store_visits (profile_id, store_id, city_id, expires_at)
  values ((select auth.uid()), st.id, st.city_id, now() + interval '2 hours')
  returning * into v;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, after)
  values (st.city_id, (select auth.uid()), 'stores', st.id::text, 'entrar_na_loja',
          jsonb_build_object('visit_id', v.id, 'store', st.name, 'expires_at', v.expires_at));
  return jsonb_build_object('visit_id', v.id, 'store_id', st.id, 'expires_at', v.expires_at);
end $$;
revoke all on function public.city_enter_store(uuid) from public, anon;
grant execute on function public.city_enter_store(uuid) to authenticated;

create function public.city_leave_store()
returns void language sql volatile security definer set search_path = '' as $$
  update public.store_visits x set ended_at = now()
  where x.profile_id = (select auth.uid()) and x.ended_at is null;
$$;
revoke all on function public.city_leave_store() from public, anon;
grant execute on function public.city_leave_store() to authenticated;

-- Loja que a pessoa está visitando agora (nulo = nenhuma). O painel da loja usa para abrir a loja certa.
create function public.my_store_visit()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('visit_id', v.id, 'expires_at', v.expires_at,
           'store', jsonb_build_object('id', s.id, 'name', s.name, 'is_open', s.is_open, 'paused_until', s.paused_until,
                                       'logo_url', s.logo_url, 'city_id', s.city_id))
  from public.store_visits v join public.stores s on s.id = v.store_id
  where v.profile_id = (select auth.uid()) and v.ended_at is null and v.expires_at > now() and app.is_city_staff(v.city_id)
  order by v.started_at desc limit 1;
$$;
revoke all on function public.my_store_visit() from public, anon;
grant execute on function public.my_store_visit() to authenticated;
