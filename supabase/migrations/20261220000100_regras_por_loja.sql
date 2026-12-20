-- Respostas do Reinaldo (20/12): regras financeiras negociadas loja a loja.
--   1. Comissão por origem do pedido: app, lançado e comanda.
--   2. Taxa "Não atendido": cobrada da loja quando o entregador já buscou o pedido e a loja cancela.
--   3. Prazo de repasse escolhido pela loja: semanal (padrão), quinzenal ou mensal.

alter table public.stores
  add column comanda_commission_bp integer check (comanda_commission_bp between 0 and 10000),
  add column unattended_fee_cents integer not null default 50 check (unattended_fee_cents >= 0),
  add column payout_frequency text not null default 'semanal' check (payout_frequency in ('semanal', 'quinzenal', 'mensal'));
comment on column public.stores.comanda_commission_bp is
  'Comissão dos pedidos de comanda, em centésimos de %. Nulo = a mesma comissão do app.';
comment on column public.stores.unattended_fee_cents is
  'Taxa "Não atendido", em centavos: cobrada da loja quando o entregador já buscou o pedido e a loja cancela. Negociada na parceria.';
comment on column public.stores.payout_frequency is
  'De quanto em quanto tempo a loja recebe o repasse. O extrato continua fechando por semana.';

alter table public.orders
  add column unattended_fee_cents integer not null default 0 check (unattended_fee_cents >= 0);
comment on column public.orders.unattended_fee_cents is
  'Taxa "Não atendido" cobrada da loja neste pedido (cópia do valor da loja no momento do cancelamento).';

-- ---------------------------------------------------------------------------
-- 1. Comissão conforme a origem
-- ---------------------------------------------------------------------------
create or replace function app.commission_bp_for(s public.stores, src text)
returns integer language sql immutable set search_path = '' as $$
  select case
    when src = 'app' then s.commission_bp
    when src = 'comanda' then coalesce(s.comanda_commission_bp, s.commission_bp)
    else coalesce(s.launched_commission_bp, s.commission_bp)
  end;
$$;

-- A loja não muda a própria comissão nem a taxa "Não atendido". O prazo de repasse ela escolhe.
create or replace function app.stores_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.city_id <> old.city_id and not app.is_network_admin() and not app.is_server() then
    raise exception 'Só a rede pode mudar a loja de cidade';
  end if;
  if not app.is_server() and not app.is_city_staff(old.city_id) and (
       new.commission_bp <> old.commission_bp or new.status <> old.status
       or new.launched_commission_bp is distinct from old.launched_commission_bp
       or new.comanda_commission_bp is distinct from old.comanda_commission_bp
       or new.unattended_fee_cents <> old.unattended_fee_cents
       or new.gateway_account_id is distinct from old.gateway_account_id or new.rating is distinct from old.rating) then
    raise exception 'Comissão, situação e conta de pagamento da loja só a cidade altera';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Taxa "Não atendido"
-- ---------------------------------------------------------------------------
-- Depois da coleta, o pedido pode ser cancelado "pela loja", mas quem registra é a central.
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
      when 'coletado' then array['entregue', 'cancelado_loja', 'cancelado_sistema']
      else array[]::text[]
    end::public.order_status[])
  end;
$$;

create or replace function app.orders_unattended_fee()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status = 'coletado' and new.status = 'cancelado_loja' then
    if not app.is_server() then
      raise exception 'Depois que o entregador buscou o pedido, só a central cancela';
    end if;
    new.unattended_fee_cents := (select s.unattended_fee_cents from public.stores s where s.id = new.store_id);
  elsif new.unattended_fee_cents <> old.unattended_fee_cents and not app.is_server() then
    raise exception 'Valores do pedido só podem ser alterados pelo servidor';
  end if;
  return new;
end $$;
create trigger orders_unattended_fee before update on public.orders
  for each row execute function app.orders_unattended_fee();

-- A central cancela; quando marca "a pedido da loja", o cancelamento fica na conta da loja
drop function public.city_cancel_order(uuid, text);
create function public.city_cancel_order(order_id uuid, reason text, by_store boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
begin
  select * into o from public.orders where id = order_id for update;
  perform app.require_city_staff(o.city_id);
  if nullif(trim(coalesce(reason, '')), '') is null then raise exception 'Informe o motivo do cancelamento'; end if;
  if o.status in ('entregue', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado') then
    raise exception 'Este pedido já foi encerrado';
  end if;
  perform app.as_server();
  update public.orders
  set status = case when by_store then 'cancelado_loja' else 'cancelado_sistema' end::public.order_status,
      cancel_reason = case when by_store then 'Central, a pedido da loja: ' else 'Central: ' end || left(trim(reason), 200),
      updated_at = now()
  where id = o.id;
end $$;
revoke all on function public.city_cancel_order(uuid, text, boolean) from public, anon;
grant execute on function public.city_cancel_order(uuid, text, boolean) to authenticated;

-- Fechamento da semana: a taxa "Não atendido" entra como desconto no repasse da loja
create or replace function app.close_week(city uuid, wk date)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  n int := 0;
  rec record;
begin
  -- Lojas
  for rec in
    with done as (
      select o.*, app.order_split(o) as split, app.status_at(o.id, 'entregue') as done_at
      from public.orders o where o.city_id = city and o.status = 'entregue'
    ), wk_orders as (
      select d.*, (d.split->>'store_cents')::int as share,
             case when d.payment_method in ('pix_online', 'cartao_online') then (d.split->>'store_cents')::int
                  when d.payment_method in ('cartao_entrega', 'pix_loja') or d.type = 'retirada' then d.total_cents
                  else 0 end as already
      from done d where app.week_of(d.done_at) = wk
    ), sums as (
      select w.store_id, count(*) as orders,
             sum(case when w.payment_method in ('pix_online', 'cartao_online') then w.total_cents else 0 end) as online_cents,
             sum(case when w.payment_method not in ('pix_online', 'cartao_online') and (w.payment_method in ('cartao_entrega', 'pix_loja') or w.type = 'retirada')
                      then w.total_cents else 0 end) as store_collected_cents,
             sum(case when w.payment_method = 'dinheiro_entrega' and w.type = 'entrega' then w.total_cents else 0 end) as partner_collected_cents,
             sum(w.commission_cents) as commission_cents,
             sum(w.share - w.already) as balance
      from wk_orders w group by w.store_id
    ), fees as (
      select o.store_id, count(*) as unattended_orders, sum(o.unattended_fee_cents) as unattended_fee_cents
      from public.orders o
      where o.city_id = city and o.status = 'cancelado_loja' and o.unattended_fee_cents > 0
        and app.week_of(app.status_at(o.id, 'cancelado_loja')) = wk
      group by o.store_id
    )
    select coalesce(s.store_id, f.store_id) as store_id, coalesce(s.orders, 0) as orders,
           coalesce(s.online_cents, 0) as online_cents, coalesce(s.store_collected_cents, 0) as store_collected_cents,
           coalesce(s.partner_collected_cents, 0) as partner_collected_cents, coalesce(s.commission_cents, 0) as commission_cents,
           coalesce(f.unattended_orders, 0) as unattended_orders, coalesce(f.unattended_fee_cents, 0) as unattended_fee_cents,
           coalesce(s.balance, 0) - coalesce(f.unattended_fee_cents, 0) as balance
    from sums s full join fees f on f.store_id = s.store_id
  loop
    insert into public.payouts (city_id, owner_type, owner_id, week, amount_cents, details)
    values (city, 'loja', rec.store_id, wk, rec.balance, jsonb_build_object(
      'orders', rec.orders, 'online_cents', rec.online_cents, 'store_collected_cents', rec.store_collected_cents,
      'partner_collected_cents', rec.partner_collected_cents, 'commission_cents', rec.commission_cents,
      'unattended_orders', rec.unattended_orders, 'unattended_fee_cents', rec.unattended_fee_cents))
    on conflict (owner_type, owner_id, week) do update
      set amount_cents = excluded.amount_cents, details = excluded.details, updated_at = now()
      where public.payouts.status = 'aguardando_conferencia';
    n := n + 1;
  end loop;

  -- Entregadores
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
    insert into public.payouts (city_id, owner_type, owner_id, week, amount_cents, details)
    values (city, 'parceiro', rec.owner_id, wk, rec.balance, jsonb_build_object(
      'deliveries', rec.deliveries, 'fees_cents', coalesce(rec.fees, 0), 'bonus_cents', coalesce(rec.bonus, 0), 'cash_cents', coalesce(rec.cash, 0)))
    on conflict (owner_type, owner_id, week) do update
      set amount_cents = excluded.amount_cents, details = excluded.details, updated_at = now()
      where public.payouts.status = 'aguardando_conferencia';
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Prazo de repasse: a tela de repasses mostra o prazo escolhido por cada loja
-- ---------------------------------------------------------------------------
create or replace function public.city_payouts(city uuid, week date default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  wk date := coalesce(app.week_of(week::timestamp at time zone 'America/Sao_Paulo'), app.week_of(now()) - 7);
begin
  perform app.require_city_staff(city);
  perform app.close_week(city, wk);
  return jsonb_build_object(
    'week', wk,
    'week_end', wk + 6,
    'can_pay', app.is_city_admin(city),
    'stores', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', s.name, 'pix_key', s.pix_key, 'amount_cents', p.amount_cents,
        'status', p.status, 'paid_at', p.paid_at, 'details', p.details, 'payout_frequency', s.payout_frequency) order by s.name), '[]')
      from public.payouts p join public.stores s on s.id = p.owner_id
      where p.city_id = city and p.owner_type = 'loja' and p.week = wk),
    'partners', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(pf.full_name, 'Entregador'), 'pix_key', pa.pix_key,
        'amount_cents', p.amount_cents, 'status', p.status, 'paid_at', p.paid_at, 'details', p.details) order by pf.full_name), '[]')
      from public.payouts p join public.partners pa on pa.id = p.owner_id join public.profiles pf on pf.id = pa.id
      where p.city_id = city and p.owner_type = 'parceiro' and p.week = wk),
    'commission_cents', (select coalesce(sum(o.commission_cents), 0) from public.orders o
      where o.city_id = city and o.status = 'entregue' and app.week_of(app.status_at(o.id, 'entregue')) = wk));
end $$;
