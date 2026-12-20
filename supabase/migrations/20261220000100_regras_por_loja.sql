-- Respostas do Reinaldo e do Danilo (20/12): regras financeiras negociadas loja a loja.
--   1. Comissão por origem do pedido: app e lançado (já existiam). Comanda e mesas ficam fora do app novo.
--   2. Taxa "Não atendido": cobrada da loja quando o entregador já buscou o pedido e a loja cancela
--      (a central registra o cancelamento a pedido da loja). O entregador que já coletou recebe a corrida.
--   3. Prazo de repasse escolhido pela loja: semanal (padrão), quinzenal (1 a 15 e 16 ao fim do mês)
--      ou mensal (mês cheio).

alter table public.stores
  add column unattended_fee_cents integer not null default 50 check (unattended_fee_cents >= 0),
  add column payout_frequency text not null default 'semanal' check (payout_frequency in ('semanal', 'quinzenal', 'mensal'));
comment on column public.stores.unattended_fee_cents is
  'Taxa "Não atendido", em centavos: cobrada da loja quando o entregador já buscou o pedido e a loja cancela. Negociada na parceria.';
comment on column public.stores.payout_frequency is
  'De quanto em quanto tempo o repasse da loja fecha: semanal (segunda a domingo), quinzenal (1 a 15 e 16 ao fim) ou mensal.';

alter table public.orders
  add column unattended_fee_cents integer not null default 0 check (unattended_fee_cents >= 0);
comment on column public.orders.unattended_fee_cents is
  'Taxa "Não atendido" cobrada da loja neste pedido (cópia do valor da loja no momento do cancelamento).';

-- ---------------------------------------------------------------------------
-- 1. Quem altera o quê
-- ---------------------------------------------------------------------------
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

-- O entregador que já coletou recebe a corrida, mesmo com o pedido cancelado depois
create or replace function app.orders_cancelled_after_pickup()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  wk date := app.week_of(now());
begin
  if old.status <> 'coletado' or new.status not in ('cancelado_loja', 'cancelado_sistema') or new.partner_id is null then
    return null;
  end if;
  insert into public.wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, order_id, week, ref)
  values (new.city_id, 'parceiro', new.partner_id, 'entrega', coalesce(new.partner_amount_cents, 0) - new.partner_bonus_cents, new.id, wk, 'entrega:' || new.id)
  on conflict do nothing;
  if new.partner_bonus_cents > 0 then
    insert into public.wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, order_id, week, ref)
    values (new.city_id, 'parceiro', new.partner_id, 'bonus', new.partner_bonus_cents, new.id, wk, 'bonus:' || new.id)
    on conflict do nothing;
  end if;
  return null;
end $$;
create trigger orders_cancelled_after_pickup after update of status on public.orders
  for each row execute function app.orders_cancelled_after_pickup();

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

-- ---------------------------------------------------------------------------
-- 3. Fechamento por período: semanal, quinzenal ou mensal
-- ---------------------------------------------------------------------------
-- payouts.week guarda o primeiro dia do período; period_end, o último.
alter table public.payouts add column period_end date;
update public.payouts set period_end = week + 6;
alter table public.payouts alter column period_end set not null;
alter table public.payouts add constraint payouts_period_check check (period_end >= week);

-- Período da loja que FECHA dentro da semana que começa em wk (nenhuma linha se não fecha nenhum)
create or replace function app.payout_period_closing(freq text, wk date)
returns table (p_start date, p_end date) language sql immutable set search_path = '' as $$
  with days as (select d::date as d from generate_series(wk, wk + 6, interval '1 day') d),
  ends as (
    select d,
           d = (date_trunc('month', d) + interval '1 month - 1 day')::date as month_end,
           extract(day from d) = 15 as mid
    from days)
  select case when freq = 'semanal' then wk
              when freq = 'quinzenal' and e.mid then date_trunc('month', e.d)::date
              when freq = 'quinzenal' then (date_trunc('month', e.d) + interval '15 days')::date
              else date_trunc('month', e.d)::date end,
         case when freq = 'semanal' then wk + 6 else e.d end
  from (select * from ends where (freq = 'semanal' and d = wk)
                             or (freq = 'quinzenal' and (mid or month_end))
                             or (freq = 'mensal' and month_end)
        order by d limit 1) e;
$$;

create or replace function app.close_week(city uuid, wk date)
returns integer language plpgsql security definer set search_path = '' as $$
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
             case when d.payment_method in ('pix_online', 'cartao_online') then (d.split->>'store_cents')::int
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
    )
    select count(w.id) as orders,
           coalesce(sum(case when w.payment_method in ('pix_online', 'cartao_online') then w.total_cents else 0 end), 0) as online_cents,
           coalesce(sum(case when w.payment_method not in ('pix_online', 'cartao_online') and (w.payment_method in ('cartao_entrega', 'pix_loja') or w.type = 'retirada')
                    then w.total_cents else 0 end), 0) as store_collected_cents,
           coalesce(sum(case when w.payment_method = 'dinheiro_entrega' and w.type = 'entrega' then w.total_cents else 0 end), 0) as partner_collected_cents,
           coalesce(sum(w.commission_cents), 0) as commission_cents,
           (select f.unattended_orders from fees f) as unattended_orders,
           (select f.unattended_fee_cents from fees f) as unattended_fee_cents,
           coalesce(sum(w.share - w.already), 0) - (select f.unattended_fee_cents from fees f) as balance
    into rec
    from in_period w;

    if rec.orders = 0 and rec.unattended_orders = 0 then
      delete from public.payouts p where p.owner_type = 'loja' and p.owner_id = st.id and p.week = per.p_start
        and p.status = 'aguardando_conferencia';
      continue;
    end if;

    insert into public.payouts (city_id, owner_type, owner_id, week, period_end, amount_cents, details)
    values (city, 'loja', st.id, per.p_start, per.p_end, rec.balance, jsonb_build_object(
      'orders', rec.orders, 'online_cents', rec.online_cents, 'store_collected_cents', rec.store_collected_cents,
      'partner_collected_cents', rec.partner_collected_cents, 'commission_cents', rec.commission_cents,
      'unattended_orders', rec.unattended_orders, 'unattended_fee_cents', rec.unattended_fee_cents))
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
end $$;

-- Repasses que fecham em uma semana (recalcula o que ainda não foi pago)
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
        'status', p.status, 'paid_at', p.paid_at, 'details', p.details, 'payout_frequency', s.payout_frequency,
        'period_start', p.week, 'period_end', p.period_end) order by s.name), '[]')
      from public.payouts p join public.stores s on s.id = p.owner_id
      where p.city_id = city and p.owner_type = 'loja' and p.period_end between wk and wk + 6),
    'partners', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(pf.full_name, 'Entregador'), 'pix_key', pa.pix_key,
        'amount_cents', p.amount_cents, 'status', p.status, 'paid_at', p.paid_at, 'details', p.details) order by pf.full_name), '[]')
      from public.payouts p join public.partners pa on pa.id = p.owner_id join public.profiles pf on pf.id = pa.id
      where p.city_id = city and p.owner_type = 'parceiro' and p.week = wk),
    'commission_cents', (select coalesce(sum(o.commission_cents), 0) from public.orders o
      where o.city_id = city and o.status = 'entregue' and app.week_of(app.status_at(o.id, 'entregue')) = wk));
end $$;
