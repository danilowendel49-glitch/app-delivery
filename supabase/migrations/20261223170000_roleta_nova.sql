-- Roleta nova (pedido do Danilo em 23/12): o franqueado monta a roleta com a chance de cada prêmio em porcentagem
-- (a soma dá 100%), escolhe quantos giros cada pedido vale e pode pôr um limite por dia em cada prêmio.
-- Quando o limite do dia acaba, a chance daquele prêmio passa para "Não foi dessa vez" (se houver essa fatia),
-- para o gasto da operação nunca passar do que o franqueado escolheu.
-- As tabelas continuam sem leitura direta pelo app: tudo passa pelas funções.

-- ---------------------------------------------------------------------------
-- 1) Chance em pontos-base (2500 = 25%), giros por pedido e limite por dia
-- ---------------------------------------------------------------------------
alter table public.wheel_prizes drop constraint wheel_prizes_weight_check;

-- os pesos antigos viram porcentagem, na mesma proporção de antes (a sobra do arredondamento vai para a primeira fatia)
with t as (
  select p.id, p.city_id, p.weight,
         sum(p.weight) over (partition by p.city_id) as total,
         row_number() over (partition by p.city_id order by p.created_at, p.id) as n
  from public.wheel_prizes p
), bp as (
  select t.id, t.city_id, t.n, (t.weight * 10000 / t.total)::int as v from t
), fix as (
  select b.id, b.v + case when b.n = 1 then 10000 - sum(b.v) over (partition by b.city_id) else 0 end as v from bp b
)
update public.wheel_prizes p set weight = greatest(fix.v, 1) from fix where fix.id = p.id;

alter table public.wheel_prizes add constraint wheel_prizes_weight_check check (weight between 1 and 10000);
comment on column public.wheel_prizes.weight is 'Chance do prêmio em pontos-base: 2500 = 25%. As fatias ativas somam 10000.';

alter table public.wheel_prizes add column daily_limit integer check (daily_limit is null or daily_limit > 0);
comment on column public.wheel_prizes.daily_limit is 'Quantas vezes este prêmio pode sair por dia (dia de Goiás). Nulo = sem limite.';

-- ordem das fatias na roda (antes saía pela data de criação, que empata quando todas são salvas juntas)
alter table public.wheel_prizes add column position smallint not null default 0;
update public.wheel_prizes p set position = x.n
from (select id, (row_number() over (partition by city_id order by created_at, id))::smallint as n from public.wheel_prizes) x
where x.id = p.id;

alter table public.city_wheels add column spins_per_order integer not null default 1 check (spins_per_order between 1 and 5);

-- um pedido pode valer mais de um giro
alter table public.wheel_spins drop constraint wheel_spins_order_id_key;
alter table public.wheel_spins add column seq smallint not null default 1 check (seq between 1 and 5);
alter table public.wheel_spins add constraint wheel_spins_order_seq_key unique (order_id, seq);

-- Começo do dia de hoje em Goiás
create function app.today_start()
returns timestamptz language sql stable set search_path = '' as $$
  select ((now() at time zone 'America/Sao_Paulo')::date::timestamp at time zone 'America/Sao_Paulo');
$$;
revoke execute on function app.today_start() from public, anon, authenticated;

-- Chance valendo agora de cada fatia ativa: o prêmio que bateu o limite do dia fica com zero, e a chance dele
-- vai para a primeira fatia "Não foi dessa vez". Sem essa fatia, as outras dividem na mesma proporção.
create function app.wheel_live_weights(c uuid)
returns table (prize_id uuid, weight integer, sold_out boolean)
language sql stable security definer set search_path = '' as $$
  with p as (
    select x.id, x.kind, x.weight, x.position, x.created_at,
           x.daily_limit is not null and (select count(*) from public.wheel_spins s
             where s.prize_id = x.id and s.spun_at >= app.today_start()) >= x.daily_limit as out_
    from public.wheel_prizes x where x.city_id = c and x.active
  ), gone as (
    select coalesce(sum(p.weight) filter (where p.out_), 0)::int as w from p
  ), nada as (
    select p.id from p where p.kind = 'nada' and not p.out_ order by p.position, p.created_at, p.id limit 1
  )
  select p.id,
         case when p.out_ then 0
              when p.id = (select id from nada) then p.weight + (select w from gone)
              else p.weight end,
         p.out_
  from p;
$$;
revoke execute on function app.wheel_live_weights(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2) Pedido entregue: ganha quantos giros a cidade escolheu
-- ---------------------------------------------------------------------------
create or replace function app.orders_prizes()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r public.raffles;
  w public.city_wheels;
begin
  if new.status = old.status or new.status <> 'entregue' or new.source <> 'app' or new.customer_id is null then
    return new;
  end if;

  select * into w from public.city_wheels x where x.city_id = new.city_id;
  if app.wheel_open(new.city_id) and new.subtotal_cents >= w.min_order_cents then
    insert into public.wheel_spins (city_id, customer_id, order_id, seq)
    select new.city_id, new.customer_id, new.id, g from generate_series(1, w.spins_per_order) g
    on conflict on constraint wheel_spins_order_seq_key do nothing;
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

-- ---------------------------------------------------------------------------
-- 3) Girar: sorteio pela chance valendo agora
-- ---------------------------------------------------------------------------
create or replace function public.wheel_spin()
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

  -- a trava na roleta da cidade põe os giros em fila, para o limite do dia não estourar com dois giros juntos
  perform 1 from public.city_wheels x where x.city_id = city for update;

  select coalesce(sum(lw.weight), 0) into total from app.wheel_live_weights(city) lw;
  if total = 0 then raise exception 'Os prêmios de hoje acabaram. Seu giro fica guardado para amanhã.'; end if;
  pick := (('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint % total)::int;
  select q.id into cid from (
    select p.id, sum(lw.weight) over (order by p.position, p.created_at, p.id) as upto
    from app.wheel_live_weights(city) lw join public.wheel_prizes p on p.id = lw.prize_id
    where lw.weight > 0) q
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

-- ---------------------------------------------------------------------------
-- 4) Cliente: o que ele vê (agora com o valor do prêmio, para a roda escrever, e quantos giros vale o pedido)
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- 5) Painel da cidade
-- ---------------------------------------------------------------------------
-- Tudo de antes, mais: giros por pedido, limite e saídas de hoje de cada prêmio, e o pedido e a entrega médios
-- dos últimos 30 dias (para o painel estimar quanto custa cada giro).
create or replace function public.city_prizes(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  w public.city_wheels;
begin
  perform app.require_city_screen(city, 'premios');
  select * into w from public.city_wheels where city_id = city_prizes.city;
  return jsonb_build_object(
    'is_admin', app.is_city_admin(city),
    'wheel', jsonb_build_object('active', coalesce(w.active, false), 'open', app.wheel_open(city),
      'starts_at', w.starts_at, 'ends_at', w.ends_at, 'min_order_cents', coalesce(w.min_order_cents, 0),
      'prize_valid_days', coalesce(w.prize_valid_days, 7), 'spins_per_order', coalesce(w.spins_per_order, 1)),
    'prizes', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'label', p.label, 'kind', p.kind, 'value', p.value,
        'weight', p.weight, 'min_order_cents', p.min_order_cents, 'max_discount_cents', p.max_discount_cents, 'active', p.active,
        'daily_limit', p.daily_limit,
        'won', (select count(*) from public.wheel_spins s where s.prize_id = p.id),
        'today', (select count(*) from public.wheel_spins s where s.prize_id = p.id and s.spun_at >= app.today_start()))
        order by p.position, p.created_at, p.id), '[]')
      from public.wheel_prizes p where p.city_id = city_prizes.city),
    'averages', (select jsonb_build_object(
        'subtotal_cents', coalesce(round(avg(o.subtotal_cents)), 0)::int,
        'delivery_fee_cents', coalesce(round(avg(o.delivery_fee_cents + o.discount_cents) filter (where o.delivery_fee_cents > 0)), 0)::int,
        'orders', count(*))
      from public.orders o where o.city_id = city_prizes.city and o.status = 'entregue' and o.created_at > now() - interval '30 days'),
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

-- Liga, desliga e acerta o período, o pedido mínimo, a validade e quantos giros cada pedido vale.
create or replace function public.city_save_wheel(city uuid, data jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  old public.city_wheels;
  new public.city_wheels;
  on_ boolean := coalesce((data->>'active')::boolean, false);
  s timestamptz := nullif(data->>'starts_at', '')::timestamptz;
  e timestamptz := nullif(data->>'ends_at', '')::timestamptz;
  min_ int := coalesce((data->>'min_order_cents')::int, 0);
  days int := coalesce((data->>'prize_valid_days')::int, 7);
  per int;
begin
  perform app.require_city_admin(city);
  select * into old from public.city_wheels w where w.city_id = city_save_wheel.city;
  per := coalesce((data->>'spins_per_order')::int, old.spins_per_order, 1);
  if min_ < 0 then raise exception 'O pedido mínimo não pode ser negativo'; end if;
  if days < 1 or days > 90 then raise exception 'A validade do prêmio precisa ser de 1 a 90 dias'; end if;
  if per < 1 or per > 5 then raise exception 'Cada pedido pode valer de 1 a 5 giros'; end if;
  if s is not null and e is not null and e <= s then raise exception 'O fim do período precisa ser depois do início'; end if;
  if on_ and not exists (select 1 from public.wheel_prizes p where p.city_id = city_save_wheel.city and p.active and p.kind <> 'nada') then
    raise exception 'Cadastre pelo menos um prêmio antes de ligar a roleta';
  end if;
  if on_ and (select coalesce(sum(p.weight), 0) from public.wheel_prizes p where p.city_id = city_save_wheel.city and p.active) <> 10000 then
    raise exception 'As chances dos prêmios precisam somar 100%% antes de ligar a roleta';
  end if;
  insert into public.city_wheels as w (city_id, active, starts_at, ends_at, min_order_cents, prize_valid_days, spins_per_order)
  values (city, on_, s, e, min_, days, per)
  on conflict on constraint city_wheels_pkey do update
    set active = excluded.active, starts_at = excluded.starts_at, ends_at = excluded.ends_at,
        min_order_cents = excluded.min_order_cents, prize_valid_days = excluded.prize_valid_days,
        spins_per_order = excluded.spins_per_order, updated_at = now()
  returning * into new;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (city, (select auth.uid()), 'city_wheels', city::text, 'roleta', to_jsonb(old), to_jsonb(new));
end $$;
revoke all on function public.city_save_wheel(uuid, jsonb) from public, anon;
grant execute on function public.city_save_wheel(uuid, jsonb) to authenticated;

-- Salva todas as fatias de uma vez, como estão na tela: as que vêm com id são alteradas, as novas são criadas e as
-- que sumiram da lista são apagadas. As fatias ativas precisam somar 100%. O giro antigo guarda o nome do prêmio.
create function public.city_save_wheel_slices(city uuid, slices jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  x jsonb;
  pid uuid;
  k public.wheel_prize_kind;
  v int;
  wt int;
  lbl text;
  min_ int;
  max_ int;
  lim int;
  on_ boolean;
  keep uuid[] := '{}';
  pos smallint := 0;
  total int := 0;
  before_ jsonb;
begin
  perform app.require_city_admin(city);
  if jsonb_typeof(slices) <> 'array' then raise exception 'Lista de fatias inválida'; end if;
  if jsonb_array_length(slices) > 12 then raise exception 'A roleta aceita até 12 fatias'; end if;
  if jsonb_array_length(slices) < 2 then raise exception 'A roleta precisa de pelo menos 2 fatias'; end if;
  perform 1 from public.city_wheels w where w.city_id = city_save_wheel_slices.city for update;
  select coalesce(jsonb_agg(to_jsonb(p) order by p.position, p.created_at, p.id), '[]') into before_
  from public.wheel_prizes p where p.city_id = city_save_wheel_slices.city;

  for x in select * from jsonb_array_elements(slices) loop
    pid := nullif(x->>'id', '')::uuid;
    k := (x->>'kind')::public.wheel_prize_kind;
    v := coalesce((x->>'value')::int, 0);
    wt := coalesce((x->>'weight')::int, 0);
    lbl := trim(coalesce(x->>'label', ''));
    min_ := coalesce((x->>'min_order_cents')::int, 0);
    max_ := nullif(coalesce((x->>'max_discount_cents')::int, 0), 0);
    lim := nullif(coalesce((x->>'daily_limit')::int, 0), 0);
    on_ := coalesce((x->>'active')::boolean, true);
    if char_length(lbl) < 2 or char_length(lbl) > 40 then raise exception 'Dê um nome de 2 a 40 letras para cada prêmio'; end if;
    if wt < 1 or wt > 10000 then raise exception 'A chance de "%" precisa ser de 0,01%% a 100%%', lbl; end if;
    if k = 'valor' and v <= 0 then raise exception 'Informe o valor do desconto de "%"', lbl; end if;
    if k = 'percentual' and (v <= 0 or v > 10000) then raise exception 'O percentual de "%" precisa ser de 1%% a 100%%', lbl; end if;
    if min_ < 0 then raise exception 'O pedido mínimo não pode ser negativo'; end if;
    if lim is not null and lim < 0 then raise exception 'O limite por dia não pode ser negativo'; end if;
    if k in ('frete_gratis', 'nada') then v := 0; end if;
    if k <> 'percentual' then max_ := null; end if;
    if k = 'nada' then min_ := 0; lim := null; end if;
    if on_ then total := total + wt; end if;
    pos := pos + 1;

    if pid is null then
      insert into public.wheel_prizes (city_id, label, kind, value, weight, min_order_cents, max_discount_cents, daily_limit, active, position)
      values (city, lbl, k, v, wt, min_, max_, lim, on_, pos) returning id into pid;
    else
      update public.wheel_prizes p set label = lbl, kind = k, value = v, weight = wt, min_order_cents = min_,
        max_discount_cents = max_, daily_limit = lim, active = on_, position = pos
      where p.id = pid and p.city_id = city_save_wheel_slices.city;
      if not found then raise exception 'Prêmio não encontrado'; end if;
    end if;
    keep := keep || pid;
  end loop;

  if total <> 10000 then
    raise exception 'As chances precisam somar 100%% (agora somam %)', replace(rtrim(to_char(total / 100.0, 'FM990.99'), '.'), '.', ',') || '%';
  end if;
  if not exists (select 1 from jsonb_array_elements(slices) e where coalesce((e->>'active')::boolean, true) and e->>'kind' <> 'nada') then
    raise exception 'Cadastre pelo menos um prêmio de verdade';
  end if;

  delete from public.wheel_prizes p where p.city_id = city_save_wheel_slices.city and not (p.id = any (keep));

  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (city, (select auth.uid()), 'wheel_prizes', city::text, 'fatias', before_,
          (select jsonb_agg(to_jsonb(p) order by p.position, p.created_at, p.id) from public.wheel_prizes p where p.city_id = city_save_wheel_slices.city));
end $$;
revoke all on function public.city_save_wheel_slices(uuid, jsonb) from public, anon;
grant execute on function public.city_save_wheel_slices(uuid, jsonb) to authenticated;

-- As funções antigas de uma fatia por vez saem: com a chance em porcentagem, as fatias são salvas todas juntas.
drop function public.city_save_wheel_prize(uuid, jsonb);
drop function public.city_remove_wheel_prize(uuid);
