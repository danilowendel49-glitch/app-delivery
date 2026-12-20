-- Caixa do dia (etapa 1 da Conferência de Caixa, vinda do MD Financeiro):
-- a central confere, pedido a pedido, o dinheiro que o entregador recebeu do cliente e devolveu à loja
-- (o dinheiro fica todo com a loja, produto e entrega), e o franqueado lança
-- vales, bonificações e descontos, à vista ou parcelados por semana. Tudo entra na carteira do
-- entregador e, por isso, no repasse de segunda.

-- ---------------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------------
create table public.cash_checks (
  order_id uuid primary key references public.orders (id) on delete cascade,
  city_id uuid not null references public.cities (id),
  partner_id uuid not null references public.partners (id) on delete cascade,
  expected_cents integer not null check (expected_cents >= 0),
  returned_cents integer not null default 0 check (returned_cents >= 0),
  status text not null default 'aguardando' check (status in ('aguardando', 'entregou', 'parcial', 'problema')),
  note text,
  messaged_at timestamptz,
  checked_by uuid references public.profiles (id),
  updated_at timestamptz not null default now(),
  check (returned_cents <= expected_cents)
);
create index on public.cash_checks (city_id, partner_id);

create table public.cash_day_notes (
  city_id uuid not null references public.cities (id),
  day date not null,
  note text not null,
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now(),
  primary key (city_id, day)
);

-- Chave Pix para o entregador devolver o dinheiro (vai na mensagem de cobrança)
create table public.city_cash_settings (
  city_id uuid primary key references public.cities (id),
  pix_key text,
  pix_holder text,
  updated_at timestamptz not null default now()
);

create table public.partner_adjustments (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  partner_id uuid not null references public.partners (id) on delete cascade,
  kind text not null check (kind in ('vale', 'bonificacao', 'desconto')),
  total_cents integer not null check (total_cents > 0),
  installments smallint not null default 1 check (installments between 1 and 12),
  first_week date not null,
  note text,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  canceled_at timestamptz,
  check (total_cents >= installments)
);
create index on public.partner_adjustments (city_id, created_at desc);

alter table public.cash_checks enable row level security;
alter table public.cash_day_notes enable row level security;
alter table public.city_cash_settings enable row level security;
alter table public.partner_adjustments enable row level security;

-- Só leitura pelas políticas; toda gravação passa pelas funções abaixo, que conferem o papel.
create policy cash_checks_select on public.cash_checks for select to authenticated
  using (app.is_city_staff(city_id) or partner_id = (select auth.uid()));
create policy cash_day_notes_select on public.cash_day_notes for select to authenticated
  using (app.is_city_staff(city_id));
create policy city_cash_settings_select on public.city_cash_settings for select to authenticated
  using (app.is_city_staff(city_id));
create policy partner_adjustments_select on public.partner_adjustments for select to authenticated
  using (app.is_city_staff(city_id) or partner_id = (select auth.uid()));

revoke all on public.cash_checks, public.cash_day_notes, public.city_cash_settings, public.partner_adjustments from anon, authenticated;
grant select on public.cash_checks, public.cash_day_notes, public.city_cash_settings, public.partner_adjustments to authenticated;

-- ---------------------------------------------------------------------------
-- Regras
-- ---------------------------------------------------------------------------
-- Semana já paga (ou cobrada) não muda mais
create function app.partner_week_locked(partner uuid, wk date)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.payouts p where p.owner_type = 'parceiro' and p.owner_id = partner
                 and p.week = wk and p.status <> 'aguardando_conferencia');
$$;

-- Conferência do dinheiro de um pedido pago em dinheiro.
-- entregou: devolveu tudo. parcial: devolveu uma parte (o resto continua descontado no repasse).
-- problema: o valor está em discussão, nada é abatido. aguardando: desfaz a conferência.
create function public.city_check_cash(order_id uuid, status text, returned_cents integer default null, note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  e public.wallet_entries;
  got int;
  before public.cash_checks;
  after public.cash_checks;
begin
  select * into e from public.wallet_entries w
  where w.order_id = city_check_cash.order_id and w.owner_type = 'parceiro' and w.kind = 'dinheiro_recebido';
  if e.id is null then raise exception 'Este pedido não tem dinheiro com entregador'; end if;
  perform app.require_city_staff(e.city_id);
  if status not in ('aguardando', 'entregou', 'parcial', 'problema') then raise exception 'Situação inválida'; end if;
  if app.partner_week_locked(e.owner_id, e.week) then raise exception 'O repasse desta semana já foi fechado para este entregador'; end if;

  got := case status when 'entregou' then -e.amount_cents when 'parcial' then coalesce(returned_cents, 0) else 0 end;
  if status = 'parcial' and (got <= 0 or got >= -e.amount_cents) then
    raise exception 'No parcial, o valor devolvido precisa ser maior que zero e menor que o total do pedido';
  end if;

  select * into before from public.cash_checks c where c.order_id = e.order_id;
  insert into public.cash_checks (order_id, city_id, partner_id, expected_cents, returned_cents, status, note, checked_by)
  values (e.order_id, e.city_id, e.owner_id, -e.amount_cents, got, status, nullif(trim(note), ''), (select auth.uid()))
  on conflict on constraint cash_checks_pkey do update
    set expected_cents = excluded.expected_cents, returned_cents = excluded.returned_cents, status = excluded.status,
        note = excluded.note, checked_by = excluded.checked_by, updated_at = now()
  returning * into after;

  -- O que foi devolvido deixa de ser descontado no repasse da semana
  delete from public.wallet_entries w where w.owner_type = 'parceiro' and w.owner_id = e.owner_id
    and w.kind = 'dinheiro_entregue' and w.ref = 'caixa:' || e.order_id;
  if got > 0 then
    insert into public.wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, order_id, week, ref)
    values (e.city_id, 'parceiro', e.owner_id, 'dinheiro_entregue', got, e.order_id, e.week, 'caixa:' || e.order_id);
  end if;

  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (e.city_id, (select auth.uid()), 'cash_checks', e.order_id::text, 'conferencia_caixa', to_jsonb(before), to_jsonb(after));
  return to_jsonb(after);
end $$;

-- "Tudo entregue": marca como entregue todo pedido do entregador no dia que ainda está aguardando
create function public.city_check_cash_all(city uuid, partner uuid, day date)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  o uuid;
  n int := 0;
begin
  perform app.require_city_staff(city);
  for o in select w.order_id from public.wallet_entries w
           left join public.cash_checks c on c.order_id = w.order_id
           where w.city_id = city and w.owner_type = 'parceiro' and w.owner_id = partner and w.kind = 'dinheiro_recebido'
             and app.sp_day(w.created_at) = day and coalesce(c.status, 'aguardando') = 'aguardando' loop
    perform public.city_check_cash(o, 'entregou');
    n := n + 1;
  end loop;
  return n;
end $$;

-- Marca que a mensagem de cobrança foi enviada (para os pedidos do dia ainda em aberto)
create function public.city_cash_messaged(city uuid, partner uuid, day date)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  perform app.require_city_staff(city);
  insert into public.cash_checks (order_id, city_id, partner_id, expected_cents, messaged_at)
  select w.order_id, w.city_id, w.owner_id, -w.amount_cents, now()
  from public.wallet_entries w left join public.cash_checks c on c.order_id = w.order_id
  where w.city_id = city and w.owner_type = 'parceiro' and w.owner_id = partner and w.kind = 'dinheiro_recebido'
    and app.sp_day(w.created_at) = day and coalesce(c.status, 'aguardando') in ('aguardando', 'parcial', 'problema')
  on conflict on constraint cash_checks_pkey do update set messaged_at = now();
  get diagnostics n = row_count;
  return n;
end $$;

create function public.city_set_cash_note(city uuid, day date, note text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_city_staff(city);
  if nullif(trim(note), '') is null then
    delete from public.cash_day_notes n where n.city_id = city and n.day = city_set_cash_note.day;
  else
    insert into public.cash_day_notes (city_id, day, note, updated_by) values (city, day, left(trim(note), 2000), (select auth.uid()))
    on conflict on constraint cash_day_notes_pkey do update set note = excluded.note, updated_by = excluded.updated_by, updated_at = now();
  end if;
end $$;

-- Chave Pix da cidade para o entregador que ficou devendo (vai na mensagem de cobrança)
create function public.city_set_cash_pix(city uuid, pix_key text, pix_holder text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_city_admin(city);
  insert into public.city_cash_settings (city_id, pix_key, pix_holder)
  values (city, nullif(trim(pix_key), ''), nullif(trim(pix_holder), ''))
  on conflict (city_id) do update set pix_key = excluded.pix_key, pix_holder = excluded.pix_holder, updated_at = now();
end $$;

-- Caixa de um dia: cada entregador que recebeu dinheiro, pedido a pedido, e o que ficou aberto em dias anteriores
create function public.city_cash_day(city uuid, day date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  d date := coalesce(day, app.sp_day(now()));
begin
  perform app.require_city_staff(city);
  return jsonb_build_object(
    'day', d,
    'today', app.sp_day(now()),
    'can_adjust', app.is_city_admin(city),
    'pix_key', (select s.pix_key from public.city_cash_settings s where s.city_id = city),
    'pix_holder', (select s.pix_holder from public.city_cash_settings s where s.city_id = city),
    'note', (select n.note from public.cash_day_notes n where n.city_id = city and n.day = d),
    'older_open', (select jsonb_build_object('orders', count(*), 'cents', coalesce(sum(-w.amount_cents - coalesce(c.returned_cents, 0)), 0),
                          'last_day', max(app.sp_day(w.created_at)))
      from public.wallet_entries w left join public.cash_checks c on c.order_id = w.order_id
      where w.city_id = city and w.owner_type = 'parceiro' and w.kind = 'dinheiro_recebido'
        and app.sp_day(w.created_at) < d and w.created_at > now() - interval '30 days'
        and coalesce(c.status, 'aguardando') in ('aguardando', 'problema')
        and not app.partner_week_locked(w.owner_id, w.week)),
    'partners', (select coalesce(jsonb_agg(x order by x.name), '[]') from (
      select pa.id, coalesce(pf.full_name, 'Entregador') as name, pf.phone,
             sum(-w.amount_cents)::int as received_cents,
             sum(coalesce(c.returned_cents, 0))::int as returned_cents,
             bool_or(app.partner_week_locked(pa.id, w.week)) as locked,
             max(c.messaged_at) as messaged_at,
             jsonb_agg(jsonb_build_object('id', w.order_id, 'number', o.number, 'store_name', s.name, 'total_cents', -w.amount_cents,
                       'change_for_cents', o.change_for_cents, 'at', w.created_at, 'status', coalesce(c.status, 'aguardando'),
                       'returned_cents', coalesce(c.returned_cents, 0), 'note', c.note) order by w.created_at) as orders
      from public.wallet_entries w
      join public.partners pa on pa.id = w.owner_id
      join public.profiles pf on pf.id = pa.id
      left join public.orders o on o.id = w.order_id
      left join public.stores s on s.id = o.store_id
      left join public.cash_checks c on c.order_id = w.order_id
      where w.city_id = city and w.owner_type = 'parceiro' and w.kind = 'dinheiro_recebido' and app.sp_day(w.created_at) = d
      group by pa.id, pf.full_name, pf.phone) x));
end $$;

-- Divide o valor em parcelas iguais; os centavos que sobram vão nas primeiras
create function app.split_installments(total integer, n integer)
returns integer[] language sql immutable set search_path = '' as $$
  select array_agg(total / n + case when i <= total % n then 1 else 0 end order by i) from generate_series(1, n) i;
$$;

-- Vale e desconto tiram do repasse; bonificação soma. Uma parcela por semana, a partir de first_week.
create function public.city_add_adjustment(city uuid, partner uuid, kind text, total_cents integer,
  installments integer default 1, first_week date default null, note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  this_week date := app.week_of(now());
  fw date := coalesce(first_week, this_week);
  parts int[];
  adj uuid;
  i int;
begin
  perform app.require_city_admin(city);
  if not exists (select 1 from public.partners p where p.id = partner and p.city_id = city) then
    raise exception 'Entregador não é desta cidade';
  end if;
  if kind not in ('vale', 'bonificacao', 'desconto') then raise exception 'Tipo inválido'; end if;
  if total_cents is null or total_cents <= 0 then raise exception 'Informe um valor maior que zero'; end if;
  if installments is null or installments < 1 or installments > 12 then raise exception 'Parcelas: de 1 a 12'; end if;
  if total_cents < installments then raise exception 'Valor pequeno demais para tantas parcelas'; end if;
  if fw <> date_trunc('week', fw)::date then raise exception 'A primeira semana precisa começar na segunda-feira'; end if;
  if fw < this_week - 7 then raise exception 'A primeira semana não pode ser tão antiga'; end if;
  if app.partner_week_locked(partner, fw) then raise exception 'O repasse dessa semana já foi fechado para este entregador'; end if;

  insert into public.partner_adjustments (city_id, partner_id, kind, total_cents, installments, first_week, note, created_by)
  values (city, partner, kind, total_cents, installments, fw, nullif(trim(note), ''), (select auth.uid()))
  returning id into adj;

  parts := app.split_installments(total_cents, installments);
  for i in 1..installments loop
    insert into public.wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, week, ref)
    values (city, 'parceiro', partner, kind, case when kind = 'bonificacao' then parts[i] else -parts[i] end,
            fw + 7 * (i - 1), 'ajuste:' || adj || ':' || i);
  end loop;

  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, after)
  values (city, (select auth.uid()), 'partner_adjustments', adj::text, 'lancar_ajuste',
          jsonb_build_object('partner_id', partner, 'kind', kind, 'total_cents', total_cents, 'installments', installments, 'first_week', fw));
  return adj;
end $$;

-- Cancela as parcelas que ainda não entraram em repasse fechado
create function public.city_cancel_adjustment(adjustment uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  a public.partner_adjustments;
  n int;
begin
  select * into a from public.partner_adjustments where id = adjustment for update;
  if a.id is null then raise exception 'Lançamento não encontrado'; end if;
  perform app.require_city_admin(a.city_id);
  if a.canceled_at is not null then raise exception 'Este lançamento já foi cancelado'; end if;
  delete from public.wallet_entries w
  where w.owner_type = 'parceiro' and w.owner_id = a.partner_id and w.kind = a.kind and w.ref like 'ajuste:' || a.id || ':%'
    and not app.partner_week_locked(a.partner_id, w.week);
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Todas as parcelas já entraram em repasse fechado'; end if;
  update public.partner_adjustments set canceled_at = now() where id = a.id;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, after)
  values (a.city_id, (select auth.uid()), 'partner_adjustments', a.id::text, 'cancelar_ajuste', jsonb_build_object('parcelas_canceladas', n));
  return n;
end $$;

create function public.city_adjustments(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_city_staff(city);
  return jsonb_build_object(
    'can_adjust', app.is_city_admin(city),
    'this_week', app.week_of(now()),
    'partners', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(pf.full_name, 'Entregador')) order by pf.full_name), '[]')
      from public.partners p join public.profiles pf on pf.id = p.id where p.city_id = city and p.status = 'aprovado'),
    'items', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from (
      select a.id, a.partner_id, coalesce(pf.full_name, 'Entregador') as partner_name, a.kind, a.total_cents, a.installments,
             a.first_week, a.note, a.created_at, a.canceled_at,
             (select coalesce(jsonb_agg(jsonb_build_object('week', w.week, 'amount_cents', abs(w.amount_cents),
                       'closed', app.partner_week_locked(a.partner_id, w.week)) order by w.week), '[]')
              from public.wallet_entries w where w.owner_type = 'parceiro' and w.owner_id = a.partner_id and w.kind = a.kind
                and w.ref like 'ajuste:' || a.id || ':%') as parcels
      from public.partner_adjustments a join public.profiles pf on pf.id = a.partner_id
      where a.city_id = city and a.created_at > now() - interval '120 days') x));
end $$;

-- ---------------------------------------------------------------------------
-- Repasse: mostra o dinheiro devolvido e os vales, bonificações e descontos da semana.
-- O saldo já soma tudo que está na carteira; aqui só entram os detalhes para a tela.
-- ---------------------------------------------------------------------------
alter function app.close_week(uuid, date) rename to close_week_base;

create function app.close_week(city uuid, wk date)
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
  -- O dinheiro que o entregador devolveu fica na loja (produto e entrega): conta como já recebido por ela.
  -- O fechamento base regrava o saldo e os detalhes; se não regravou, o abatimento anterior é desfeito antes.
  update public.payouts p
  set amount_cents = p.amount_cents + coalesce((p.details->>'cash_returned_cents')::int, 0) - r.cents,
      details = p.details || jsonb_build_object('cash_returned_cents', r.cents)
  from (select p2.id, coalesce((select sum(c.returned_cents) from public.cash_checks c join public.orders o on o.id = c.order_id
                 where o.store_id = p2.owner_id and o.status = 'entregue'
                   and app.sp_day(app.status_at(o.id, 'entregue')) between p2.week and p2.period_end), 0)::int as cents
        from public.payouts p2
        where p2.city_id = city and p2.owner_type = 'loja' and p2.status = 'aguardando_conferencia'
          and p2.period_end between wk and wk + 6) r
  where p.id = r.id;
  return n;
end $$;
revoke execute on function app.close_week(uuid, date) from public, anon, authenticated;
revoke execute on function app.close_week_base(uuid, date) from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array['city_check_cash(uuid, text, integer, text)', 'city_check_cash_all(uuid, uuid, date)', 'city_cash_messaged(uuid, uuid, date)',
                           'city_set_cash_note(uuid, date, text)', 'city_set_cash_pix(uuid, text, text)', 'city_cash_day(uuid, date)',
                           'city_add_adjustment(uuid, uuid, text, integer, integer, date, text)', 'city_cancel_adjustment(uuid)',
                           'city_adjustments(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['partner_week_locked(uuid, date)', 'split_installments(integer, integer)'] loop
    execute format('revoke execute on function app.%s from public, anon, authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- App do entregador: "ganhos" contam só entregas, bônus e metas (dinheiro devolvido e
-- bonificação não são ganho do dia), e o dinheiro em mãos desconta o que já foi devolvido.
-- ---------------------------------------------------------------------------
create or replace function public.partner_home()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  today date := app.sp_day(now());
begin
  return jsonb_build_object(
    'online', p.online,
    'status', p.status,
    'review_note', p.review_note,
    'vehicle', p.vehicle,
    'level', app.partner_level(p),
    'rating', p.rating,
    'accept_rate', p.accept_rate,
    'city', (select c.name from public.cities c where c.id = p.city_id),
    'earned_today_cents', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w
      where w.owner_type = 'parceiro' and w.owner_id = p.id and w.kind in ('entrega', 'bonus', 'meta') and app.sp_day(w.created_at) = today),
    'deliveries_today', (select count(*) from public.orders o where o.partner_id = p.id and o.status = 'entregue' and app.sp_day(o.updated_at) = today),
    'online_minutes_today', (select coalesce(sum(extract(epoch from (coalesce(s.ended_at, now()) - greatest(s.started_at, (today::timestamp at time zone 'America/Sao_Paulo')))) / 60), 0)::int
      from public.partner_sessions s where s.partner_id = p.id and coalesce(s.ended_at, now()) > (today::timestamp at time zone 'America/Sao_Paulo')),
    'active_orders', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'number', o.number, 'status', o.status,
        'store_name', s.name, 'neighborhood', o.address_snapshot->>'neighborhood') order by o.partner_accepted_at, o.number), '[]')
      from public.orders o join public.stores s on s.id = o.store_id
      where o.partner_id = p.id and o.status in ('aceito', 'em_preparo', 'pronto', 'coletado')),
    'rain_bonus_cents', app.rain_bonus(p.city_id),
    'busy_neighborhood', (select o.address_snapshot->>'neighborhood' from public.orders o
      where o.city_id = p.city_id and o.type = 'entrega' and o.created_at > now() - interval '1 hour'
      group by 1 having count(*) >= 3 order by count(*) desc limit 1),
    'nearest_store_km', (select min(app.km(p.position, s.location)) from public.stores s
      where s.city_id = p.city_id and s.status = 'ativa' and s.location is not null),
    'radius_km', app.city_rule(p.city_id, 'dispatch_radius_km', 5),
    'city_center', app.city_center(p.city_id),
    'waiting_orders', (select count(*) from public.orders o
      where o.city_id = p.city_id and o.type = 'entrega' and o.partner_id is null
        and o.status in ('aceito', 'em_preparo', 'pronto')));
end $$;

create or replace function public.partner_wallet(period text default 'semana')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  since timestamptz;
  wk date := app.week_of(now());
begin
  since := case period
    when 'hoje' then app.sp_day(now())::timestamp at time zone 'America/Sao_Paulo'
    when 'mes' then date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'
    else wk::timestamp at time zone 'America/Sao_Paulo' end;
  return jsonb_build_object(
    'payout_date', wk + 7,
    'balance_cents', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w
      where w.owner_type = 'parceiro' and w.owner_id = p.id and w.week = wk),
    'cash_cents', (select coalesce(-sum(w.amount_cents), 0) from public.wallet_entries w
      where w.owner_type = 'parceiro' and w.owner_id = p.id and w.week = wk and w.kind in ('dinheiro_recebido', 'dinheiro_entregue')),
    'adjustments_cents', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w
      where w.owner_type = 'parceiro' and w.owner_id = p.id and w.week = wk and w.kind in ('vale', 'bonificacao', 'desconto')),
    'earned_cents', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w
      where w.owner_type = 'parceiro' and w.owner_id = p.id and w.created_at >= since and w.kind = 'entrega'),
    'bonus_cents', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w
      where w.owner_type = 'parceiro' and w.owner_id = p.id and w.created_at >= since and w.kind in ('bonus', 'meta')),
    'deliveries', (select count(*) from public.orders o where o.partner_id = p.id and o.status = 'entregue' and o.updated_at >= since),
    'km', (select coalesce(sum(o.partner_km), 0) from public.orders o where o.partner_id = p.id and o.status = 'entregue' and o.updated_at >= since),
    'week_days', (select jsonb_agg(coalesce(x.total, 0) order by d.n) from generate_series(0, 6) d(n)
      left join (select app.sp_day(w.created_at) - wk as n, sum(w.amount_cents) as total from public.wallet_entries w
                 where w.owner_type = 'parceiro' and w.owner_id = p.id and w.week = wk and w.kind in ('entrega', 'bonus', 'meta') group by 1) x on x.n = d.n),
    'recent', (select coalesce(jsonb_agg(r order by r.at desc), '[]') from (
      select o.id, o.number, o.updated_at as at, s.name as store_name, o.address_snapshot->>'neighborhood' as neighborhood,
             o.partner_km as km, o.partner_amount_cents as amount_cents, o.partner_bonus_cents as bonus_cents
      from public.orders o join public.stores s on s.id = o.store_id
      where o.partner_id = p.id and o.status = 'entregue' and o.updated_at >= since
      order by o.updated_at desc limit 15) r));
end $$;
