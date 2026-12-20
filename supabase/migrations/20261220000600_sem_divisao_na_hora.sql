-- Decisão do Danilo (20/12): a loja não recebe na hora do pagamento em nenhum gateway.
-- Todo o valor pago no app entra na conta da operação (gestor da cidade) e a loja recebe só no repasse.
--
-- Pagamentos novos não guardam mais a carteira da loja; a função de cobrança não manda divisão ao Asaas.
-- Pagamentos antigos que saíram com a carteira da loja (divisão feita na hora) continuam contando como já pagos.

create or replace function app.payments_set_gateway()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select app.city_payment_gateway(o.city_id) into new.gateway from public.orders o where o.id = new.order_id;
  new.gateway := coalesce(new.gateway, 'asaas');
  if jsonb_typeof(new.split) = 'object' then
    new.split := new.split - 'store_wallet';
  end if;
  return new;
end $$;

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
             case when d.payment_method in ('pix_online', 'cartao_online') then
                    case when (select nullif(p.split->>'store_wallet', '') from public.payments p where p.order_id = d.id) is not null
                         then (d.split->>'store_cents')::int else 0 end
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
