-- Etapa 2: tabelas do docs/03-modelo-de-dados.md
-- Regras: todo dado de operação tem city_id; dinheiro em centavos (integer/bigint); percentuais em pontos-base (800 = 8%).

create extension if not exists postgis with schema extensions;

-- ---------------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------------
create type public.app_role as enum (
  'rede_admin', 'cidade_admin', 'cidade_operador', 'loja_dono', 'loja_funcionario', 'parceiro', 'cliente'
);
create type public.city_status as enum ('implantacao', 'ativa', 'pausada');
create type public.store_status as enum ('em_analise', 'ativa', 'pausada', 'bloqueada');
create type public.partner_status as enum ('em_analise', 'aprovado', 'suspenso', 'recusado');
create type public.vehicle_type as enum ('moto', 'carro', 'bicicleta');
create type public.order_status as enum (
  'criado', 'aguardando_pagamento', 'enviado_loja', 'aceito', 'em_preparo', 'pronto', 'coletado', 'entregue',
  'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado'
);
create type public.order_type as enum ('entrega', 'retirada');
create type public.payment_method as enum ('pix_online', 'cartao_online', 'dinheiro_entrega', 'cartao_entrega');
create type public.payment_status as enum ('pendente', 'confirmado', 'falhou', 'estornado', 'expirado');
create type public.fee_rule_type as enum ('bairro', 'km');
create type public.wallet_owner_type as enum ('loja', 'parceiro', 'cidade', 'cliente');
create type public.coupon_type as enum ('valor', 'percentual', 'frete_gratis');
create type public.campaign_channel as enum ('push', 'whatsapp');

-- ---------------------------------------------------------------------------
-- Rede, cidades e pessoas
-- ---------------------------------------------------------------------------
create table public.franchises (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  document text,
  contact jsonb not null default '{}',
  billing_plan jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create table public.cities (
  id uuid primary key default gen_random_uuid(),
  franchise_id uuid references public.franchises (id),
  name text not null,
  state char(2) not null,
  time_zone text not null default 'America/Sao_Paulo',
  area extensions.geography (multipolygon, 4326),
  status public.city_status not null default 'implantacao',
  -- tempo de aceite (min), comissão padrão (pontos-base), bônus chuva (centavos) etc.
  rules jsonb not null default '{"accept_minutes": 3, "default_commission_bp": 800, "rain_bonus_cents": 0}',
  created_at timestamptz not null default now(),
  unique (name, state)
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  phone text unique,
  cpf text,
  birth_date date,
  -- cidade atual do cliente (detectada pelo GPS)
  city_id uuid references public.cities (id),
  marketing_consent boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.neighborhoods (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  name text not null,
  area extensions.geography (multipolygon, 4326),
  delivery_fee_cents integer not null default 0 check (delivery_fee_cents >= 0),
  free_delivery_eligible boolean not null default true,
  unique (city_id, name)
);

create table public.addresses (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  city_id uuid not null references public.cities (id),
  neighborhood_id uuid references public.neighborhoods (id),
  street text not null,
  number text,
  complement text,
  reference text,
  location extensions.geography (point, 4326),
  label text,
  created_at timestamptz not null default now()
);

create table public.delivery_fee_rules (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  type public.fee_rule_type not null default 'bairro',
  -- faixas por km: [{"up_to_km": 3, "fee_cents": 500}, ...]
  ranges jsonb not null default '[]',
  rain_extra_cents integer not null default 0 check (rain_extra_cents >= 0),
  rain_extra_on boolean not null default false,
  updated_at timestamptz not null default now()
);

create table public.segments (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  name text not null,
  icon text,
  position integer not null default 0,
  unique (city_id, name)
);

-- ---------------------------------------------------------------------------
-- Lojas e cardápio
-- ---------------------------------------------------------------------------
create table public.stores (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  segment_id uuid references public.segments (id),
  name text not null,
  document text,
  logo_url text,
  cover_url text,
  address text,
  location extensions.geography (point, 4326),
  delivery_area extensions.geography (multipolygon, 4326),
  min_order_cents integer not null default 0 check (min_order_cents >= 0),
  prep_minutes integer not null default 30 check (prep_minutes > 0),
  commission_bp integer not null default 800 check (commission_bp between 0 and 10000),
  gateway_account_id text,
  status public.store_status not null default 'em_analise',
  is_open boolean not null default false,
  rating numeric(2, 1),
  created_at timestamptz not null default now()
);

create table public.store_hours (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  opens_at time not null,
  closes_at time not null
);

create table public.holidays (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  day date not null,
  name text not null,
  unique (city_id, day)
);

-- Funções de cada pessoa. Uma pessoa pode ter vários papéis (ex.: cliente e dono de loja).
create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  role public.app_role not null,
  city_id uuid references public.cities (id),
  store_id uuid references public.stores (id) on delete cascade,
  permissions text[] not null default '{}',
  created_at timestamptz not null default now(),
  check (role = 'rede_admin' or role = 'cliente' or city_id is not null),
  check (role not in ('loja_dono', 'loja_funcionario') or store_id is not null)
);
create unique index user_roles_unique on public.user_roles (
  profile_id, role, coalesce(city_id, '00000000-0000-0000-0000-000000000000'), coalesce(store_id, '00000000-0000-0000-0000-000000000000')
);

create table public.menu_categories (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  name text not null,
  position integer not null default 0,
  available_from time,
  available_to time
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  category_id uuid references public.menu_categories (id) on delete set null,
  name text not null,
  description text,
  price_cents integer not null check (price_cents >= 0),
  original_price_cents integer check (original_price_cents >= 0),
  photo_url text,
  active boolean not null default true,
  stock integer,
  sold_out_today boolean not null default false,
  position integer not null default 0
);

create table public.option_groups (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  name text not null,
  min_choices integer not null default 0 check (min_choices >= 0),
  max_choices integer not null default 1 check (max_choices >= 1),
  required boolean not null default false,
  position integer not null default 0,
  check (max_choices >= min_choices)
);

create table public.options (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.option_groups (id) on delete cascade,
  name text not null,
  price_cents integer not null default 0 check (price_cents >= 0),
  active boolean not null default true,
  position integer not null default 0
);

create table public.carts (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  city_id uuid not null references public.cities (id),
  items jsonb not null default '[]',
  updated_at timestamptz not null default now(),
  unique (profile_id, store_id)
);

-- ---------------------------------------------------------------------------
-- Parceiros (entregadores e motoristas)
-- ---------------------------------------------------------------------------
create table public.partners (
  id uuid primary key references public.profiles (id) on delete cascade,
  city_id uuid not null references public.cities (id),
  vehicle public.vehicle_type not null default 'moto',
  vehicle_model text,
  plate text,
  documents jsonb not null default '{}',
  status public.partner_status not null default 'em_analise',
  rating numeric(2, 1),
  accept_rate numeric(5, 2),
  online boolean not null default false,
  position extensions.geography (point, 4326),
  position_updated_at timestamptz,
  contract_accepted_at timestamptz
);

-- ---------------------------------------------------------------------------
-- Pedidos e pagamentos
-- ---------------------------------------------------------------------------
create sequence if not exists public.order_number_seq start 1000;

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  number bigint not null default nextval('public.order_number_seq') unique,
  city_id uuid not null references public.cities (id),
  store_id uuid not null references public.stores (id),
  customer_id uuid not null references public.profiles (id),
  partner_id uuid references public.partners (id),
  address_snapshot jsonb,
  type public.order_type not null default 'entrega',
  scheduled_for timestamptz,
  status public.order_status not null default 'criado',
  subtotal_cents integer not null check (subtotal_cents >= 0),
  delivery_fee_cents integer not null default 0 check (delivery_fee_cents >= 0),
  discount_cents integer not null default 0 check (discount_cents >= 0),
  service_fee_cents integer not null default 0 check (service_fee_cents >= 0),
  total_cents integer not null check (total_cents >= 0),
  payment_method public.payment_method not null,
  change_for_cents integer check (change_for_cents >= 0),
  delivery_code char(4) not null default lpad((floor(random() * 10000))::int::text, 4, '0'),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (total_cents = subtotal_cents + delivery_fee_cents + service_fee_cents - discount_cents)
);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  product_id uuid references public.products (id) on delete set null,
  product_snapshot jsonb not null,
  quantity integer not null check (quantity > 0),
  options_snapshot jsonb not null default '[]',
  unit_price_cents integer not null check (unit_price_cents >= 0),
  total_cents integer not null check (total_cents >= 0)
);

create table public.order_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders (id) on delete cascade,
  status public.order_status not null,
  at timestamptz not null default now(),
  by_profile uuid references public.profiles (id),
  note text
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id),
  gateway text not null default 'asaas',
  gateway_id text,
  method public.payment_method not null,
  amount_cents integer not null check (amount_cents >= 0),
  status public.payment_status not null default 'pendente',
  split jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments (id),
  amount_cents integer not null check (amount_cents > 0),
  reason text not null,
  approved_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);

create table public.dispatch_offers (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  order_id uuid references public.orders (id) on delete cascade,
  ride_id uuid,
  partner_id uuid not null references public.partners (id),
  amount_cents integer not null check (amount_cents >= 0),
  sent_at timestamptz not null default now(),
  responded_at timestamptz,
  response text check (response in ('aceitou', 'recusou', 'expirou')),
  check ((order_id is null) <> (ride_id is null))
);

-- Fase 3
create table public.rides (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  passenger_id uuid not null references public.profiles (id),
  partner_id uuid references public.partners (id),
  category text not null,
  origin jsonb not null,
  destination jsonb not null,
  price_cents integer not null check (price_cents >= 0),
  status text not null default 'procurando',
  code char(4) not null default lpad((floor(random() * 10000))::int::text, 4, '0'),
  events jsonb not null default '[]',
  created_at timestamptz not null default now()
);
alter table public.dispatch_offers
  add constraint dispatch_offers_ride_fk foreign key (ride_id) references public.rides (id) on delete cascade;

-- ---------------------------------------------------------------------------
-- Dinheiro: carteira e repasses
-- ---------------------------------------------------------------------------
create table public.wallet_entries (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  owner_type public.wallet_owner_type not null,
  owner_id uuid not null,
  kind text not null,
  amount_cents integer not null,
  order_id uuid references public.orders (id),
  week date not null,
  created_at timestamptz not null default now()
);

create table public.payouts (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  owner_type public.wallet_owner_type not null,
  owner_id uuid not null,
  week date not null,
  amount_cents integer not null,
  status text not null default 'aguardando_conferencia',
  receipt_url text,
  created_at timestamptz not null default now(),
  unique (owner_type, owner_id, week)
);

-- ---------------------------------------------------------------------------
-- Marketing, avaliações e suporte
-- ---------------------------------------------------------------------------
create table public.coupons (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  store_id uuid references public.stores (id) on delete cascade,
  code text not null,
  type public.coupon_type not null,
  value integer not null check (value >= 0), -- centavos ou pontos-base, conforme o tipo
  rules jsonb not null default '{}',
  valid_from timestamptz,
  valid_to timestamptz,
  usage_limit integer,
  active boolean not null default true,
  unique (city_id, code)
);

create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  trigger text not null,
  channel public.campaign_channel not null,
  message text not null,
  coupon_id uuid references public.coupons (id),
  schedule jsonb not null default '{}',
  active boolean not null default true
);

create table public.banners (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  image_url text not null,
  link text,
  starts_at timestamptz,
  ends_at timestamptz,
  position integer not null default 0,
  active boolean not null default true
);

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  order_id uuid not null unique references public.orders (id) on delete cascade,
  store_id uuid not null references public.stores (id),
  customer_id uuid not null references public.profiles (id),
  store_rating smallint check (store_rating between 1 and 5),
  partner_rating smallint check (partner_rating between 1 and 5),
  comment text,
  store_reply text,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  order_id uuid references public.orders (id),
  author_id uuid not null references public.profiles (id),
  subject text not null,
  photos text[] not null default '{}',
  status text not null default 'aberto',
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Rede de franquias
-- ---------------------------------------------------------------------------
create table public.franchise_leads (
  id uuid primary key default gen_random_uuid(),
  city_name text not null,
  name text not null,
  contact text,
  stage text not null default 'novo',
  next_steps text,
  created_at timestamptz not null default now()
);

create table public.franchise_invoices (
  id uuid primary key default gen_random_uuid(),
  franchise_id uuid not null references public.franchises (id),
  month date not null,
  amount_cents integer not null check (amount_cents >= 0),
  status text not null default 'aberta',
  unique (franchise_id, month)
);

-- ---------------------------------------------------------------------------
-- Auditoria
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id bigint generated always as identity primary key,
  city_id uuid references public.cities (id),
  actor_id uuid,
  table_name text not null,
  record_id text,
  action text not null,
  before jsonb,
  after jsonb,
  at timestamptz not null default now()
);

-- Índices de consulta mais comuns
create index on public.stores (city_id);
create index on public.products (store_id);
create index on public.orders (city_id, status);
create index on public.orders (store_id, created_at desc);
create index on public.orders (customer_id, created_at desc);
create index on public.order_events (order_id);
create index on public.partners (city_id) where online;
create index on public.user_roles (profile_id);
create index on public.wallet_entries (owner_type, owner_id, week);
create index partners_position_idx on public.partners using gist (position);
create index stores_location_idx on public.stores using gist (location);
