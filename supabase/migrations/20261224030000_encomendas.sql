-- Encomendas por moto (etapa 1 do plano "Mototáxi e encomendas dentro do app", 24/12)
--
-- O cliente pede para LEVAR uma coisa (enviar) ou BUSCAR uma coisa para ele (buscar).
-- Quem faz é o mesmo entregador do delivery (decisão do Danilo, 24/12): ele já usa bag.
-- A mesma tabela serve depois para a corrida de mototáxi (kind = 'moto'), que fica DESLIGADA
-- por cidade até a prefeitura, o advogado e o seguro.
--
-- Regras do Danilo (24/12):
--   * O dinheiro da encomenda fica com o entregador (dinheiro ou Pix direto na chave dele).
--     A parte do app é descontada do que o app tem a repassar a ele no fechamento.
--   * A parte do app é editável por cidade: porcentagem ou valor fixo (padrão 15%).
--   * Item perdido ou quebrado: a cidade define o valor máximo declarado e quem paga (padrão R$ 500, a operação).
--   * Tabela de preço também é da cidade (padrão R$ 4,00 + R$ 1,50/km, mínimo R$ 7,00, + R$ 2,00 de encomenda).
--
-- Escolhas minhas (espelhando Uber Flash e 99Entrega):
--   * Distância estimada em linha reta x 1,3 (sem serviço pago de rota). Preço arredondado de 10 em 10 centavos.
--   * Os dois endereços são endereços salvos do cliente, com ponto no mapa (ou o centro do bairro), na mesma cidade.
--   * Código de 4 números na entrega; o entregador não compra nada (o produto já tem que estar pago).
--   * Procura entregador por até 15 minutos; depois a encomenda é cancelada sem custo.

-- ---------------------------------------------------------------------------
-- 1. Ajustes por cidade e por serviço
-- ---------------------------------------------------------------------------
create table public.ride_settings (
  city_id uuid not null references public.cities (id) on delete cascade,
  kind text not null check (kind in ('encomenda', 'moto')),
  enabled boolean not null default false,
  paused boolean not null default false,
  pause_note text check (pause_note is null or length(pause_note) <= 120),
  base_cents integer not null default 400 check (base_cents between 0 and 100000),
  per_km_cents integer not null default 150 check (per_km_cents between 0 and 10000),
  min_cents integer not null default 700 check (min_cents between 0 and 100000),
  extra_cents integer not null default 0 check (extra_cents between 0 and 100000),
  size_m_cents integer not null default 200 check (size_m_cents between 0 and 10000),
  size_g_cents integer not null default 500 check (size_g_cents between 0 and 10000),
  stop_cents integer not null default 200 check (stop_cents between 0 and 10000),
  wait_free_minutes integer not null default 3 check (wait_free_minutes between 0 and 60),
  wait_per_minute_cents integer not null default 50 check (wait_per_minute_cents between 0 and 1000),
  return_bp integer not null default 5000 check (return_bp between 0 and 10000),
  night_bp integer not null default 1500 check (night_bp between 0 and 10000),
  holiday_bp integer not null default 1000 check (holiday_bp between 0 and 10000),
  rain_bp integer not null default 2000 check (rain_bp between 0 and 10000),
  max_surcharge_bp integer not null default 4000 check (max_surcharge_bp between 0 and 10000),
  commission_mode text not null default 'pct' check (commission_mode in ('pct', 'fixo')),
  commission_bp integer not null default 1500 check (commission_bp between 0 and 5000),
  commission_fixed_cents integer not null default 150 check (commission_fixed_cents between 0 and 10000),
  max_declared_cents integer not null default 50000 check (max_declared_cents between 0 and 1000000),
  loss_paid_by text not null default 'operacao' check (loss_paid_by in ('operacao', 'entregador')),
  max_km numeric(5, 1) not null default 40 check (max_km between 1 and 200),
  search_minutes integer not null default 15 check (search_minutes between 3 and 60),
  -- Só mototáxi (etapas 5 a 9): opção de pedir piloto mulher e 1ª corrida só com piloto bem avaliado
  women_option boolean not null default false,
  first_ride_top_rated boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  primary key (city_id, kind)
);
comment on table public.ride_settings is 'Preço, parte do app e chaves de encomenda e mototáxi por cidade. Escrita só por ride_settings_save.';
create index ride_settings_updated_by_idx on public.ride_settings (updated_by);
alter table public.ride_settings enable row level security;
alter table public.ride_settings force row level security;
revoke all on public.ride_settings from anon, authenticated;
grant select on public.ride_settings to authenticated;
create policy ride_settings_select on public.ride_settings for select to authenticated using (app.is_city_staff(city_id));

-- Encomenda tem + R$ 2,00 sobre a corrida (tabela de referência)
insert into public.ride_settings (city_id, kind, extra_cents)
select c.id, k.kind, case k.kind when 'encomenda' then 200 else 0 end
from public.cities c cross join (values ('encomenda'), ('moto')) k(kind)
on conflict do nothing;

create function app.cities_ride_settings()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.ride_settings (city_id, kind, extra_cents)
  values (new.id, 'encomenda', 200), (new.id, 'moto', 0) on conflict do nothing;
  return null;
end $$;
revoke all on function app.cities_ride_settings() from public, anon, authenticated;
create trigger cities_ride_settings after insert on public.cities for each row execute function app.cities_ride_settings();

-- ---------------------------------------------------------------------------
-- 2. Encomendas e corridas (a tabela reservada "rides" é refeita)
-- ---------------------------------------------------------------------------
alter table public.dispatch_offers drop constraint dispatch_offers_ride_fk;
drop table public.rides;

create sequence public.ride_number_seq start 5000;

-- O entregador escolhe ao ficar online: com bag (entregas e encomendas) ou sem bag (passageiro, etapa 5)
alter table public.partners add column work_mode text not null default 'entregas' check (work_mode in ('entregas', 'moto'));

create table public.rides (
  id uuid primary key default gen_random_uuid(),
  number bigint not null default nextval('public.ride_number_seq') unique,
  city_id uuid not null references public.cities (id),
  kind text not null check (kind in ('encomenda', 'moto')),
  -- enviar: o cliente manda uma coisa para alguém. buscar: o entregador busca e traz para o cliente.
  -- corrida: passageiro (mototáxi)
  mode text not null check (mode in ('enviar', 'buscar', 'corrida')),
  customer_id uuid not null references public.profiles (id),
  partner_id uuid references public.partners (id),
  status text not null default 'procurando' check (status in
    ('procurando', 'a_caminho', 'coletado', 'em_viagem', 'devolvendo', 'finalizada', 'devolvida', 'cancelada')),
  pickup jsonb not null,
  dropoff jsonb not null,
  pickup_point extensions.geography(Point, 4326) not null,
  dropoff_point extensions.geography(Point, 4326) not null,
  distance_km numeric(6, 1) not null check (distance_km >= 0),
  quote jsonb not null default '{}',
  price_cents integer not null check (price_cents >= 0),
  commission_cents integer not null check (commission_cents >= 0),
  partner_cents integer not null check (partner_cents >= 0),
  extra_cents integer not null default 0 check (extra_cents >= 0),
  payment_method text not null check (payment_method in ('dinheiro', 'pix_direto')),
  change_for_cents integer check (change_for_cents is null or change_for_cents > 0),
  package jsonb not null default '{}',
  contact_name text check (contact_name is null or length(contact_name) between 2 and 60),
  contact_phone text check (contact_phone is null or contact_phone ~ '^\d{10,13}$'),
  notes text check (notes is null or length(notes) <= 200),
  delivery_code char(4) not null default lpad(floor(random() * 10000)::int::text, 4, '0'),
  code_attempts smallint not null default 0,
  received_by text check (received_by is null or length(received_by) <= 60),
  proof_url text check (proof_url is null or length(proof_url) <= 500),
  cancel_reason text check (cancel_reason is null or length(cancel_reason) <= 200),
  cancelled_by text check (cancelled_by is null or cancelled_by in ('cliente', 'entregador', 'central', 'sistema')),
  dispatch_round integer not null default 0,
  dispatch_started_at timestamptz,
  dispatch_alert boolean not null default false,
  accepted_at timestamptz,
  arrived_pickup_at timestamptz,
  picked_at timestamptz,
  arrived_dropoff_at timestamptz,
  finished_at timestamptz,
  cancelled_at timestamptz,
  customer_rating smallint check (customer_rating between 1 and 5),
  rating_comment text check (rating_comment is null or length(rating_comment) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (price_cents = commission_cents + partner_cents)
);
comment on table public.rides is 'Encomendas por moto e corridas de mototáxi. Escrita só pelas funções; o código de entrega e o telefone do contato não são lidos direto.';
create index rides_city_status_idx on public.rides (city_id, status, created_at desc);
create index rides_customer_idx on public.rides (customer_id, created_at desc);
create index rides_partner_idx on public.rides (partner_id, status);
create index rides_searching_idx on public.rides (created_at) where status = 'procurando';

alter table public.dispatch_offers
  add constraint dispatch_offers_ride_fk foreign key (ride_id) references public.rides (id) on delete cascade;
create index if not exists dispatch_offers_ride_idx on public.dispatch_offers (ride_id) where ride_id is not null;

alter table public.rides enable row level security;
alter table public.rides force row level security;
revoke all on public.rides from anon, authenticated;
-- Lê só quem é da encomenda ou da central da cidade; colunas reservadas ficam de fora
grant select (id, number, city_id, kind, mode, customer_id, partner_id, status, distance_km, price_cents, commission_cents,
              partner_cents, extra_cents, payment_method, dispatch_alert, accepted_at, picked_at, finished_at, cancelled_at,
              created_at, updated_at) on public.rides to authenticated;
create policy rides_select on public.rides for select to authenticated
  using (customer_id = (select auth.uid()) or partner_id = (select auth.uid()) or app.is_city_staff(city_id));

create table public.ride_events (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides (id) on delete cascade,
  city_id uuid not null references public.cities (id),
  status text not null,
  by_profile uuid references public.profiles (id) on delete set null,
  note text,
  at timestamptz not null default now()
);
create index ride_events_ride_idx on public.ride_events (ride_id, at);
create index ride_events_city_idx on public.ride_events (city_id, at desc);
create index ride_events_by_idx on public.ride_events (by_profile);
alter table public.ride_events enable row level security;
alter table public.ride_events force row level security;
revoke all on public.ride_events from anon, authenticated;
grant select on public.ride_events to authenticated;
create policy ride_events_select on public.ride_events for select to authenticated
  using (app.is_city_staff(city_id) or exists (select 1 from public.rides r where r.id = ride_id
         and (r.customer_id = (select auth.uid()) or r.partner_id = (select auth.uid()))));

-- Ganho da encomenda na carteira do entregador
alter table public.wallet_entries add column ride_id uuid references public.rides (id);
create index wallet_entries_ride_idx on public.wallet_entries (ride_id) where ride_id is not null;

-- Toda mudança de status grava um evento
create function app.rides_events_trigger()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.status <> old.status then
    insert into public.ride_events (ride_id, city_id, status, by_profile, note)
    values (new.id, new.city_id, new.status, (select auth.uid()), case new.status
      when 'procurando' then case when tg_op = 'INSERT' then 'Pedido feito' else 'Procurando outro entregador' end
      when 'a_caminho' then 'Entregador a caminho da coleta'
      when 'coletado' then 'Encomenda coletada'
      when 'em_viagem' then 'Passageiro embarcou'
      when 'devolvendo' then 'Voltando com a encomenda'
      when 'finalizada' then case new.kind when 'moto' then 'Corrida finalizada' else 'Encomenda entregue' end
      when 'devolvida' then 'Encomenda devolvida'
      when 'cancelada' then 'Cancelada' || coalesce(': ' || new.cancel_reason, '')
      else null end);
  end if;
  return null;
end $$;
revoke all on function app.rides_events_trigger() from public, anon, authenticated;
create trigger rides_events after insert or update of status on public.rides for each row execute function app.rides_events_trigger();

-- ---------------------------------------------------------------------------
-- 3. Preço (regra de dinheiro: sempre em centavos)
-- ---------------------------------------------------------------------------
-- Estimativa de km pela rua: linha reta x 1,3, arredondado para 0,1 km (mínimo 0,5 km)
create function app.ride_km(a extensions.geography, b extensions.geography)
returns numeric language sql immutable set search_path = '' as $$
  select greatest(0.5, round((extensions.st_distance(a, b) / 1000.0 * 1.3)::numeric, 1));
$$;

-- Acréscimos de agora: noite (22h às 5h), feriado da cidade e chuva, somados até o teto da cidade
create function app.ride_surcharge_bp(s public.ride_settings, at_time timestamptz default now())
returns integer language sql stable set search_path = '' as $$
  select least(s.max_surcharge_bp,
    case when extract(hour from at_time at time zone 'America/Sao_Paulo') >= 22
              or extract(hour from at_time at time zone 'America/Sao_Paulo') < 5 then s.night_bp else 0 end
    + case when exists (select 1 from public.holidays h where h.city_id = s.city_id
                        and h.day = (at_time at time zone 'America/Sao_Paulo')::date) then s.holiday_bp else 0 end
    + case when exists (select 1 from public.cities c where c.id = s.city_id and (c.rules->>'rain_until') is not null
                        and (c.rules->>'rain_until')::timestamptz > at_time) then s.rain_bp else 0 end)::int;
$$;

-- Quanto custa, quanto é do app e quanto fica com o entregador
create function app.ride_price(s public.ride_settings, km numeric, size text default 'P', at_time timestamptz default now())
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  by_km int := greatest(s.min_cents, s.base_cents + round(s.per_km_cents * km)::int);
  size_cents int := case size when 'G' then s.size_g_cents when 'M' then s.size_m_cents else 0 end;
  sub int := by_km + s.extra_cents + size_cents;
  bp int := app.ride_surcharge_bp(s, at_time);
  total int;
  commission int;
begin
  -- arredonda de 10 em 10 centavos (R$ 10,47 vira R$ 10,50)
  total := (round((sub + round(sub * bp / 10000.0)) / 10.0) * 10)::int;
  commission := case s.commission_mode when 'fixo' then least(s.commission_fixed_cents, total)
                     else round(total * s.commission_bp / 10000.0)::int end;
  return jsonb_build_object(
    'km', km, 'distance_cents', by_km, 'extra_cents', s.extra_cents, 'size', size, 'size_cents', size_cents,
    'surcharge_bp', bp, 'surcharge_cents', total - sub, 'price_cents', total,
    'commission_cents', commission, 'partner_cents', total - commission,
    'commission_mode', s.commission_mode, 'commission_bp', s.commission_bp);
end $$;

-- Ponto de um endereço salvo: o pino do mapa ou o centro do bairro
create function app.address_point(a public.addresses)
returns extensions.geography language sql stable set search_path = '' as $$
  select coalesce(a.location, (select n.center from public.neighborhoods n where n.id = a.neighborhood_id));
$$;

create function app.address_snapshot(a public.addresses)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('address_id', a.id, 'label', a.label, 'street', a.street, 'number', a.number,
    'complement', a.complement, 'reference', a.reference,
    'neighborhood', (select n.name from public.neighborhoods n where n.id = a.neighborhood_id),
    'lat', app.lat(app.address_point(a)), 'lng', app.lng(app.address_point(a)));
$$;

-- Serviços ligados na cidade (o app do cliente mostra o botão só quando liga). Aberto também sem login.
create function public.ride_services(city uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(s.kind, jsonb_build_object(
    'enabled', s.enabled, 'paused', s.paused, 'pause_note', s.pause_note, 'min_cents', s.min_cents,
    'max_declared_cents', s.max_declared_cents, 'women_option', s.women_option)), '{}')
  from public.ride_settings s where s.city_id = city and s.enabled;
$$;
revoke all on function public.ride_services(uuid) from public;
grant execute on function public.ride_services(uuid) to anon, authenticated;

-- Confere o pedido e devolve a cotação (usada na tela e no pedido)
create function app.ride_check(k text, from_address uuid, to_address uuid, size text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  a public.addresses;
  b public.addresses;
  s public.ride_settings;
  pa extensions.geography;
  pb extensions.geography;
  km numeric;
  c public.cities;
begin
  if me is null then raise exception 'Faça login primeiro'; end if;
  if k not in ('encomenda', 'moto') then raise exception 'Serviço desconhecido'; end if;
  if coalesce(size, 'P') not in ('P', 'M', 'G') then raise exception 'Tamanho inválido'; end if;
  select * into a from public.addresses x where x.id = from_address and x.profile_id = me;
  select * into b from public.addresses x where x.id = to_address and x.profile_id = me;
  if a.id is null or b.id is null then raise exception 'Escolha os dois endereços'; end if;
  if a.id = b.id then raise exception 'A coleta e a entrega precisam ser em endereços diferentes'; end if;
  if a.city_id <> b.city_id then raise exception 'Por enquanto a coleta e a entrega precisam ser na mesma cidade'; end if;
  select * into s from public.ride_settings x where x.city_id = a.city_id and x.kind = k;
  if s.city_id is null or not s.enabled then
    raise exception '%', case k when 'moto' then 'Mototáxi ainda não chegou na sua cidade' else 'Encomendas ainda não chegaram na sua cidade' end;
  end if;
  if s.paused then raise exception '%', coalesce(s.pause_note, 'Serviço pausado agora. Tente daqui a pouco.'); end if;
  pa := app.address_point(a);
  pb := app.address_point(b);
  if pa is null or pb is null then raise exception 'Marque no mapa o ponto dos dois endereços'; end if;
  select * into c from public.cities x where x.id = a.city_id;
  if c.area is not null and not extensions.st_covers(c.area, pa) then
    raise exception 'A coleta fica fora da área atendida pela cidade';
  end if;
  km := app.ride_km(pa, pb);
  if km > s.max_km then raise exception 'Distância maior que o limite da cidade (% km)', s.max_km; end if;
  return app.ride_price(s, km, coalesce(size, 'P')) || jsonb_build_object(
    'city_id', a.city_id, 'minutes', ceil(km / 25.0 * 60 + 5)::int, 'max_declared_cents', s.max_declared_cents,
    'loss_paid_by', s.loss_paid_by);
end $$;
revoke all on function app.ride_check(text, uuid, uuid, text) from public, anon, authenticated;

create function public.ride_quote(kind text, from_address uuid, to_address uuid, size text default 'P')
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.ride_check(kind, from_address, to_address, size);
$$;
revoke all on function public.ride_quote(text, uuid, uuid, text) from public, anon;
grant execute on function public.ride_quote(text, uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Pedir uma encomenda
-- ---------------------------------------------------------------------------
create function public.ride_request(
  kind text, mode text, from_address uuid, to_address uuid,
  package jsonb, contact_name text, contact_phone text,
  payment_method text, expected_price_cents integer,
  change_for_cents integer default null, notes text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  q jsonb;
  descr text := trim(coalesce(package->>'description', ''));
  sz text := coalesce(nullif(package->>'size', ''), 'P');
  declared int := coalesce(nullif(package->>'declared_cents', '')::int, 0);
  phone text := nullif(regexp_replace(coalesce(contact_phone, ''), '\D', '', 'g'), '');
  nm text := nullif(regexp_replace(trim(coalesce(contact_name, '')), '\s+', ' ', 'g'), '');
  a public.addresses;
  b public.addresses;
  new_id uuid;
begin
  if kind <> 'encomenda' then raise exception 'Por enquanto só encomendas'; end if;
  if mode not in ('enviar', 'buscar') then raise exception 'Escolha enviar ou buscar'; end if;
  if payment_method not in ('dinheiro', 'pix_direto') then raise exception 'Forma de pagamento inválida'; end if;
  q := app.ride_check(kind, from_address, to_address, sz);
  if expected_price_cents is distinct from (q->>'price_cents')::int then
    raise exception 'O preço mudou para R$ %. Confira e peça de novo.', replace(to_char((q->>'price_cents')::int / 100.0, 'FM999990.00'), '.', ',');
  end if;
  if length(descr) < 3 then raise exception 'Diga o que vai ser levado'; end if;
  if length(descr) > 120 then raise exception 'Descrição muito longa'; end if;
  if declared < 0 or declared > (q->>'max_declared_cents')::int then
    raise exception 'O valor declarado passa do limite da cidade (R$ %)', replace(to_char((q->>'max_declared_cents')::int / 100.0, 'FM999990.00'), '.', ',');
  end if;
  if not coalesce((package->>'rules_ok')::boolean, false) then
    raise exception 'Confirme que o item não é proibido e cabe na bag (até 10 kg)';
  end if;
  if nm is null or length(nm) < 2 then
    raise exception '%', case mode when 'enviar' then 'Informe o nome de quem vai receber' else 'Informe o nome de quem vai entregar o item' end;
  end if;
  if phone is not null and length(phone) not between 10 and 13 then raise exception 'Telefone do contato inválido'; end if;
  if payment_method = 'dinheiro' and change_for_cents is not null and change_for_cents < (q->>'price_cents')::int then
    raise exception 'O troco precisa ser para um valor maior que o da encomenda';
  end if;
  if (select count(*) from public.rides r where r.customer_id = me and r.status in ('procurando', 'a_caminho', 'coletado', 'devolvendo')) >= 3 then
    raise exception 'Você já tem 3 encomendas em andamento. Espere uma terminar.';
  end if;
  if (select count(*) from public.rides r where r.customer_id = me and r.created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'Muitos pedidos em pouco tempo. Tente daqui a pouco.';
  end if;
  select * into a from public.addresses x where x.id = from_address;
  select * into b from public.addresses x where x.id = to_address;

  perform app.as_server();
  insert into public.rides (city_id, kind, mode, customer_id, pickup, dropoff, pickup_point, dropoff_point, distance_km, quote,
                            price_cents, commission_cents, partner_cents, payment_method, change_for_cents, package,
                            contact_name, contact_phone, notes)
  values ((q->>'city_id')::uuid, kind, mode, me, app.address_snapshot(a), app.address_snapshot(b),
          app.address_point(a), app.address_point(b), (q->>'km')::numeric, q,
          (q->>'price_cents')::int, (q->>'commission_cents')::int, (q->>'partner_cents')::int,
          payment_method, case when payment_method = 'dinheiro' then change_for_cents end,
          jsonb_build_object('description', descr, 'size', sz, 'declared_cents', declared),
          nm, phone, nullif(trim(coalesce(notes, '')), ''))
  returning id into new_id;
  perform app.dispatch_ride(new_id);
  return new_id;
end $$;
revoke all on function public.ride_request(text, text, uuid, uuid, jsonb, text, text, text, integer, integer, text) from public, anon;
grant execute on function public.ride_request(text, text, uuid, uuid, jsonb, text, text, text, integer, integer, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Despacho da encomenda: o entregador mais perto da COLETA, com a área crescendo
-- ---------------------------------------------------------------------------
-- Encomendas e corridas em andamento contam como entrega. Corrida de passageiro ocupa a moto toda.
create or replace function app.partner_active_orders(pid uuid)
returns integer language sql stable set search_path = '' as $$
  select (select count(*)::int from public.orders o
          where o.partner_id = pid and o.status in ('aceito', 'em_preparo', 'pronto', 'coletado'))
       + (select coalesce(sum(case r.kind when 'moto' then 99 else 1 end), 0)::int from public.rides r
          where r.partner_id = pid and r.status in ('a_caminho', 'coletado', 'em_viagem', 'devolvendo'));
$$;

create function app.ride_offer_details(r public.rides, partner_pos extensions.geography)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'kind', r.kind, 'mode', r.mode, 'ride_number', r.number,
    'pickup_neighborhood', r.pickup->>'neighborhood', 'dropoff_neighborhood', r.dropoff->>'neighborhood',
    'neighborhood', r.dropoff->>'neighborhood', 'store_name', case r.kind when 'moto' then 'Passageiro' else 'Encomenda' end,
    'pickup_km', app.km(partner_pos, r.pickup_point), 'delivery_km', r.distance_km,
    'total_km', coalesce(app.km(partner_pos, r.pickup_point), 0) + r.distance_km,
    'minutes', ceil((coalesce(app.km(partner_pos, r.pickup_point), 0) + r.distance_km) / 25.0 * 60 + 5)::int,
    'size', r.package->>'size', 'description', r.package->>'description',
    'payment_method', r.payment_method,
    'collect_cents', r.price_cents,
    'collect_at', case r.mode when 'enviar' then 'coleta' else 'entrega' end,
    'price_cents', r.price_cents, 'commission_cents', r.commission_cents);
$$;

create function app.dispatch_ride(p_ride uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  r public.rides;
  cand record;
  rnd int;
  secs int;
  radius numeric;
  max_radius numeric;
  tried int := 0;
  gid uuid := gen_random_uuid();
begin
  select * into r from public.rides where id = p_ride for update;
  if r.id is null or r.status <> 'procurando' or r.partner_id is not null then return null; end if;
  if exists (select 1 from public.dispatch_offers d where d.ride_id = r.id and d.responded_at is null) then return null; end if;
  perform app.as_server();
  -- Despacho automático desligado na cidade: a central passa na mão
  if app.city_rule(r.city_id, 'auto_dispatch', 0) <> 1 then
    if not r.dispatch_alert then update public.rides set dispatch_alert = true where id = r.id; end if;
    return null;
  end if;
  secs := app.city_rule(r.city_id, 'offer_seconds', 30);
  max_radius := app.city_rule(r.city_id, 'dispatch_radius_km', 5) * 1000;
  if r.dispatch_round = 0 then
    update public.rides set dispatch_round = 1, dispatch_started_at = now() where id = r.id returning * into r;
  end if;
  rnd := r.dispatch_round;
  radius := least(max_radius, (app.city_rule(r.city_id, 'dispatch_start_radius_km', 2)
    + app.city_rule(r.city_id, 'dispatch_radius_step_km', 1)
      * floor(greatest(0, extract(epoch from now() - r.dispatch_started_at)) / greatest(1, app.city_rule(r.city_id, 'dispatch_step_seconds', 30)))) * 1000);

  loop
    select p.id, p.position into cand
    from public.partners p
    where p.city_id = r.city_id and p.status = 'aprovado' and p.online
      and p.work_mode = case r.kind when 'moto' then 'moto' else 'entregas' end
      and (r.kind = 'moto' or r.package->>'size' <> 'G' or p.vehicle <> 'bicicleta')
      -- Pix direto: só quem tem chave Pix cadastrada no perfil
      and (r.payment_method <> 'pix_direto' or p.tip_pix_key is not null)
      and p.position is not null and p.position_updated_at > now() - interval '5 minutes'
      and extensions.st_dwithin(p.position, r.pickup_point, radius)
      and app.partner_can_take(p.id, r.city_id, case r.kind when 'moto' then 99 else 1 end)
      and not exists (select 1 from public.dispatch_offers d where d.ride_id = r.id and d.partner_id = p.id and d.round = rnd)
    order by round(extensions.st_distance(p.position, r.pickup_point) / 100),
             app.partner_active_orders(p.id),
             p.rating desc nulls last, p.accept_rate desc nulls last,
             extensions.st_distance(p.position, r.pickup_point)
    limit 1;
    exit when cand.id is not null;
    if not exists (select 1 from public.dispatch_offers d where d.ride_id = r.id and d.round = rnd)
       or tried > 0 or radius < max_radius then
      if r.dispatch_started_at < now() - interval '3 minutes' and not r.dispatch_alert then
        update public.rides set dispatch_alert = true where id = r.id;
      end if;
      return null;
    end if;
    -- Área no máximo e todos já receberam: nova rodada para os mesmos entregadores
    rnd := rnd + 1;
    tried := tried + 1;
    update public.rides set dispatch_round = rnd where id = r.id;
  end loop;

  insert into public.dispatch_offers (city_id, ride_id, partner_id, amount_cents, round, group_id, expires_at, details)
  values (r.city_id, r.id, cand.id, r.partner_cents, rnd, gid, now() + make_interval(secs => secs),
          app.ride_offer_details(r, cand.position));
  return gid;
end $$;
revoke all on function app.dispatch_ride(uuid) from public, anon, authenticated;

-- Relógio do despacho: o mesmo de antes, mais as encomendas esperando e as que passaram do tempo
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

  -- Ninguém pegou no tempo da cidade: cancela sem custo e avisa o cliente
  update public.rides r set status = 'cancelada', cancelled_at = now(), cancelled_by = 'sistema',
         cancel_reason = 'Nenhum entregador disponível agora', updated_at = now()
  from public.ride_settings s
  where s.city_id = r.city_id and s.kind = r.kind and r.status = 'procurando' and r.partner_id is null
    and r.created_at < now() - make_interval(mins => s.search_minutes);

  for rec in
    select r.id from public.rides r
    where r.status = 'procurando' and r.partner_id is null
      and not exists (select 1 from public.dispatch_offers d where d.ride_id = r.id and d.responded_at is null)
    order by r.created_at
  loop
    if app.dispatch_ride(rec.id) is not null then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function app.run_dispatch() from public, anon, authenticated;

-- Recusar: a oferta da encomenda volta para o próximo mais perto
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
             where group_id = d.group_id and responded_at is null returning order_id, ride_id loop
    if rec.order_id is not null then
      perform app.dispatch_order(rec.order_id);
    else
      perform app.dispatch_ride(rec.ride_id);
    end if;
  end loop;
  perform app.refresh_accept_rate(p.id);
end $$;

-- Aceitar pedido de loja: a oferta de encomenda tem a sua função (partner_accept_ride)
create or replace function public.partner_accept_offer(offer_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  d public.dispatch_offers;
  o public.orders;
  first_order uuid;
  n int;
begin
  select * into d from public.dispatch_offers where id = offer_id and partner_id = p.id for update;
  if d.id is null then raise exception 'Oferta não encontrada'; end if;
  if d.ride_id is not null then raise exception 'Esta oferta é de encomenda. Atualize o app.'; end if;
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

create function public.partner_accept_ride(offer_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  d public.dispatch_offers;
  r public.rides;
begin
  select * into d from public.dispatch_offers where id = offer_id and partner_id = p.id for update;
  if d.id is null or d.ride_id is null then raise exception 'Oferta não encontrada'; end if;
  if d.responded_at is not null then raise exception 'Esta oferta já foi respondida'; end if;
  if d.expires_at + interval '3 seconds' < now() then raise exception 'O tempo para aceitar acabou'; end if;
  select * into r from public.rides where id = d.ride_id for update;
  perform app.as_server();
  if r.partner_id is not null or r.status <> 'procurando' then
    update public.dispatch_offers set responded_at = now(), response = 'cancelado' where id = d.id;
    raise exception 'Esta encomenda já foi pega ou cancelada';
  end if;
  if app.partner_active_orders(p.id) + (case r.kind when 'moto' then 99 else 1 end) > app.city_rule(p.city_id, 'partner_max_orders', 2)
     and not (r.kind = 'moto' and app.partner_active_orders(p.id) = 0) then
    raise exception 'Você já está com o máximo de entregas. Termine uma para pegar outra.';
  end if;
  update public.dispatch_offers set responded_at = now(), response = 'aceitou' where id = d.id;
  update public.rides set partner_id = p.id, status = 'a_caminho', accepted_at = now(), dispatch_alert = false, updated_at = now()
  where id = r.id;
  perform app.refresh_accept_rate(p.id);
  return r.id;
end $$;
revoke all on function public.partner_accept_ride(uuid) from public, anon;
grant execute on function public.partner_accept_ride(uuid) to authenticated;

-- Aviso no celular também para oferta de encomenda
create or replace function app.dispatch_offers_push()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  secs int := greatest(5, extract(epoch from new.expires_at - now())::int);
begin
  if new.responded_at is not null then return new; end if;
  if new.order_id is not null then
    if app.push_enqueue(new.city_id, new.partner_id, 'parceiro', 'oferta',
         'Nova entrega para você',
         format('Coleta na %s, entrega em %s. Você tem %s segundos para aceitar.',
                coalesce(new.details->>'store_name', 'loja'), coalesce(new.details->>'neighborhood', 'seu raio'), secs),
         jsonb_build_object('url', '/', 'offer_id', new.id),
         'oferta:' || coalesce(new.group_id, new.id), new.expires_at) then
      perform app.push_kick();
    end if;
  elsif app.push_enqueue(new.city_id, new.partner_id, 'parceiro', 'oferta',
         case new.details->>'kind' when 'moto' then 'Nova corrida para você' else 'Nova encomenda para você' end,
         format('Coleta em %s, entrega em %s. Você tem %s segundos para aceitar.',
                coalesce(new.details->>'pickup_neighborhood', 'seu raio'), coalesce(new.details->>'dropoff_neighborhood', 'seu raio'), secs),
         jsonb_build_object('url', '/', 'offer_id', new.id),
         'oferta:' || coalesce(new.group_id, new.id), new.expires_at) then
    perform app.push_kick();
  end if;
  return new;
exception when others then
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 6. O entregador faz a encomenda
-- ---------------------------------------------------------------------------
-- Ganho na carteira: a parte do entregador entra; o valor que ele recebeu direto do cliente sai.
-- No fechamento sobra para ele (parte dele - valor recebido) = - parte do app, descontada do repasse.
create function app.ride_wallet(r public.rides)
returns void language plpgsql security definer set search_path = '' as $$
declare
  wk date := app.week_of(now());
begin
  insert into public.wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, ride_id, week, ref)
  values (r.city_id, 'parceiro', r.partner_id, 'entrega', r.partner_cents + r.extra_cents, r.id, wk, 'encomenda:' || r.id)
  on conflict do nothing;
  insert into public.wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, ride_id, week, ref)
  values (r.city_id, 'parceiro', r.partner_id, 'dinheiro_recebido', -(r.price_cents + r.extra_cents), r.id, wk, 'encomenda-recebido:' || r.id)
  on conflict do nothing;
end $$;
revoke all on function app.ride_wallet(public.rides) from public, anon, authenticated;

-- Passos: cheguei_coleta, coletei, cheguei_entrega, entreguei (com o código de quem recebe)
create function public.partner_ride_step(ride uuid, step text, code text default null, received_by text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  r public.rides;
begin
  select * into r from public.rides x where x.id = ride and x.partner_id = p.id for update;
  if r.id is null then raise exception 'Encomenda não encontrada'; end if;
  if r.status in ('finalizada', 'devolvida', 'cancelada') then raise exception 'Esta encomenda já terminou'; end if;
  perform app.as_server();
  if step = 'cheguei_coleta' then
    if r.status <> 'a_caminho' then raise exception 'Você já coletou'; end if;
    update public.rides set arrived_pickup_at = coalesce(arrived_pickup_at, now()), updated_at = now() where id = r.id;
    insert into public.ride_events (ride_id, city_id, status, by_profile, note) values (r.id, r.city_id, r.status, p.id, 'Entregador chegou na coleta');
  elsif step = 'coletei' then
    if r.status <> 'a_caminho' then raise exception 'Você já coletou'; end if;
    update public.rides set status = 'coletado', picked_at = now(), arrived_pickup_at = coalesce(arrived_pickup_at, now()), updated_at = now()
    where id = r.id;
  elsif step = 'cheguei_entrega' then
    if r.status <> 'coletado' then raise exception 'Colete a encomenda primeiro'; end if;
    update public.rides set arrived_dropoff_at = coalesce(arrived_dropoff_at, now()), updated_at = now() where id = r.id;
    insert into public.ride_events (ride_id, city_id, status, by_profile, note) values (r.id, r.city_id, r.status, p.id, 'Entregador chegou na entrega');
  elsif step = 'entreguei' then
    if r.status <> 'coletado' then raise exception 'Colete a encomenda primeiro'; end if;
    if r.code_attempts >= 5 then raise exception 'Código errado muitas vezes. Ligue para a central confirmar a entrega.'; end if;
    if coalesce(regexp_replace(code, '\D', '', 'g'), '') <> r.delivery_code then
      update public.rides set code_attempts = code_attempts + 1 where id = r.id;
      return jsonb_build_object('ok', false, 'attempts_left', 4 - r.code_attempts);
    end if;
    update public.rides set status = 'finalizada', finished_at = now(), arrived_dropoff_at = coalesce(arrived_dropoff_at, now()),
      received_by = nullif(trim(coalesce(partner_ride_step.received_by, '')), ''), updated_at = now()
    where id = r.id returning * into r;
    perform app.ride_wallet(r);
  else
    raise exception 'Passo inválido';
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.partner_ride_step(uuid, text, text, text) from public, anon;
grant execute on function public.partner_ride_step(uuid, text, text, text) to authenticated;

-- Desistir antes de coletar: a encomenda volta para a fila (conta como recusa)
create function public.partner_ride_drop(ride uuid, reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  r public.rides;
begin
  select * into r from public.rides x where x.id = ride and x.partner_id = p.id for update;
  if r.id is null then raise exception 'Encomenda não encontrada'; end if;
  if r.status <> 'a_caminho' then raise exception 'Depois de coletar, fale com a central'; end if;
  if length(trim(coalesce(reason, ''))) < 3 then raise exception 'Diga o motivo'; end if;
  perform app.as_server();
  update public.dispatch_offers set response = 'recusou' where ride_id = r.id and partner_id = p.id and response = 'aceitou';
  update public.rides set partner_id = null, status = 'procurando', accepted_at = null, arrived_pickup_at = null, updated_at = now()
  where id = r.id;
  insert into public.ride_events (ride_id, city_id, status, by_profile, note)
  values (r.id, r.city_id, 'procurando', p.id, 'Entregador desistiu: ' || left(trim(reason), 120));
  perform app.refresh_accept_rate(p.id);
  perform app.dispatch_ride(r.id);
end $$;
revoke all on function public.partner_ride_drop(uuid, text) from public, anon;
grant execute on function public.partner_ride_drop(uuid, text) to authenticated;

-- Terminou e ficou livre: procura outro pedido ou encomenda esperando
create function app.rides_partner_free_trigger()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.partner_id is not null and new.status in ('finalizada', 'devolvida', 'cancelada') and old.status <> new.status then
    update public.dispatch_offers set responded_at = now(), response = 'cancelado' where ride_id = new.id and responded_at is null;
    perform app.run_dispatch();
  elsif new.status = 'cancelada' and old.status <> 'cancelada' then
    update public.dispatch_offers set responded_at = now(), response = 'cancelado' where ride_id = new.id and responded_at is null;
  end if;
  return null;
end $$;
revoke all on function app.rides_partner_free_trigger() from public, anon, authenticated;
create trigger rides_partner_free after update of status on public.rides for each row execute function app.rides_partner_free_trigger();

-- Avisos no celular do cliente
create function app.rides_push_trigger()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  t text;
  b text;
begin
  if new.status = old.status then return null; end if;
  t := case new.status
    when 'a_caminho' then 'Entregador a caminho'
    when 'coletado' then 'Encomenda coletada'
    when 'finalizada' then 'Encomenda entregue'
    when 'cancelada' then 'Encomenda cancelada' else null end;
  if t is null then return null; end if;
  b := case new.status
    when 'a_caminho' then 'Ele vai até ' || coalesce(new.pickup->>'neighborhood', 'a coleta') || ' buscar.'
    when 'coletado' then 'Está indo para ' || coalesce(new.dropoff->>'neighborhood', 'a entrega') || '.'
    when 'finalizada' then 'Tudo certo. Conte como foi.'
    else coalesce(new.cancel_reason, 'Toque para ver.') end;
  if app.push_enqueue(new.city_id, new.customer_id, 'cliente', 'encomenda', t, b,
       jsonb_build_object('url', '/encomenda/' || new.id), 'encomenda:' || new.id || ':' || new.status, now() + interval '2 hours') then
    perform app.push_kick();
  end if;
  return null;
exception when others then
  return null;
end $$;
revoke all on function app.rides_push_trigger() from public, anon, authenticated;
create trigger rides_push after update of status on public.rides for each row execute function app.rides_push_trigger();

-- ---------------------------------------------------------------------------
-- 7. Ver a encomenda (cliente, entregador e central), com os dados de outra pessoa mascarados
-- ---------------------------------------------------------------------------
create function app.short_name(n text)
returns text language sql immutable set search_path = '' as $$
  select split_part(coalesce(nullif(trim(n), ''), 'Parceiro'), ' ', 1)
         || coalesce(' ' || left(nullif(split_part(trim(n), ' ', 2), ''), 1) || '.', '');
$$;

create function public.ride_detail(ride uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  r public.rides;
  role text;
  pa public.partners;
  pp public.profiles;
  cp public.profiles;
begin
  select * into r from public.rides x where x.id = ride;
  if r.id is null then raise exception 'Encomenda não encontrada'; end if;
  role := case when r.customer_id = me then 'cliente' when r.partner_id = me then 'entregador'
               when app.is_city_staff(r.city_id) then 'central' end;
  if role is null then raise exception 'Encomenda não encontrada'; end if;
  select * into pa from public.partners x where x.id = r.partner_id;
  select * into pp from public.profiles x where x.id = r.partner_id;
  select * into cp from public.profiles x where x.id = r.customer_id;
  return jsonb_build_object(
    'id', r.id, 'number', r.number, 'kind', r.kind, 'mode', r.mode, 'status', r.status, 'role', role,
    'pickup', r.pickup, 'dropoff', r.dropoff, 'distance_km', r.distance_km,
    'price_cents', r.price_cents, 'extra_cents', r.extra_cents, 'quote', r.quote,
    'commission_cents', case when role <> 'cliente' then r.commission_cents end,
    'partner_cents', case when role <> 'cliente' then r.partner_cents end,
    'payment_method', r.payment_method, 'change_for_cents', r.change_for_cents,
    'collect_at', case r.mode when 'enviar' then 'coleta' else 'entrega' end,
    'package', r.package, 'notes', r.notes,
    'contact_name', r.contact_name,
    'contact_phone', case role when 'cliente' then r.contact_phone else app.mask_phone(r.contact_phone) end,
    'delivery_code', case when role = 'cliente' then r.delivery_code end,
    'code_attempts', r.code_attempts,
    'customer', jsonb_build_object('name', case role when 'central' then cp.full_name else app.short_name(cp.full_name) end,
                                   'phone', case when role = 'cliente' then cp.phone else app.mask_phone(cp.phone) end),
    'partner', case when pa.id is not null then jsonb_build_object(
        'name', case role when 'central' then pp.full_name else app.short_name(pp.full_name) end,
        'phone', case when role = 'entregador' then pp.phone else app.mask_phone(pp.phone) end,
        'vehicle', pa.vehicle, 'vehicle_model', pa.vehicle_model, 'plate', pa.plate, 'rating', pa.rating,
        'pix_key', case when r.payment_method = 'pix_direto' and role in ('cliente', 'entregador') and r.status in ('a_caminho', 'coletado') then pa.tip_pix_key end,
        'lat', case when r.status in ('a_caminho', 'coletado', 'em_viagem', 'devolvendo') then app.lat(pa.position) end,
        'lng', case when r.status in ('a_caminho', 'coletado', 'em_viagem', 'devolvendo') then app.lng(pa.position) end,
        'position_at', case when r.status in ('a_caminho', 'coletado', 'em_viagem', 'devolvendo') then pa.position_updated_at end) end,
    'dispatch_alert', r.dispatch_alert, 'customer_rating', r.customer_rating, 'rating_comment', r.rating_comment,
    'received_by', r.received_by, 'cancel_reason', r.cancel_reason, 'cancelled_by', r.cancelled_by,
    'created_at', r.created_at, 'accepted_at', r.accepted_at, 'arrived_pickup_at', r.arrived_pickup_at, 'picked_at', r.picked_at,
    'arrived_dropoff_at', r.arrived_dropoff_at, 'finished_at', r.finished_at, 'cancelled_at', r.cancelled_at,
    'search_until', case when r.status = 'procurando' then r.created_at + make_interval(mins => (select s.search_minutes from public.ride_settings s where s.city_id = r.city_id and s.kind = r.kind)) end,
    'events', (select coalesce(jsonb_agg(jsonb_build_object('status', e.status, 'note', e.note, 'at', e.at) order by e.at, e.id), '[]')
               from public.ride_events e where e.ride_id = r.id));
end $$;
revoke all on function public.ride_detail(uuid) from public, anon;
grant execute on function public.ride_detail(uuid) to authenticated;

create function public.my_rides()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'number', r.number, 'kind', r.kind, 'mode', r.mode, 'status', r.status,
      'price_cents', r.price_cents + r.extra_cents, 'pickup', r.pickup->>'neighborhood', 'dropoff', r.dropoff->>'neighborhood',
      'description', r.package->>'description', 'created_at', r.created_at, 'rated', r.customer_rating is not null)
      order by r.created_at desc), '[]')
  from (select * from public.rides x where x.customer_id = (select auth.uid()) order by x.created_at desc limit 30) r;
$$;
revoke all on function public.my_rides() from public, anon;
grant execute on function public.my_rides() to authenticated;

-- Encomendas e corridas em andamento do entregador (início do app)
create function public.partner_active_rides()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'number', r.number, 'kind', r.kind, 'mode', r.mode, 'status', r.status,
      'pickup', r.pickup->>'neighborhood', 'dropoff', r.dropoff->>'neighborhood', 'partner_cents', r.partner_cents)
      order by r.accepted_at), '[]')
  from public.rides r
  where r.partner_id = (select auth.uid()) and r.status in ('a_caminho', 'coletado', 'em_viagem', 'devolvendo');
$$;
revoke all on function public.partner_active_rides() from public, anon;
grant execute on function public.partner_active_rides() to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Cliente cancela e avalia
-- ---------------------------------------------------------------------------
create function public.ride_cancel(ride uuid, reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.rides;
begin
  select * into r from public.rides x where x.id = ride and x.customer_id = (select auth.uid()) for update;
  if r.id is null then raise exception 'Encomenda não encontrada'; end if;
  if r.status not in ('procurando', 'a_caminho') then
    raise exception 'Depois que o entregador coletou, só a central cancela. Fale com ela pela ajuda.';
  end if;
  perform app.as_server();
  update public.rides set status = 'cancelada', cancelled_at = now(), cancelled_by = 'cliente',
    cancel_reason = coalesce(nullif(left(trim(coalesce(reason, '')), 200), ''), 'Cliente desistiu'), updated_at = now()
  where id = r.id;
end $$;
revoke all on function public.ride_cancel(uuid, text) from public, anon;
grant execute on function public.ride_cancel(uuid, text) to authenticated;

create function public.ride_rate(ride uuid, stars integer, comment text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.rides;
begin
  select * into r from public.rides x where x.id = ride and x.customer_id = (select auth.uid()) for update;
  if r.id is null then raise exception 'Encomenda não encontrada'; end if;
  if r.status not in ('finalizada', 'devolvida') then raise exception 'Avalie depois que terminar'; end if;
  if r.customer_rating is not null then raise exception 'Você já avaliou'; end if;
  if r.finished_at < now() - interval '7 days' then raise exception 'O prazo para avaliar acabou'; end if;
  if stars is null or stars not between 1 and 5 then raise exception 'Escolha de 1 a 5 estrelas'; end if;
  perform app.as_server();
  update public.rides set customer_rating = stars, rating_comment = nullif(left(trim(coalesce(comment, '')), 300), '') where id = r.id;
end $$;
revoke all on function public.ride_rate(uuid, integer, text) from public, anon;
grant execute on function public.ride_rate(uuid, integer, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Central da cidade: lista, passar na mão, cancelar e confirmar a entrega
-- ---------------------------------------------------------------------------
create function public.city_rides(city uuid, only_open boolean default true)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if city is null or not app.is_city_staff(city) then raise exception 'Sem acesso a esta cidade'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'number', r.number, 'kind', r.kind, 'mode', r.mode, 'status', r.status,
      'price_cents', r.price_cents + r.extra_cents, 'commission_cents', r.commission_cents, 'payment_method', r.payment_method,
      'pickup', r.pickup->>'neighborhood', 'dropoff', r.dropoff->>'neighborhood', 'distance_km', r.distance_km,
      'description', r.package->>'description', 'size', r.package->>'size', 'declared_cents', (r.package->>'declared_cents')::int,
      'customer', cp.full_name, 'partner', pp.full_name, 'dispatch_alert', r.dispatch_alert,
      'created_at', r.created_at, 'accepted_at', r.accepted_at, 'finished_at', r.finished_at, 'cancel_reason', r.cancel_reason)
      order by r.dispatch_alert desc, r.created_at desc), '[]')
    from (select * from public.rides x where x.city_id = city
            and (not only_open or x.status in ('procurando', 'a_caminho', 'coletado', 'em_viagem', 'devolvendo')
                 or x.created_at > now() - interval '12 hours')
          order by x.created_at desc limit 200) r
    left join public.profiles cp on cp.id = r.customer_id
    left join public.profiles pp on pp.id = r.partner_id);
end $$;
revoke all on function public.city_rides(uuid, boolean) from public, anon;
grant execute on function public.city_rides(uuid, boolean) to authenticated;

create function public.city_assign_ride(ride uuid, partner uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.rides;
  pa public.partners;
begin
  select * into r from public.rides x where x.id = ride for update;
  if r.id is null or not app.is_city_staff(r.city_id) then raise exception 'Encomenda não encontrada'; end if;
  if r.status not in ('procurando', 'a_caminho') then raise exception 'Só dá para trocar o entregador antes da coleta'; end if;
  select * into pa from public.partners x where x.id = partner and x.city_id = r.city_id and x.status = 'aprovado';
  if pa.id is null then raise exception 'Entregador não encontrado nesta cidade'; end if;
  perform app.as_server();
  update public.dispatch_offers set responded_at = now(), response = 'cancelado' where ride_id = r.id and responded_at is null;
  update public.rides set partner_id = pa.id, status = 'a_caminho', accepted_at = now(), arrived_pickup_at = null,
    dispatch_alert = false, updated_at = now()
  where id = r.id;
  insert into public.ride_events (ride_id, city_id, status, by_profile, note)
  values (r.id, r.city_id, 'a_caminho', (select auth.uid()), 'Central passou a encomenda para outro entregador');
end $$;
revoke all on function public.city_assign_ride(uuid, uuid) from public, anon;
grant execute on function public.city_assign_ride(uuid, uuid) to authenticated;

create function public.city_cancel_ride(ride uuid, reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.rides;
begin
  select * into r from public.rides x where x.id = ride for update;
  if r.id is null or not app.is_city_staff(r.city_id) then raise exception 'Encomenda não encontrada'; end if;
  if r.status in ('finalizada', 'devolvida', 'cancelada') then raise exception 'Esta encomenda já terminou'; end if;
  if length(trim(coalesce(reason, ''))) < 3 then raise exception 'Diga o motivo'; end if;
  perform app.as_server();
  update public.rides set status = 'cancelada', cancelled_at = now(), cancelled_by = 'central',
    cancel_reason = left(trim(reason), 200), updated_at = now()
  where id = r.id;
end $$;
revoke all on function public.city_cancel_ride(uuid, text) from public, anon;
grant execute on function public.city_cancel_ride(uuid, text) to authenticated;

-- Quem recebeu não tem o código (ou errou 5 vezes): a central confirma depois de falar com o cliente
create function public.city_finish_ride(ride uuid, note text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.rides;
begin
  select * into r from public.rides x where x.id = ride for update;
  if r.id is null or not app.is_city_staff(r.city_id) then raise exception 'Encomenda não encontrada'; end if;
  if r.status <> 'coletado' then raise exception 'Só dá para confirmar uma encomenda já coletada'; end if;
  if length(trim(coalesce(note, ''))) < 3 then raise exception 'Diga como foi confirmado'; end if;
  perform app.as_server();
  update public.rides set status = 'finalizada', finished_at = now(), updated_at = now() where id = r.id returning * into r;
  insert into public.ride_events (ride_id, city_id, status, by_profile, note)
  values (r.id, r.city_id, 'finalizada', (select auth.uid()), 'Central confirmou a entrega: ' || left(trim(note), 150));
  perform app.ride_wallet(r);
end $$;
revoke all on function public.city_finish_ride(uuid, text) from public, anon;
grant execute on function public.city_finish_ride(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 10. Ajustes da cidade (encomenda: franqueado; mototáxi: só a rede liga)
-- ---------------------------------------------------------------------------
create function public.ride_settings_get(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if city is null or not app.is_city_staff(city) then raise exception 'Sem acesso a esta cidade'; end if;
  return (select coalesce(jsonb_object_agg(s.kind, to_jsonb(s) - 'city_id' - 'updated_by'), '{}')
          from public.ride_settings s where s.city_id = city);
end $$;
revoke all on function public.ride_settings_get(uuid) from public, anon;
grant execute on function public.ride_settings_get(uuid) to authenticated;

create function public.ride_settings_save(city uuid, kind text, changes jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.ride_settings;
  allowed text[] := array['enabled', 'paused', 'pause_note', 'base_cents', 'per_km_cents', 'min_cents', 'extra_cents',
    'size_m_cents', 'size_g_cents', 'stop_cents', 'wait_free_minutes', 'wait_per_minute_cents', 'return_bp', 'night_bp',
    'holiday_bp', 'rain_bp', 'max_surcharge_bp', 'commission_mode', 'commission_bp', 'commission_fixed_cents',
    'max_declared_cents', 'loss_paid_by', 'max_km', 'search_minutes', 'women_option', 'first_ride_top_rated'];
  k text;
begin
  if city is null or not app.is_city_admin(city) then raise exception 'Só o franqueado da cidade pode mudar isso'; end if;
  select * into s from public.ride_settings x where x.city_id = city and x.kind = ride_settings_save.kind for update;
  if s.city_id is null then raise exception 'Serviço desconhecido'; end if;
  for k in select jsonb_object_keys(changes) loop
    if not k = any (allowed) then raise exception 'Campo desconhecido: %', k; end if;
  end loop;
  -- O mototáxi só liga pela rede, depois da prefeitura, do advogado e do seguro
  if ride_settings_save.kind = 'moto' and (changes->>'enabled')::boolean is true and not s.enabled and not app.is_network_admin() then
    raise exception 'Só a rede liga o mototáxi numa cidade (precisa da prefeitura, do advogado e do seguro)';
  end if;
  if (changes->>'commission_mode') is not null and changes->>'commission_mode' not in ('pct', 'fixo') then
    raise exception 'Escolha porcentagem ou valor fixo';
  end if;
  if app.city_limited(city) and not app.city_allows(city, 'comissao') and (changes ? 'commission_bp' or changes ? 'commission_fixed_cents' or changes ? 'commission_mode') then
    raise exception 'A gestão da cidade está travada pela rede';
  end if;
  s := jsonb_populate_record(s, changes);
  update public.ride_settings x set
    enabled = s.enabled, paused = s.paused, pause_note = nullif(trim(coalesce(s.pause_note, '')), ''),
    base_cents = s.base_cents, per_km_cents = s.per_km_cents, min_cents = s.min_cents, extra_cents = s.extra_cents,
    size_m_cents = s.size_m_cents, size_g_cents = s.size_g_cents, stop_cents = s.stop_cents,
    wait_free_minutes = s.wait_free_minutes, wait_per_minute_cents = s.wait_per_minute_cents, return_bp = s.return_bp,
    night_bp = s.night_bp, holiday_bp = s.holiday_bp, rain_bp = s.rain_bp, max_surcharge_bp = s.max_surcharge_bp,
    commission_mode = s.commission_mode, commission_bp = s.commission_bp, commission_fixed_cents = s.commission_fixed_cents,
    max_declared_cents = s.max_declared_cents, loss_paid_by = s.loss_paid_by, max_km = s.max_km, search_minutes = s.search_minutes,
    women_option = s.women_option, first_ride_top_rated = s.first_ride_top_rated,
    updated_at = now(), updated_by = (select auth.uid())
  where x.city_id = city and x.kind = ride_settings_save.kind;
end $$;
revoke all on function public.ride_settings_save(uuid, text, jsonb) from public, anon;
grant execute on function public.ride_settings_save(uuid, text, jsonb) to authenticated;
create trigger audit_ride_settings after insert or update or delete on public.ride_settings
  for each row execute function app.audit();

revoke all on function app.ride_km(extensions.geography, extensions.geography) from public, anon, authenticated;
revoke all on function app.ride_surcharge_bp(public.ride_settings, timestamptz) from public, anon, authenticated;
revoke all on function app.ride_price(public.ride_settings, numeric, text, timestamptz) from public, anon, authenticated;
revoke all on function app.address_point(public.addresses) from public, anon, authenticated;
revoke all on function app.address_snapshot(public.addresses) from public, anon, authenticated;
revoke all on function app.ride_offer_details(public.rides, extensions.geography) from public, anon, authenticated;
