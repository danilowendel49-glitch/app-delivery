-- Gamificação (as 6 ideias que o Danilo escolheu em 23/12). Tudo nasce desligado e é ligado pelo franqueado da cidade.
-- Giros extras, que usam a roleta (só valem com a roleta aberta):
--   giro de boas-vindas (conta sem pedido entregue), giro para quem sumiu (sem pedir há X dias) e
--   giro por indicação (o amigo indicado fez o primeiro pedido entregue).
-- Sem sorte nenhuma (o cliente sabe o que ganha antes de pedir):
--   missão da semana (X pedidos de segunda a domingo), cartela de selos (1 selo por pedido, N selos = cupom)
--   e níveis do cliente (quanto ele pediu no mês; ao chegar num nível, ganha o cupom daquele nível uma vez no mês).
-- Os prêmios são cupons só do cliente, pagos pela operação, como os da roleta. Só pedido do app entregue conta.
-- Nenhuma tabela daqui é lida direto pelo app: tudo passa pelas funções.

-- ---------------------------------------------------------------------------
-- 1) Configuração da cidade
-- ---------------------------------------------------------------------------
create table public.city_gamification (
  city_id uuid primary key references public.cities (id) on delete cascade,
  welcome_spin boolean not null default false,
  comeback_days integer check (comeback_days between 7 and 180),
  referral_spin boolean not null default false,
  stamps_active boolean not null default false,
  stamps_needed integer not null default 10 check (stamps_needed between 3 and 30),
  stamps_min_order_cents integer not null default 0 check (stamps_min_order_cents >= 0),
  stamps_reward_kind public.coupon_type not null default 'valor',
  stamps_reward_value integer not null default 1000 check (stamps_reward_value >= 0),
  stamps_reward_max_cents integer check (stamps_reward_max_cents > 0),
  levels_active boolean not null default false,
  reward_valid_days integer not null default 15 check (reward_valid_days between 1 and 90),
  updated_at timestamptz not null default now(),
  check (stamps_reward_kind <> 'valor' or stamps_reward_value > 0),
  check (stamps_reward_kind <> 'percentual' or stamps_reward_value between 1 and 10000)
);
comment on column public.city_gamification.comeback_days is 'Dias sem pedir para o cliente ganhar o giro de volta. Nulo = desligado.';
alter table public.city_gamification enable row level security;
revoke all on public.city_gamification from anon, authenticated;

create table public.city_missions (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id) on delete cascade,
  title text not null check (char_length(title) between 3 and 60),
  target_orders integer not null check (target_orders between 2 and 20),
  min_order_cents integer not null default 0 check (min_order_cents >= 0),
  reward_kind public.coupon_type not null,
  reward_value integer not null default 0 check (reward_value >= 0),
  reward_max_cents integer check (reward_max_cents > 0),
  active boolean not null default true,
  position smallint not null default 0,
  created_at timestamptz not null default now(),
  check (reward_kind <> 'valor' or reward_value > 0),
  check (reward_kind <> 'percentual' or reward_value between 1 and 10000)
);
create index city_missions_city_idx on public.city_missions (city_id);
alter table public.city_missions enable row level security;
revoke all on public.city_missions from anon, authenticated;

create table public.city_levels (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 20),
  min_spend_cents integer not null check (min_spend_cents > 0),
  reward_kind public.coupon_type not null,
  reward_value integer not null default 0 check (reward_value >= 0),
  reward_max_cents integer check (reward_max_cents > 0),
  position smallint not null default 0,
  created_at timestamptz not null default now(),
  check (reward_kind <> 'valor' or reward_value > 0),
  check (reward_kind <> 'percentual' or reward_value between 1 and 10000)
);
create index city_levels_city_idx on public.city_levels (city_id);
alter table public.city_levels enable row level security;
revoke all on public.city_levels from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2) O que o cliente já ganhou
-- ---------------------------------------------------------------------------
create table public.customer_stamps (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id) on delete cascade,
  customer_id uuid not null references public.profiles (id) on delete cascade,
  order_id uuid not null unique references public.orders (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index customer_stamps_customer_idx on public.customer_stamps (customer_id, city_id);
create index customer_stamps_city_idx on public.customer_stamps (city_id);
alter table public.customer_stamps enable row level security;
revoke all on public.customer_stamps from anon, authenticated;

-- Uma linha por prêmio entregue: cartela cheia, missão cumprida na semana ou nível alcançado no mês.
create table public.gamification_rewards (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id) on delete cascade,
  customer_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('selos', 'missao', 'nivel')),
  mission_id uuid references public.city_missions (id) on delete set null,
  level_id uuid references public.city_levels (id) on delete set null,
  period_start date,
  stamps_used integer,
  title text not null,
  coupon_id uuid references public.coupons (id) on delete set null,
  order_id uuid references public.orders (id) on delete set null,
  created_at timestamptz not null default now(),
  grant_key text not null unique
);
create index gamification_rewards_customer_idx on public.gamification_rewards (customer_id, city_id);
create index gamification_rewards_city_idx on public.gamification_rewards (city_id, created_at);
create index gamification_rewards_mission_idx on public.gamification_rewards (mission_id);
create index gamification_rewards_level_idx on public.gamification_rewards (level_id);
create index gamification_rewards_coupon_idx on public.gamification_rewards (coupon_id);
create index gamification_rewards_order_idx on public.gamification_rewards (order_id);
alter table public.gamification_rewards enable row level security;
revoke all on public.gamification_rewards from anon, authenticated;

-- Giros que não vêm de pedido: boas-vindas, volta e indicação
alter table public.wheel_spins alter column order_id drop not null;
alter table public.wheel_spins add column reason text not null default 'pedido'
  check (reason in ('pedido', 'boas_vindas', 'volta', 'indicacao'));
alter table public.wheel_spins add column grant_key text unique;
alter table public.wheel_spins add constraint wheel_spins_order_or_key check (order_id is not null or grant_key is not null);

-- ---------------------------------------------------------------------------
-- 3) Ajudantes
-- ---------------------------------------------------------------------------
-- Começo da semana (segunda) e do mês de hoje em Goiás
create function app.week_start()
returns date language sql stable set search_path = '' as $$
  select date_trunc('week', (now() at time zone 'America/Sao_Paulo'))::date;
$$;
create function app.month_start()
returns date language sql stable set search_path = '' as $$
  select date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date;
$$;
create function app.local_ts(d date)
returns timestamptz language sql immutable set search_path = '' as $$
  select (d::timestamp at time zone 'America/Sao_Paulo');
$$;
revoke execute on function app.week_start(), app.month_start(), app.local_ts(date) from public, anon, authenticated;

-- Cria o cupom do prêmio, só do cliente, pago pela operação, de uso único. Devolve o id.
create function app.issue_reward_coupon(city uuid, uid uuid, prefix text, title text, k public.coupon_type, v integer,
                                        min_ integer, max_ integer, days integer, origin text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  cid uuid;
  code_ text;
  prev text := current_setting('app.server', true);
begin
  -- passa pelas travas do cupom como servidor só durante a criação, e volta como estava
  -- (aqui roda dentro da mudança de status do pedido, que segue depois)
  perform app.as_server();
  loop
    code_ := prefix || upper(encode(extensions.gen_random_bytes(3), 'hex'));
    begin
      insert into public.coupons (city_id, code, title, type, value, rules, valid_from, valid_to, usage_limit, active, profile_id, store_share_bp)
      values (city, code_, left(title, 60), k, case when k = 'frete_gratis' then 0 else v end,
              jsonb_strip_nulls(jsonb_build_object('min_order_cents', nullif(min_, 0),
                'max_discount_cents', case when k = 'percentual' then max_ end, 'per_customer_limit', 1, 'origin', origin)),
              now(), now() + make_interval(days => days), 1, true, uid, 0)
      returning id into cid;
      perform set_config('app.server', coalesce(prev, ''), true);
      return cid;
    exception when unique_violation then null;  -- código repetido: tenta outro
    end;
  end loop;
end $$;
revoke execute on function app.issue_reward_coupon(uuid, uuid, text, text, public.coupon_type, integer, integer, integer, integer, text)
  from public, anon, authenticated;

-- Texto curto do prêmio para o título do cupom
create function app.reward_text(k public.coupon_type, v integer)
returns text language sql immutable set search_path = '' as $$
  select case k
    when 'frete_gratis' then 'Entrega grátis'
    when 'valor' then 'R$ ' || replace(trim(to_char(v / 100.0, 'FM999990.00')), '.', ',') || ' de desconto'
    else replace(rtrim(rtrim(to_char(v / 100.0, 'FM990.99'), '0'), '.'), '.', ',') || '% de desconto' end;
$$;
revoke execute on function app.reward_text(public.coupon_type, integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4) Pedido entregue: selo, missão, nível e giro de indicação
-- ---------------------------------------------------------------------------
create function app.orders_gamification()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  g public.city_gamification;
  m public.city_missions;
  l public.city_levels;
  prof public.profiles;
  have int;
  done int;
  spent int;
  wk date := app.week_start();
  mo date := app.month_start();
  cid uuid;
begin
  if new.status = old.status or new.status <> 'entregue' or new.source <> 'app' or new.customer_id is null then
    return new;
  end if;
  select * into g from public.city_gamification x where x.city_id = new.city_id;
  if g.city_id is null then return new; end if;
  -- um cliente por vez: dois pedidos entregues juntos não dão o mesmo prêmio duas vezes
  perform pg_advisory_xact_lock(hashtext('gamificacao:' || new.customer_id::text));

  -- giro por indicação: primeiro pedido entregue de quem foi indicado (com a roleta aberta)
  if g.referral_spin and app.wheel_open(new.city_id) then
    select * into prof from public.profiles p where p.id = new.customer_id;
    if prof.referred_by is not null and not exists (
         select 1 from public.orders o where o.customer_id = new.customer_id and o.status = 'entregue' and o.id <> new.id) then
      insert into public.wheel_spins (city_id, customer_id, order_id, seq, reason, grant_key)
      values (new.city_id, prof.referred_by, null, 1, 'indicacao', 'indicacao:' || new.customer_id)
      on conflict (grant_key) do nothing;
    end if;
  end if;

  -- cartela de selos
  if g.stamps_active and new.subtotal_cents >= g.stamps_min_order_cents then
    insert into public.customer_stamps (city_id, customer_id, order_id) values (new.city_id, new.customer_id, new.id)
    on conflict (order_id) do nothing;
    select count(*) - coalesce((select sum(r.stamps_used) from public.gamification_rewards r
                                where r.customer_id = new.customer_id and r.city_id = new.city_id and r.kind = 'selos'), 0)
      into have from public.customer_stamps s where s.customer_id = new.customer_id and s.city_id = new.city_id;
    if have >= g.stamps_needed then
      cid := app.issue_reward_coupon(new.city_id, new.customer_id, 'SELOS', 'Cartela cheia: ' || app.reward_text(g.stamps_reward_kind, g.stamps_reward_value),
        g.stamps_reward_kind, g.stamps_reward_value, 0, g.stamps_reward_max_cents, g.reward_valid_days, 'selos');
      insert into public.gamification_rewards (city_id, customer_id, kind, stamps_used, title, coupon_id, order_id, grant_key)
      values (new.city_id, new.customer_id, 'selos', g.stamps_needed, 'Cartela de selos completa', cid, new.id, 'selos:' || new.id);
    end if;
  end if;

  -- missões da semana (de segunda a domingo, dia de Goiás)
  for m in select * from public.city_missions x where x.city_id = new.city_id and x.active order by x.position, x.id loop
    if new.subtotal_cents < m.min_order_cents then continue; end if;
    select count(*) into done from public.orders o
    where o.customer_id = new.customer_id and o.city_id = new.city_id and o.status = 'entregue' and o.source = 'app'
      and o.subtotal_cents >= m.min_order_cents and o.created_at >= app.local_ts(wk);
    if done >= m.target_orders and not exists (
         select 1 from public.gamification_rewards r where r.grant_key = 'missao:' || m.id || ':' || new.customer_id || ':' || wk) then
      cid := app.issue_reward_coupon(new.city_id, new.customer_id, 'MISSAO', m.title || ': ' || app.reward_text(m.reward_kind, m.reward_value),
        m.reward_kind, m.reward_value, 0, m.reward_max_cents, g.reward_valid_days, 'missao');
      insert into public.gamification_rewards (city_id, customer_id, kind, mission_id, period_start, title, coupon_id, order_id, grant_key)
      values (new.city_id, new.customer_id, 'missao', m.id, wk, m.title, cid, new.id, 'missao:' || m.id || ':' || new.customer_id || ':' || wk);
    end if;
  end loop;

  -- níveis do mês
  if g.levels_active then
    select coalesce(sum(o.subtotal_cents), 0) into spent from public.orders o
    where o.customer_id = new.customer_id and o.city_id = new.city_id and o.status = 'entregue' and o.source = 'app'
      and o.created_at >= app.local_ts(mo);
    for l in select * from public.city_levels x where x.city_id = new.city_id and x.min_spend_cents <= spent order by x.min_spend_cents loop
      if not exists (select 1 from public.gamification_rewards r where r.grant_key = 'nivel:' || l.id || ':' || new.customer_id || ':' || mo) then
        cid := app.issue_reward_coupon(new.city_id, new.customer_id, 'NIVEL', 'Nível ' || l.name || ': ' || app.reward_text(l.reward_kind, l.reward_value),
          l.reward_kind, l.reward_value, 0, l.reward_max_cents, g.reward_valid_days, 'nivel');
        insert into public.gamification_rewards (city_id, customer_id, kind, level_id, period_start, title, coupon_id, order_id, grant_key)
        values (new.city_id, new.customer_id, 'nivel', l.id, mo, 'Nível ' || l.name, cid, new.id, 'nivel:' || l.id || ':' || new.customer_id || ':' || mo);
      end if;
    end loop;
  end if;
  return new;
end $$;
create trigger orders_gamification after update of status on public.orders
  for each row execute function app.orders_gamification();

-- ---------------------------------------------------------------------------
-- 5) Cliente
-- ---------------------------------------------------------------------------
-- O app chama ao abrir: dá o giro de boas-vindas ou o de volta, quando a cidade ligou e a roleta está aberta.
-- Devolve quantos giros o cliente tem agora.
create function public.wheel_check_in()
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  city uuid := app.current_city();
  g public.city_gamification;
  last_ public.orders;
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;
  select * into g from public.city_gamification x where x.city_id = city;
  if g.city_id is not null and app.wheel_open(city) then
    select * into last_ from public.orders o
    where o.customer_id = uid and o.city_id = city and o.status = 'entregue' order by o.created_at desc limit 1;
    if g.welcome_spin and last_.id is null then
      insert into public.wheel_spins (city_id, customer_id, seq, reason, grant_key)
      values (city, uid, 1, 'boas_vindas', 'boas_vindas:' || city || ':' || uid)
      on conflict (grant_key) do nothing;
    elsif g.comeback_days is not null and last_.id is not null and last_.created_at < now() - make_interval(days => g.comeback_days) then
      -- um giro por sumiço: o próximo só depois de um novo pedido e de outro sumiço
      insert into public.wheel_spins (city_id, customer_id, seq, reason, grant_key)
      values (city, uid, 1, 'volta', 'volta:' || uid || ':' || last_.id)
      on conflict (grant_key) do nothing;
    end if;
  end if;
  return (select count(*) from public.wheel_spins s where s.customer_id = uid and s.city_id = city and s.spun_at is null);
end $$;
revoke all on function public.wheel_check_in() from public, anon;
grant execute on function public.wheel_check_in() to authenticated;

-- my_prizes ganha o motivo do próximo giro, para a janela dizer "Boas-vindas!" ou "Obrigado pelo pedido!"
create or replace function public.my_prizes()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  city uuid := app.current_city();
  w public.city_wheels;
  is_open boolean;
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;
  is_open := app.wheel_open(city);
  select * into w from public.city_wheels where city_id = city;
  return jsonb_build_object(
    'wheel', jsonb_build_object(
      'open', is_open,
      'ends_at', case when is_open then w.ends_at end,
      'min_order_cents', case when is_open then w.min_order_cents end,
      'spins_per_order', case when is_open then w.spins_per_order end,
      'prize_valid_days', case when is_open then w.prize_valid_days end,
      'spins', (select count(*) from public.wheel_spins s where s.customer_id = uid and s.city_id = city and s.spun_at is null),
      'next_reason', (select s.reason from public.wheel_spins s where s.customer_id = uid and s.city_id = city and s.spun_at is null
                      order by s.earned_at, s.id limit 1),
      'slices', case when is_open then (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'label', p.label, 'kind', p.kind,
          'value', p.value) order by p.position, p.created_at, p.id), '[]') from public.wheel_prizes p where p.city_id = city and p.active) else '[]'::jsonb end,
      'last', (select coalesce(jsonb_agg(jsonb_build_object('label', s.prize_label, 'kind', s.prize_kind, 'at', s.spun_at,
          'coupon_code', c.code, 'valid_to', c.valid_to) order by s.spun_at desc), '[]')
        from (select * from public.wheel_spins s where s.customer_id = uid and s.city_id = city and s.spun_at is not null
              order by s.spun_at desc limit 5) s
        left join public.coupons c on c.id = s.coupon_id)),
    'raffles', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'title', f.title, 'prize', f.prize,
        'starts_at', f.starts_at, 'ends_at', f.ends_at, 'draw_at', f.draw_at, 'min_order_cents', f.min_order_cents,
        'running', now() >= f.starts_at and now() < f.ends_at,
        'my_numbers', (select coalesce(jsonb_agg(t.number order by t.number), '[]') from public.raffle_tickets t
                       where t.raffle_id = f.id and t.customer_id = uid)) order by f.ends_at), '[]')
      from public.raffles f where f.city_id = city and f.status = 'ativo'),
    'wins', (select coalesce(jsonb_agg(jsonb_build_object('draw_id', d.id, 'title', f.title, 'prize', f.prize, 'number', t.number,
        'status', d.status, 'claim_until', d.claim_until, 'drawn_at', d.drawn_at) order by d.drawn_at desc), '[]')
      from public.raffle_draws d
      join public.raffles f on f.id = d.raffle_id
      join public.raffle_tickets t on t.id = d.ticket_id
      where d.customer_id = uid and d.drawn_at > now() - interval '90 days'));
end $$;
revoke all on function public.my_prizes() from public, anon;
grant execute on function public.my_prizes() to authenticated;

-- Cartela, missões e nível do cliente, com o quanto falta para cada um
create function public.my_loyalty()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  city uuid := app.current_city();
  g public.city_gamification;
  wk date := app.week_start();
  mo date := app.month_start();
  have int := 0;
  spent int := 0;
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;
  select * into g from public.city_gamification x where x.city_id = city;
  if g.city_id is null then
    return jsonb_build_object('stamps', null, 'missions', '[]'::jsonb, 'levels', null, 'rewards', '[]'::jsonb);
  end if;
  if g.stamps_active then
    select count(*) - coalesce((select sum(r.stamps_used) from public.gamification_rewards r
                                where r.customer_id = uid and r.city_id = city and r.kind = 'selos'), 0)
      into have from public.customer_stamps s where s.customer_id = uid and s.city_id = city;
  end if;
  select coalesce(sum(o.subtotal_cents), 0) into spent from public.orders o
  where o.customer_id = uid and o.city_id = city and o.status = 'entregue' and o.source = 'app' and o.created_at >= app.local_ts(mo);
  return jsonb_build_object(
    'stamps', case when g.stamps_active then jsonb_build_object('needed', g.stamps_needed, 'have', least(have, g.stamps_needed),
      'min_order_cents', g.stamps_min_order_cents, 'reward_kind', g.stamps_reward_kind, 'reward_value', g.stamps_reward_value) end,
    'week_ends', app.local_ts(wk + 7),
    'missions', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'title', m.title, 'target', m.target_orders,
        'min_order_cents', m.min_order_cents, 'reward_kind', m.reward_kind, 'reward_value', m.reward_value,
        'done', least(m.target_orders, (select count(*) from public.orders o where o.customer_id = uid and o.city_id = city
          and o.status = 'entregue' and o.source = 'app' and o.subtotal_cents >= m.min_order_cents and o.created_at >= app.local_ts(wk))),
        'completed', exists (select 1 from public.gamification_rewards r where r.grant_key = 'missao:' || m.id || ':' || uid || ':' || wk))
        order by m.position, m.id), '[]')
      from public.city_missions m where m.city_id = city and m.active),
    'levels', case when g.levels_active then jsonb_build_object('month_spend_cents', spent,
      'list', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'min_spend_cents', l.min_spend_cents,
          'reward_kind', l.reward_kind, 'reward_value', l.reward_value, 'reached', spent >= l.min_spend_cents)
          order by l.min_spend_cents), '[]') from public.city_levels l where l.city_id = city)) end,
    'rewards', (select coalesce(jsonb_agg(jsonb_build_object('title', r.title, 'kind', r.kind, 'at', r.created_at,
        'coupon_code', c.code, 'coupon_title', c.title, 'valid_to', c.valid_to) order by r.created_at desc), '[]')
      from (select * from public.gamification_rewards r where r.customer_id = uid and r.city_id = city
            order by r.created_at desc limit 5) r
      left join public.coupons c on c.id = r.coupon_id));
end $$;
revoke all on function public.my_loyalty() from public, anon;
grant execute on function public.my_loyalty() to authenticated;

-- ---------------------------------------------------------------------------
-- 6) Painel da cidade
-- ---------------------------------------------------------------------------
create function public.city_gamification(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  g public.city_gamification;
  since timestamptz := now() - interval '30 days';
begin
  perform app.require_city_screen(city, 'premios');
  select * into g from public.city_gamification x where x.city_id = city_gamification.city;
  return jsonb_build_object(
    'is_admin', app.is_city_admin(city),
    'wheel_open', app.wheel_open(city),
    'settings', jsonb_build_object(
      'welcome_spin', coalesce(g.welcome_spin, false), 'comeback_days', g.comeback_days, 'referral_spin', coalesce(g.referral_spin, false),
      'stamps_active', coalesce(g.stamps_active, false), 'stamps_needed', coalesce(g.stamps_needed, 10),
      'stamps_min_order_cents', coalesce(g.stamps_min_order_cents, 0), 'stamps_reward_kind', coalesce(g.stamps_reward_kind, 'valor'),
      'stamps_reward_value', coalesce(g.stamps_reward_value, 1000), 'stamps_reward_max_cents', g.stamps_reward_max_cents,
      'levels_active', coalesce(g.levels_active, false), 'reward_valid_days', coalesce(g.reward_valid_days, 15)),
    'missions', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'title', m.title, 'target_orders', m.target_orders,
        'min_order_cents', m.min_order_cents, 'reward_kind', m.reward_kind, 'reward_value', m.reward_value,
        'reward_max_cents', m.reward_max_cents, 'active', m.active,
        'done_week', (select count(*) from public.gamification_rewards r where r.mission_id = m.id and r.period_start = app.week_start()))
        order by m.position, m.created_at, m.id), '[]')
      from public.city_missions m where m.city_id = city_gamification.city),
    'levels', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'min_spend_cents', l.min_spend_cents,
        'reward_kind', l.reward_kind, 'reward_value', l.reward_value, 'reward_max_cents', l.reward_max_cents,
        'reached_month', (select count(*) from public.gamification_rewards r where r.level_id = l.id and r.period_start = app.month_start()))
        order by l.min_spend_cents), '[]')
      from public.city_levels l where l.city_id = city_gamification.city),
    'stats', jsonb_build_object(
      'extra_spins', (select count(*) from public.wheel_spins s where s.city_id = city_gamification.city and s.reason <> 'pedido' and s.earned_at > since),
      'welcome', (select count(*) from public.wheel_spins s where s.city_id = city_gamification.city and s.reason = 'boas_vindas' and s.earned_at > since),
      'comeback', (select count(*) from public.wheel_spins s where s.city_id = city_gamification.city and s.reason = 'volta' and s.earned_at > since),
      'referral', (select count(*) from public.wheel_spins s where s.city_id = city_gamification.city and s.reason = 'indicacao' and s.earned_at > since),
      'rewards', (select count(*) from public.gamification_rewards r where r.city_id = city_gamification.city and r.created_at > since),
      'rewards_used', (select count(*) from public.gamification_rewards r join public.orders o on o.coupon_id = r.coupon_id
                       where r.city_id = city_gamification.city and r.created_at > since and app.is_sale(o.status)),
      'discount_cents', (select coalesce(sum(o.discount_cents), 0) from public.gamification_rewards r join public.orders o on o.coupon_id = r.coupon_id
                         where r.city_id = city_gamification.city and r.created_at > since and app.is_sale(o.status))));
end $$;
revoke all on function public.city_gamification(uuid) from public, anon;
grant execute on function public.city_gamification(uuid) to authenticated;

create function public.city_save_gamification(city uuid, data jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  old public.city_gamification;
  new public.city_gamification;
  k public.coupon_type := coalesce(nullif(data->>'stamps_reward_kind', ''), 'valor')::public.coupon_type;
  v int := coalesce((data->>'stamps_reward_value')::int, 0);
  needed int := coalesce((data->>'stamps_needed')::int, 10);
  back int := nullif(coalesce((data->>'comeback_days')::int, 0), 0);
  days int := coalesce((data->>'reward_valid_days')::int, 15);
begin
  perform app.require_city_admin(city);
  if needed < 3 or needed > 30 then raise exception 'A cartela precisa ter de 3 a 30 selos'; end if;
  if back is not null and (back < 7 or back > 180) then raise exception 'O giro de volta precisa ser de 7 a 180 dias sem pedir'; end if;
  if days < 1 or days > 90 then raise exception 'A validade do prêmio precisa ser de 1 a 90 dias'; end if;
  if k = 'valor' and v <= 0 then raise exception 'Informe o valor do prêmio da cartela'; end if;
  if k = 'percentual' and (v <= 0 or v > 10000) then raise exception 'O percentual do prêmio da cartela precisa ser de 1%% a 100%%'; end if;
  if coalesce((data->>'levels_active')::boolean, false)
     and not exists (select 1 from public.city_levels l where l.city_id = city_save_gamification.city) then
    raise exception 'Cadastre pelo menos um nível antes de ligar os níveis';
  end if;
  select * into old from public.city_gamification x where x.city_id = city_save_gamification.city;
  insert into public.city_gamification as x (city_id, welcome_spin, comeback_days, referral_spin, stamps_active, stamps_needed,
    stamps_min_order_cents, stamps_reward_kind, stamps_reward_value, stamps_reward_max_cents, levels_active, reward_valid_days)
  values (city, coalesce((data->>'welcome_spin')::boolean, false), back, coalesce((data->>'referral_spin')::boolean, false),
    coalesce((data->>'stamps_active')::boolean, false), needed, greatest(coalesce((data->>'stamps_min_order_cents')::int, 0), 0),
    k, case when k = 'frete_gratis' then 0 else v end,
    case when k = 'percentual' then nullif(coalesce((data->>'stamps_reward_max_cents')::int, 0), 0) end,
    coalesce((data->>'levels_active')::boolean, false), days)
  on conflict (city_id) do update set welcome_spin = excluded.welcome_spin, comeback_days = excluded.comeback_days,
    referral_spin = excluded.referral_spin, stamps_active = excluded.stamps_active, stamps_needed = excluded.stamps_needed,
    stamps_min_order_cents = excluded.stamps_min_order_cents, stamps_reward_kind = excluded.stamps_reward_kind,
    stamps_reward_value = excluded.stamps_reward_value, stamps_reward_max_cents = excluded.stamps_reward_max_cents,
    levels_active = excluded.levels_active, reward_valid_days = excluded.reward_valid_days, updated_at = now()
  returning * into new;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (city, (select auth.uid()), 'city_gamification', city::text, 'gamificacao', to_jsonb(old), to_jsonb(new));
end $$;
revoke all on function public.city_save_gamification(uuid, jsonb) from public, anon;
grant execute on function public.city_save_gamification(uuid, jsonb) to authenticated;

-- Salva as missões como estão na tela (até 5): com id altera, sem id cria, as que sumiram são apagadas.
create function public.city_save_missions(city uuid, missions jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  x jsonb;
  mid uuid;
  k public.coupon_type;
  v int;
  t int;
  ttl text;
  keep uuid[] := '{}';
  pos smallint := 0;
  before_ jsonb;
begin
  perform app.require_city_admin(city);
  if jsonb_typeof(missions) <> 'array' then raise exception 'Lista de missões inválida'; end if;
  if jsonb_array_length(missions) > 5 then raise exception 'A cidade pode ter até 5 missões'; end if;
  select coalesce(jsonb_agg(to_jsonb(m) order by m.position), '[]') into before_ from public.city_missions m where m.city_id = city_save_missions.city;
  for x in select * from jsonb_array_elements(missions) loop
    mid := nullif(x->>'id', '')::uuid;
    k := (x->>'reward_kind')::public.coupon_type;
    v := coalesce((x->>'reward_value')::int, 0);
    t := coalesce((x->>'target_orders')::int, 0);
    ttl := trim(coalesce(x->>'title', ''));
    pos := pos + 1;
    if char_length(ttl) < 3 or char_length(ttl) > 60 then raise exception 'Dê um nome de 3 a 60 letras para cada missão'; end if;
    if t < 2 or t > 20 then raise exception 'A missão "%" precisa pedir de 2 a 20 pedidos', ttl; end if;
    if k = 'valor' and v <= 0 then raise exception 'Informe o valor do prêmio de "%"', ttl; end if;
    if k = 'percentual' and (v <= 0 or v > 10000) then raise exception 'O percentual do prêmio de "%" precisa ser de 1%% a 100%%', ttl; end if;
    if k = 'frete_gratis' then v := 0; end if;
    if mid is null then
      insert into public.city_missions (city_id, title, target_orders, min_order_cents, reward_kind, reward_value, reward_max_cents, active, position)
      values (city, ttl, t, greatest(coalesce((x->>'min_order_cents')::int, 0), 0), k, v,
              case when k = 'percentual' then nullif(coalesce((x->>'reward_max_cents')::int, 0), 0) end,
              coalesce((x->>'active')::boolean, true), pos)
      returning id into mid;
    else
      update public.city_missions m set title = ttl, target_orders = t, min_order_cents = greatest(coalesce((x->>'min_order_cents')::int, 0), 0),
        reward_kind = k, reward_value = v, reward_max_cents = case when k = 'percentual' then nullif(coalesce((x->>'reward_max_cents')::int, 0), 0) end,
        active = coalesce((x->>'active')::boolean, true), position = pos
      where m.id = mid and m.city_id = city_save_missions.city;
      if not found then raise exception 'Missão não encontrada'; end if;
    end if;
    keep := keep || mid;
  end loop;
  delete from public.city_missions m where m.city_id = city_save_missions.city and not (m.id = any (keep));
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (city, (select auth.uid()), 'city_missions', city::text, 'missoes', before_,
          (select jsonb_agg(to_jsonb(m) order by m.position) from public.city_missions m where m.city_id = city_save_missions.city));
end $$;
revoke all on function public.city_save_missions(uuid, jsonb) from public, anon;
grant execute on function public.city_save_missions(uuid, jsonb) to authenticated;

-- Salva os níveis (até 4), cada um com um valor mínimo diferente no mês.
create function public.city_save_levels(city uuid, levels jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  x jsonb;
  lid uuid;
  k public.coupon_type;
  v int;
  minv int;
  nm text;
  keep uuid[] := '{}';
  pos smallint := 0;
  before_ jsonb;
begin
  perform app.require_city_admin(city);
  if jsonb_typeof(levels) <> 'array' then raise exception 'Lista de níveis inválida'; end if;
  if jsonb_array_length(levels) > 4 then raise exception 'A cidade pode ter até 4 níveis'; end if;
  if (select count(distinct (e->>'min_spend_cents')) from jsonb_array_elements(levels) e) <> jsonb_array_length(levels) then
    raise exception 'Cada nível precisa de um valor mínimo diferente';
  end if;
  select coalesce(jsonb_agg(to_jsonb(l) order by l.min_spend_cents), '[]') into before_ from public.city_levels l where l.city_id = city_save_levels.city;
  -- tira primeiro os que sumiram, para o valor mínimo não bater com um nível que vai sair
  delete from public.city_levels l where l.city_id = city_save_levels.city
    and not (l.id = any (select nullif(e->>'id', '')::uuid from jsonb_array_elements(levels) e where nullif(e->>'id', '') is not null));
  for x in select * from jsonb_array_elements(levels) loop
    lid := nullif(x->>'id', '')::uuid;
    k := (x->>'reward_kind')::public.coupon_type;
    v := coalesce((x->>'reward_value')::int, 0);
    minv := coalesce((x->>'min_spend_cents')::int, 0);
    nm := trim(coalesce(x->>'name', ''));
    pos := pos + 1;
    if char_length(nm) < 2 or char_length(nm) > 20 then raise exception 'Dê um nome de 2 a 20 letras para cada nível'; end if;
    if minv <= 0 then raise exception 'Informe quanto o cliente precisa pedir no mês para chegar em "%"', nm; end if;
    if k = 'valor' and v <= 0 then raise exception 'Informe o valor do prêmio de "%"', nm; end if;
    if k = 'percentual' and (v <= 0 or v > 10000) then raise exception 'O percentual do prêmio de "%" precisa ser de 1%% a 100%%', nm; end if;
    if k = 'frete_gratis' then v := 0; end if;
    if lid is null then
      insert into public.city_levels (city_id, name, min_spend_cents, reward_kind, reward_value, reward_max_cents, position)
      values (city, nm, minv, k, v, case when k = 'percentual' then nullif(coalesce((x->>'reward_max_cents')::int, 0), 0) end, pos)
      returning id into lid;
    else
      update public.city_levels l set name = nm, min_spend_cents = minv, reward_kind = k, reward_value = v,
        reward_max_cents = case when k = 'percentual' then nullif(coalesce((x->>'reward_max_cents')::int, 0), 0) end, position = pos
      where l.id = lid and l.city_id = city_save_levels.city;
      if not found then raise exception 'Nível não encontrado'; end if;
    end if;
    keep := keep || lid;
  end loop;
  update public.city_gamification g set levels_active = false, updated_at = now()
  where g.city_id = city_save_levels.city and g.levels_active and not exists (select 1 from public.city_levels l where l.city_id = g.city_id);
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (city, (select auth.uid()), 'city_levels', city::text, 'niveis', before_,
          (select jsonb_agg(to_jsonb(l) order by l.min_spend_cents) from public.city_levels l where l.city_id = city_save_levels.city));
end $$;
revoke all on function public.city_save_levels(uuid, jsonb) from public, anon;
grant execute on function public.city_save_levels(uuid, jsonb) to authenticated;
