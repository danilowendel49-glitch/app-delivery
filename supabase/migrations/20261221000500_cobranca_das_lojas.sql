-- Cobrança das lojas (Danilo, 20/12). Cobrança é o fechamento da loja com saldo negativo: a loja ficou
-- com mais dinheiro do que era dela e deve a diferença à operação. O prazo é o do repasse da loja:
-- semanal vence na segunda-feira seguinte, quinzenal no dia 15 e no fim do mês, mensal no fim do mês.
-- Sem multa e sem juros. No dia do vencimento a loja é avisada; no dia seguinte, se a cobrança não foi
-- recebida, a loja é bloqueada sozinha. Quando a central marca "recebido", a loja volta sozinha.
-- Como o fechamento roda na madrugada de segunda, a cobrança nunca vence antes do dia em que foi gerada.

alter table public.payouts
  add column due_date date,
  add column warned_at timestamptz;
alter table public.stores
  add column billing_blocked_at timestamptz,
  add column billing_block_prev public.store_status;

create function app.payouts_due_date()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.owner_type = 'loja' and new.due_date is null then
    new.due_date := greatest(
      case when new.period_end - new.week = 6 then new.period_end + 1 else new.period_end end,
      app.sp_day(now()));
  end if;
  return new;
end $$;
create trigger payouts_due_date before insert on public.payouts
  for each row execute function app.payouts_due_date();

-- Fechamentos que já existiam: mesmo cálculo, contando a partir de hoje para ninguém nascer vencido
update public.payouts p
set due_date = greatest(case when p.period_end - p.week = 6 then p.period_end + 1 else p.period_end end, app.sp_day(now()))
where p.owner_type = 'loja' and p.due_date is null;

-- Cobrança em aberto: fechamento de loja negativo que a central ainda não recebeu
create function app.is_open_charge(p public.payouts)
returns boolean language sql immutable set search_path = '' as $$
  select p.owner_type = 'loja' and p.amount_cents < 0 and p.status not in ('recebido', 'pago');
$$;

-- Roda uma vez por dia: avisa no vencimento e bloqueia no dia seguinte ao aviso.
create function app.run_store_billing(today date default app.sp_day(now()))
returns integer language plpgsql security definer set search_path = '' as $$
declare
  n int := 0;
  s record;
begin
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

-- Recebeu (ou o fechamento foi refeito e a dívida sumiu): se a loja estava bloqueada pela cobrança
-- e não deve mais nada vencido, volta sozinha
create function app.payouts_unblock_store()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.owner_type = 'loja' and not app.is_open_charge(new) then
    update public.stores st
    set status = coalesce(st.billing_block_prev, 'ativa'), billing_blocked_at = null, billing_block_prev = null
    where st.id = new.owner_id and st.billing_blocked_at is not null and st.status = 'bloqueada'
      and not exists (select 1 from public.payouts p where p.owner_id = st.id and p.id <> new.id
                        and app.is_open_charge(p) and p.due_date < app.sp_day(now()));
  end if;
  return new;
end $$;
create trigger payouts_unblock_store after update on public.payouts
  for each row execute function app.payouts_unblock_store();

-- Só o servidor mexe nas marcas de cobrança da loja (a equipe da loja e da cidade não)
create function app.stores_billing_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (new.billing_blocked_at is distinct from old.billing_blocked_at or new.billing_block_prev is distinct from old.billing_block_prev)
     and not app.is_server() and pg_trigger_depth() < 2 then
    raise exception 'O bloqueio por cobrança é automático';
  end if;
  -- a central desbloqueou na mão: some a marca do bloqueio automático
  if old.billing_blocked_at is not null and new.status <> 'bloqueada' and new.billing_blocked_at is not distinct from old.billing_blocked_at then
    new.billing_blocked_at := null; new.billing_block_prev := null;
  end if;
  return new;
end $$;
create trigger stores_billing_guard before update on public.stores
  for each row execute function app.stores_billing_guard();

select cron.schedule('cobranca-das-lojas', '20 6 * * *', 'select app.run_store_billing()');

-- Cobranças da cidade para a tela da central (em aberto, vencidas e recebidas)
create function public.city_store_charges(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare today date := app.sp_day(now());
begin
  if not app.is_city_staff(city) then raise exception 'Sem permissão nesta cidade'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'store_id', s.id, 'store', s.name, 'week', p.week, 'period_end', p.period_end, 'frequency', s.payout_frequency,
      'amount_cents', -p.amount_cents, 'status', p.status, 'due_date', p.due_date, 'paid_at', p.paid_at, 'warned_at', p.warned_at,
      'state', case when p.status = 'recebido' then 'recebida' when p.due_date < today then 'vencida' else 'em_aberto' end,
      'store_blocked', s.billing_blocked_at is not null) order by p.due_date desc, s.name), '[]')
    from public.payouts p join public.stores s on s.id = p.owner_id
    where p.city_id = city and p.owner_type = 'loja' and p.amount_cents < 0 and p.status <> 'pago'
      and p.week >= today - 180);
end $$;
revoke all on function public.city_store_charges(uuid) from public, anon;
grant execute on function public.city_store_charges(uuid) to authenticated;

-- Cobranças por cidade para o painel da rede
create function public.network_charges()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare today date := app.sp_day(now());
begin
  if not app.is_network_admin() then raise exception 'Só a conta da rede acessa o painel da rede'; end if;
  return (select coalesce(jsonb_agg(x order by x.name), '[]') from (
    select c.id as city_id, c.name,
      (select count(*) from public.payouts p where p.city_id = c.id and app.is_open_charge(p) and p.due_date >= today) as open,
      (select coalesce(-sum(p.amount_cents), 0) from public.payouts p where p.city_id = c.id and app.is_open_charge(p) and p.due_date >= today) as open_cents,
      (select count(*) from public.payouts p where p.city_id = c.id and app.is_open_charge(p) and p.due_date < today) as overdue,
      (select coalesce(-sum(p.amount_cents), 0) from public.payouts p where p.city_id = c.id and app.is_open_charge(p) and p.due_date < today) as overdue_cents,
      (select count(*) from public.stores s where s.city_id = c.id and s.billing_blocked_at is not null) as blocked_stores
    from public.cities c) x);
end $$;
revoke all on function public.network_charges() from public, anon;
grant execute on function public.network_charges() to authenticated;
