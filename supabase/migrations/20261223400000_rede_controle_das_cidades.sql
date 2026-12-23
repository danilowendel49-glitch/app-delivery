-- Painel da rede mais forte (Danilo, 22/12): a rede limita o que cada cidade pode fazer, edita a ficha
-- da cidade, cobra os royalties e trava a gestão de quem atrasa, e compara as cidades num ranking.
--
-- Regra do Danilo (card de 22/12): com royalties atrasados, a gestão da cidade trava no dia seguinte
-- ao vencimento. O franqueado não cadastra loja, cupom da operação, campanha, banner nem equipe, e
-- não mexe em comissão, até pagar. Pedidos, lojas e entregadores seguem normais. A rede pode trocar
-- a cidade para "só avisar" (aí ela trava na mão) e dar uns dias de tolerância.

-- ---------------------------------------------------------------------------
-- 1. Ficha e limites da cidade (só a rede escreve, pelas funções)
-- ---------------------------------------------------------------------------
create table public.city_controls (
  city_id uuid primary key references public.cities (id) on delete cascade,
  -- o que o franqueado pode fazer sozinho
  can_add_stores boolean not null default true,
  max_stores integer check (max_stores is null or max_stores >= 0),
  can_coupons boolean not null default true,
  coupon_max_bp integer check (coupon_max_bp is null or coupon_max_bp between 0 and 10000),
  can_campaigns boolean not null default true,
  can_banners boolean not null default true,
  can_team boolean not null default true,
  commission_min_bp integer check (commission_min_bp is null or commission_min_bp between 0 and 10000),
  commission_max_bp integer check (commission_max_bp is null or commission_max_bp between 0 and 10000),
  -- royalties atrasados: 'limitar' trava a gestão sozinho; 'avisar' só avisa (a rede trava na mão)
  block_mode text not null default 'limitar' check (block_mode in ('limitar', 'avisar')),
  grace_days integer not null default 0 check (grace_days between 0 and 30),
  blocked_at timestamptz,
  blocked_reason text check (blocked_reason in ('royalties', 'manual')),
  blocked_note text,
  blocked_by uuid references public.profiles (id) on delete set null,
  -- a rede liberou na mão com royalties em aberto: o bloqueio automático espera até esse dia
  hold_until date,
  -- mensalidade de suporte (Danilo, 22/12: R$ 200 por cidade, editável), cobrada junto com os royalties
  support_fee_cents bigint not null default 20000 check (support_fee_cents between 0 and 100000000),
  -- mínimo para abrir (passos para abrir), editável pela rede
  open_min_stores integer not null default 5 check (open_min_stores between 0 and 500),
  open_min_partners integer not null default 3 check (open_min_partners between 0 and 500),
  -- ficha
  population integer check (population is null or population >= 0),
  contract_start date,
  contract_end date,
  goal_month_cents bigint check (goal_month_cents is null or goal_month_cents >= 0),
  notes text,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  check (commission_min_bp is null or commission_max_bp is null or commission_min_bp <= commission_max_bp)
);
comment on table public.city_controls is
  'Limites, bloqueio e ficha de cada cidade. Só a rede escreve (network_save_city, network_block_city).';
alter table public.city_controls enable row level security;
-- sem policies: a cidade lê o que precisa por city_network_status()

insert into public.city_controls (city_id) select id from public.cities on conflict do nothing;

create function app.city_controls_row()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.city_controls (city_id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger city_controls_row after insert on public.cities
  for each row execute function app.city_controls_row();
create trigger audit_city_controls after insert or update or delete on public.city_controls
  for each row execute function app.audit();

-- ---------------------------------------------------------------------------
-- 2. O que a cidade pode fazer agora
-- ---------------------------------------------------------------------------
-- what: lojas, cupons, campanhas, banners, equipe, comissao
create function app.city_allows(c uuid, what text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select k.blocked_at is null and case what
      when 'lojas' then k.can_add_stores
      when 'cupons' then k.can_coupons
      when 'campanhas' then k.can_campaigns
      when 'banners' then k.can_banners
      when 'equipe' then k.can_team
      when 'comissao' then true
      else true end
    from public.city_controls k where k.city_id = c), true);
$$;

create function app.city_require_allowed(c uuid, what text)
returns void language plpgsql stable security definer set search_path = '' as $$
declare
  k public.city_controls;
  label text := case what when 'lojas' then 'cadastrar loja nova' when 'cupons' then 'criar ou ligar cupom da operação'
    when 'campanhas' then 'criar ou ligar campanha' when 'banners' then 'criar ou ligar banner'
    when 'equipe' then 'colocar gente nova na equipe' when 'comissao' then 'mudar a comissão das lojas' else what end;
begin
  select * into k from public.city_controls x where x.city_id = c;
  if not found then return; end if;
  if k.blocked_at is not null then
    raise exception 'Gestão da cidade travada pela rede%. Para %, fale com a rede.',
      case when k.blocked_reason = 'royalties' then ' (royalties em atraso)' else '' end, label;
  end if;
  if not app.city_allows(c, what) then
    raise exception 'A rede não liberou esta cidade para %.', label;
  end if;
end $$;

-- Só vale para a equipe da cidade, mesmo dentro das funções que ligam o "modo servidor".
-- A rede, as tarefas do servidor, as lojas e quem está aceitando convite passam direto.
create function app.city_limited(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and not app.is_network_admin() and app.is_city_staff(c);
$$;

-- 1250 -> '12,5%'
create function app.bp_label(bp integer)
returns text language sql immutable set search_path = '' as $$
  select case when bp is null then null else rtrim(rtrim(replace(to_char(bp / 100.0, 'FM99990.00'), '.', ','), '0'), ',') || '%' end;
$$;

create function app.city_limits_stores()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  k public.city_controls;
begin
  if not app.city_limited(new.city_id) then return new; end if;
  select * into k from public.city_controls x where x.city_id = new.city_id;
  if tg_op = 'INSERT' then
    perform app.city_require_allowed(new.city_id, 'lojas');
    if k.max_stores is not null and (select count(*) from public.stores s
        where s.city_id = new.city_id and s.status <> 'bloqueada') >= k.max_stores then
      raise exception 'A rede liberou até % lojas nesta cidade. Para passar disso, fale com a rede.', k.max_stores;
    end if;
    -- loja nova com a comissão padrão fora da faixa: entra no limite mais perto
    if k.commission_min_bp is not null and new.commission_bp < k.commission_min_bp then new.commission_bp := k.commission_min_bp; end if;
    if k.commission_max_bp is not null and new.commission_bp > k.commission_max_bp then new.commission_bp := k.commission_max_bp; end if;
    return new;
  end if;
  if new.commission_bp is distinct from old.commission_bp or new.launched_commission_bp is distinct from old.launched_commission_bp then
    perform app.city_require_allowed(new.city_id, 'comissao');
    if (k.commission_min_bp is not null and (new.commission_bp < k.commission_min_bp or new.launched_commission_bp < k.commission_min_bp))
       or (k.commission_max_bp is not null and (new.commission_bp > k.commission_max_bp or new.launched_commission_bp > k.commission_max_bp)) then
      raise exception 'A rede liberou comissão entre % e % nesta cidade.',
        coalesce(app.bp_label(k.commission_min_bp), '0%'), coalesce(app.bp_label(k.commission_max_bp), '100%');
    end if;
  end if;
  return new;
end $$;
create trigger city_limits_stores before insert or update on public.stores
  for each row execute function app.city_limits_stores();

create function app.city_limits_coupons()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  maxbp integer;
begin
  -- cupom da loja é da loja; desligar sempre pode
  if new.store_id is not null or not new.active or not app.city_limited(new.city_id) then return new; end if;
  if tg_op = 'UPDATE' and old.active and new.type = old.type and new.value = old.value then return new; end if;
  perform app.city_require_allowed(new.city_id, 'cupons');
  select k.coupon_max_bp into maxbp from public.city_controls k where k.city_id = new.city_id;
  if maxbp is not null and new.type = 'percentual' and new.value > maxbp then
    raise exception 'A rede liberou cupom de até % de desconto nesta cidade.', app.bp_label(maxbp);
  end if;
  return new;
end $$;
create trigger city_limits_coupons before insert or update on public.coupons
  for each row execute function app.city_limits_coupons();

create function app.city_limits_campaigns()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not new.active or not app.city_limited(new.city_id) then return new; end if;
  if tg_op = 'UPDATE' and old.active then return new; end if;
  perform app.city_require_allowed(new.city_id, 'campanhas');
  return new;
end $$;
create trigger city_limits_campaigns before insert or update on public.campaigns
  for each row execute function app.city_limits_campaigns();

create function app.city_limits_banners()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not new.active or not app.city_limited(new.city_id) then return new; end if;
  if tg_op = 'UPDATE' and old.active then return new; end if;
  perform app.city_require_allowed(new.city_id, 'banners');
  return new;
end $$;
create trigger city_limits_banners before insert or update on public.banners
  for each row execute function app.city_limits_banners();

create function app.city_limits_team()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.role::text <> 'cidade_operador' or new.city_id is null or not app.city_limited(new.city_id) then return new; end if;
  perform app.city_require_allowed(new.city_id, 'equipe');
  return new;
end $$;
create trigger city_limits_team before insert on public.user_roles
  for each row execute function app.city_limits_team();
create trigger city_limits_team before insert on public.role_invites
  for each row execute function app.city_limits_team();

-- ---------------------------------------------------------------------------
-- 3. Cobrança dos royalties
-- ---------------------------------------------------------------------------
create table public.city_royalties (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id) on delete cascade,
  month date not null check (month = date_trunc('month', month)::date),
  sold_cents bigint not null check (sold_cents >= 0),
  royalty_bp integer not null check (royalty_bp between 0 and 10000),
  royalty_cents bigint not null default 0 check (royalty_cents >= 0),
  support_cents bigint not null default 0 check (support_cents >= 0),
  amount_cents bigint not null check (amount_cents >= 0),
  check (amount_cents = royalty_cents + support_cents),
  due_date date not null,
  status text not null default 'aberta' check (status in ('aberta', 'paga', 'perdoada')),
  paid_at timestamptz,
  paid_by uuid references public.profiles (id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  unique (city_id, month)
);
comment on table public.city_royalties is 'Royalties de cada mês fechado por cidade. Escrita só pelas funções da rede e pelo fechamento diário.';
create index city_royalties_open_idx on public.city_royalties (city_id, due_date) where status = 'aberta';
alter table public.city_royalties enable row level security;
create policy city_royalties_select on public.city_royalties for select to authenticated
  using (app.is_city_admin(city_id));
create trigger audit_city_royalties after insert or update or delete on public.city_royalties
  for each row execute function app.audit();

create function app.sp_today() returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'America/Sao_Paulo')::date;
$$;

-- Fecha um mês (primeiro dia do mês): uma cobrança por cidade com royalties do vendido + a mensalidade
-- de suporte (só cidade aberta para clientes). Cidade sem valor nenhum não recebe cobrança. Devolve quantas criou.
create function app.close_royalties(p_month date)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  m date := date_trunc('month', p_month)::date;
  ms timestamptz := m::timestamp at time zone 'America/Sao_Paulo';
  me timestamptz := (m + interval '1 month')::timestamp at time zone 'America/Sao_Paulo';
  n integer;
begin
  if m >= date_trunc('month', app.sp_today())::date then raise exception 'Só dá para fechar mês que já acabou'; end if;
  insert into public.city_royalties (city_id, month, sold_cents, royalty_bp, royalty_cents, support_cents, amount_cents, due_date)
  select y.id, m, y.sold, y.bp, y.roy, y.sup, y.roy + y.sup, (m + interval '1 month')::date + (y.due_day - 1)
  from (
    select x.*, round(x.sold * x.bp / 10000.0)::bigint as roy from (
      select c.id, app.city_rule(c.id, 'royalty_bp', 100)::int as bp, app.city_rule(c.id, 'royalty_due_day', 10)::int as due_day,
        (select coalesce(sum(o.total_cents), 0) from public.orders o
          where o.city_id = c.id and app.is_sale(o.status) and o.created_at >= ms and o.created_at < me) as sold,
        case when c.status = 'ativa' then coalesce(k.support_fee_cents, 0) else 0 end as sup
      from public.cities c left join public.city_controls k on k.city_id = c.id
    ) x
  ) y
  where y.roy + y.sup > 0
  on conflict (city_id, month) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function app.close_royalties(date) from public, anon, authenticated;

-- Liga ou desliga a trava por royalties de cada cidade conforme as cobranças em aberto.
create function app.refresh_city_block(c uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  k public.city_controls;
  overdue boolean;
begin
  select * into k from public.city_controls x where x.city_id = c for update;
  if not found then return; end if;
  overdue := exists (select 1 from public.city_royalties r where r.city_id = c and r.status = 'aberta'
                     and r.due_date + k.grace_days < app.sp_today());
  if k.blocked_at is not null and k.blocked_reason = 'royalties' and (not overdue or k.block_mode = 'avisar') then
    update public.city_controls set blocked_at = null, blocked_reason = null, blocked_note = null, blocked_by = null, hold_until = null,
      updated_at = now() where city_id = c;
  elsif k.blocked_at is null and overdue and k.block_mode = 'limitar' and (k.hold_until is null or k.hold_until < app.sp_today()) then
    update public.city_controls set blocked_at = now(), blocked_reason = 'royalties', blocked_by = null, hold_until = null,
      blocked_note = 'Royalties vencidos', updated_at = now() where city_id = c;
  end if;
end $$;
revoke all on function app.refresh_city_block(uuid) from public, anon, authenticated;

-- Todo dia: fecha o mês passado (se ainda não fechou) e confere a trava de cada cidade.
create function app.run_city_royalties()
returns void language plpgsql security definer set search_path = '' as $$
declare
  c uuid;
begin
  perform app.close_royalties((date_trunc('month', app.sp_today()) - interval '1 month')::date);
  for c in select id from public.cities loop perform app.refresh_city_block(c); end loop;
end $$;
revoke all on function app.run_city_royalties() from public, anon, authenticated;
select cron.schedule('royalties-das-cidades', '30 6 * * *', 'select app.run_city_royalties()');

-- Pagou (ou perdoou): a trava sai na hora
create function app.city_royalties_unblock()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.refresh_city_block(new.city_id);
  return new;
end $$;
create trigger city_royalties_unblock after update of status on public.city_royalties
  for each row execute function app.city_royalties_unblock();

-- ---------------------------------------------------------------------------
-- 4. Funções da rede
-- ---------------------------------------------------------------------------
create function app.require_network()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_network_admin() then raise exception 'Só a conta da rede acessa o painel da rede'; end if;
end $$;

-- Gera na hora a cobrança de um mês fechado (o fechamento diário faz o mesmo sozinho)
create function public.network_close_royalties(month date)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  n integer;
  c uuid;
begin
  perform app.require_network();
  n := app.close_royalties(month);
  for c in select id from public.cities loop perform app.refresh_city_block(c); end loop;
  return n;
end $$;

create function public.network_mark_royalty(charge uuid, status text, note text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_network();
  if status not in ('aberta', 'paga', 'perdoada') then raise exception 'Situação inválida'; end if;
  if status = 'perdoada' and nullif(trim(coalesce(note, '')), '') is null then raise exception 'Diga o motivo de perdoar'; end if;
  update public.city_royalties r set status = network_mark_royalty.status,
    paid_at = case when network_mark_royalty.status = 'aberta' then null else now() end,
    paid_by = case when network_mark_royalty.status = 'aberta' then null else (select auth.uid()) end,
    note = coalesce(nullif(trim(coalesce(network_mark_royalty.note, '')), ''), r.note)
  where r.id = charge;
  if not found then raise exception 'Cobrança não encontrada'; end if;
end $$;

-- Travar ou liberar na mão. Liberar com royalties vencidos dá uma folga de dias antes de travar de novo.
create function public.network_block_city(city uuid, block boolean, note text default null, hold_days integer default 7)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_network();
  if not exists (select 1 from public.city_controls k where k.city_id = city) then raise exception 'Cidade não encontrada'; end if;
  if block then
    if nullif(trim(coalesce(note, '')), '') is null then raise exception 'Diga o motivo da trava (o franqueado vai ver)'; end if;
    update public.city_controls set blocked_at = now(), blocked_reason = 'manual', blocked_note = trim(note),
      blocked_by = (select auth.uid()), hold_until = null, updated_at = now(), updated_by = (select auth.uid())
    where city_id = city;
  else
    if hold_days is null or hold_days < 0 or hold_days > 60 then raise exception 'Folga deve ficar entre 0 e 60 dias'; end if;
    update public.city_controls set blocked_at = null, blocked_reason = null, blocked_note = null, blocked_by = null,
      hold_until = app.sp_today() + hold_days, updated_at = now(), updated_by = (select auth.uid())
    where city_id = city;
  end if;
end $$;

-- Salva a ficha e os limites (só os campos enviados)
create function public.network_save_city(city uuid, data jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  allowed text[] := array['name', 'state', 'population', 'contract_start', 'contract_end', 'goal_month_cents', 'notes',
    'can_add_stores', 'max_stores', 'can_coupons', 'coupon_max_bp', 'can_campaigns', 'can_banners', 'can_team',
    'commission_min_bp', 'commission_max_bp', 'block_mode', 'grace_days', 'support_fee_cents', 'open_min_stores', 'open_min_partners'];
  key text;
  k public.city_controls;
begin
  perform app.require_network();
  for key in select jsonb_object_keys(data) loop
    if not key = any(allowed) then raise exception 'Campo desconhecido: %', key; end if;
  end loop;
  select * into k from public.city_controls x where x.city_id = city for update;
  if not found then raise exception 'Cidade não encontrada'; end if;

  if data ? 'name' or data ? 'state' then
    if length(trim(coalesce(data->>'name', 'xx'))) < 2 then raise exception 'Nome da cidade muito curto'; end if;
    if data ? 'state' and coalesce(data->>'state', '') !~ '^[A-Za-z]{2}$' then raise exception 'Estado (UF) com 2 letras'; end if;
    update public.cities c set name = coalesce(trim(data->>'name'), c.name), state = coalesce(upper(data->>'state'), c.state) where c.id = city;
  end if;

  update public.city_controls set
    population = case when data ? 'population' then (data->>'population')::int else population end,
    contract_start = case when data ? 'contract_start' then (data->>'contract_start')::date else contract_start end,
    contract_end = case when data ? 'contract_end' then (data->>'contract_end')::date else contract_end end,
    goal_month_cents = case when data ? 'goal_month_cents' then (data->>'goal_month_cents')::bigint else goal_month_cents end,
    notes = case when data ? 'notes' then nullif(trim(data->>'notes'), '') else notes end,
    can_add_stores = case when data ? 'can_add_stores' then (data->>'can_add_stores')::boolean else can_add_stores end,
    max_stores = case when data ? 'max_stores' then (data->>'max_stores')::int else max_stores end,
    can_coupons = case when data ? 'can_coupons' then (data->>'can_coupons')::boolean else can_coupons end,
    coupon_max_bp = case when data ? 'coupon_max_bp' then (data->>'coupon_max_bp')::int else coupon_max_bp end,
    can_campaigns = case when data ? 'can_campaigns' then (data->>'can_campaigns')::boolean else can_campaigns end,
    can_banners = case when data ? 'can_banners' then (data->>'can_banners')::boolean else can_banners end,
    can_team = case when data ? 'can_team' then (data->>'can_team')::boolean else can_team end,
    commission_min_bp = case when data ? 'commission_min_bp' then (data->>'commission_min_bp')::int else commission_min_bp end,
    commission_max_bp = case when data ? 'commission_max_bp' then (data->>'commission_max_bp')::int else commission_max_bp end,
    block_mode = case when data ? 'block_mode' then data->>'block_mode' else block_mode end,
    grace_days = case when data ? 'grace_days' then (data->>'grace_days')::int else grace_days end,
    support_fee_cents = case when data ? 'support_fee_cents' then (data->>'support_fee_cents')::bigint else support_fee_cents end,
    open_min_stores = case when data ? 'open_min_stores' then (data->>'open_min_stores')::int else open_min_stores end,
    open_min_partners = case when data ? 'open_min_partners' then (data->>'open_min_partners')::int else open_min_partners end,
    updated_at = now(), updated_by = (select auth.uid())
  where city_id = city;
  if (select contract_start > contract_end from public.city_controls where city_id = city) then
    raise exception 'O fim do contrato vem antes do começo';
  end if;
  perform app.refresh_city_block(city);
end $$;

-- Passos para abrir a cidade (lista pronta, mesma ordem na tela)
create function app.city_checklist(c uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_array(
    jsonb_build_object('key', 'franqueado', 'label', 'Franqueado com acesso ao painel',
      'done', exists (select 1 from public.user_roles r where r.city_id = c and r.role = 'cidade_admin')),
    jsonb_build_object('key', 'bairros', 'label', 'Bairros com taxa de entrega',
      'done', exists (select 1 from public.neighborhoods n where n.city_id = c),
      'detail', (select count(*) || ' bairros' from public.neighborhoods n where n.city_id = c)),
    jsonb_build_object('key', 'lojas', 'label', 'Pelo menos ' || (select k.open_min_stores from public.city_controls k where k.city_id = c) || ' lojas ativas',
      'done', (select count(*) from public.stores s where s.city_id = c and s.status = 'ativa')
              >= coalesce((select k.open_min_stores from public.city_controls k where k.city_id = c), 5),
      'detail', (select count(*) || ' ativas' from public.stores s where s.city_id = c and s.status = 'ativa')),
    jsonb_build_object('key', 'cardapio', 'label', 'Toda loja ativa com cardápio e horário',
      'done', exists (select 1 from public.stores s where s.city_id = c and s.status = 'ativa')
              and not exists (select 1 from public.stores s where s.city_id = c and s.status = 'ativa'
                and (not exists (select 1 from public.products p where p.store_id = s.id)
                     or not exists (select 1 from public.store_hours h where h.store_id = s.id)))),
    jsonb_build_object('key', 'entregadores', 'label', 'Pelo menos ' || (select k.open_min_partners from public.city_controls k where k.city_id = c) || ' entregadores aprovados',
      'done', (select count(*) from public.partners p where p.city_id = c and p.status = 'aprovado')
              >= coalesce((select k.open_min_partners from public.city_controls k where k.city_id = c), 3),
      'detail', (select count(*) || ' aprovados' from public.partners p where p.city_id = c and p.status = 'aprovado')),
    jsonb_build_object('key', 'contrato', 'label', 'Contrato com data de início na ficha',
      'done', exists (select 1 from public.city_controls k where k.city_id = c and k.contract_start is not null)),
    jsonb_build_object('key', 'aberta', 'label', 'Cidade aberta para os clientes',
      'done', exists (select 1 from public.cities x where x.id = c and x.status = 'ativa')),
    jsonb_build_object('key', 'pedido', 'label', 'Primeiro pedido entregue',
      'done', exists (select 1 from public.orders o where o.city_id = c and o.status = 'entregue'))
  );
$$;

create function public.network_city_profile(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  month_start timestamptz := date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  result jsonb;
begin
  perform app.require_network();
  select jsonb_build_object(
    'id', c.id, 'name', c.name, 'state', c.state, 'status', c.status, 'created_at', c.created_at,
    'royalty_bp', app.city_rule(c.id, 'royalty_bp', 100), 'royalty_due_day', app.city_rule(c.id, 'royalty_due_day', 10),
    'controls', to_jsonb(k) - 'city_id',
    'sold_month_cents', (select coalesce(sum(o.total_cents), 0) from public.orders o
      where o.city_id = c.id and app.is_sale(o.status) and o.created_at >= month_start),
    'first_order_at', (select min(o.created_at) from public.orders o where o.city_id = c.id and app.is_sale(o.status)),
    'checklist', app.city_checklist(c.id),
    'team', (select coalesce(jsonb_agg(jsonb_build_object('name', p.full_name, 'role', r.role, 'phone', app.mask_phone(p.phone))
        order by r.role, p.full_name), '[]')
      from public.user_roles r join public.profiles p on p.id = r.profile_id
      where r.city_id = c.id and r.role in ('cidade_admin', 'cidade_operador')),
    'royalties', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'month', to_char(r.month, 'YYYY-MM'), 'sold_cents', r.sold_cents,
        'royalty_bp', r.royalty_bp, 'royalty_cents', r.royalty_cents, 'support_cents', r.support_cents, 'amount_cents', r.amount_cents, 'due_date', r.due_date, 'status', r.status,
        'overdue', r.status = 'aberta' and r.due_date < app.sp_today(), 'paid_at', r.paid_at, 'note', r.note) order by r.month desc), '[]')
      from (select * from public.city_royalties x where x.city_id = c.id order by x.month desc limit 12) r),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('at', a.at, 'who', coalesce(pp.full_name, 'Sistema'), 'table', a.table_name,
        'action', a.action, 'before', a.before, 'after', a.after) order by a.at desc), '[]')
      from (select * from public.audit_log l where l.city_id = c.id and l.table_name in ('city_controls', 'cities', 'city_royalties')
            order by l.at desc limit 30) a
      left join public.profiles pp on pp.id = a.actor_id)
  ) into result
  from public.cities c join public.city_controls k on k.city_id = c.id
  where c.id = city;
  if result is null then raise exception 'Cidade não encontrada'; end if;
  return result;
end $$;

-- Ranking: as cidades lado a lado num período, com o período anterior do mesmo tamanho para comparar
create function public.network_compare(from_day date, to_day date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  tz text := 'America/Sao_Paulo';
  len integer := to_day - from_day + 1;
  cur_s timestamptz := from_day::timestamp at time zone tz;
  cur_e timestamptz := (to_day + 1)::timestamp at time zone tz;
  prev_s timestamptz := (from_day - len)::timestamp at time zone tz;
  month_start timestamptz := date_trunc('month', now() at time zone tz) at time zone tz;
  result jsonb;
begin
  perform app.require_network();
  if from_day is null or to_day is null or to_day < from_day then raise exception 'Período inválido'; end if;
  if len > 400 then raise exception 'Escolha um período de até 400 dias'; end if;

  with cancelled as (
    select unnest(array['cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado']::public.order_status[]) as s
  ), o as (
    select x.id, x.city_id, x.customer_id, x.status, x.total_cents, x.commission_cents, x.created_at,
      x.created_at >= cur_s as cur, app.is_sale(x.status) as sale, x.status in (select s from cancelled) as canc
    from public.orders x where x.created_at >= prev_s and x.created_at < cur_e
  ), per as (
    select c.id, c.name, c.state, c.status, c.created_at, k.population, k.goal_month_cents, k.blocked_at, k.blocked_reason,
      count(*) filter (where o.cur and o.sale) as orders,
      count(*) filter (where not o.cur and o.sale) as prev_orders,
      coalesce(sum(o.total_cents) filter (where o.cur and o.sale), 0) as sold_cents,
      coalesce(sum(o.total_cents) filter (where not o.cur and o.sale), 0) as prev_sold_cents,
      coalesce(sum(o.commission_cents) filter (where o.cur and o.sale), 0) as commission_cents,
      count(*) filter (where o.cur and o.canc) as cancelled,
      count(*) filter (where not o.cur and o.canc) as prev_cancelled,
      count(distinct o.customer_id) filter (where o.cur and o.sale) as customers,
      count(distinct o.customer_id) filter (where not o.cur and o.sale) as prev_customers
    from public.cities c join public.city_controls k on k.city_id = c.id
    left join o on o.city_id = c.id
    group by c.id, c.name, c.state, c.status, c.created_at, k.population, k.goal_month_cents, k.blocked_at, k.blocked_reason
  )
  select jsonb_build_object(
    'from', from_day, 'to', to_day, 'days', len,
    'cities', coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'name', p.name, 'state', p.state, 'status', p.status, 'population', p.population,
      'blocked', p.blocked_at is not null, 'blocked_reason', p.blocked_reason,
      'orders', p.orders, 'prev_orders', p.prev_orders, 'sold_cents', p.sold_cents, 'prev_sold_cents', p.prev_sold_cents,
      'commission_cents', p.commission_cents, 'cancelled', p.cancelled, 'prev_cancelled', p.prev_cancelled,
      'customers', p.customers, 'prev_customers', p.prev_customers,
      'repeat_customers', (select count(*) from (select o.customer_id from o where o.city_id = p.id and o.cur and o.sale
          group by o.customer_id having count(*) >= 2) r),
      'new_customers', (select count(distinct o.customer_id) from o where o.city_id = p.id and o.cur and o.sale
          and not exists (select 1 from public.orders y where y.customer_id = o.customer_id and y.city_id = p.id
                          and app.is_sale(y.status) and y.created_at < cur_s)),
      'avg_delivery_min', (select round(avg(extract(epoch from app.status_at(o.id, 'entregue') - o.created_at) / 60))
          from o where o.city_id = p.id and o.cur and o.status = 'entregue'),
      'rating', (select round(avg(r.store_rating)::numeric, 1) from public.reviews r join o on o.id = r.order_id
          where r.city_id = p.id and o.cur and r.store_rating is not null and not r.hidden),
      'stores_active', (select count(*) from public.stores s where s.city_id = p.id and s.status = 'ativa'),
      'partners_approved', (select count(*) from public.partners x where x.city_id = p.id and x.status = 'aprovado'),
      'goal_month_cents', p.goal_month_cents,
      'sold_month_cents', (select coalesce(sum(y.total_cents), 0) from public.orders y
          where y.city_id = p.id and app.is_sale(y.status) and y.created_at >= month_start),
      'royalties_overdue_cents', (select coalesce(sum(r.amount_cents), 0) from public.city_royalties r
          where r.city_id = p.id and r.status = 'aberta' and r.due_date < app.sp_today()),
      'royalties_open_cents', (select coalesce(sum(r.amount_cents), 0) from public.city_royalties r
          where r.city_id = p.id and r.status = 'aberta'),
      'first_order_at', (select min(y.created_at) from public.orders y where y.city_id = p.id and app.is_sale(y.status)),
      'checklist_done', (select count(*) from jsonb_array_elements(app.city_checklist(p.id)) e where (e->>'done')::boolean),
      'checklist_total', jsonb_array_length(app.city_checklist(p.id))
    ) order by p.sold_cents desc, p.name), '[]')
  ) into result
  from per p;
  return result;
end $$;

-- ---------------------------------------------------------------------------
-- 5. O que a cidade vê (faixa no topo do painel e telas que somem)
-- ---------------------------------------------------------------------------
create function public.city_network_status(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  k public.city_controls;
begin
  if not app.is_city_staff(city) then raise exception 'Sem acesso a esta cidade'; end if;
  select * into k from public.city_controls x where x.city_id = city;
  return jsonb_build_object(
    'blocked', k.blocked_at is not null, 'blocked_reason', k.blocked_reason, 'blocked_note', k.blocked_note, 'blocked_at', k.blocked_at,
    'block_mode', k.block_mode, 'grace_days', k.grace_days,
    'can', jsonb_build_object('lojas', app.city_allows(city, 'lojas'), 'cupons', app.city_allows(city, 'cupons'),
      'campanhas', app.city_allows(city, 'campanhas'), 'banners', app.city_allows(city, 'banners'),
      'equipe', app.city_allows(city, 'equipe'), 'comissao', app.city_allows(city, 'comissao')),
    'max_stores', k.max_stores, 'coupon_max_bp', k.coupon_max_bp,
    'commission_min_bp', k.commission_min_bp, 'commission_max_bp', k.commission_max_bp,
    -- só o franqueado vê os valores de royalties
    'royalties', case when app.is_city_admin(city) then (
      select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'month', to_char(r.month, 'YYYY-MM'), 'amount_cents', r.amount_cents,
          'due_date', r.due_date, 'overdue', r.due_date < app.sp_today()) order by r.due_date), '[]')
      from public.city_royalties r where r.city_id = city and r.status = 'aberta') else '[]'::jsonb end,
    'today', app.sp_today());
end $$;

do $$
declare
  f text;
begin
  foreach f in array array['network_close_royalties(date)', 'network_mark_royalty(uuid, text, text)',
    'network_block_city(uuid, boolean, text, integer)', 'network_save_city(uuid, jsonb)', 'network_city_profile(uuid)',
    'network_compare(date, date)', 'city_network_status(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on function app.city_checklist(uuid) from public, anon, authenticated;
