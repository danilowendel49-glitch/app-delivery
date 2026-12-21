-- Roleta e pedido premiado (regra do Danilo em 21/12).
-- Roleta: cada pedido do app entregue dá 1 giro; o prêmio é um cupom só do cliente (entrega grátis, valor ou porcentagem),
-- pago pela operação, com validade. A cidade liga, desliga e escolhe o período, os prêmios e a chance de cada um.
-- Pedido premiado: quem pede pelo app no período concorre com 1 número por pedido entregue; o sistema sorteia sozinho
-- no fim, guarda o registro, e o ganhador tem um prazo para resgatar, senão sai outro.
-- Tudo nasce desligado: promoção com sorteio pode precisar de autorização antes de ir para os clientes.
-- Nenhuma tabela daqui é lida direto pelo app: tudo passa pelas funções.

-- ---------------------------------------------------------------------------
-- 1) Roleta
-- ---------------------------------------------------------------------------
create type public.wheel_prize_kind as enum ('valor', 'percentual', 'frete_gratis', 'nada');

create table public.city_wheels (
  city_id uuid primary key references public.cities (id) on delete cascade,
  active boolean not null default false,
  starts_at timestamptz,
  ends_at timestamptz,
  min_order_cents integer not null default 0 check (min_order_cents >= 0),
  prize_valid_days integer not null default 7 check (prize_valid_days between 1 and 90),
  updated_at timestamptz not null default now(),
  check (starts_at is null or ends_at is null or ends_at > starts_at)
);
alter table public.city_wheels enable row level security;
revoke all on public.city_wheels from anon, authenticated;

create table public.wheel_prizes (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id) on delete cascade,
  label text not null check (char_length(label) between 2 and 40),
  kind public.wheel_prize_kind not null,
  value integer not null default 0 check (value >= 0),
  weight integer not null check (weight between 1 and 1000),
  min_order_cents integer not null default 0 check (min_order_cents >= 0),
  max_discount_cents integer check (max_discount_cents > 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (kind <> 'valor' or value > 0),
  check (kind <> 'percentual' or value between 1 and 10000)
);
create index wheel_prizes_city_idx on public.wheel_prizes (city_id);
alter table public.wheel_prizes enable row level security;
revoke all on public.wheel_prizes from anon, authenticated;

create table public.wheel_spins (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id) on delete cascade,
  customer_id uuid not null references public.profiles (id) on delete cascade,
  order_id uuid not null unique references public.orders (id) on delete cascade,
  earned_at timestamptz not null default now(),
  spun_at timestamptz,
  prize_id uuid references public.wheel_prizes (id) on delete set null,
  prize_label text,
  prize_kind public.wheel_prize_kind,
  prize_value integer,
  coupon_id uuid references public.coupons (id) on delete set null
);
create index wheel_spins_customer_idx on public.wheel_spins (customer_id, city_id, earned_at);
create index wheel_spins_city_idx on public.wheel_spins (city_id, earned_at);
create index wheel_spins_prize_idx on public.wheel_spins (prize_id);
create index wheel_spins_coupon_idx on public.wheel_spins (coupon_id);
alter table public.wheel_spins enable row level security;
revoke all on public.wheel_spins from anon, authenticated;

-- A roleta está aberta agora? Ligada, dentro do período e com pelo menos um prêmio.
create function app.wheel_open(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.city_wheels w
    where w.city_id = c and w.active
      and (w.starts_at is null or w.starts_at <= now()) and (w.ends_at is null or w.ends_at > now())
      and exists (select 1 from public.wheel_prizes p where p.city_id = c and p.active));
$$;
revoke execute on function app.wheel_open(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2) Pedido premiado
-- ---------------------------------------------------------------------------
create type public.raffle_status as enum ('rascunho', 'ativo', 'sorteado', 'encerrado', 'cancelado');
create type public.raffle_draw_status as enum ('aguardando', 'resgatado', 'entregue', 'expirado');

create table public.raffles (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id) on delete cascade,
  title text not null check (char_length(title) between 3 and 60),
  prize text not null check (char_length(prize) between 2 and 120),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  draw_at timestamptz not null,
  min_order_cents integer not null default 0 check (min_order_cents >= 0),
  claim_days integer not null default 7 check (claim_days between 1 and 60),
  status public.raffle_status not null default 'rascunho',
  drawn_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (draw_at >= ends_at)
);
create index raffles_city_idx on public.raffles (city_id, status);
create index raffles_created_by_idx on public.raffles (created_by);
alter table public.raffles enable row level security;
revoke all on public.raffles from anon, authenticated;

create table public.raffle_tickets (
  id uuid primary key default gen_random_uuid(),
  raffle_id uuid not null references public.raffles (id) on delete cascade,
  city_id uuid not null references public.cities (id) on delete cascade,
  customer_id uuid not null references public.profiles (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  number integer not null check (number > 0),
  created_at timestamptz not null default now(),
  unique (raffle_id, order_id),
  unique (raffle_id, number)
);
create index raffle_tickets_customer_idx on public.raffle_tickets (customer_id);
create index raffle_tickets_order_idx on public.raffle_tickets (order_id);
create index raffle_tickets_city_idx on public.raffle_tickets (city_id);
alter table public.raffle_tickets enable row level security;
revoke all on public.raffle_tickets from anon, authenticated;

create table public.raffle_draws (
  id uuid primary key default gen_random_uuid(),
  raffle_id uuid not null references public.raffles (id) on delete cascade,
  city_id uuid not null references public.cities (id) on delete cascade,
  ticket_id uuid not null references public.raffle_tickets (id) on delete cascade,
  customer_id uuid not null references public.profiles (id) on delete cascade,
  position integer not null check (position > 0),
  tickets_count integer not null,
  drawn_at timestamptz not null default now(),
  claim_until timestamptz not null,
  status public.raffle_draw_status not null default 'aguardando',
  claimed_at timestamptz,
  delivered_at timestamptz,
  delivered_by uuid references public.profiles (id) on delete set null,
  unique (raffle_id, position),
  unique (raffle_id, ticket_id)
);
-- um ganhador valendo por vez
create unique index raffle_draws_one_winner_idx on public.raffle_draws (raffle_id) where status <> 'expirado';
create index raffle_draws_customer_idx on public.raffle_draws (customer_id);
create index raffle_draws_ticket_idx on public.raffle_draws (ticket_id);
create index raffle_draws_city_idx on public.raffle_draws (city_id);
create index raffle_draws_delivered_by_idx on public.raffle_draws (delivered_by);
alter table public.raffle_draws enable row level security;
revoke all on public.raffle_draws from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3) Pedido entregue: ganha o giro e o número
-- ---------------------------------------------------------------------------
create function app.orders_prizes()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r public.raffles;
begin
  if new.status = old.status or new.status <> 'entregue' or new.source <> 'app' or new.customer_id is null then
    return new;
  end if;

  if app.wheel_open(new.city_id)
     and new.subtotal_cents >= (select w.min_order_cents from public.city_wheels w where w.city_id = new.city_id) then
    insert into public.wheel_spins (city_id, customer_id, order_id) values (new.city_id, new.customer_id, new.id)
    on conflict on constraint wheel_spins_order_id_key do nothing;
  end if;

  -- a trava no sorteio põe os números em fila, um depois do outro
  for r in select * from public.raffles f
           where f.city_id = new.city_id and f.status = 'ativo'
             and new.created_at >= f.starts_at and new.created_at < f.ends_at
             and new.subtotal_cents >= f.min_order_cents
           order by f.id for update loop
    insert into public.raffle_tickets (raffle_id, city_id, customer_id, order_id, number)
    select r.id, new.city_id, new.customer_id, new.id,
           coalesce((select max(t.number) from public.raffle_tickets t where t.raffle_id = r.id), 0) + 1
    on conflict on constraint raffle_tickets_raffle_id_order_id_key do nothing;
  end loop;
  return new;
end $$;
create trigger orders_prizes after update of status on public.orders
  for each row execute function app.orders_prizes();

-- ---------------------------------------------------------------------------
-- 4) Cliente: ver e girar a roleta
-- ---------------------------------------------------------------------------
create function public.wheel_spin()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  city uuid := app.current_city();
  w public.city_wheels;
  sp public.wheel_spins;
  pz public.wheel_prizes;
  total int;
  pick int;
  new_code text;
  cid uuid;
  until timestamptz;
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;
  if not app.wheel_open(city) then raise exception 'A roleta está fechada no momento'; end if;
  select * into w from public.city_wheels where city_id = city;

  select * into sp from public.wheel_spins s
  where s.customer_id = uid and s.city_id = city and s.spun_at is null
  order by s.earned_at, s.id limit 1 for update skip locked;
  if sp.id is null then raise exception 'Você não tem giro agora. Cada pedido entregue vale um giro.'; end if;

  -- sorteio com peso: cada prêmio ocupa uma fatia do tamanho da chance dele
  select sum(p.weight) into total from public.wheel_prizes p where p.city_id = city and p.active;
  pick := (('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint % total)::int;
  select q.id into cid from (
    select p.id, sum(p.weight) over (order by p.created_at, p.id) as upto
    from public.wheel_prizes p where p.city_id = city and p.active) q
  where q.upto > pick order by q.upto limit 1;
  select * into pz from public.wheel_prizes where id = cid;
  cid := null;

  if pz.kind <> 'nada' then
    until := now() + make_interval(days => w.prize_valid_days);
    perform app.as_server();
    loop
      new_code := 'ROLETA' || upper(encode(extensions.gen_random_bytes(3), 'hex'));
      begin
        insert into public.coupons (city_id, code, title, type, value, rules, valid_from, valid_to, usage_limit, active, profile_id, store_share_bp)
        values (city, new_code, pz.label, pz.kind::text::public.coupon_type, case when pz.kind = 'frete_gratis' then 0 else pz.value end,
                jsonb_strip_nulls(jsonb_build_object('min_order_cents', nullif(pz.min_order_cents, 0),
                  'max_discount_cents', pz.max_discount_cents, 'per_customer_limit', 1, 'origin', 'roleta')),
                now(), until, 1, true, uid, 0)
        returning id into cid;
        exit;
      exception when unique_violation then null;  -- código repetido: tenta outro
      end;
    end loop;
  end if;

  update public.wheel_spins s set spun_at = now(), prize_id = pz.id, prize_label = pz.label, prize_kind = pz.kind,
    prize_value = pz.value, coupon_id = cid
  where s.id = sp.id;

  return jsonb_build_object('prize_id', pz.id, 'label', pz.label, 'kind', pz.kind, 'value', pz.value,
    'coupon_code', new_code, 'valid_to', until, 'min_order_cents', pz.min_order_cents,
    'spins_left', (select count(*) from public.wheel_spins s where s.customer_id = uid and s.city_id = city and s.spun_at is null));
end $$;
revoke all on function public.wheel_spin() from public, anon;
grant execute on function public.wheel_spin() to authenticated;

-- Tudo que o cliente vê de prêmios: a roleta, os sorteios abertos, os números dele e o que ele ganhou
create function public.my_prizes()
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
      'spins', (select count(*) from public.wheel_spins s where s.customer_id = uid and s.city_id = city and s.spun_at is null),
      'slices', case when is_open then (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'label', p.label, 'kind', p.kind)
          order by p.created_at, p.id), '[]') from public.wheel_prizes p where p.city_id = city and p.active) else '[]'::jsonb end,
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

-- O ganhador avisa que quer o prêmio, dentro do prazo
create function public.raffle_claim(draw_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  d public.raffle_draws;
begin
  select * into d from public.raffle_draws x where x.id = raffle_claim.draw_id and x.customer_id = uid for update;
  if d.id is null then raise exception 'Prêmio não encontrado'; end if;
  if d.status in ('resgatado', 'entregue') then return; end if;
  if d.status = 'expirado' or d.claim_until < now() then raise exception 'O prazo para resgatar este prêmio acabou'; end if;
  update public.raffle_draws x set status = 'resgatado', claimed_at = now() where x.id = d.id;
end $$;
revoke all on function public.raffle_claim(uuid) from public, anon;
grant execute on function public.raffle_claim(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5) O sorteio
-- ---------------------------------------------------------------------------
-- Sorteia um número entre os que concorrem. Quem já foi sorteado neste sorteio não concorre de novo.
-- Devolve o sorteado, ou nulo se já existe ganhador valendo ou se não sobrou ninguém (aí o sorteio encerra).
create function app.raffle_draw(raffle uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  f public.raffles;
  tk public.raffle_tickets;
  did uuid;
  n int;
begin
  select * into f from public.raffles x where x.id = raffle for update;
  if f.id is null or f.status not in ('ativo', 'sorteado') then return null; end if;
  if exists (select 1 from public.raffle_draws d where d.raffle_id = f.id and d.status <> 'expirado') then return null; end if;

  select count(*) into n from public.raffle_tickets t where t.raffle_id = f.id;
  select * into tk from public.raffle_tickets t
  where t.raffle_id = f.id
    and t.customer_id not in (select d.customer_id from public.raffle_draws d where d.raffle_id = f.id)
  order by extensions.gen_random_bytes(16) limit 1;

  if tk.id is null then
    update public.raffles x set status = 'encerrado', drawn_at = coalesce(x.drawn_at, now()) where x.id = f.id;
    insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
    values (f.city_id, (select auth.uid()), 'raffles', f.id::text, 'sem_ganhador', null, jsonb_build_object('tickets', n));
    return null;
  end if;

  insert into public.raffle_draws (raffle_id, city_id, ticket_id, customer_id, position, tickets_count, claim_until)
  values (f.id, f.city_id, tk.id, tk.customer_id,
          (select count(*) + 1 from public.raffle_draws d where d.raffle_id = f.id), n,
          now() + make_interval(days => f.claim_days))
  returning id into did;
  update public.raffles x set status = 'sorteado', drawn_at = coalesce(x.drawn_at, now()) where x.id = f.id;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (f.city_id, (select auth.uid()), 'raffles', f.id::text, 'sorteio', null,
          jsonb_build_object('draw_id', did, 'number', tk.number, 'order_id', tk.order_id, 'tickets', n));
  return did;
end $$;
revoke execute on function app.raffle_draw(uuid) from public, anon, authenticated;

-- Relógio: sorteia o que chegou na hora e passa adiante o prêmio que ninguém resgatou no prazo
create function app.run_raffles()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  r record;
  n int := 0;
begin
  for r in select d.id, d.raffle_id from public.raffle_draws d
           where d.status = 'aguardando' and d.claim_until < now() order by d.id for update loop
    update public.raffle_draws d set status = 'expirado' where d.id = r.id;
    perform app.raffle_draw(r.raffle_id);
    n := n + 1;
  end loop;
  for r in select f.id from public.raffles f where f.status = 'ativo' and f.draw_at <= now() order by f.id loop
    perform app.raffle_draw(r.id);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function app.run_raffles() from public, anon, authenticated;
select cron.schedule('pedido-premiado', '*/5 * * * *', 'select app.run_raffles()');

-- ---------------------------------------------------------------------------
-- 6) Painel da cidade
-- ---------------------------------------------------------------------------
create function public.city_prizes(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  w public.city_wheels;
begin
  perform app.require_city_staff(city);
  select * into w from public.city_wheels where city_id = city_prizes.city;
  return jsonb_build_object(
    'is_admin', app.is_city_admin(city),
    'wheel', jsonb_build_object('active', coalesce(w.active, false), 'open', app.wheel_open(city),
      'starts_at', w.starts_at, 'ends_at', w.ends_at, 'min_order_cents', coalesce(w.min_order_cents, 0),
      'prize_valid_days', coalesce(w.prize_valid_days, 7)),
    'prizes', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'label', p.label, 'kind', p.kind, 'value', p.value,
        'weight', p.weight, 'min_order_cents', p.min_order_cents, 'max_discount_cents', p.max_discount_cents, 'active', p.active,
        'won', (select count(*) from public.wheel_spins s where s.prize_id = p.id)) order by p.created_at, p.id), '[]')
      from public.wheel_prizes p where p.city_id = city_prizes.city),
    'wheel_stats', (select jsonb_build_object(
        'earned', count(*), 'spun', count(*) filter (where s.spun_at is not null),
        'coupons', count(s.coupon_id),
        'coupons_used', (select count(distinct o.coupon_id) from public.orders o
                         join public.wheel_spins s2 on s2.coupon_id = o.coupon_id
                         where s2.city_id = city_prizes.city and s2.earned_at > now() - interval '30 days' and app.is_sale(o.status)),
        'discount_cents', (select coalesce(sum(o.discount_cents), 0) from public.orders o
                           join public.wheel_spins s2 on s2.coupon_id = o.coupon_id
                           where s2.city_id = city_prizes.city and s2.earned_at > now() - interval '30 days' and app.is_sale(o.status)))
      from public.wheel_spins s where s.city_id = city_prizes.city and s.earned_at > now() - interval '30 days'),
    'raffles', (select coalesce(jsonb_agg(x.j order by x.created_at desc), '[]') from (
      select f.created_at, jsonb_build_object('id', f.id, 'title', f.title, 'prize', f.prize, 'starts_at', f.starts_at,
        'ends_at', f.ends_at, 'draw_at', f.draw_at, 'min_order_cents', f.min_order_cents, 'claim_days', f.claim_days,
        'status', f.status, 'drawn_at', f.drawn_at,
        'tickets', (select count(*) from public.raffle_tickets t where t.raffle_id = f.id),
        'participants', (select count(distinct t.customer_id) from public.raffle_tickets t where t.raffle_id = f.id),
        'draws', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'position', d.position, 'number', t.number,
            'customer_name', pr.full_name, 'order_number', o.number, 'status', d.status, 'drawn_at', d.drawn_at,
            'claim_until', d.claim_until, 'tickets_count', d.tickets_count) order by d.position), '[]')
          from public.raffle_draws d
          join public.raffle_tickets t on t.id = d.ticket_id
          join public.orders o on o.id = t.order_id
          join public.profiles pr on pr.id = d.customer_id
          where d.raffle_id = f.id)) as j
      from public.raffles f where f.city_id = city_prizes.city
      order by f.created_at desc limit 50) x));
end $$;
revoke all on function public.city_prizes(uuid) from public, anon;
grant execute on function public.city_prizes(uuid) to authenticated;

create function public.city_save_wheel(city uuid, data jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  old public.city_wheels;
  new public.city_wheels;
  on_ boolean := coalesce((data->>'active')::boolean, false);
  s timestamptz := nullif(data->>'starts_at', '')::timestamptz;
  e timestamptz := nullif(data->>'ends_at', '')::timestamptz;
  min_ int := coalesce((data->>'min_order_cents')::int, 0);
  days int := coalesce((data->>'prize_valid_days')::int, 7);
begin
  perform app.require_city_admin(city);
  if min_ < 0 then raise exception 'O pedido mínimo não pode ser negativo'; end if;
  if days < 1 or days > 90 then raise exception 'A validade do prêmio precisa ser de 1 a 90 dias'; end if;
  if s is not null and e is not null and e <= s then raise exception 'O fim do período precisa ser depois do início'; end if;
  if on_ and not exists (select 1 from public.wheel_prizes p where p.city_id = city_save_wheel.city and p.active and p.kind <> 'nada') then
    raise exception 'Cadastre pelo menos um prêmio antes de ligar a roleta';
  end if;
  select * into old from public.city_wheels w where w.city_id = city_save_wheel.city;
  insert into public.city_wheels as w (city_id, active, starts_at, ends_at, min_order_cents, prize_valid_days)
  values (city, on_, s, e, min_, days)
  on conflict on constraint city_wheels_pkey do update
    set active = excluded.active, starts_at = excluded.starts_at, ends_at = excluded.ends_at,
        min_order_cents = excluded.min_order_cents, prize_valid_days = excluded.prize_valid_days, updated_at = now()
  returning * into new;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (city, (select auth.uid()), 'city_wheels', city::text, 'roleta', to_jsonb(old), to_jsonb(new));
end $$;
revoke all on function public.city_save_wheel(uuid, jsonb) from public, anon;
grant execute on function public.city_save_wheel(uuid, jsonb) to authenticated;

create function public.city_save_wheel_prize(city uuid, data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  pid uuid := nullif(data->>'id', '')::uuid;
  k public.wheel_prize_kind := (data->>'kind')::public.wheel_prize_kind;
  v int := coalesce((data->>'value')::int, 0);
  wt int := coalesce((data->>'weight')::int, 0);
  lbl text := trim(coalesce(data->>'label', ''));
  min_ int := coalesce((data->>'min_order_cents')::int, 0);
  max_ int := nullif(coalesce((data->>'max_discount_cents')::int, 0), 0);
  on_ boolean := coalesce((data->>'active')::boolean, true);
begin
  perform app.require_city_admin(city);
  if char_length(lbl) < 2 or char_length(lbl) > 40 then raise exception 'Dê um nome de 2 a 40 letras para o prêmio'; end if;
  if wt < 1 or wt > 1000 then raise exception 'A chance precisa ser um número de 1 a 1000'; end if;
  if k = 'valor' and v <= 0 then raise exception 'Informe o valor do desconto'; end if;
  if k = 'percentual' and (v <= 0 or v > 10000) then raise exception 'O percentual precisa ser de 1%% a 100%%'; end if;
  if min_ < 0 then raise exception 'O pedido mínimo não pode ser negativo'; end if;
  if k in ('frete_gratis', 'nada') then v := 0; end if;
  if k <> 'percentual' then max_ := null; end if;
  if k = 'nada' then min_ := 0; end if;

  if pid is null then
    if (select count(*) from public.wheel_prizes p where p.city_id = city_save_wheel_prize.city) >= 12 then
      raise exception 'A roleta aceita até 12 fatias';
    end if;
    insert into public.wheel_prizes (city_id, label, kind, value, weight, min_order_cents, max_discount_cents, active)
    values (city, lbl, k, v, wt, min_, max_, on_) returning id into pid;
  else
    update public.wheel_prizes p set label = lbl, kind = k, value = v, weight = wt, min_order_cents = min_,
      max_discount_cents = max_, active = on_
    where p.id = pid and p.city_id = city_save_wheel_prize.city;
    if not found then raise exception 'Prêmio não encontrado'; end if;
  end if;
  -- sem prêmio de verdade a roleta não fica ligada
  update public.city_wheels w set active = false, updated_at = now()
  where w.city_id = city_save_wheel_prize.city and w.active
    and not exists (select 1 from public.wheel_prizes p where p.city_id = w.city_id and p.active and p.kind <> 'nada');
  return pid;
end $$;
revoke all on function public.city_save_wheel_prize(uuid, jsonb) from public, anon;
grant execute on function public.city_save_wheel_prize(uuid, jsonb) to authenticated;

create function public.city_remove_wheel_prize(prize uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c uuid;
begin
  select p.city_id into c from public.wheel_prizes p where p.id = prize;
  perform app.require_city_admin(c);
  delete from public.wheel_prizes p where p.id = prize;
  update public.city_wheels w set active = false, updated_at = now()
  where w.city_id = c and w.active
    and not exists (select 1 from public.wheel_prizes p where p.city_id = w.city_id and p.active and p.kind <> 'nada');
end $$;
revoke all on function public.city_remove_wheel_prize(uuid) from public, anon;
grant execute on function public.city_remove_wheel_prize(uuid) to authenticated;

-- Cria ou edita um sorteio. Depois de sorteado não muda mais.
create function public.city_save_raffle(city uuid, data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  rid uuid := nullif(data->>'id', '')::uuid;
  old public.raffles;
  new public.raffles;
  ttl text := trim(coalesce(data->>'title', ''));
  prz text := trim(coalesce(data->>'prize', ''));
  s timestamptz := nullif(data->>'starts_at', '')::timestamptz;
  e timestamptz := nullif(data->>'ends_at', '')::timestamptz;
  dr timestamptz := nullif(data->>'draw_at', '')::timestamptz;
  min_ int := coalesce((data->>'min_order_cents')::int, 0);
  days int := coalesce((data->>'claim_days')::int, 7);
begin
  perform app.require_city_admin(city);
  if char_length(ttl) < 3 or char_length(ttl) > 60 then raise exception 'Dê um nome de 3 a 60 letras para o sorteio'; end if;
  if char_length(prz) < 2 or char_length(prz) > 120 then raise exception 'Diga qual é o prêmio'; end if;
  if s is null or e is null then raise exception 'Informe o início e o fim do período'; end if;
  if e <= s then raise exception 'O fim do período precisa ser depois do início'; end if;
  if min_ < 0 then raise exception 'O pedido mínimo não pode ser negativo'; end if;
  if days < 1 or days > 60 then raise exception 'O prazo para resgatar precisa ser de 1 a 60 dias'; end if;
  -- por padrão sorteia 2 horas depois do fim, para dar tempo de os últimos pedidos serem entregues
  dr := coalesce(dr, e + interval '2 hours');
  if dr < e then raise exception 'O sorteio precisa ser depois do fim do período'; end if;

  if rid is null then
    insert into public.raffles (city_id, title, prize, starts_at, ends_at, draw_at, min_order_cents, claim_days, created_by)
    values (city, ttl, prz, s, e, dr, min_, days, (select auth.uid())) returning * into new;
  else
    select * into old from public.raffles f where f.id = rid and f.city_id = city_save_raffle.city for update;
    if old.id is null then raise exception 'Sorteio não encontrado'; end if;
    if old.status not in ('rascunho', 'ativo') then raise exception 'Este sorteio já foi encerrado e não pode mais ser alterado'; end if;
    update public.raffles f set title = ttl, prize = prz, starts_at = s, ends_at = e, draw_at = dr,
      min_order_cents = min_, claim_days = days
    where f.id = rid returning * into new;
  end if;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (city, (select auth.uid()), 'raffles', new.id::text, case when rid is null then 'criar' else 'editar' end,
          to_jsonb(old), to_jsonb(new));
  return new.id;
end $$;
revoke all on function public.city_save_raffle(uuid, jsonb) from public, anon;
grant execute on function public.city_save_raffle(uuid, jsonb) to authenticated;

-- Ações do sorteio: ativar, cancelar, sortear (depois do fim do período) e marcar o prêmio como entregue
create function public.city_raffle_action(raffle uuid, action text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  f public.raffles;
begin
  select * into f from public.raffles x where x.id = raffle for update;
  perform app.require_city_admin(f.city_id);
  if action = 'ativar' then
    if f.status <> 'rascunho' then raise exception 'Este sorteio já foi ativado'; end if;
    if f.ends_at <= now() then raise exception 'O período deste sorteio já acabou. Mude as datas antes de ativar.'; end if;
    update public.raffles x set status = 'ativo' where x.id = f.id;
  elsif action = 'cancelar' then
    if f.status not in ('rascunho', 'ativo') then raise exception 'Este sorteio já foi sorteado e não pode ser cancelado'; end if;
    update public.raffles x set status = 'cancelado' where x.id = f.id;
  elsif action = 'sortear' then
    if f.status <> 'ativo' then raise exception 'Este sorteio não está ativo'; end if;
    if f.ends_at > now() then raise exception 'O sorteio só pode ser feito depois do fim do período'; end if;
    perform app.raffle_draw(f.id);
    return;  -- o sorteio já deixa o registro
  elsif action = 'entregue' then
    update public.raffle_draws d set status = 'entregue', delivered_at = now(), delivered_by = (select auth.uid())
    where d.raffle_id = f.id and d.status in ('aguardando', 'resgatado');
    if not found then raise exception 'Não há ganhador esperando o prêmio neste sorteio'; end if;
    update public.raffles x set status = 'encerrado' where x.id = f.id;
  else
    raise exception 'Ação desconhecida';
  end if;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (f.city_id, (select auth.uid()), 'raffles', f.id::text, action, jsonb_build_object('status', f.status), null);
end $$;
revoke all on function public.city_raffle_action(uuid, text) from public, anon;
grant execute on function public.city_raffle_action(uuid, text) to authenticated;
