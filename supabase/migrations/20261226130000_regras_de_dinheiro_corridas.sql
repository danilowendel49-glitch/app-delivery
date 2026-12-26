-- Lote 4 (parte 1) da comparação com os apps grandes: decisões do Danilo de 26/12 (cards, todas na recomendada).
--   D4. Taxa de cancelamento: cliente que cancela mais de 2 min depois do aceite paga a taxa da cidade (demo R$ 3,00),
--       inteira para quem estava indo. Antes de 2 min, grátis. Vale para encomenda e mototáxi.
--       Como o pagamento é direto (dinheiro ou Pix na chave), a taxa entra no próximo pedido do cliente na cidade
--       (como Uber e 99 fazem com dinheiro): quem fizer o próximo recebe junto e o app passa o valor, no repasse,
--       para quem estava indo. Se o próximo for cancelado, a taxa volta a ficar pendente.
--   D5. Gorjeta no mototáxi igual à da entrega: opcional na avaliação, inteira para o piloto, Pix direto na chave dele.
--   D6. Preço único em corrida curta de mototáxi: pronto e DESLIGADO; a cidade liga e define valor e distância
--       (demo R$ 5,00 até 3 km).
--   D7. Valor do item na encomenda limitado a R$ 500 até a rede marcar uma apólice de seguro de carga.
--   D8. Mototáxi só liga numa cidade depois de a rede marcar a apólice de acidentes pessoais (número e validade).
--       Com a apólice vencida, o app para de aceitar corridas novas.

-- ---------------------------------------------------------------------------
-- Ajustes da cidade
-- ---------------------------------------------------------------------------
alter table public.ride_settings add column cancel_fee_cents integer not null default 300 check (cancel_fee_cents between 0 and 5000);
alter table public.ride_settings add column cancel_free_minutes integer not null default 2 check (cancel_free_minutes between 0 and 30);
alter table public.ride_settings add column flat_enabled boolean not null default false;
alter table public.ride_settings add column flat_cents integer not null default 500 check (flat_cents between 100 and 5000);
alter table public.ride_settings add column flat_km numeric(4, 1) not null default 3 check (flat_km between 0.5 and 10);

-- ---------------------------------------------------------------------------
-- D7 e D8: apólices de seguro por cidade (a rede marca)
-- ---------------------------------------------------------------------------
create table public.city_insurance (
  city_id uuid not null references public.cities (id) on delete cascade,
  kind text not null check (kind in ('acidentes_pessoais', 'carga')),
  insurer text check (char_length(insurer) <= 80),
  policy_number text not null check (char_length(policy_number) between 3 and 40),
  valid_until date not null,
  set_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (city_id, kind)
);
create index city_insurance_set_by_idx on public.city_insurance (set_by);
comment on table public.city_insurance is 'Apólices de seguro da cidade (acidentes pessoais do mototáxi, carga das encomendas). Só a rede grava.';
alter table public.city_insurance enable row level security;
alter table public.city_insurance force row level security;
revoke all on public.city_insurance from anon, authenticated;
grant select on public.city_insurance to authenticated;
create policy city_insurance_select on public.city_insurance for select to authenticated using (app.is_city_staff(city_id));

create function app.insurance_ok(city uuid, k text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.city_insurance i where i.city_id = city and i.kind = k
                 and i.valid_until >= (now() at time zone 'America/Sao_Paulo')::date);
$$;
revoke all on function app.insurance_ok(uuid, text) from public, anon, authenticated;

create function public.network_set_insurance(city uuid, kind text, policy_number text, valid_until date, insurer text default null)
returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  num text := nullif(trim(coalesce(policy_number, '')), '');
begin
  if not app.is_network_admin() then raise exception 'Só a rede marca a apólice de seguro'; end if;
  if kind not in ('acidentes_pessoais', 'carga') then raise exception 'Tipo de seguro desconhecido'; end if;
  if num is null then
    delete from public.city_insurance i where i.city_id = city and i.kind = network_set_insurance.kind;
    -- Sem a apólice de acidentes, o mototáxi desliga
    if kind = 'acidentes_pessoais' then
      update public.ride_settings set enabled = false, updated_at = now(), updated_by = (select auth.uid())
      where city_id = city and ride_settings.kind = 'moto' and enabled;
    end if;
    if kind = 'carga' then
      update public.ride_settings set max_declared_cents = least(max_declared_cents, 50000), updated_at = now()
      where city_id = city and ride_settings.kind = 'encomenda';
    end if;
    return;
  end if;
  if char_length(num) not between 3 and 40 then raise exception 'Número da apólice inválido'; end if;
  if valid_until is null or valid_until < (now() at time zone 'America/Sao_Paulo')::date then raise exception 'A apólice precisa estar na validade'; end if;
  insert into public.city_insurance (city_id, kind, insurer, policy_number, valid_until, set_by)
  values (city, network_set_insurance.kind, nullif(left(trim(coalesce(insurer, '')), 80), ''), num, valid_until, (select auth.uid()))
  on conflict (city_id, kind) do update set insurer = excluded.insurer, policy_number = excluded.policy_number,
    valid_until = excluded.valid_until, set_by = excluded.set_by, updated_at = now();
end $$;
revoke all on function public.network_set_insurance(uuid, text, text, date, text) from public, anon;
grant execute on function public.network_set_insurance(uuid, text, text, date, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Salvar os ajustes (copiado de 20261226100000 com as regras novas)
-- ---------------------------------------------------------------------------
create or replace function public.ride_settings_save(city uuid, kind text, changes jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.ride_settings;
  allowed text[] := array['enabled', 'paused', 'pause_note', 'base_cents', 'per_km_cents', 'min_cents', 'extra_cents',
    'size_m_cents', 'size_g_cents', 'stop_cents', 'wait_free_minutes', 'wait_per_minute_cents', 'return_bp', 'night_bp',
    'holiday_bp', 'rain_bp', 'max_surcharge_bp', 'commission_mode', 'commission_bp', 'commission_fixed_cents',
    'max_declared_cents', 'loss_paid_by', 'max_km', 'search_minutes', 'women_option', 'first_ride_top_rated',
    'pickup_code', 'photo_proof', 'cancel_fee_cents', 'cancel_free_minutes', 'flat_enabled', 'flat_cents', 'flat_km'];
  k text;
begin
  if city is null or not app.is_city_admin(city) then raise exception 'Só o franqueado da cidade pode mudar isso'; end if;
  select * into s from public.ride_settings x where x.city_id = city and x.kind = ride_settings_save.kind for update;
  if s.city_id is null then raise exception 'Serviço desconhecido'; end if;
  for k in select jsonb_object_keys(changes) loop
    if not k = any (allowed) then raise exception 'Campo desconhecido: %', k; end if;
  end loop;
  -- O mototáxi só liga pela rede, depois da prefeitura, do advogado e do seguro
  if ride_settings_save.kind = 'moto' and (changes->>'enabled')::boolean is true and not s.enabled then
    if not app.is_network_admin() then
      raise exception 'Só a rede liga o mototáxi numa cidade (precisa da prefeitura, do advogado e do seguro)';
    end if;
    if not app.insurance_ok(city, 'acidentes_pessoais') then
      raise exception 'Marque antes a apólice de seguro de acidentes pessoais da cidade (número e validade)';
    end if;
  end if;
  if (changes ? 'flat_enabled' or changes ? 'flat_cents' or changes ? 'flat_km') and ride_settings_save.kind <> 'moto' then
    raise exception 'Preço único é só no mototáxi';
  end if;
  if (changes->>'max_declared_cents')::int > 50000 and not app.insurance_ok(city, 'carga') then
    raise exception 'Até ter apólice de seguro de carga, o valor do item vai até R$ 500,00';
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
    pickup_code = s.pickup_code, photo_proof = s.photo_proof,
    cancel_fee_cents = s.cancel_fee_cents, cancel_free_minutes = s.cancel_free_minutes,
    flat_enabled = s.flat_enabled, flat_cents = s.flat_cents, flat_km = s.flat_km,
    updated_at = now(), updated_by = (select auth.uid())
  where x.city_id = city and x.kind = ride_settings_save.kind;
end $$;
revoke all on function public.ride_settings_save(uuid, text, jsonb) from public, anon;
grant execute on function public.ride_settings_save(uuid, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- D6: preço único na corrida curta (copiado de 20261224030000 com o preço único)
-- ---------------------------------------------------------------------------
create or replace function app.ride_price(s public.ride_settings, km numeric, size text default 'P', at_time timestamptz default now())
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  flat boolean := s.kind = 'moto' and s.flat_enabled and km <= s.flat_km;
  by_km int := case when flat then s.flat_cents else greatest(s.min_cents, s.base_cents + round(s.per_km_cents * km)::int) end;
  size_cents int := case when flat then 0 when size = 'G' then s.size_g_cents when size = 'M' then s.size_m_cents else 0 end;
  sub int := by_km + case when flat then 0 else s.extra_cents end + size_cents;
  -- Preço único é o valor anunciado: sem acréscimo de noite, feriado ou chuva
  bp int := case when flat then 0 else app.ride_surcharge_bp(s, at_time) end;
  total int;
  commission int;
begin
  -- arredonda de 10 em 10 centavos (R$ 10,47 vira R$ 10,50)
  total := (round((sub + round(sub * bp / 10000.0)) / 10.0) * 10)::int;
  commission := case s.commission_mode when 'fixo' then least(s.commission_fixed_cents, total)
                     else round(total * s.commission_bp / 10000.0)::int end;
  return jsonb_build_object(
    'km', km, 'distance_cents', by_km, 'extra_cents', case when flat then 0 else s.extra_cents end, 'size', size, 'size_cents', size_cents,
    'surcharge_bp', bp, 'surcharge_cents', total - sub, 'price_cents', total,
    'commission_cents', commission, 'partner_cents', total - commission,
    'commission_mode', s.commission_mode, 'commission_bp', s.commission_bp, 'flat', flat);
end $$;
revoke all on function app.ride_price(public.ride_settings, numeric, text, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Cotação: seguro do mototáxi na validade, limite do item e taxa de cancelamento pendente
-- (copiado de 20261224100000 e somado)
-- ---------------------------------------------------------------------------
create or replace function app.ride_check(k text, from_address uuid, to_address uuid, size text)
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
    -- Já funcionou na cidade e foi desligado: diz que está desligado agora (não que "ainda não chegou")
    if exists (select 1 from public.rides x where x.city_id = a.city_id and x.kind = k) then
      raise exception '%', case k when 'moto' then 'O mototáxi está desligado agora na sua cidade' else 'As encomendas estão desligadas agora na sua cidade' end;
    end if;
    raise exception '%', case k when 'moto' then 'Mototáxi ainda não chegou na sua cidade' else 'Encomendas ainda não chegaram na sua cidade' end;
  end if;
  if s.paused then raise exception '%', coalesce(s.pause_note, 'Serviço pausado agora. Tente daqui a pouco.'); end if;
  -- D8: seguro de acidentes vencido para o mototáxi
  if k = 'moto' and not app.insurance_ok(a.city_id, 'acidentes_pessoais') then
    raise exception 'O mototáxi está parado na sua cidade por enquanto';
  end if;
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
    'city_id', a.city_id, 'minutes', ceil(km / 25.0 * 60 + 5)::int,
    -- D7: sem apólice de carga, no máximo R$ 500 mesmo que a cidade tenha posto mais antes
    'max_declared_cents', case when app.insurance_ok(a.city_id, 'carga') then s.max_declared_cents else least(s.max_declared_cents, 50000) end,
    'loss_paid_by', s.loss_paid_by,
    'prior_fee_cents', coalesce((select sum(f.amount_cents) from public.ride_fees f
                                 where f.customer_id = me and f.city_id = a.city_id and f.status = 'pendente'), 0)::int);
end $$;
revoke all on function app.ride_check(text, uuid, uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- D4: taxa de cancelamento
-- ---------------------------------------------------------------------------
create table public.ride_fees (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  customer_id uuid not null references public.profiles (id) on delete cascade,
  partner_id uuid not null references public.partners (id),
  ride_id uuid not null unique references public.rides (id) on delete cascade,
  amount_cents integer not null check (amount_cents between 1 and 5000),
  status text not null default 'pendente' check (status in ('pendente', 'cobrada', 'paga', 'perdoada')),
  charged_ride_id uuid references public.rides (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ride_fees_customer_idx on public.ride_fees (customer_id, city_id) where status = 'pendente';
create index ride_fees_partner_idx on public.ride_fees (partner_id);
create index ride_fees_city_idx on public.ride_fees (city_id, created_at desc);
create index ride_fees_charged_idx on public.ride_fees (charged_ride_id);
comment on table public.ride_fees is 'Taxa de cancelamento (D4 de 26/12). Escrita só por funções; cobrada no próximo pedido do cliente.';
alter table public.ride_fees enable row level security;
alter table public.ride_fees force row level security;
revoke all on public.ride_fees from anon, authenticated;
grant select (id, city_id, customer_id, ride_id, amount_cents, status, charged_ride_id, created_at) on public.ride_fees to authenticated;
create policy ride_fees_select on public.ride_fees for select to authenticated
  using (customer_id = (select auth.uid()) or app.is_city_staff(city_id));

alter table public.rides add column prior_fee_cents integer not null default 0 check (prior_fee_cents >= 0);
grant select (prior_fee_cents) on public.rides to authenticated;

-- Quanto custa cancelar agora (para a tela avisar antes)
create function app.ride_cancel_fee(r public.rides)
returns integer language sql stable security definer set search_path = '' as $$
  select case when r.status = 'a_caminho' and r.partner_id is not null and r.accepted_at is not null
              and r.accepted_at < now() - make_interval(mins => s.cancel_free_minutes) then s.cancel_fee_cents else 0 end
  from public.ride_settings s where s.city_id = r.city_id and s.kind = r.kind;
$$;
revoke all on function app.ride_cancel_fee(public.rides) from public, anon, authenticated;

-- Cancelar pelo cliente (copiado de 20261224030000 com a taxa)
create or replace function public.ride_cancel(ride uuid, reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.rides;
  fee int;
begin
  select * into r from public.rides x where x.id = ride and x.customer_id = (select auth.uid()) for update;
  if r.id is null then raise exception 'Encomenda não encontrada'; end if;
  if r.status not in ('procurando', 'a_caminho') then
    raise exception 'Depois que o entregador coletou, só a central cancela. Fale com ela pela ajuda.';
  end if;
  fee := coalesce(app.ride_cancel_fee(r), 0);
  -- Segurança primeiro: piloto sem capacete para o passageiro não gera taxa (fica registrado para a central ver)
  if r.kind = 'moto' and reason = 'sem_capacete' then
    fee := 0;
    reason := 'Piloto sem capacete para o passageiro';
  end if;
  perform app.as_server();
  update public.rides set status = 'cancelada', cancelled_at = now(), cancelled_by = 'cliente',
    cancel_reason = coalesce(nullif(left(trim(coalesce(reason, '')), 200), ''), 'Cliente desistiu'), updated_at = now()
  where id = r.id;
  if fee > 0 then
    insert into public.ride_fees (city_id, customer_id, partner_id, ride_id, amount_cents)
    values (r.city_id, r.customer_id, r.partner_id, r.id, fee) on conflict (ride_id) do nothing;
    insert into public.ride_events (ride_id, city_id, status, by_profile, note)
    values (r.id, r.city_id, 'cancelada', r.customer_id, 'Taxa de cancelamento de R$ ' || replace(to_char(fee / 100.0, 'FM999990.00'), '.', ',')
            || ' para ' || case r.kind when 'moto' then 'o piloto' else 'o entregador' end || ', cobrada no próximo pedido');
  end if;
end $$;
revoke all on function public.ride_cancel(uuid, text) from public, anon;
grant execute on function public.ride_cancel(uuid, text) to authenticated;

-- O próximo pedido do cliente na cidade leva a taxa pendente
create function app.rides_prior_fee_before()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.prior_fee_cents := coalesce((select sum(f.amount_cents) from public.ride_fees f
    where f.customer_id = new.customer_id and f.city_id = new.city_id and f.status = 'pendente'), 0);
  return new;
end $$;
create function app.rides_prior_fee_after()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.prior_fee_cents > 0 then
    update public.ride_fees set status = 'cobrada', charged_ride_id = new.id, updated_at = now()
    where customer_id = new.customer_id and city_id = new.city_id and status = 'pendente';
  elsif tg_op = 'UPDATE' and new.status = 'cancelada' and old.status <> 'cancelada' and new.prior_fee_cents > 0 then
    -- O pedido que levava a taxa foi cancelado: ela volta a ficar pendente
    update public.ride_fees set status = 'pendente', charged_ride_id = null, updated_at = now()
    where charged_ride_id = new.id and status = 'cobrada';
  end if;
  return null;
end $$;
revoke all on function app.rides_prior_fee_before() from public, anon, authenticated;
revoke all on function app.rides_prior_fee_after() from public, anon, authenticated;
create trigger rides_prior_fee_before before insert on public.rides for each row execute function app.rides_prior_fee_before();
create trigger rides_prior_fee_after after insert or update of status on public.rides for each row execute function app.rides_prior_fee_after();

-- Carteira no fim (copiado de 20261224030000): quem fez o pedido recebe a taxa junto e o app passa para quem estava indo
create or replace function app.ride_wallet(r public.rides)
returns void language plpgsql security definer set search_path = '' as $$
declare
  wk date := app.week_of(now());
  f record;
begin
  insert into public.wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, ride_id, week, ref)
  values (r.city_id, 'parceiro', r.partner_id, 'entrega', r.partner_cents + r.extra_cents, r.id, wk, 'encomenda:' || r.id)
  on conflict do nothing;
  insert into public.wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, ride_id, week, ref)
  values (r.city_id, 'parceiro', r.partner_id, 'dinheiro_recebido', -(r.price_cents + r.extra_cents + r.prior_fee_cents), r.id, wk, 'encomenda-recebido:' || r.id)
  on conflict do nothing;
  for f in select * from public.ride_fees x where x.charged_ride_id = r.id and x.status = 'cobrada' loop
    insert into public.wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, ride_id, week, ref)
    values (r.city_id, 'parceiro', f.partner_id, 'taxa_cancelamento', f.amount_cents, f.ride_id, wk, 'taxa-cancelamento:' || f.id)
    on conflict do nothing;
    update public.ride_fees set status = 'paga', updated_at = now() where id = f.id;
  end loop;
end $$;
revoke all on function app.ride_wallet(public.rides) from public, anon, authenticated;

-- A oferta mostra quanto receber, com a taxa (copiado de 20261226110000)
create or replace function app.ride_offer_details(r public.rides, partner_pos extensions.geography)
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
    'collect_cents', r.price_cents + r.prior_fee_cents,
    'prior_fee_cents', r.prior_fee_cents,
    'collect_at', case r.mode when 'enviar' then 'coleta' else 'entrega' end,
    'price_cents', r.price_cents, 'commission_cents', r.commission_cents,
    'quiet', r.quiet, 'first_ride', r.kind = 'moto' and r.first_ride);
$$;
revoke all on function app.ride_offer_details(public.rides, extensions.geography) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- D5: gorjeta no mototáxi (igual à do pedido: Pix direto, o app só mostra a chave e guarda o aviso)
-- ---------------------------------------------------------------------------
create table public.ride_tips (
  ride_id uuid primary key references public.rides (id) on delete cascade,
  city_id uuid not null references public.cities (id),
  partner_id uuid not null references public.partners (id),
  customer_id uuid not null references public.profiles (id),
  amount_cents integer not null check (amount_cents between 100 and 20000),
  created_at timestamptz not null default now()
);
create index ride_tips_partner_idx on public.ride_tips (partner_id, created_at desc);
create index ride_tips_city_idx on public.ride_tips (city_id);
create index ride_tips_customer_idx on public.ride_tips (customer_id);
alter table public.ride_tips enable row level security;
alter table public.ride_tips force row level security;
revoke all on public.ride_tips from anon, authenticated;
grant select on public.ride_tips to authenticated;
create policy ride_tips_select on public.ride_tips for select to authenticated
  using (customer_id = (select auth.uid()) or partner_id = (select auth.uid()) or app.is_city_staff(city_id));

create function public.ride_tip_info(ride uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  r public.rides;
  key text;
  pname text;
  tip public.ride_tips;
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;
  select * into r from public.rides x where x.id = ride;
  if r.id is null or r.customer_id is distinct from uid then raise exception 'Corrida não encontrada'; end if;
  select t.* into tip from public.ride_tips t where t.ride_id = r.id;
  if r.kind <> 'moto' or r.status <> 'finalizada' or r.partner_id is null or r.finished_at < now() - interval '7 days' then
    return jsonb_build_object('available', false, 'tipped_cents', tip.amount_cents);
  end if;
  select pa.tip_pix_key, split_part(trim(coalesce(pf.full_name, '')), ' ', 1) into key, pname
  from public.partners pa join public.profiles pf on pf.id = pa.id where pa.id = r.partner_id;
  if key is null then return jsonb_build_object('available', false, 'tipped_cents', tip.amount_cents); end if;
  return jsonb_build_object('available', true, 'partner_name', coalesce(nullif(pname, ''), 'Piloto'),
    'pix_key', key, 'city', (select c.name from public.cities c where c.id = r.city_id), 'tipped_cents', tip.amount_cents);
end $$;
revoke all on function public.ride_tip_info(uuid) from public, anon;
grant execute on function public.ride_tip_info(uuid) to authenticated;

create function public.ride_tip_declare(ride uuid, amount_cents integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  r public.rides;
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;
  select * into r from public.rides x where x.id = ride;
  if r.id is null or r.customer_id is distinct from uid then raise exception 'Corrida não encontrada'; end if;
  if r.kind <> 'moto' or r.status <> 'finalizada' or r.partner_id is null then raise exception 'A gorjeta é só para corrida finalizada'; end if;
  if r.finished_at < now() - interval '7 days' then raise exception 'Esta corrida é antiga para gorjeta'; end if;
  if (select pa.tip_pix_key from public.partners pa where pa.id = r.partner_id) is null then
    raise exception 'Este piloto não recebe gorjeta pelo app';
  end if;
  if amount_cents is null or amount_cents < 100 or amount_cents > 20000 then raise exception 'A gorjeta vai de R$ 1,00 a R$ 200,00'; end if;
  insert into public.ride_tips (ride_id, city_id, partner_id, customer_id, amount_cents)
  values (r.id, r.city_id, r.partner_id, uid, ride_tip_declare.amount_cents)
  on conflict (ride_id) do nothing;
  insert into public.ride_events (ride_id, city_id, status, by_profile, note)
  values (r.id, r.city_id, r.status, uid, 'Passageiro avisou gorjeta de R$ ' || replace(to_char(amount_cents / 100.0, 'FM999990.00'), '.', ',') || ' por Pix');
end $$;
revoke all on function public.ride_tip_declare(uuid, integer) from public, anon;
grant execute on function public.ride_tip_declare(uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Detalhe: taxa de agora, taxa que veio junto e total a receber (copiado de 20261226110000 e somado)
-- ---------------------------------------------------------------------------
create or replace function app.ride_detail_extra(r public.rides)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('wait_cents', r.wait_cents, 'return_cents', r.return_cents, 'problem', r.problem,
    'returned_at', r.returned_at, 'total_cents', r.price_cents + r.extra_cents + r.prior_fee_cents,
    'wait_free_minutes', s.wait_free_minutes, 'wait_per_minute_cents', s.wait_per_minute_cents, 'return_bp', s.return_bp,
    'sos_at', r.sos_at, 'women_only', r.women_only,
    'moto_pix_key', case when r.kind = 'moto' and r.payment_method = 'pix_direto' and r.status = 'em_viagem'
      and (select auth.uid()) in (r.customer_id, r.partner_id) then (select p.tip_pix_key from public.partners p where p.id = r.partner_id) end,
    'pickup_code_required', r.kind = 'encomenda' and coalesce(s.pickup_code, true),
    'photo_required', r.kind = 'encomenda' and coalesce(s.photo_proof, true),
    'pickup_code', case when r.kind = 'encomenda' and coalesce(s.pickup_code, true) and r.customer_id = (select auth.uid())
      and r.status in ('procurando', 'a_caminho') then r.pickup_code end,
    'pickup_photo', r.pickup_photo, 'dropoff_photo', r.dropoff_photo,
    'chat_open', r.partner_id is not null and r.status in ('a_caminho', 'coletado', 'em_viagem', 'devolvendo'),
    'quiet', r.quiet, 'first_ride', r.kind = 'moto' and r.first_ride,
    'stop_check', r.customer_id = (select auth.uid()) and r.status = 'em_viagem' and r.stop_alert_at is not null and r.stop_answer is null,
    'blocked', case when r.customer_id = (select auth.uid()) and r.partner_id is not null then
      exists (select 1 from public.partner_blocks b where b.customer_id = r.customer_id and b.partner_id = r.partner_id) end,
    'share', case when r.customer_id = (select auth.uid()) and r.kind = 'moto' then jsonb_build_object(
      'mode', coalesce(sp.share_mode, 'nunca'),
      'now', app.share_now(coalesce(sp.share_mode, 'nunca')),
      'contacts', coalesce((select jsonb_agg(jsonb_build_object('name', t.name, 'phone', t.phone) order by t.position)
                            from public.trusted_contacts t where t.profile_id = r.customer_id), '[]')) end,
    -- Lote 4
    'prior_fee_cents', r.prior_fee_cents,
    'cancel_fee_cents', case when r.customer_id = (select auth.uid()) then coalesce(app.ride_cancel_fee(r), 0) end,
    'cancel_free_minutes', s.cancel_free_minutes,
    'cancel_free_until', case when r.status = 'a_caminho' and r.accepted_at is not null then r.accepted_at + make_interval(mins => s.cancel_free_minutes) end,
    'charged_fee_cents', case when r.customer_id = (select auth.uid()) then (select f.amount_cents from public.ride_fees f where f.ride_id = r.id) end)
  from (select 1) one
  left join public.ride_settings s on s.city_id = r.city_id and s.kind = r.kind
  left join public.safety_prefs sp on sp.profile_id = r.customer_id;
$$;
revoke all on function app.ride_detail_extra(public.rides) from public, anon, authenticated;

-- A tela de ajustes da cidade mostra as apólices (ride_settings_get devolve as linhas de ride_settings)
create function public.city_insurance_get(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_city_staff(city) then raise exception 'Sem acesso a esta cidade'; end if;
  return coalesce((select jsonb_object_agg(i.kind, jsonb_build_object('policy_number', i.policy_number, 'insurer', i.insurer,
      'valid_until', i.valid_until, 'ok', i.valid_until >= (now() at time zone 'America/Sao_Paulo')::date))
    from public.city_insurance i where i.city_id = city), '{}');
end $$;
revoke all on function public.city_insurance_get(uuid) from public, anon;
grant execute on function public.city_insurance_get(uuid) to authenticated;
