-- Aba Pagamentos da cidade (pedido do Danilo, 23/12):
-- 1) o franqueado escolhe o gateway do pagamento online da cidade (Mercado Pago ou Asaas);
-- 2) maquininhas da cidade: operadora, formas aceitas (crédito, débito, Pix na maquininha) e a taxa
--    de cada forma, só para controle (não desconta de ninguém);
-- 3) por loja, com quem fica o dinheiro recebido na entrega: com a loja (como sempre foi) ou com o
--    franqueado. Separado para dinheiro em espécie e para maquininha. Com o franqueado, a loja recebe a
--    parte dela no repasse, igual ao pagamento online. Vale para os pedidos feitos depois da troca.
-- 4) o cliente escolhe crédito, débito ou Pix na maquininha (quando a cidade cadastrou maquininha).

-- ---------------------------------------------------------------------------
-- 1) Gateway: o franqueado da cidade (ou a rede) escolhe
-- ---------------------------------------------------------------------------
create or replace function app.cities_gateway_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.rules->>'payment_gateway', 'asaas') is distinct from coalesce(old.rules->>'payment_gateway', 'asaas') then
    if not app.is_server() and not app.is_network_admin() and not app.is_city_admin(old.id) then
      raise exception 'Só o franqueado da cidade ou a rede escolhem o gateway de pagamento';
    end if;
    if coalesce(new.rules->>'payment_gateway', 'asaas') not in ('asaas', 'mercado_pago') then
      raise exception 'Gateway de pagamento desconhecido';
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 2) Tela nova da cidade: Pagamentos (o franqueado pode liberar para um subgerente)
-- ---------------------------------------------------------------------------
create or replace function app.city_screens() returns text[]
language sql immutable set search_path = '' as $$
  select array['mapa', 'saude', 'dashboard', 'relatorios', 'pessoas', 'lojas', 'avisos', 'clientes', 'avaliacoes', 'suporte',
               'caixa', 'repasses', 'notas', 'marketing', 'premios', 'fidelidade', 'pico', 'taxas', 'pagamentos'];
$$;

-- ---------------------------------------------------------------------------
-- 3) Maquininhas da cidade
-- ---------------------------------------------------------------------------
create table public.city_card_machines (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  operator text not null check (operator in ('stone', 'ton', 'pagbank', 'mercado_pago', 'cielo', 'rede', 'getnet', 'sumup', 'infinitepay', 'outra')),
  label text not null check (length(btrim(label)) between 1 and 60),
  serial text check (serial is null or length(serial) <= 60),
  accepts_credit boolean not null default true,
  accepts_debit boolean not null default true,
  accepts_pix boolean not null default false,
  -- taxa em centésimos de por cento (199 = 1,99%)
  credit_bp integer not null default 0 check (credit_bp between 0 and 2000),
  debit_bp integer not null default 0 check (debit_bp between 0 and 2000),
  pix_bp integer not null default 0 check (pix_bp between 0 and 2000),
  is_default boolean not null default false,
  active boolean not null default true,
  notes text check (notes is null or length(notes) <= 300),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (accepts_credit or accepts_debit or accepts_pix)
);
comment on table public.city_card_machines is
  'Maquininhas de cartão da cidade (do franqueado). Taxas só para controle. A padrão é usada para estimar as taxas do período.';
create index on public.city_card_machines (city_id);
create unique index city_card_machines_one_default on public.city_card_machines (city_id) where is_default and active;

alter table public.city_card_machines enable row level security;
create policy city_card_machines_select on public.city_card_machines for select to authenticated
  using (app.city_can(city_id, 'pagamentos'));
-- gravação só pelas funções abaixo
revoke insert, update, delete on public.city_card_machines from anon, authenticated;

create function public.city_save_card_machine(city uuid, machine jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  mid uuid := nullif(machine->>'id', '')::uuid;
  first boolean;
  want_default boolean := coalesce((machine->>'is_default')::boolean, false);
  want_active boolean := coalesce((machine->>'active')::boolean, true);
begin
  perform app.require_city_screen(city, 'pagamentos');
  if mid is not null and not exists (select 1 from public.city_card_machines m where m.id = mid and m.city_id = city) then
    raise exception 'Maquininha não encontrada nesta cidade';
  end if;
  -- a primeira maquininha ativa vira a padrão
  select not exists (select 1 from public.city_card_machines m where m.city_id = city and m.active and m.id is distinct from mid) into first;
  if first and want_active then want_default := true; end if;
  if want_default and want_active then
    update public.city_card_machines m set is_default = false, updated_at = now()
    where m.city_id = city and m.is_default and m.id is distinct from mid;
  end if;
  if mid is null then
    insert into public.city_card_machines (city_id, operator, label, serial, accepts_credit, accepts_debit, accepts_pix,
                                           credit_bp, debit_bp, pix_bp, is_default, active, notes, created_by)
    values (city, machine->>'operator', btrim(machine->>'label'), nullif(btrim(coalesce(machine->>'serial', '')), ''),
            coalesce((machine->>'accepts_credit')::boolean, true), coalesce((machine->>'accepts_debit')::boolean, true),
            coalesce((machine->>'accepts_pix')::boolean, false),
            coalesce((machine->>'credit_bp')::int, 0), coalesce((machine->>'debit_bp')::int, 0), coalesce((machine->>'pix_bp')::int, 0),
            want_default and want_active, want_active, nullif(btrim(coalesce(machine->>'notes', '')), ''), (select auth.uid()))
    returning id into mid;
  else
    update public.city_card_machines m set
      operator = machine->>'operator', label = btrim(machine->>'label'), serial = nullif(btrim(coalesce(machine->>'serial', '')), ''),
      accepts_credit = coalesce((machine->>'accepts_credit')::boolean, true), accepts_debit = coalesce((machine->>'accepts_debit')::boolean, true),
      accepts_pix = coalesce((machine->>'accepts_pix')::boolean, false),
      credit_bp = coalesce((machine->>'credit_bp')::int, 0), debit_bp = coalesce((machine->>'debit_bp')::int, 0), pix_bp = coalesce((machine->>'pix_bp')::int, 0),
      is_default = want_default and want_active, active = want_active, notes = nullif(btrim(coalesce(machine->>'notes', '')), ''), updated_at = now()
    where m.id = mid;
  end if;
  -- se a padrão foi desligada, a ativa mais antiga vira a padrão
  if not exists (select 1 from public.city_card_machines m where m.city_id = city and m.active and m.is_default) then
    update public.city_card_machines m set is_default = true, updated_at = now()
    where m.id = (select m2.id from public.city_card_machines m2 where m2.city_id = city and m2.active order by m2.created_at limit 1);
  end if;
  return mid;
end $$;

create function public.city_remove_card_machine(machine uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c uuid;
begin
  select m.city_id into c from public.city_card_machines m where m.id = machine;
  if c is null then raise exception 'Maquininha não encontrada'; end if;
  perform app.require_city_screen(c, 'pagamentos');
  delete from public.city_card_machines m where m.id = machine;
  if not exists (select 1 from public.city_card_machines m where m.city_id = c and m.active and m.is_default) then
    update public.city_card_machines m set is_default = true, updated_at = now()
    where m.id = (select m2.id from public.city_card_machines m2 where m2.city_id = c and m2.active order by m2.created_at limit 1);
  end if;
end $$;

-- Formas da maquininha que o cliente pode escolher numa loja (vazio = a cidade não cadastrou maquininha)
create function public.card_kinds_for_store(store uuid)
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_remove(array[
           case when bool_or(m.accepts_credit) then 'credito' end,
           case when bool_or(m.accepts_debit) then 'debito' end,
           case when bool_or(m.accepts_pix) then 'pix' end], null), '{}')
  from public.city_card_machines m join public.stores s on s.city_id = m.city_id
  where s.id = store and m.active;
$$;

-- ---------------------------------------------------------------------------
-- 4) Com quem fica o dinheiro recebido na entrega, por loja
-- ---------------------------------------------------------------------------
alter table public.stores
  add column cash_held_by text not null default 'loja' check (cash_held_by in ('loja', 'operacao')),
  add column card_held_by text not null default 'loja' check (card_held_by in ('loja', 'operacao'));
comment on column public.stores.cash_held_by is
  'Dinheiro em espécie recebido pelo entregador do app: fica com a loja (padrão) ou com o franqueado (operacao). Só o franqueado altera.';
comment on column public.stores.card_held_by is
  'Maquininha na entrega pelo entregador do app: o valor fica com a loja (padrão) ou com o franqueado (operacao). Só o franqueado altera.';
-- Coluna nova em stores: refaz a lista de colunas reservadas (regra do projeto)
select app.hide_columns('public.stores', array['commission_bp', 'launched_commission_bp', 'unattended_fee_cents',
  'pix_key', 'document', 'gateway_account_id', 'review_note', 'billing_block_prev']);

create function app.stores_holder_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_server() and not app.is_city_admin(old.city_id) and (
       new.cash_held_by is distinct from old.cash_held_by or new.card_held_by is distinct from old.card_held_by) then
    raise exception 'Com quem fica o dinheiro da entrega só o franqueado da cidade altera';
  end if;
  return new;
end $$;
create trigger stores_holder_guard before update of cash_held_by, card_held_by on public.stores
  for each row execute function app.stores_holder_guard();
revoke all on function app.stores_holder_guard() from public, anon, authenticated;

-- Aplica a mesma escolha a todas as lojas da cidade (null = não muda aquele item)
create function public.city_set_all_holders(city uuid, cash text, card text)
returns integer language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not app.is_city_admin(city) then raise exception 'Só o franqueado da cidade altera com quem fica o dinheiro'; end if;
  if (cash is not null and cash not in ('loja', 'operacao')) or (card is not null and card not in ('loja', 'operacao')) then
    raise exception 'Escolha loja ou franqueado';
  end if;
  update public.stores s set cash_held_by = coalesce(cash, s.cash_held_by), card_held_by = coalesce(card, s.card_held_by)
  where s.city_id = city and (s.cash_held_by is distinct from coalesce(cash, s.cash_held_by) or s.card_held_by is distinct from coalesce(card, s.card_held_by));
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- 5) No pedido: com quem fica (copiado na compra) e a forma da maquininha
-- ---------------------------------------------------------------------------
alter table public.orders
  add column on_delivery_holder text check (on_delivery_holder in ('loja', 'operacao')),
  add column card_kind text check (card_kind in ('credito', 'debito', 'pix')),
  add constraint orders_card_kind_only_machine check (card_kind is null or payment_method = 'cartao_entrega');
comment on column public.orders.on_delivery_holder is
  'Cópia, na compra, de com quem fica o dinheiro ou a maquininha recebidos na entrega (loja ou operacao). Só o banco grava.';
comment on column public.orders.card_kind is 'Maquininha na entrega: crédito, débito ou Pix na maquininha (escolha do cliente).';
-- Coluna nova em orders: refaz a lista de colunas reservadas (regra do projeto)
select app.hide_columns('public.orders', array['delivery_code']);

-- Quem recebeu o dinheiro do pedido: operacao (online ou entrega com o franqueado) ou loja
create function app.order_collector(method public.payment_method, otype public.order_type, own boolean, holder text)
returns text language sql immutable set search_path = '' as $$
  select case when method in ('pix_online', 'cartao_online') then 'operacao'
              when otype <> 'entrega' or coalesce(own, false) or method = 'pix_loja' then 'loja'
              else coalesce(holder, 'loja') end;
$$;
revoke execute on function app.order_collector(public.payment_method, public.order_type, boolean, text) from public, anon;
grant execute on function app.order_collector(public.payment_method, public.order_type, boolean, text) to authenticated;

create function app.orders_on_delivery_holder()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    select case new.payment_method when 'dinheiro_entrega' then s.cash_held_by when 'cartao_entrega' then s.card_held_by end
      into new.on_delivery_holder
    from public.stores s where s.id = new.store_id;
  elsif new.payment_method is distinct from old.payment_method then
    -- trocou a forma de pagamento: vale a regra da loja de agora para a forma nova
    select case new.payment_method when 'dinheiro_entrega' then s.cash_held_by when 'cartao_entrega' then s.card_held_by end
      into new.on_delivery_holder
    from public.stores s where s.id = new.store_id;
  elsif new.on_delivery_holder is distinct from old.on_delivery_holder and not app.is_server() then
    raise exception 'Com quem fica o dinheiro do pedido não muda depois da compra';
  end if;
  if new.payment_method <> 'cartao_entrega' then new.card_kind := null; end if;
  return new;
end $$;
create trigger orders_on_delivery_holder before insert or update of payment_method, on_delivery_holder, card_kind on public.orders
  for each row execute function app.orders_on_delivery_holder();
revoke all on function app.orders_on_delivery_holder() from public, anon, authenticated;

-- O cliente escolhe crédito, débito ou Pix na maquininha logo depois de fazer o pedido
create function public.set_order_card_kind(order_id uuid, kind text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
begin
  select * into o from public.orders x where x.id = order_id for update;
  if o.id is null or o.customer_id is distinct from (select auth.uid()) then raise exception 'Pedido não encontrado'; end if;
  if o.payment_method <> 'cartao_entrega' then raise exception 'Este pedido não é na maquininha'; end if;
  if o.status in ('coletado', 'entregue') or o.status::text like 'cancelado%' then
    raise exception 'Não dá mais para trocar a forma da maquininha';
  end if;
  if kind is not null and not (kind = any (public.card_kinds_for_store(o.store_id))) then
    raise exception 'Esta forma não está disponível na maquininha desta cidade';
  end if;
  update public.orders x set card_kind = kind where x.id = o.id;
end $$;

-- ---------------------------------------------------------------------------
-- 6) Tela Pagamentos: tudo de uma vez
-- ---------------------------------------------------------------------------
create function public.city_payments(city uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_city_screen(city, 'pagamentos');
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'Escolha um período de até 62 dias';
  end if;
  return jsonb_build_object(
    'gateway', app.city_payment_gateway(city),
    'is_admin', app.is_city_admin(city),
    'machines', coalesce((select jsonb_agg(to_jsonb(m) - 'created_by' order by m.active desc, m.is_default desc, m.created_at)
                          from public.city_card_machines m where m.city_id = city), '[]'),
    'stores', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'cash_held_by', s.cash_held_by,
                          'card_held_by', s.card_held_by, 'accepts_cash', 'dinheiro_entrega' = any (s.payment_methods),
                          'accepts_card', 'cartao_entrega' = any (s.payment_methods)) order by s.name)
                        from public.stores s where s.city_id = city), '[]'),
    -- pedidos entregues no período pagos na entrega pelo entregador do app, por quem ficou e por forma
    'on_delivery', coalesce((select jsonb_agg(t) from (
        select o.payment_method, app.order_collector(o.payment_method, o.type, o.own_delivery, o.on_delivery_holder) as collector,
               o.card_kind, count(*) as orders, sum(o.total_cents)::bigint as total_cents
        from public.orders o
        cross join lateral (select app.sp_day(app.status_at(o.id, 'entregue')) as day) x
        where o.city_id = city and o.status = 'entregue' and o.payment_method in ('dinheiro_entrega', 'cartao_entrega')
          and o.created_at >= (p_from - 2)::timestamp at time zone 'America/Sao_Paulo'
          and x.day between p_from and p_to
        group by 1, 2, 3) t), '[]'));
end $$;

do $$
declare f text;
begin
  foreach f in array array['city_save_card_machine(uuid, jsonb)', 'city_remove_card_machine(uuid)', 'city_set_all_holders(uuid, text, text)',
                           'set_order_card_kind(uuid, text)', 'city_payments(uuid, date, date)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke execute on function public.card_kinds_for_store(uuid) from public;
grant execute on function public.card_kinds_for_store(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7) Repasse da loja: o que ficou com o franqueado entra no repasse, como o online
-- ---------------------------------------------------------------------------
create or replace function app.close_week_base(city uuid, wk date)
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
                  when app.order_collector(d.payment_method, d.type, d.own_delivery, d.on_delivery_holder) = 'loja' and (d.payment_method in ('cartao_entrega', 'pix_loja') or d.type = 'retirada' or d.own_delivery) then d.total_cents
                  else 0 end as already,
             app.order_collector(d.payment_method, d.type, d.own_delivery, d.on_delivery_holder) as collector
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
           coalesce(sum(case when w.payment_method not in ('pix_online', 'cartao_online') and w.collector = 'loja' and (w.payment_method in ('cartao_entrega', 'pix_loja') or w.type = 'retirada' or w.own_delivery)
                    then w.total_cents else 0 end), 0) as store_collected_cents,
           coalesce(sum(case when w.payment_method = 'cartao_entrega' and w.collector = 'operacao' then w.total_cents else 0 end), 0) as operation_card_cents,
           coalesce(sum(case when w.payment_method = 'dinheiro_entrega' and w.collector = 'operacao' then w.total_cents else 0 end), 0) as operation_cash_cents,
           coalesce(sum(case when w.payment_method = 'dinheiro_entrega' and w.type = 'entrega' and not w.own_delivery then w.total_cents else 0 end), 0) as partner_collected_cents,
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
      'partner_collected_cents', rec.partner_collected_cents,
      'operation_card_cents', rec.operation_card_cents, 'operation_cash_cents', rec.operation_cash_cents, 'commission_cents', rec.commission_cents, 'free_delivery_cents', rec.free_delivery_cents,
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

create or replace function app.close_week(city uuid, wk date)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  n := app.close_week_base(city, wk);
  update public.payouts p
  set details = p.details || (
    select jsonb_build_object(
      'cash_returned_cents', coalesce(sum(w.amount_cents) filter (where w.kind = 'dinheiro_entregue'), 0),
      'adjustments_cents', coalesce(sum(w.amount_cents) filter (where w.kind in ('vale', 'bonificacao', 'desconto')), 0))
    from public.wallet_entries w where w.owner_type = 'parceiro' and w.owner_id = p.owner_id and w.week = wk and w.city_id = city)
  where p.city_id = city and p.owner_type = 'parceiro' and p.week = wk and p.status = 'aguardando_conferencia';
  -- O dinheiro que o entregador devolveu à loja (quando fica com ela) conta como já recebido por ela.
  -- Quando fica com o franqueado, a loja recebe a parte dela no repasse, como no pagamento online.
  -- (antes:) O dinheiro que o entregador devolveu fica na loja (produto e entrega): conta como já recebido por ela.
  -- O fechamento base regrava o saldo e os detalhes; se não regravou, o abatimento anterior é desfeito antes.
  update public.payouts p
  set amount_cents = p.amount_cents + coalesce((p.details->>'cash_returned_cents')::int, 0) - r.cents,
      details = p.details || jsonb_build_object('cash_returned_cents', r.cents)
  from (select p2.id, coalesce((select sum(c.returned_cents) from public.cash_checks c join public.orders o on o.id = c.order_id
                 where o.store_id = p2.owner_id and o.status = 'entregue' and app.order_collector(o.payment_method, o.type, o.own_delivery, o.on_delivery_holder) = 'loja'
                   and app.sp_day(app.status_at(o.id, 'entregue')) between p2.week and p2.period_end), 0)::int as cents
        from public.payouts p2
        where p2.city_id = city and p2.owner_type = 'loja' and p2.status = 'aguardando_conferencia'
          and p2.period_end between wk and wk + 6) r
  where p.id = r.id;
  return n;
end $$;

-- Extrato da loja: mostra quando o dinheiro ficou com o franqueado e a forma da maquininha
CREATE OR REPLACE FUNCTION public.store_statement(store uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not app.store_can(store, 'repasses') and not app.is_city_staff(app.store_city(store)) then
    raise exception 'Sem acesso a esta loja';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'Escolha um período de até 62 dias';
  end if;
  return jsonb_build_object(
    'orders', (select coalesce(jsonb_agg(t order by t.day, t.number), '[]') from (
        select o.id, o.number, x.day, o.type, o.payment_method, o.source, o.subtotal_cents, o.delivery_fee_cents,
               o.discount_cents, o.total_cents, o.own_delivery, o.commission_cents, o.discount_store_cents, o.free_delivery_store_cents,
               (app.order_split(o)->>'store_cents')::int as store_cents,
               case when o.payment_method in ('pix_online', 'cartao_online') then 'operacao'
                    when app.order_collector(o.payment_method, o.type, o.own_delivery, o.on_delivery_holder) = 'operacao' then 'franqueado'
                    when o.payment_method in ('cartao_entrega', 'pix_loja') or o.type = 'retirada' or o.own_delivery then 'loja'
                    else 'entregador' end as received_by, o.card_kind
        from public.orders o
        cross join lateral (select app.sp_day(app.status_at(o.id, 'entregue')) as day) x
        where o.store_id = store and o.status = 'entregue' and x.day between p_from and p_to
          -- só olha pedidos que podem ter terminado no período
          and o.created_at >= (p_from - 2)::timestamp at time zone 'America/Sao_Paulo') t),
    'issues', (select coalesce(jsonb_agg(t order by t.created_at), '[]') from (
        select i.id, o.number, i.resolution, i.items, i.refund_cents, i.store_charge_cents, i.created_at
        from public.order_issues i join public.orders o on o.id = i.order_id
        where i.store_id = store and app.sp_day(i.created_at) between p_from and p_to) t),
    'refunds', (select coalesce(jsonb_agg(t order by t.created_at), '[]') from (
        select r.id, o.number, r.amount_cents, r.reason, r.status, r.created_at, (r.issue_id is not null) as item_only
        from public.refunds r join public.payments p on p.id = r.payment_id join public.orders o on o.id = p.order_id
        where o.store_id = store and app.sp_day(r.created_at) between p_from and p_to) t),
    'unattended', (select coalesce(jsonb_agg(t order by t.number), '[]') from (
        select o.number, o.unattended_fee_cents as fee_cents
        from public.orders o
        where o.store_id = store and o.status = 'cancelado_loja' and o.unattended_fee_cents > 0
          and app.sp_day(app.status_at(o.id, 'cancelado_loja')) between p_from and p_to) t));
end $function$;
