-- Horários de pico (Danilo, 20/12), no lugar da escala: o entregador fica online quando quiser.
-- A cidade avisa os horários de pico e pode pagar um bônus por entrega nesses horários
-- (cities.rules.peak_bonus_enabled, começa desligado; cities.rules.peak_bonus_cents, padrão 100 = R$ 1,00).
-- Cada horário pode ter um limite de entregadores: passando do limite, quem ficou online depois espera a vez
-- numa fila. Ninguém é punido: quem espera só não recebe oferta automática enquanto houver gente livre na frente.
-- A central continua podendo passar pedido na mão para qualquer um.

create table public.peak_windows (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities(id),
  weekday smallint not null check (weekday between 0 and 6),       -- 0 = domingo
  start_time time not null,
  end_time time not null check (end_time > start_time),
  max_partners integer check (max_partners >= 1),                  -- vazio = sem fila
  created_at timestamptz not null default now(),
  unique (city_id, weekday, start_time)
);
alter table public.peak_windows enable row level security;
alter table public.peak_windows force row level security;
create policy peak_windows_select on public.peak_windows for select to authenticated
  using (app.is_city_staff(city_id) or exists (select 1 from public.partners p where p.id = (select auth.uid()) and p.city_id = peak_windows.city_id));
create policy peak_windows_write on public.peak_windows for all to authenticated
  using (app.is_city_staff(city_id)) with check (app.is_city_staff(city_id));
grant select, insert, update, delete on public.peak_windows to authenticated;

-- Horário de pico valendo agora na cidade (hora de Brasília)
create function app.peak_now(c uuid, at_time timestamptz default now())
returns public.peak_windows language sql stable security definer set search_path = '' as $$
  select w.* from public.peak_windows w
  where w.city_id = c and w.weekday = extract(dow from at_time at time zone 'America/Sao_Paulo')::int
    and w.start_time <= (at_time at time zone 'America/Sao_Paulo')::time
    and w.end_time > (at_time at time zone 'America/Sao_Paulo')::time
  order by w.start_time limit 1;
$$;

-- Bônus por entrega no pico: só com a chave ligada e dentro de um horário de pico
create function app.peak_bonus(c uuid, at_time timestamptz default now())
returns integer language sql stable security definer set search_path = '' as $$
  select case when app.city_rule(c, 'peak_bonus_enabled', 0) = 1 and (app.peak_now(c, at_time)).id is not null
              then greatest(app.city_rule(c, 'peak_bonus_cents', 100), 0)::int else 0 end;
$$;

-- Quantos entregadores online, com vaga para pegar pedido, ficaram online antes deste
create function app.peak_ahead(pid uuid, city uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::int
  from public.partners p
  join public.partner_sessions s on s.partner_id = p.id and s.ended_at is null
  where p.city_id = city and p.online and p.status = 'aprovado' and p.id <> pid
    and app.partner_active_orders(p.id) < app.city_rule(city, 'partner_max_orders', 2)
    and s.started_at < coalesce((select min(m.started_at) from public.partner_sessions m where m.partner_id = pid and m.ended_at is null), now());
$$;

-- Está esperando a vez? Só no pico com limite, e só se já há gente livre o bastante na frente
create function app.peak_waiting(pid uuid, city uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select app.peak_ahead(pid, city) >= w.max_partners from app.peak_now(city) w where w.max_partners is not null), false);
$$;
revoke all on function app.peak_now(uuid, timestamptz), app.peak_bonus(uuid, timestamptz), app.peak_ahead(uuid, uuid), app.peak_waiting(uuid, uuid) from public, anon, authenticated;

create or replace function app.partner_can_take(pid uuid, city uuid, n integer)
returns boolean language sql stable set search_path = '' as $$
  select app.partner_active_orders(pid) + n <= app.city_rule(city, 'partner_max_orders', 2)
     and not exists (select 1 from public.dispatch_offers d where d.partner_id = pid and d.responded_at is null)
     and app.partner_on_shift(pid, city)
     and not app.peak_waiting(pid, city);
$$;

-- Só números válidos nas regras do pico
create function app.cities_peak_guard()
returns trigger language plpgsql set search_path = '' as $$
declare v numeric;
begin
  if (new.rules->>'peak_bonus_cents') is distinct from (old.rules->>'peak_bonus_cents') then
    v := (new.rules->>'peak_bonus_cents')::numeric;
    if v is not null and (v <> trunc(v) or v < 0 or v > 2000) then raise exception 'Bônus de pico deve ficar entre R$ 0,00 e R$ 20,00'; end if;
  end if;
  return new;
end $$;
create trigger cities_peak_guard before update on public.cities
  for each row execute function app.cities_peak_guard();

-- O bônus de pico entra no valor da entrega e aparece separado como bônus, igual ao adicional de chuva
CREATE OR REPLACE FUNCTION app.partner_pay(c uuid, delivery_km numeric)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  base int := app.city_rule(c, 'partner_base_cents', 500);
  base_km numeric := app.city_rule(c, 'partner_base_km', 3);
  per_km int := app.city_rule(c, 'partner_per_km_cents', 100);
begin
  return base + greatest(0, ceil(coalesce(delivery_km, 0) - base_km))::int * per_km + app.rain_bonus(c) + app.peak_bonus(c);
end $function$;

CREATE OR REPLACE FUNCTION public.partner_accept_offer(offer_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  p public.partners := app.me_partner();
  d public.dispatch_offers;
  o public.orders;
  first_order uuid;
  n int;
begin
  select * into d from public.dispatch_offers where id = offer_id and partner_id = p.id for update;
  if d.id is null then raise exception 'Oferta não encontrada'; end if;
  if d.responded_at is not null then raise exception 'Esta oferta já foi respondida'; end if;
  if d.expires_at + interval '3 seconds' < now() then raise exception 'O tempo para aceitar acabou'; end if;
  select count(*) into n from public.dispatch_offers x where x.group_id = d.group_id and x.responded_at is null;
  if app.partner_active_orders(p.id) + n > app.city_rule(p.city_id, 'partner_max_orders', 2) then
    raise exception 'Você já está com o máximo de entregas. Termine uma para pegar outra.';
  end if;
  perform app.as_server();
  for d in select * from public.dispatch_offers where group_id = d.group_id and responded_at is null order by sent_at, id for update loop
    select * into o from public.orders where id = d.order_id for update;
    if o.partner_id is not null or o.status not in ('aceito', 'em_preparo', 'pronto') then
      update public.dispatch_offers set responded_at = now(), response = 'cancelado' where id = d.id;
      continue;
    end if;
    update public.dispatch_offers set responded_at = now(), response = 'aceitou' where id = d.id;
    update public.orders set partner_id = p.id, partner_accepted_at = now(), dispatch_alert = false,
      partner_amount_cents = d.amount_cents, partner_bonus_cents = o.dispatch_bonus_cents + app.rain_bonus(o.city_id) + app.peak_bonus(o.city_id),
      partner_km = coalesce((d.details->>'total_km')::numeric, 0), updated_at = now()
    where id = o.id;
    insert into public.order_events (order_id, status, by_profile, note) values (o.id, o.status, p.id, 'Entregador a caminho da loja');
    first_order := coalesce(first_order, o.id);
  end loop;
  perform app.refresh_accept_rate(p.id);
  if first_order is null then raise exception 'Este pedido já foi pego por outro entregador'; end if;
  return first_order;
end $function$;

CREATE OR REPLACE FUNCTION public.city_assign_partner(order_id uuid, partner_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o public.orders;
  p public.partners;
  st public.stores;
  km numeric;
begin
  select * into o from public.orders where id = order_id for update;
  perform app.require_city_staff(o.city_id);
  if o.partner_id is not null or o.type <> 'entrega' or o.status not in ('aceito', 'em_preparo', 'pronto') then
    raise exception 'Este pedido não está esperando entregador';
  end if;
  select * into p from public.partners where id = partner_id;
  if p.id is null or p.city_id <> o.city_id or p.status <> 'aprovado' then raise exception 'Entregador não encontrado nesta cidade'; end if;
  select * into st from public.stores where id = o.store_id;
  km := app.km(st.location, app.order_destination(o));
  perform app.as_server();
  update public.dispatch_offers set responded_at = now(), response = 'cancelado' where dispatch_offers.order_id = o.id and responded_at is null;
  update public.orders set partner_id = p.id, partner_accepted_at = now(), dispatch_alert = false,
    partner_amount_cents = app.partner_pay(o.city_id, km) + o.dispatch_bonus_cents,
    partner_bonus_cents = o.dispatch_bonus_cents + app.rain_bonus(o.city_id) + app.peak_bonus(o.city_id),
    partner_km = coalesce(app.km(p.position, st.location), 0) + coalesce(km, 0), updated_at = now()
  where id = o.id;
  insert into public.order_events (order_id, status, by_profile, note)
  values (o.id, o.status, (select auth.uid()), 'Central passou o pedido para o entregador');
end $function$;


-- O que o entregador vê no app
create function public.partner_peak()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me public.partners := app.me_partner(); w public.peak_windows;
begin
  w := app.peak_now(me.city_id);
  return jsonb_build_object(
    'bonus_cents', case when app.city_rule(me.city_id, 'peak_bonus_enabled', 0) = 1 then greatest(app.city_rule(me.city_id, 'peak_bonus_cents', 100), 0)::int else 0 end,
    'active', w.id is not null, 'until', w.end_time, 'max_partners', w.max_partners,
    'waiting', me.online and app.peak_waiting(me.id, me.city_id),
    'ahead', case when me.online then app.peak_ahead(me.id, me.city_id) else null end,
    'windows', (select coalesce(jsonb_agg(jsonb_build_object('weekday', p.weekday, 'start_time', p.start_time, 'end_time', p.end_time) order by p.weekday, p.start_time), '[]')
      from public.peak_windows p where p.city_id = me.city_id));
end $$;

-- O que a central vê: horários, regra, e quem está online agora na ordem em que entrou
create function public.city_peak(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare w public.peak_windows;
begin
  if not app.is_city_staff(city) then raise exception 'Sem permissão nesta cidade'; end if;
  w := app.peak_now(city);
  return jsonb_build_object(
    'bonus_enabled', app.city_rule(city, 'peak_bonus_enabled', 0) = 1,
    'bonus_cents', greatest(app.city_rule(city, 'peak_bonus_cents', 100), 0)::int,
    'now', case when w.id is null then null else jsonb_build_object('id', w.id, 'end_time', w.end_time, 'max_partners', w.max_partners) end,
    'windows', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'weekday', p.weekday, 'start_time', p.start_time, 'end_time', p.end_time, 'max_partners', p.max_partners) order by p.weekday, p.start_time), '[]')
      from public.peak_windows p where p.city_id = city),
    'online', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(pf.full_name, 'Entregador'), 'since', s.started_at,
        'active_orders', app.partner_active_orders(p.id), 'waiting', app.peak_waiting(p.id, city)) order by s.started_at), '[]')
      from public.partners p join public.profiles pf on pf.id = p.id
      join public.partner_sessions s on s.partner_id = p.id and s.ended_at is null
      where p.city_id = city and p.online and p.status = 'aprovado'));
end $$;

revoke all on function public.partner_peak(), public.city_peak(uuid) from public, anon;
grant execute on function public.partner_peak(), public.city_peak(uuid) to authenticated;
