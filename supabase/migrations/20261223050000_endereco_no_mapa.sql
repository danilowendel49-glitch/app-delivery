-- Endereço no mapa (pedido do Danilo, 22/12):
-- 1) o cliente marca o ponto exato da entrega num mapa; o ponto vai no pedido e chega ao entregador;
-- 2) o ponto precisa estar perto da cidade do endereço (evita GPS de outra cidade, ex.: cliente viajando);
-- 3) com o pedido a caminho, o cliente PODE ligar "compartilhar onde estou": o entregador vê o ponto ao vivo
--    só daquele pedido; desliga sozinho na entrega ou no cancelamento e o ponto é apagado.

-- 1) Latitude e longitude prontas para o app (o ponto em si continua em addresses.location)
alter table public.addresses
  add column lat double precision generated always as (app.lat(location)) stored,
  add column lng double precision generated always as (app.lng(location)) stored,
  -- 'gps' (usou a localização do celular) ou 'mapa' (arrastou o pino até o lugar)
  add column pin_source text check (pin_source in ('gps', 'mapa')),
  add column pin_accuracy_m integer check (pin_accuracy_m between 0 and 100000);

-- Raio máximo entre o ponto marcado e o centro da cidade (lojas e bairros da cidade)
create or replace function app.max_pin_km() returns numeric language sql immutable set search_path = '' as $$ select 40::numeric $$;

-- O ponto precisa estar na cidade: dentro da área dela, quando a área foi desenhada; senão a até 40 km do centro
create or replace function app.pin_in_city(city uuid, pin extensions.geography)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  area extensions.geography;
  center jsonb;
begin
  if pin is null then return true; end if;
  select c.area into area from public.cities c where c.id = city;
  if area is not null then return extensions.st_covers(area, pin); end if;
  center := app.city_center(city);
  if center is null then return true; end if;
  return extensions.st_distance(pin, extensions.st_setsrid(extensions.st_makepoint((center->>'lng')::float8, (center->>'lat')::float8), 4326)::extensions.geography)
    <= app.max_pin_km() * 1000;
end $$;
revoke execute on function app.pin_in_city(uuid, extensions.geography) from public, anon, authenticated;

-- security definer: o gatilho roda como o cliente, que não chama app.pin_in_city direto
create or replace function app.addresses_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.neighborhood_id is not null and not exists (
    select 1 from public.neighborhoods n where n.id = new.neighborhood_id and n.city_id = new.city_id
  ) then
    raise exception 'O bairro não é desta cidade';
  end if;
  if new.location is not null and (tg_op = 'INSERT' or new.location is distinct from old.location) then
    if not app.pin_in_city(new.city_id, new.location) then
      raise exception 'O ponto marcado no mapa fica fora da cidade. Arraste o pino até o lugar da entrega';
    end if;
  end if;
  if new.location is null then
    new.pin_source := null;
    new.pin_accuracy_m := null;
  end if;
  return new;
end $$;

-- Bairro do ponto marcado: o bairro cuja área cobre o ponto (quando a cidade desenhou as áreas);
-- sem área, o bairro de centro mais perto, até 2 km. O app só sugere: o cliente confere na lista.
create or replace function public.neighborhood_at(city uuid, lat double precision, lng double precision)
returns uuid language sql stable security definer set search_path = '' as $$
  with p as (select extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326)::extensions.geography as g)
  select coalesce(
    (select n.id from public.neighborhoods n, p where n.city_id = city and n.area is not null and extensions.st_covers(n.area, p.g) limit 1),
    (select n.id from public.neighborhoods n, p where n.city_id = city and n.center is not null and extensions.st_dwithin(n.center, p.g, 2000)
      order by extensions.st_distance(n.center, p.g) limit 1));
$$;
revoke execute on function public.neighborhood_at(uuid, double precision, double precision) from public;
grant execute on function public.neighborhood_at(uuid, double precision, double precision) to anon, authenticated;

-- Confere o ponto antes de salvar, para o app avisar na hora (mesma regra do gatilho)
create or replace function public.check_pin(city uuid, lat double precision, lng double precision)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.pin_in_city(city, extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326)::extensions.geography);
$$;
revoke execute on function public.check_pin(uuid, double precision, double precision) from public;
grant execute on function public.check_pin(uuid, double precision, double precision) to anon, authenticated;

-- 3) Localização ao vivo do cliente, só enquanto o pedido está a caminho
create table public.order_live_locations (
  order_id uuid primary key references public.orders (id) on delete cascade,
  city_id uuid not null references public.cities (id),
  location extensions.geography (point, 4326) not null,
  accuracy_m integer check (accuracy_m between 0 and 100000),
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Ninguém lê nem grava direto: só pelas funções abaixo
alter table public.order_live_locations enable row level security;
revoke all on public.order_live_locations from anon, authenticated;

-- Depois de 10 minutos sem atualizar, o ponto ao vivo deixa de valer (celular sem sinal ou app fechado)
create or replace function app.live_location_ttl() returns interval language sql immutable set search_path = '' as $$ select interval '10 minutes' $$;

create or replace function public.share_my_location(order_id uuid, lat double precision, lng double precision, accuracy_m integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  pin extensions.geography;
begin
  select * into o from public.orders x where x.id = share_my_location.order_id;
  if o.id is null or o.customer_id is distinct from (select auth.uid()) then raise exception 'Pedido não encontrado'; end if;
  if o.type <> 'entrega' then raise exception 'Este pedido é para retirar na loja'; end if;
  if o.status <> 'coletado' then raise exception 'Dá para compartilhar só quando o pedido sai para entrega'; end if;
  if lat is null or lng is null or lat not between -90 and 90 or lng not between -180 and 180 then raise exception 'Localização inválida'; end if;
  pin := extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326)::extensions.geography;
  if not app.pin_in_city(o.city_id, pin) then raise exception 'Você está fora da cidade do pedido. Não deu para compartilhar'; end if;
  insert into public.order_live_locations as l (order_id, city_id, location, accuracy_m)
  values (o.id, o.city_id, pin, least(greatest(accuracy_m, 0), 100000))
  on conflict on constraint order_live_locations_pkey do update
    set location = excluded.location, accuracy_m = excluded.accuracy_m, updated_at = now();
  return jsonb_build_object('sharing', true, 'updated_at', now());
end $$;
revoke execute on function public.share_my_location(uuid, double precision, double precision, integer) from public, anon;
grant execute on function public.share_my_location(uuid, double precision, double precision, integer) to authenticated;

create or replace function public.stop_sharing_location(order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.order_live_locations l
  using public.orders o
  where l.order_id = stop_sharing_location.order_id and o.id = l.order_id and o.customer_id = (select auth.uid());
end $$;
revoke execute on function public.stop_sharing_location(uuid) from public, anon;
grant execute on function public.stop_sharing_location(uuid) to authenticated;

-- Quem pode ver: o próprio cliente e o entregador do pedido. Loja e central não recebem o ponto ao vivo.
-- Devolve também a distância até o ponto do endereço, para o entregador saber se mudou de lugar.
create or replace function public.order_live_location(order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  o public.orders;
  l public.order_live_locations;
  dest extensions.geography;
begin
  select * into o from public.orders x where x.id = order_live_location.order_id;
  if o.id is null or (o.customer_id is distinct from (select auth.uid()) and o.partner_id is distinct from (select auth.uid())) then
    raise exception 'Pedido não encontrado';
  end if;
  select * into l from public.order_live_locations x where x.order_id = o.id;
  if l.order_id is null or o.status <> 'coletado' or l.updated_at < now() - app.live_location_ttl() then
    return jsonb_build_object('sharing', false);
  end if;
  if o.address_snapshot ? 'lat' and o.address_snapshot->>'lat' is not null then
    dest := extensions.st_setsrid(extensions.st_makepoint((o.address_snapshot->>'lng')::float8, (o.address_snapshot->>'lat')::float8), 4326)::extensions.geography;
  end if;
  return jsonb_build_object('sharing', true, 'lat', app.lat(l.location), 'lng', app.lng(l.location), 'accuracy_m', l.accuracy_m,
    'updated_at', l.updated_at, 'started_at', l.started_at,
    'meters_from_address', case when dest is not null then round(extensions.st_distance(l.location, dest))::int end);
end $$;
revoke execute on function public.order_live_location(uuid) from public, anon;
grant execute on function public.order_live_location(uuid) to authenticated;

-- Na entrega, no cancelamento ou em qualquer saída de "a caminho", o ponto ao vivo é apagado
create or replace function app.drop_live_location()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status <> 'coletado' then
    delete from public.order_live_locations where order_id = new.id;
  end if;
  return new;
end $$;
create trigger orders_drop_live_location after update of status on public.orders
  for each row when (old.status is distinct from new.status) execute function app.drop_live_location();

-- Limpeza de pontos esquecidos (celular desligou no meio): roda a cada 10 minutos
create or replace function app.purge_live_locations()
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from public.order_live_locations l
  where l.updated_at < now() - app.live_location_ttl()
     or not exists (select 1 from public.orders o where o.id = l.order_id and o.status = 'coletado');
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function app.purge_live_locations() from public, anon, authenticated;

select cron.schedule('localizacao-ao-vivo-limpa', '*/10 * * * *', $$select app.purge_live_locations()$$);

-- Onde o mapa abre quando o cliente ainda não deu a localização: o centro da cidade (lojas e bairros, que já são públicos)
create or replace function public.city_center_point(city uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.city_center(c.id) from public.cities c where c.id = city;
$$;
revoke execute on function public.city_center_point(uuid) from public;
grant execute on function public.city_center_point(uuid) to anon, authenticated;
