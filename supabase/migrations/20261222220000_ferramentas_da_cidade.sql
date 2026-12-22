-- Lote 10 da conferência final: ferramentas do MD Financeiro que faltavam no app novo.
-- 1) Vales em andamento no app do entregador: quanto falta descontar e em quantas semanas.
-- 2) Contas a pagar da operação da cidade (água, luz, aluguel...), com repetição mensal e aviso de vencimento.
-- 3) Grupos de lojas pagas juntas num mesmo Pix (o mesmo dono com várias lojas, por exemplo).
-- Nada aqui muda valor de pedido, comissão ou repasse: só organiza o que já existe.

-- ---------------------------------------------------------------------------
-- 1) Vales em andamento (entregador)
-- ---------------------------------------------------------------------------
-- "Falta" = parcelas que ainda não entraram em repasse fechado (a mesma regra do cancelamento).
create function public.partner_open_adjustments()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
begin
  if p.id is null then raise exception 'Só para entregadores'; end if;
  return (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from (
    select a.id, a.kind, a.note, a.total_cents, a.installments, a.created_at,
      sum(abs(w.amount_cents))::int as remaining_cents,
      count(*)::int as remaining_installments,
      min(w.week) as next_week
    from public.partner_adjustments a
    join public.wallet_entries w on w.owner_type = 'parceiro' and w.owner_id = a.partner_id
      and w.kind = a.kind and w.ref like 'ajuste:' || a.id || ':%'
    where a.partner_id = p.id and a.canceled_at is null
      and not app.partner_week_locked(a.partner_id, w.week)
    group by a.id) x);
end $$;
revoke all on function public.partner_open_adjustments() from public, anon;
grant execute on function public.partner_open_adjustments() to authenticated;

-- ---------------------------------------------------------------------------
-- 2) Contas a pagar da cidade
-- ---------------------------------------------------------------------------
-- Dinheiro da operação do franqueado: só o franqueado (cidade_admin) e a rede veem e mexem.
create table public.city_bills (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  series_id uuid,                      -- contas que se repetem todo mês têm a mesma série
  description text not null check (char_length(description) between 2 and 120),
  category text not null default 'outros'
    check (category in ('aluguel', 'agua', 'luz', 'internet', 'telefone', 'salarios', 'impostos', 'maquininhas', 'marketing', 'contador', 'outros')),
  source text not null default 'outro'
    check (source in ('mercado_pago', 'stone', 'asaas', 'banco', 'dinheiro', 'outro')),
  amount_cents integer not null check (amount_cents > 0 and amount_cents <= 100000000),
  due_date date not null,
  repeat_monthly boolean not null default false,
  note text check (note is null or char_length(note) <= 300),
  paid_at timestamptz,
  paid_by uuid references public.profiles (id),
  canceled_at timestamptz,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create index on public.city_bills (city_id, due_date);
create unique index city_bills_one_per_month on public.city_bills (series_id, date_trunc('month', due_date::timestamp))
  where series_id is not null and canceled_at is null;

alter table public.city_bills enable row level security;
create policy city_bills_select on public.city_bills for select to authenticated using (app.is_city_admin(city_id));
revoke all on public.city_bills from anon, authenticated;
grant select on public.city_bills to authenticated;

-- Mesmo dia no mês seguinte (31/01 vira 28/02 ou 29/02)
create function app.next_month_day(d date, day_of_month int)
returns date language sql immutable set search_path = '' as $$
  select least(
    (date_trunc('month', d) + interval '1 month')::date + (day_of_month - 1),
    (date_trunc('month', d) + interval '2 months - 1 day')::date);
$$;

-- Cria a conta do mês seguinte de uma conta que se repete (se ainda não existe)
create function app.bill_ensure_next(b public.city_bills)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not b.repeat_monthly or b.canceled_at is not null then return; end if;
  insert into public.city_bills (city_id, series_id, description, category, source, amount_cents, due_date, repeat_monthly, note, created_by)
  values (b.city_id, coalesce(b.series_id, b.id), b.description, b.category, b.source, b.amount_cents,
          app.next_month_day(b.due_date, extract(day from b.due_date)::int), true, b.note, b.created_by)
  on conflict do nothing;
end $$;

-- Cria ou edita (só conta ainda não paga). Devolve o id.
create function public.city_save_bill(city uuid, bill_id uuid, description text, category text, source text,
  amount_cents integer, due_date date, repeat_monthly boolean default false, note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  b public.city_bills;
  id_out uuid;
begin
  perform app.require_city_admin(city);
  if due_date is null then raise exception 'Informe o vencimento'; end if;
  if bill_id is null then
    insert into public.city_bills (city_id, description, category, source, amount_cents, due_date, repeat_monthly, note, created_by)
    values (city, trim(description), category, source, amount_cents, due_date, coalesce(repeat_monthly, false),
            nullif(trim(coalesce(note, '')), ''), (select auth.uid()))
    returning id into id_out;
    if repeat_monthly then update public.city_bills set series_id = id_out where id = id_out; end if;
  else
    select * into b from public.city_bills x where x.id = bill_id and x.city_id = city for update;
    if b.id is null then raise exception 'Conta não encontrada'; end if;
    if b.paid_at is not null or b.canceled_at is not null then raise exception 'Conta paga ou cancelada não muda mais'; end if;
    update public.city_bills x set description = trim(city_save_bill.description), category = city_save_bill.category,
      source = city_save_bill.source, amount_cents = city_save_bill.amount_cents, due_date = city_save_bill.due_date,
      repeat_monthly = coalesce(city_save_bill.repeat_monthly, false), series_id = case when city_save_bill.repeat_monthly then coalesce(b.series_id, b.id) else b.series_id end,
      note = nullif(trim(coalesce(city_save_bill.note, '')), '')
    where x.id = b.id;
    id_out := b.id;
  end if;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, after)
  values (city, (select auth.uid()), 'city_bills', id_out::text, case when bill_id is null then 'criar_conta' else 'editar_conta' end,
          jsonb_build_object('amount_cents', amount_cents, 'due_date', due_date));
  return id_out;
end $$;

-- Marca como paga (ou desfaz). Conta que se repete ganha a do mês seguinte ao ser paga.
create function public.city_pay_bill(bill_id uuid, paid boolean default true, source text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  b public.city_bills;
begin
  select * into b from public.city_bills x where x.id = bill_id for update;
  if b.id is null then raise exception 'Conta não encontrada'; end if;
  perform app.require_city_admin(b.city_id);
  if b.canceled_at is not null then raise exception 'Conta cancelada'; end if;
  update public.city_bills x set
    paid_at = case when paid then coalesce(x.paid_at, now()) end,
    paid_by = case when paid then (select auth.uid()) end,
    source = coalesce(city_pay_bill.source, x.source)
  where x.id = b.id returning * into b;
  if paid then perform app.bill_ensure_next(b); end if;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, after)
  values (b.city_id, (select auth.uid()), 'city_bills', b.id::text, case when paid then 'pagar_conta' else 'desfazer_pagamento' end,
          jsonb_build_object('amount_cents', b.amount_cents, 'source', b.source));
end $$;

-- Cancela uma conta; com stop_repeating a série para de gerar meses novos.
create function public.city_cancel_bill(bill_id uuid, stop_repeating boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  b public.city_bills;
begin
  select * into b from public.city_bills x where x.id = bill_id for update;
  if b.id is null then raise exception 'Conta não encontrada'; end if;
  perform app.require_city_admin(b.city_id);
  if b.paid_at is not null then raise exception 'Conta já paga: desfaça o pagamento antes'; end if;
  update public.city_bills set canceled_at = now() where id = b.id;
  -- Sem parar a série, a conta do mês seguinte continua existindo
  if not stop_repeating then perform app.bill_ensure_next(b);
  elsif b.series_id is not null then
    update public.city_bills set repeat_monthly = false where series_id = b.series_id and paid_at is null and canceled_at is null;
  end if;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, after)
  values (b.city_id, (select auth.uid()), 'city_bills', b.id::text, 'cancelar_conta', jsonb_build_object('stop_repeating', stop_repeating));
end $$;

-- Aviso no topo do painel: vencidas, vencem hoje e nos próximos 7 dias (só o franqueado vê)
create function public.city_bills_alert(city uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when app.is_city_admin(city) then (
    select jsonb_build_object(
      'overdue', count(*) filter (where due_date < today),
      'today', count(*) filter (where due_date = today),
      'next7', count(*) filter (where due_date > today and due_date <= today + 7),
      'overdue_cents', coalesce(sum(amount_cents) filter (where due_date < today), 0))
    from public.city_bills, (select (now() at time zone 'America/Sao_Paulo')::date as today) t
    where city_id = city and paid_at is null and canceled_at is null) end;
$$;

revoke all on function public.city_save_bill(uuid, uuid, text, text, text, integer, date, boolean, text),
  public.city_pay_bill(uuid, boolean, text), public.city_cancel_bill(uuid, boolean), public.city_bills_alert(uuid),
  app.bill_ensure_next(public.city_bills) from public, anon;
grant execute on function public.city_save_bill(uuid, uuid, text, text, text, integer, date, boolean, text),
  public.city_pay_bill(uuid, boolean, text), public.city_cancel_bill(uuid, boolean), public.city_bills_alert(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3) Lojas pagas juntas
-- ---------------------------------------------------------------------------
-- O grupo tem a sua chave Pix (do dono das lojas). Uma loja fica em no máximo um grupo.
create table public.store_pay_groups (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  name text not null check (char_length(name) between 2 and 80),
  pix_key text check (pix_key is null or char_length(pix_key) between 3 and 140),
  pix_holder text check (pix_holder is null or char_length(pix_holder) <= 120),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create table public.store_pay_group_members (
  store_id uuid primary key references public.stores (id) on delete cascade,
  group_id uuid not null references public.store_pay_groups (id) on delete cascade
);
create index on public.store_pay_group_members (group_id);

alter table public.store_pay_groups enable row level security;
alter table public.store_pay_group_members enable row level security;
-- Chave Pix é dado reservado: leitura só pelas funções abaixo
revoke all on public.store_pay_groups, public.store_pay_group_members from anon, authenticated;

-- Cria ou edita o grupo com a lista completa de lojas (todas da mesma cidade). Lista vazia apaga o grupo.
create function public.city_save_pay_group(city uuid, group_id uuid, name text, pix_key text, pix_holder text, store_ids uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  g uuid := group_id;
  n int := coalesce(array_length(store_ids, 1), 0);
begin
  perform app.require_city_admin(city);
  if g is not null and not exists (select 1 from public.store_pay_groups x where x.id = g and x.city_id = city) then
    raise exception 'Grupo não encontrado';
  end if;
  if n = 0 then
    if g is not null then delete from public.store_pay_groups where id = g; end if;
    insert into public.audit_log (city_id, actor_id, table_name, record_id, action)
    values (city, (select auth.uid()), 'store_pay_groups', coalesce(g::text, ''), 'apagar_grupo');
    return null;
  end if;
  if n < 2 then raise exception 'Um grupo precisa de pelo menos 2 lojas'; end if;
  if (select count(*) from public.stores s where s.id = any(store_ids) and s.city_id = city) <> n then
    raise exception 'Todas as lojas precisam ser desta cidade';
  end if;
  if exists (select 1 from public.store_pay_group_members m where m.store_id = any(store_ids) and m.group_id is distinct from g) then
    raise exception 'Uma das lojas já está em outro grupo';
  end if;
  if g is null then
    insert into public.store_pay_groups (city_id, name, pix_key, pix_holder, created_by)
    values (city, trim(name), nullif(trim(coalesce(pix_key, '')), ''), nullif(trim(coalesce(pix_holder, '')), ''), (select auth.uid()))
    returning id into g;
  else
    update public.store_pay_groups x set name = trim(city_save_pay_group.name),
      pix_key = nullif(trim(coalesce(city_save_pay_group.pix_key, '')), ''),
      pix_holder = nullif(trim(coalesce(city_save_pay_group.pix_holder, '')), '')
    where x.id = g;
    delete from public.store_pay_group_members m where m.group_id = g and not (m.store_id = any(store_ids));
  end if;
  insert into public.store_pay_group_members (store_id, group_id) select unnest(store_ids), g on conflict (store_id) do nothing;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, after)
  values (city, (select auth.uid()), 'store_pay_groups', g::text, 'salvar_grupo', jsonb_build_object('stores', to_jsonb(store_ids)));
  return g;
end $$;

-- Grupos da cidade com as lojas (chave Pix só para o franqueado, que é quem paga)
create function public.city_pay_groups(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_city_screen(city, 'repasses');
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', g.id, 'name', g.name,
      'pix_key', case when app.is_city_admin(city) then g.pix_key end,
      'pix_holder', case when app.is_city_admin(city) then g.pix_holder end,
      'store_ids', (select coalesce(jsonb_agg(m.store_id), '[]') from public.store_pay_group_members m where m.group_id = g.id))
    order by g.name), '[]')
    from public.store_pay_groups g where g.city_id = city);
end $$;

revoke all on function public.city_save_pay_group(uuid, uuid, text, text, text, uuid[]), public.city_pay_groups(uuid) from public, anon;
grant execute on function public.city_save_pay_group(uuid, uuid, text, text, text, uuid[]), public.city_pay_groups(uuid) to authenticated;

-- Repasses da cidade: o mesmo de antes, agora com o id da loja (para juntar as lojas do grupo na tela)
create or replace function public.city_payouts(city uuid, week date default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  wk date := coalesce(app.week_of(week::timestamp at time zone 'America/Sao_Paulo'), app.week_of(now()) - 7);
begin
  perform app.require_city_screen(city, 'repasses');
  perform app.close_week(city, wk);
  return jsonb_build_object(
    'week', wk,
    'week_end', wk + 6,
    'can_pay', app.is_city_admin(city),
    'stores', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'store_id', s.id, 'name', s.name, 'pix_key', s.pix_key, 'amount_cents', p.amount_cents,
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

-- Acerto do grupo (regra do Danilo, 22/12: a dívida de uma loja desconta do que as outras recebem).
-- A cidade faz um Pix só com o saldo do grupo (ou recebe um Pix só, se o grupo ficou devendo) e confirma aqui:
-- quem tinha saldo a receber fica "pago" e quem devia fica "recebido" (quitado pelo desconto).
create function public.city_settle_pay_group(group_id uuid, payout_ids uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare
  g public.store_pay_groups;
  n int := coalesce(array_length(payout_ids, 1), 0);
  net int;
  today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select * into g from public.store_pay_groups x where x.id = group_id;
  if g.id is null then raise exception 'Grupo não encontrado'; end if;
  perform app.require_city_admin(g.city_id);
  if n = 0 then raise exception 'Nenhum repasse escolhido'; end if;
  perform 1 from public.payouts p where p.id = any(payout_ids) for update;
  if (select count(*) from public.payouts p
      join public.store_pay_group_members m on m.store_id = p.owner_id and m.group_id = g.id
      where p.id = any(payout_ids) and p.owner_type = 'loja' and p.city_id = g.city_id
        and p.status = 'aguardando_conferencia' and coalesce(p.period_end, p.week + 6) < today) <> n then
    raise exception 'Algum repasse não é do grupo, já foi resolvido ou o período ainda não fechou';
  end if;
  select sum(p.amount_cents)::int into net from public.payouts p where p.id = any(payout_ids);
  update public.payouts p set status = case when p.amount_cents < 0 then 'recebido' else 'pago' end,
    updated_at = now(), paid_at = now(), paid_by = (select auth.uid())
  where p.id = any(payout_ids);
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, after)
  values (g.city_id, (select auth.uid()), 'store_pay_groups', g.id::text, 'acertar_grupo',
          jsonb_build_object('payouts', to_jsonb(payout_ids), 'net_cents', net));
  return net;
end $$;
revoke all on function public.city_settle_pay_group(uuid, uuid[]) from public, anon;
grant execute on function public.city_settle_pay_group(uuid, uuid[]) to authenticated;

-- Relatórios detalhados (lote 8) passam a respeitar a tela "Relatórios" liberada para o subgerente,
-- igual ao relatório da cidade (equipe da cidade com permissão por tela).
create or replace function public.city_reports_detail(city uuid, from_day date, to_day date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.city_can(city, 'relatorios') then raise exception 'Sem permissão nesta cidade'; end if;
  return app.reports_detail(city, null, from_day, to_day);
end $$;
