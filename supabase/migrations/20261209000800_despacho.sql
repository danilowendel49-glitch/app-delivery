-- Etapa 7: despacho automático, app do entregador, carteira e metas.
-- Regras da cidade (cities.rules), com o padrão entre parênteses:
--   offer_seconds (30)            tempo para o entregador aceitar a oferta
--   dispatch_radius_km (5)        distância máxima do entregador até a loja
--   dispatch_bonus_rounds (3)     rodadas sem aceite até subir o valor e alertar a cidade
--   dispatch_bonus_cents (200)    quanto sobe o valor a cada vez
--   partner_base_cents (500)      ganho por entrega até partner_base_km
--   partner_base_km (3)
--   partner_per_km_cents (100)    por km a mais
--   rain_bonus_cents (0) + rain_until (data/hora): adicional de chuva por entrega
--   group_store_m (300), group_dest_m (1500): juntar dois pedidos na mesma oferta

-- ---------------------------------------------------------------------------
-- Colunas e tabelas novas
-- ---------------------------------------------------------------------------
alter table public.neighborhoods add column center extensions.geography (point, 4326);

alter table public.orders
  add column partner_amount_cents integer check (partner_amount_cents >= 0),
  add column partner_bonus_cents integer not null default 0 check (partner_bonus_cents >= 0),
  add column partner_km numeric(6, 2),
  add column dispatch_round integer not null default 0,
  add column dispatch_bonus_cents integer not null default 0 check (dispatch_bonus_cents >= 0),
  add column dispatch_started_at timestamptz,
  add column dispatch_alert boolean not null default false,
  add column partner_accepted_at timestamptz,
  add column partner_at_store_at timestamptz,
  add column partner_at_customer_at timestamptz;

create index orders_waiting_partner_idx on public.orders (city_id, created_at)
  where type = 'entrega' and partner_id is null and status in ('aceito', 'em_preparo', 'pronto');
create index orders_partner_idx on public.orders (partner_id, status) where partner_id is not null;

alter table public.dispatch_offers
  add column round integer not null default 1,
  add column group_id uuid not null default gen_random_uuid(),
  add column expires_at timestamptz not null default now() + interval '30 seconds',
  add column details jsonb not null default '{}',
  drop constraint dispatch_offers_response_check,
  add constraint dispatch_offers_response_check check (response in ('aceitou', 'recusou', 'expirou', 'cancelado'));
create index dispatch_offers_open_idx on public.dispatch_offers (partner_id) where responded_at is null;
create index dispatch_offers_order_idx on public.dispatch_offers (order_id, round);
create index dispatch_offers_group_idx on public.dispatch_offers (group_id);

-- O entregador responde pelas funções abaixo (não pela tabela)
drop policy dispatch_offers_answer on public.dispatch_offers;

-- Tempo online (para "Online hoje 4h12")
create table public.partner_sessions (
  id bigint generated always as identity primary key,
  partner_id uuid not null references public.partners (id) on delete cascade,
  city_id uuid not null references public.cities (id),
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create index partner_sessions_partner_idx on public.partner_sessions (partner_id, started_at);
alter table public.partner_sessions enable row level security;
create policy partner_sessions_select on public.partner_sessions for select to authenticated
  using (partner_id = (select auth.uid()) or app.is_city_staff(city_id));

-- Metas da cidade: "10 entregas hoje = + R$ 20"
create table public.partner_goals (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  title text not null,
  period text not null check (period in ('dia', 'semana')),
  target integer not null check (target > 0),
  bonus_cents integer not null check (bonus_cents > 0),
  weekdays smallint[],          -- 0 = domingo ... 6 = sábado; vazio = todo dia
  until_time time,              -- metas do dia: só conta até este horário
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.partner_goals enable row level security;
create policy partner_goals_select on public.partner_goals for select to authenticated
  using (app.is_city_staff(city_id)
    or exists (select 1 from public.partners p where p.id = (select auth.uid()) and p.city_id = partner_goals.city_id));
create policy partner_goals_manage on public.partner_goals for all to authenticated
  using (app.is_city_admin(city_id)) with check (app.is_city_admin(city_id));

-- Carteira: referência única para não pagar a mesma meta duas vezes
alter table public.wallet_entries add column ref text;
create unique index wallet_entries_ref_idx on public.wallet_entries (owner_type, owner_id, kind, ref) where ref is not null;
create index wallet_entries_owner_idx on public.wallet_entries (owner_type, owner_id, created_at);

-- ---------------------------------------------------------------------------
-- Ajudantes
-- ---------------------------------------------------------------------------
create or replace function app.city_rule(c uuid, key text, fallback numeric)
returns numeric language sql stable set search_path = '' as $$
  select coalesce((select (rules->>key)::numeric from public.cities where id = c), fallback);
$$;

-- Segunda-feira da semana (fuso de São Paulo): base do fechamento semanal
create or replace function app.week_of(t timestamptz)
returns date language sql immutable set search_path = '' as $$
  select date_trunc('week', t at time zone 'America/Sao_Paulo')::date;
$$;

create or replace function app.sp_day(t timestamptz)
returns date language sql immutable set search_path = '' as $$
  select (t at time zone 'America/Sao_Paulo')::date;
$$;

-- Ponto de entrega: o pino do endereço ou, sem ele, o centro do bairro
create or replace function app.order_destination(o public.orders)
returns extensions.geography language sql stable set search_path = '' as $$
  select coalesce(
    case when o.address_snapshot ? 'lat' and o.address_snapshot->>'lat' is not null then
      extensions.st_setsrid(extensions.st_makepoint((o.address_snapshot->>'lng')::float8, (o.address_snapshot->>'lat')::float8), 4326)::extensions.geography end,
    (select n.center from public.neighborhoods n where n.city_id = o.city_id and n.name = o.address_snapshot->>'neighborhood'));
$$;

create or replace function app.km(a extensions.geography, b extensions.geography)
returns numeric language sql immutable set search_path = '' as $$
  select case when a is null or b is null then null else round((extensions.st_distance(a, b) / 1000.0)::numeric, 1) end;
$$;

-- Quanto o entregador ganha por uma entrega (sem bônus de rodada)
create or replace function app.partner_pay(c uuid, delivery_km numeric)
returns integer language plpgsql stable set search_path = '' as $$
declare
  base int := app.city_rule(c, 'partner_base_cents', 500);
  base_km numeric := app.city_rule(c, 'partner_base_km', 3);
  per_km int := app.city_rule(c, 'partner_per_km_cents', 100);
begin
  return base + greatest(0, ceil(coalesce(delivery_km, 0) - base_km))::int * per_km + app.rain_bonus(c);
end $$;

create or replace function app.rain_bonus(c uuid)
returns integer language sql stable set search_path = '' as $$
  select case when (rules->>'rain_until') is not null and (rules->>'rain_until')::timestamptz > now()
              then coalesce((rules->>'rain_bonus_cents')::int, 0) else 0 end
  from public.cities where id = c;
$$;

-- Nível: Ouro recebe primeiro (nota 4,8+ e menos de 5% de recusas)
create or replace function app.partner_level(p public.partners)
returns text language sql immutable set search_path = '' as $$
  select case
    when coalesce(p.accept_rate, 100) >= 95 and coalesce(p.rating, 5) >= 4.8 then 'Ouro'
    when coalesce(p.accept_rate, 100) >= 80 then 'Prata'
    else 'Bronze' end;
$$;

create or replace function app.partner_is_free(pid uuid)
returns boolean language sql stable set search_path = '' as $$
  select not exists (select 1 from public.orders o where o.partner_id = pid and o.status in ('aceito', 'em_preparo', 'pronto', 'coletado'))
     and not exists (select 1 from public.dispatch_offers d where d.partner_id = pid and d.responded_at is null);
$$;

-- Taxa de aceite dos últimos 30 dias (cada oferta, mesmo com 2 pedidos, conta uma vez)
create or replace function app.refresh_accept_rate(pid uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.as_server();
  update public.partners p set accept_rate = (
    -- Com menos de 10 ofertas respondidas ainda não dá para medir (não rebaixa quem está começando)
    select case when count(*) >= 10 then round(100.0 * count(*) filter (where g.answer = 'aceitou') / count(*), 2) end
    from (select distinct on (d.group_id) d.response as answer from public.dispatch_offers d
          where d.partner_id = pid and d.response in ('aceitou', 'recusou', 'expirou')
            and d.sent_at > now() - interval '30 days') g)
  where p.id = pid;
end $$;

-- ---------------------------------------------------------------------------
-- Despacho
-- ---------------------------------------------------------------------------
-- Resumo que o entregador vê ANTES de aceitar: valor, distâncias e bairro. Nada do cliente.
create or replace function app.offer_details(o public.orders, partner_pos extensions.geography)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  st public.stores;
  pickup numeric;
  drop_km numeric;
  ready int;
begin
  select * into st from public.stores where id = o.store_id;
  pickup := app.km(partner_pos, st.location);
  drop_km := app.km(st.location, app.order_destination(o));
  ready := case o.status when 'pronto' then 0
             else greatest(0, st.prep_minutes - (extract(epoch from now() - coalesce(o.partner_accepted_at, o.updated_at)) / 60)::int) end;
  return jsonb_build_object(
    'order_number', o.number,
    'store_name', st.name,
    'store_address', st.address,
    'neighborhood', o.address_snapshot->>'neighborhood',
    'pickup_km', pickup,
    'delivery_km', drop_km,
    'total_km', coalesce(pickup, 0) + coalesce(drop_km, 0),
    'minutes', ceil((coalesce(pickup, 0) + coalesce(drop_km, 0)) / 25.0 * 60 + 4)::int,
    'ready_in_minutes', ready,
    'paid_online', o.payment_method in ('pix_online', 'cartao_online'),
    'payment_method', o.payment_method,
    'collect_cents', case when o.payment_method in ('dinheiro_entrega', 'cartao_entrega') then o.total_cents else 0 end,
    'items', (select coalesce(sum(i.quantity), 0) from public.order_items i where i.order_id = o.id));
end $$;

-- Escolhe o próximo entregador e manda a oferta. Devolve o group_id da oferta (ou null).
create or replace function app.dispatch_order(p_order uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  other public.orders;
  st public.stores;
  cand record;
  r int;
  per_round int;
  gid uuid := gen_random_uuid();
  secs int;
  radius numeric;
  tried int := 0;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null or o.type <> 'entrega' or o.partner_id is not null
     or o.status not in ('aceito', 'em_preparo', 'pronto') then
    return null;
  end if;
  if exists (select 1 from public.dispatch_offers d where d.order_id = o.id and d.responded_at is null) then
    return null;
  end if;
  select * into st from public.stores where id = o.store_id;
  secs := app.city_rule(o.city_id, 'offer_seconds', 30);
  radius := app.city_rule(o.city_id, 'dispatch_radius_km', 5) * 1000;
  per_round := app.city_rule(o.city_id, 'dispatch_bonus_rounds', 3);
  r := greatest(o.dispatch_round, 1);

  perform app.as_server();
  if o.dispatch_round = 0 then
    update public.orders set dispatch_round = 1, dispatch_started_at = now() where id = o.id;
  end if;

  loop
    -- Online, aprovado, com GPS recente, livre, perto da loja e que ainda não recebeu nesta rodada
    select p.id, p.position into cand
    from public.partners p
    where p.city_id = o.city_id and p.status = 'aprovado' and p.online
      and p.position is not null and p.position_updated_at > now() - interval '5 minutes'
      and st.location is not null and extensions.st_dwithin(p.position, st.location, radius)
      and app.partner_is_free(p.id)
      and not exists (select 1 from public.dispatch_offers d where d.order_id = o.id and d.partner_id = p.id and d.round = r)
    order by (app.partner_level(p) = 'Ouro') desc,
             floor(extensions.st_distance(p.position, st.location) / 500),
             p.rating desc nulls last, p.accept_rate desc nulls last,
             extensions.st_distance(p.position, st.location)
    limit 1;

    exit when cand.id is not null;

    -- Ninguém novo nesta rodada
    if not exists (select 1 from public.dispatch_offers d where d.order_id = o.id and d.round = r) or tried > 0 then
      -- Ninguém disponível: alerta a cidade se já passou de 2 minutos
      if coalesce(o.dispatch_started_at, now()) < now() - interval '2 minutes' and not o.dispatch_alert then
        update public.orders set dispatch_alert = true where id = o.id;
      end if;
      return null;
    end if;
    -- Todos recusaram ou deixaram passar: nova rodada; a cada N rodadas sobe o valor e alerta a cidade
    r := r + 1;
    tried := tried + 1;
    update public.orders set dispatch_round = r where id = o.id;
    if (r - 1) % per_round = 0 and o.dispatch_bonus_cents < 3 * app.city_rule(o.city_id, 'dispatch_bonus_cents', 200) then
      update public.orders
        set dispatch_bonus_cents = dispatch_bonus_cents + app.city_rule(o.city_id, 'dispatch_bonus_cents', 200)::int,
            dispatch_alert = true
        where id = o.id returning * into o;
    end if;
  end loop;

  -- Junta outro pedido parecido (mesma loja ou loja a até 300 m, destino perto)
  select x.* into other
  from public.orders x join public.stores xs on xs.id = x.store_id
  where x.city_id = o.city_id and x.id <> o.id and x.type = 'entrega' and x.partner_id is null
    and x.status in ('aceito', 'em_preparo', 'pronto')
    and not exists (select 1 from public.dispatch_offers d where d.order_id = x.id and d.responded_at is null)
    and (x.store_id = o.store_id or extensions.st_dwithin(xs.location, st.location, app.city_rule(o.city_id, 'group_store_m', 300)))
    and ((x.address_snapshot->>'neighborhood') = (o.address_snapshot->>'neighborhood')
         or extensions.st_dwithin(app.order_destination(x), app.order_destination(o), app.city_rule(o.city_id, 'group_dest_m', 1500)))
  order by x.created_at
  limit 1
  for update of x skip locked;

  insert into public.dispatch_offers (city_id, order_id, partner_id, amount_cents, round, group_id, expires_at, details)
  values (o.city_id, o.id, cand.id,
          app.partner_pay(o.city_id, app.km(st.location, app.order_destination(o))) + o.dispatch_bonus_cents,
          r, gid, now() + make_interval(secs => secs), app.offer_details(o, cand.position));

  if other.id is not null then
    if other.dispatch_round = 0 then
      update public.orders set dispatch_round = 1, dispatch_started_at = now() where id = other.id;
    end if;
    insert into public.dispatch_offers (city_id, order_id, partner_id, amount_cents, round, group_id, expires_at, details)
    values (other.city_id, other.id, cand.id,
            app.partner_pay(other.city_id, app.km((select s.location from public.stores s where s.id = other.store_id), app.order_destination(other)))
              + other.dispatch_bonus_cents,
            greatest(other.dispatch_round, 1), gid, now() + make_interval(secs => secs),
            app.offer_details(other, cand.position));
  end if;
  return gid;
end $$;

-- Relógio do despacho (a cada 10 s): vence ofertas, desliga quem sumiu e despacha o que está esperando
create or replace function app.run_dispatch()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  rec record;
  n int := 0;
begin
  perform app.as_server();
  -- GPS parado há 15 min: fica offline (app fechado, celular desligado)
  for rec in select id from public.partners where online and (position_updated_at is null or position_updated_at < now() - interval '15 minutes') loop
    perform app.set_partner_offline(rec.id);
  end loop;

  for rec in
    update public.dispatch_offers set responded_at = now(), response = 'expirou'
    where responded_at is null and expires_at < now()
    returning partner_id
  loop
    perform app.refresh_accept_rate(rec.partner_id);
  end loop;

  for rec in
    select o.id from public.orders o
    where o.type = 'entrega' and o.partner_id is null and o.status in ('aceito', 'em_preparo', 'pronto')
      and not exists (select 1 from public.dispatch_offers d where d.order_id = o.id and d.responded_at is null)
    order by o.created_at
  loop
    if app.dispatch_order(rec.id) is not null then n := n + 1; end if;
  end loop;
  return n;
end $$;

create or replace function app.set_partner_offline(pid uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.as_server();
  update public.partners set online = false where id = pid;
  update public.partner_sessions set ended_at = now() where partner_id = pid and ended_at is null;
  -- Ofertas abertas voltam para a fila (sem contar como recusa)
  update public.dispatch_offers set responded_at = now(), response = 'cancelado' where partner_id = pid and responded_at is null;
end $$;

-- Pedido entra em preparo (ou volta sem entregador): começa o despacho.
-- Pedido cancelado: fecha as ofertas abertas.
create or replace function app.orders_dispatch_trigger()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado', 'entregue') and new.status <> old.status then
    update public.dispatch_offers set responded_at = now(), response = 'cancelado'
    where order_id = new.id and responded_at is null;
  elsif new.type = 'entrega' and new.partner_id is null and new.status in ('em_preparo', 'pronto')
        and (new.status <> old.status or old.partner_id is not null) then
    perform app.dispatch_order(new.id);
  end if;
  return null;
end $$;
create trigger orders_dispatch after update on public.orders for each row execute function app.orders_dispatch_trigger();

-- Entregue: ganho do entregador na carteira, dinheiro recebido do cliente e metas batidas
create or replace function app.orders_wallet_trigger()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  wk date := app.week_of(now());
  g public.partner_goals;
  done int;
  day date := app.sp_day(now());
begin
  if new.status <> 'entregue' or old.status = 'entregue' or new.type <> 'entrega' or new.partner_id is null then
    return null;
  end if;
  insert into public.wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, order_id, week, ref)
  values (new.city_id, 'parceiro', new.partner_id, 'entrega', coalesce(new.partner_amount_cents, 0) - new.partner_bonus_cents, new.id, wk, 'entrega:' || new.id);
  if new.partner_bonus_cents > 0 then
    insert into public.wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, order_id, week, ref)
    values (new.city_id, 'parceiro', new.partner_id, 'bonus', new.partner_bonus_cents, new.id, wk, 'bonus:' || new.id);
  end if;
  -- Dinheiro na mão do entregador: ele repassa no fechamento de segunda
  if new.payment_method = 'dinheiro_entrega' then
    insert into public.wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, order_id, week, ref)
    values (new.city_id, 'parceiro', new.partner_id, 'dinheiro_recebido', -new.total_cents, new.id, wk, 'dinheiro:' || new.id);
  end if;

  for g in select * from public.partner_goals pg where pg.city_id = new.city_id and pg.active
             and (pg.weekdays is null or extract(dow from now() at time zone 'America/Sao_Paulo')::smallint = any (pg.weekdays))
             and (pg.until_time is null or (now() at time zone 'America/Sao_Paulo')::time <= pg.until_time) loop
    select count(*) into done from public.orders o
    where o.partner_id = new.partner_id and o.status = 'entregue' and o.type = 'entrega'
      and (case g.period when 'dia' then app.sp_day(o.updated_at) = day else app.week_of(o.updated_at) = wk end);
    if done >= g.target then
      insert into public.wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, week, ref)
      values (new.city_id, 'parceiro', new.partner_id, 'meta', g.bonus_cents, wk,
              'meta:' || g.id || ':' || case g.period when 'dia' then day::text else wk::text end)
      on conflict do nothing;
    end if;
  end loop;
  return null;
end $$;
create trigger orders_wallet after update on public.orders for each row execute function app.orders_wallet_trigger();

-- ---------------------------------------------------------------------------
-- Funções do app do entregador
-- ---------------------------------------------------------------------------
create or replace function app.me_partner()
returns public.partners language plpgsql stable security definer set search_path = '' as $$
declare
  p public.partners;
begin
  select * into p from public.partners where id = (select auth.uid());
  if p.id is null then raise exception 'Você ainda não é parceiro'; end if;
  return p;
end $$;

create or replace function app.point(lat float8, lng float8)
returns extensions.geography language sql immutable set search_path = '' as $$
  select case when lat is null or lng is null then null
              else extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326)::extensions.geography end;
$$;

-- Ficar online/offline. Online precisa de cadastro aprovado e da localização.
create or replace function public.partner_set_online(online boolean, lat float8 default null, lng float8 default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
begin
  if not online then
    perform app.set_partner_offline(p.id);
    return;
  end if;
  if p.status <> 'aprovado' then raise exception 'Seu cadastro ainda não foi aprovado pela cidade'; end if;
  if lat is null or lng is null then raise exception 'Ligue a localização do celular para receber pedidos'; end if;
  perform app.as_server();
  update public.partners set online = true, position = app.point(lat, lng), position_updated_at = now() where id = p.id;
  if not exists (select 1 from public.partner_sessions s where s.partner_id = p.id and s.ended_at is null) then
    insert into public.partner_sessions (partner_id, city_id) values (p.id, p.city_id);
  end if;
  perform app.run_dispatch();
end $$;

-- Posição do GPS (o app manda a cada ~20 s enquanto online)
create or replace function public.partner_ping(lat float8, lng float8)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
begin
  perform app.as_server();
  update public.partners set position = app.point(lat, lng), position_updated_at = now() where id = p.id;
end $$;

create or replace function public.partner_accept_offer(offer_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  d public.dispatch_offers;
  o public.orders;
  first_order uuid;
begin
  select * into d from public.dispatch_offers where id = offer_id and partner_id = p.id for update;
  if d.id is null then raise exception 'Oferta não encontrada'; end if;
  if d.responded_at is not null then raise exception 'Esta oferta já foi respondida'; end if;
  if d.expires_at + interval '3 seconds' < now() then raise exception 'O tempo para aceitar acabou'; end if;
  perform app.as_server();
  for d in select * from public.dispatch_offers where group_id = d.group_id and responded_at is null order by sent_at, id for update loop
    select * into o from public.orders where id = d.order_id for update;
    if o.partner_id is not null or o.status not in ('aceito', 'em_preparo', 'pronto') then
      update public.dispatch_offers set responded_at = now(), response = 'cancelado' where id = d.id;
      continue;
    end if;
    update public.dispatch_offers set responded_at = now(), response = 'aceitou' where id = d.id;
    update public.orders set partner_id = p.id, partner_accepted_at = now(), dispatch_alert = false,
      partner_amount_cents = d.amount_cents, partner_bonus_cents = o.dispatch_bonus_cents + app.rain_bonus(o.city_id),
      partner_km = coalesce((d.details->>'total_km')::numeric, 0), updated_at = now()
    where id = o.id;
    insert into public.order_events (order_id, status, by_profile, note) values (o.id, o.status, p.id, 'Entregador a caminho da loja');
    first_order := coalesce(first_order, o.id);
  end loop;
  perform app.refresh_accept_rate(p.id);
  if first_order is null then raise exception 'Este pedido já foi pego por outro entregador'; end if;
  return first_order;
end $$;

create or replace function public.partner_decline_offer(offer_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  d public.dispatch_offers;
  rec record;
begin
  select * into d from public.dispatch_offers where id = offer_id and partner_id = p.id;
  if d.id is null then raise exception 'Oferta não encontrada'; end if;
  if d.responded_at is not null then return; end if;
  perform app.as_server();
  for rec in update public.dispatch_offers set responded_at = now(), response = 'recusou'
             where group_id = d.group_id and responded_at is null returning order_id loop
    perform app.dispatch_order(rec.order_id);
  end loop;
  perform app.refresh_accept_rate(p.id);
end $$;

-- Chegou na loja / no cliente (linha do tempo e aviso ao cliente)
create or replace function public.partner_arrived(order_id uuid, place text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  o public.orders;
begin
  select * into o from public.orders where id = order_id and partner_id = p.id for update;
  if o.id is null then raise exception 'Pedido não encontrado'; end if;
  perform app.as_server();
  if place = 'loja' then
    update public.orders set partner_at_store_at = coalesce(partner_at_store_at, now()) where id = o.id;
    insert into public.order_events (order_id, status, by_profile, note) values (o.id, o.status, p.id, 'Entregador chegou na loja');
  elsif place = 'cliente' then
    if o.status <> 'coletado' then raise exception 'Pegue o pedido na loja primeiro'; end if;
    update public.orders set partner_at_customer_at = coalesce(partner_at_customer_at, now()) where id = o.id;
    insert into public.order_events (order_id, status, by_profile, note) values (o.id, o.status, p.id, 'Entregador chegou no seu endereço');
  else
    raise exception 'Lugar inválido';
  end if;
end $$;

-- Peguei o pedido. Se a loja esqueceu de marcar "pronto", marca junto.
create or replace function public.partner_pickup_order(order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  o public.orders;
begin
  select * into o from public.orders where id = order_id and partner_id = p.id for update;
  if o.id is null then raise exception 'Pedido não encontrado'; end if;
  if o.status = 'coletado' then return; end if;
  if o.status not in ('em_preparo', 'pronto') then raise exception 'Este pedido não está pronto para coleta'; end if;
  perform app.as_server();
  if o.status = 'em_preparo' then
    update public.orders set status = 'pronto', updated_at = now() where id = o.id;
  end if;
  update public.orders set status = 'coletado', updated_at = now() where id = o.id;
end $$;

-- Início do app: ganhos de hoje, entregas, tempo online, nível e oferta aberta
create or replace function public.partner_home()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  today date := app.sp_day(now());
begin
  return jsonb_build_object(
    'online', p.online,
    'status', p.status,
    'level', app.partner_level(p),
    'rating', p.rating,
    'accept_rate', p.accept_rate,
    'city', (select c.name from public.cities c where c.id = p.city_id),
    'earned_today_cents', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w
      where w.owner_type = 'parceiro' and w.owner_id = p.id and w.amount_cents > 0 and app.sp_day(w.created_at) = today),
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
      group by 1 having count(*) >= 3 order by count(*) desc limit 1));
end $$;

-- Carteira: hoje, semana ou mês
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
      where w.owner_type = 'parceiro' and w.owner_id = p.id and w.week = wk and w.kind = 'dinheiro_recebido'),
    'earned_cents', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w
      where w.owner_type = 'parceiro' and w.owner_id = p.id and w.created_at >= since and w.kind = 'entrega'),
    'bonus_cents', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w
      where w.owner_type = 'parceiro' and w.owner_id = p.id and w.created_at >= since and w.kind in ('bonus', 'meta')),
    'deliveries', (select count(*) from public.orders o where o.partner_id = p.id and o.status = 'entregue' and o.updated_at >= since),
    'km', (select coalesce(sum(o.partner_km), 0) from public.orders o where o.partner_id = p.id and o.status = 'entregue' and o.updated_at >= since),
    'week_days', (select jsonb_agg(coalesce(x.total, 0) order by d.n) from generate_series(0, 6) d(n)
      left join (select app.sp_day(w.created_at) - wk as n, sum(w.amount_cents) as total from public.wallet_entries w
                 where w.owner_type = 'parceiro' and w.owner_id = p.id and w.week = wk and w.amount_cents > 0 group by 1) x on x.n = d.n),
    'recent', (select coalesce(jsonb_agg(r order by r.at desc), '[]') from (
      select o.id, o.number, o.updated_at as at, s.name as store_name, o.address_snapshot->>'neighborhood' as neighborhood,
             o.partner_km as km, o.partner_amount_cents as amount_cents, o.partner_bonus_cents as bonus_cents
      from public.orders o join public.stores s on s.id = o.store_id
      where o.partner_id = p.id and o.status = 'entregue' and o.updated_at >= since
      order by o.updated_at desc limit 15) r));
end $$;

-- Metas, chuva e ranking da cidade (só o primeiro nome e a inicial dos outros)
create or replace function public.partner_goals_progress()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  today date := app.sp_day(now());
  wk date := app.week_of(now());
  dow smallint := extract(dow from now() at time zone 'America/Sao_Paulo');
begin
  return jsonb_build_object(
    'level', app.partner_level(p),
    'rating', p.rating,
    'accept_rate', p.accept_rate,
    'rain_bonus_cents', app.rain_bonus(p.city_id),
    'rain_until', (select c.rules->>'rain_until' from public.cities c where c.id = p.city_id),
    'city', (select c.name from public.cities c where c.id = p.city_id),
    'goals', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', g.id, 'title', g.title, 'period', g.period, 'target', g.target, 'bonus_cents', g.bonus_cents,
        'until_time', to_char(g.until_time, 'HH24:MI'),
        'done', (select count(*) from public.orders o where o.partner_id = p.id and o.status = 'entregue' and o.type = 'entrega'
                 and case g.period when 'dia' then app.sp_day(o.updated_at) = today else app.week_of(o.updated_at) = wk end),
        'paid', exists (select 1 from public.wallet_entries w where w.owner_type = 'parceiro' and w.owner_id = p.id
                 and w.ref = 'meta:' || g.id || ':' || case g.period when 'dia' then today::text else wk::text end))
        order by g.period, g.target), '[]')
      from public.partner_goals g where g.city_id = p.city_id and g.active and (g.weekdays is null or dow = any (g.weekdays))),
    'ranking', (select coalesce(jsonb_agg(r order by r.pos), '[]') from (
      select row_number() over (order by count(o.id) desc, pr.rating desc nulls last, pr.id) as pos,
             pr.id = p.id as me,
             split_part(coalesce(pf.full_name, 'Parceiro'), ' ', 1)
               || coalesce(' ' || left(nullif(split_part(pf.full_name, ' ', 2), ''), 1) || '.', '') as name,
             pr.rating, count(o.id) as deliveries
      from public.partners pr join public.profiles pf on pf.id = pr.id
      left join public.orders o on o.partner_id = pr.id and o.status = 'entregue' and app.week_of(o.updated_at) = wk
      where pr.city_id = p.city_id and pr.status = 'aprovado'
      group by pr.id, pf.full_name, pr.rating) r
      where r.pos <= 3 or r.me));
end $$;

-- Para o entregador, o telefone do cliente vai mascarado (ele fala pelo app/WhatsApp da cidade)
create or replace function public.order_customer(order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  o public.orders;
  p public.profiles;
  staff boolean;
begin
  select * into o from public.orders where id = order_id;
  if o.id is null then raise exception 'Pedido não encontrado'; end if;
  staff := app.is_store_staff(o.store_id) or app.is_city_staff(o.city_id);
  if not (staff or coalesce(o.partner_id = (select auth.uid()), false)) then
    raise exception 'Pedido não encontrado';
  end if;
  select * into p from public.profiles where id = o.customer_id;
  return jsonb_build_object(
    'name', case when staff then coalesce(p.full_name, 'Cliente')
                 else split_part(coalesce(p.full_name, 'Cliente'), ' ', 1)
                      || coalesce(' ' || left(nullif(split_part(p.full_name, ' ', 2), ''), 1) || '.', '') end,
    'phone', case when staff then p.phone
                  when p.phone is null then null
                  else (select '(' || substr(d, 3, 2) || ') ' || substr(d, 5, 1) || '****-' || right(d, 4)
                        from (select regexp_replace(p.phone, '\D', '', 'g') as d) x) end,
    'orders_here', case when staff then (select count(*) from public.orders x where x.customer_id = o.customer_id and x.store_id = o.store_id
                    and x.created_at <= o.created_at
                    and x.status not in ('criado', 'aguardando_pagamento', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado')) end);
end $$;

-- ---------------------------------------------------------------------------
-- Permissões, relógio e tempo real
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array['partner_set_online(boolean, float8, float8)', 'partner_ping(float8, float8)',
                           'partner_accept_offer(uuid)', 'partner_decline_offer(uuid)', 'partner_arrived(uuid, text)',
                           'partner_pickup_order(uuid)', 'partner_home()', 'partner_wallet(text)', 'partner_goals_progress()',
                           'order_customer(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['dispatch_order(uuid)', 'run_dispatch()', 'set_partner_offline(uuid)', 'refresh_accept_rate(uuid)'] loop
    execute format('revoke execute on function app.%s from public, anon, authenticated', f);
  end loop;
end $$;

select cron.schedule('despacho', '10 seconds', 'select app.run_dispatch()');

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.dispatch_offers;
  end if;
end $$;
