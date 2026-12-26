-- Lote 2 da comparação com os apps grandes (26/12): mototáxi mais seguro.
-- Espelha Uber (contatos de confiança, RideCheck, "não me ligue de novo com esse motorista") e 99 (viagem tranquila).
--   1. Contatos de confiança (até 3) e quando avisar: sempre, só à noite (21h às 5h) ou nunca.
--      O aviso sai do celular do passageiro (WhatsApp dele) com um toque: nada é cobrado da operação.
--   2. Viagem tranquila: o passageiro pede para conversar pouco; o piloto vê na oferta e na corrida.
--      O piloto também vê quando é a primeira corrida do passageiro no app.
--   3. Não quero esse piloto de novo: depois da corrida, o passageiro bloqueia o piloto e ele não recebe
--      mais as corridas e encomendas desse cliente. O piloto não fica sabendo.
--   4. Parada longa: moto parada mais de 3 minutos no meio da viagem, longe do destino, pergunta ao
--      passageiro "Está tudo bem?". Se ele pedir ajuda, vira emergência na central.
-- Nada de dinheiro muda. Mototáxi segue desligado por cidade.

-- ---------------------------------------------------------------------------
-- 1. Contatos de confiança
-- ---------------------------------------------------------------------------
create table public.trusted_contacts (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 60),
  phone text not null check (phone ~ '^[0-9]{10,13}$'),
  position smallint not null check (position between 1 and 3),
  created_at timestamptz not null default now(),
  unique (profile_id, position)
);
comment on table public.trusted_contacts is 'Contatos de confiança do passageiro (até 3). Só o dono lê; escrita por trusted_contacts_save.';
alter table public.trusted_contacts enable row level security;
alter table public.trusted_contacts force row level security;
revoke all on public.trusted_contacts from anon, authenticated;
grant select on public.trusted_contacts to authenticated;
create policy trusted_contacts_select on public.trusted_contacts for select to authenticated
  using (profile_id = (select auth.uid()));

create table public.safety_prefs (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  share_mode text not null default 'nunca' check (share_mode in ('sempre', 'noite', 'nunca')),
  updated_at timestamptz not null default now()
);
comment on table public.safety_prefs is 'Quando avisar os contatos de confiança na corrida. Só o dono lê; escrita por trusted_contacts_save.';
alter table public.safety_prefs enable row level security;
alter table public.safety_prefs force row level security;
revoke all on public.safety_prefs from anon, authenticated;
grant select on public.safety_prefs to authenticated;
create policy safety_prefs_select on public.safety_prefs for select to authenticated
  using (profile_id = (select auth.uid()));

-- Salva tudo de uma vez: [{name, phone}] (até 3) e o modo
create function public.trusted_contacts_save(contacts jsonb, share_mode text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  c jsonb;
  n int := 0;
  nm text;
  ph text;
begin
  if me is null then raise exception 'Entre na sua conta'; end if;
  if share_mode not in ('sempre', 'noite', 'nunca') then raise exception 'Escolha quando avisar'; end if;
  if jsonb_typeof(coalesce(contacts, '[]')) <> 'array' then raise exception 'Lista de contatos inválida'; end if;
  if jsonb_array_length(coalesce(contacts, '[]')) > 3 then raise exception 'Até 3 contatos de confiança'; end if;
  delete from public.trusted_contacts where profile_id = me;
  for c in select * from jsonb_array_elements(coalesce(contacts, '[]')) loop
    nm := nullif(regexp_replace(trim(coalesce(c->>'name', '')), '\s+', ' ', 'g'), '');
    ph := regexp_replace(coalesce(c->>'phone', ''), '\D', '', 'g');
    if nm is null or char_length(nm) < 2 then raise exception 'Informe o nome do contato'; end if;
    if char_length(nm) > 60 then raise exception 'Nome muito longo'; end if;
    if char_length(ph) not between 10 and 13 then raise exception 'Celular de % inválido', nm; end if;
    n := n + 1;
    insert into public.trusted_contacts (profile_id, name, phone, position) values (me, nm, ph, n);
  end loop;
  insert into public.safety_prefs (profile_id, share_mode) values (me, trusted_contacts_save.share_mode)
  on conflict (profile_id) do update set share_mode = excluded.share_mode, updated_at = now();
  return public.my_safety();
end $$;

create function public.my_safety()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'share_mode', coalesce((select p.share_mode from public.safety_prefs p where p.profile_id = (select auth.uid())), 'nunca'),
    'contacts', coalesce((select jsonb_agg(jsonb_build_object('name', t.name, 'phone', t.phone) order by t.position)
                          from public.trusted_contacts t where t.profile_id = (select auth.uid())), '[]'));
$$;

-- Hora de avisar? "noite" = das 21h às 5h no horário de Brasília
create function app.share_now(mode text, at timestamptz default now())
returns boolean language sql stable set search_path = '' as $$
  select case mode
    when 'sempre' then true
    when 'noite' then extract(hour from at at time zone 'America/Sao_Paulo') >= 21 or extract(hour from at at time zone 'America/Sao_Paulo') < 5
    else false end;
$$;
revoke all on function app.share_now(text, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Viagem tranquila e bloqueio de piloto; parada longa (colunas reservadas: só saem pelas funções)
-- ---------------------------------------------------------------------------
alter table public.rides add column quiet boolean not null default false;
alter table public.rides add column stop_point extensions.geography(point, 4326);
alter table public.rides add column stop_since timestamptz;
alter table public.rides add column stop_alert_at timestamptz;
alter table public.rides add column stop_answer text check (stop_answer in ('ok', 'ajuda'));
grant select (quiet) on public.rides to authenticated;

create table public.partner_blocks (
  customer_id uuid not null references public.profiles (id) on delete cascade,
  partner_id uuid not null references public.partners (id) on delete cascade,
  city_id uuid not null references public.cities (id),
  ride_id uuid references public.rides (id) on delete set null,
  reason text check (char_length(reason) <= 200),
  created_at timestamptz not null default now(),
  primary key (customer_id, partner_id)
);
create index partner_blocks_partner_idx on public.partner_blocks (partner_id);
create index partner_blocks_city_idx on public.partner_blocks (city_id, created_at desc);
comment on table public.partner_blocks is 'Cliente que não quer mais o piloto/entregador. O parceiro não vê. Escrita por ride_block_partner.';
alter table public.partner_blocks enable row level security;
alter table public.partner_blocks force row level security;
revoke all on public.partner_blocks from anon, authenticated;
grant select on public.partner_blocks to authenticated;
create policy partner_blocks_select on public.partner_blocks for select to authenticated
  using (customer_id = (select auth.uid()) or app.is_city_staff(city_id));

create function public.ride_block_partner(ride uuid, reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  r public.rides;
begin
  select * into r from public.rides x where x.id = ride;
  if r.id is null or r.customer_id is distinct from me then raise exception 'Corrida não encontrada'; end if;
  if r.partner_id is null then raise exception 'Essa corrida não teve piloto'; end if;
  if r.status not in ('finalizada', 'devolvida', 'cancelada') then raise exception 'Dá para bloquear depois que a corrida terminar'; end if;
  perform app.as_server();
  insert into public.partner_blocks (customer_id, partner_id, city_id, ride_id, reason)
  values (me, r.partner_id, r.city_id, r.id, nullif(left(trim(coalesce(reason, '')), 200), ''))
  on conflict (customer_id, partner_id) do nothing;
  insert into public.ride_events (ride_id, city_id, status, by_profile, note)
  values (r.id, r.city_id, r.status, me, 'Cliente pediu para não receber mais esse ' || case r.kind when 'moto' then 'piloto' else 'entregador' end);
end $$;

create function public.ride_unblock_partner(ride uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  r public.rides;
begin
  select * into r from public.rides x where x.id = ride;
  if r.id is null or r.customer_id is distinct from me then raise exception 'Corrida não encontrada'; end if;
  perform app.as_server();
  delete from public.partner_blocks b where b.customer_id = me and b.partner_id = r.partner_id;
end $$;

-- Pedir a corrida: agora com "viagem tranquila"
drop function public.moto_request(uuid, uuid, text, integer, integer, text, text, text, boolean);
create function public.moto_request(
  from_address uuid, to_address uuid, payment_method text, expected_price_cents integer,
  change_for_cents integer default null, notes text default null,
  passenger_name text default null, passenger_phone text default null, women_only boolean default false,
  quiet boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  q jsonb;
  s public.ride_settings;
  a public.addresses;
  b public.addresses;
  phone text := nullif(regexp_replace(coalesce(passenger_phone, ''), '\D', '', 'g'), '');
  nm text := nullif(regexp_replace(trim(coalesce(passenger_name, '')), '\s+', ' ', 'g'), '');
  new_id uuid;
begin
  if payment_method not in ('dinheiro', 'pix_direto') then raise exception 'Forma de pagamento inválida'; end if;
  q := app.ride_check('moto', from_address, to_address, 'P');
  if expected_price_cents is distinct from (q->>'price_cents')::int then
    raise exception 'O preço mudou para R$ %. Confira e peça de novo.', replace(to_char((q->>'price_cents')::int / 100.0, 'FM999990.00'), '.', ',');
  end if;
  select * into s from public.ride_settings x where x.city_id = (q->>'city_id')::uuid and x.kind = 'moto';
  if coalesce(moto_request.women_only, false) and not s.women_option then raise exception 'A opção de piloto mulher ainda não está ligada na sua cidade'; end if;
  if nm is not null and length(nm) < 2 then raise exception 'Informe o nome de quem vai viajar'; end if;
  if nm is not null and (phone is null or length(phone) not between 10 and 13) then raise exception 'Informe o celular de quem vai viajar'; end if;
  if payment_method = 'dinheiro' and change_for_cents is not null and change_for_cents < (q->>'price_cents')::int then
    raise exception 'O troco precisa ser para um valor maior que o da corrida';
  end if;
  if exists (select 1 from public.rides r where r.customer_id = me and r.kind = 'moto' and r.status in ('procurando', 'a_caminho', 'em_viagem')) then
    raise exception 'Você já tem uma corrida em andamento';
  end if;
  if (select count(*) from public.rides r where r.customer_id = me and r.created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'Muitos pedidos em pouco tempo. Tente daqui a pouco.';
  end if;
  select * into a from public.addresses x where x.id = from_address;
  select * into b from public.addresses x where x.id = to_address;

  perform app.as_server();
  insert into public.rides (city_id, kind, mode, customer_id, pickup, dropoff, pickup_point, dropoff_point, distance_km, quote,
                            price_cents, commission_cents, partner_cents, payment_method, change_for_cents, package,
                            contact_name, contact_phone, notes, women_only, first_ride, quiet)
  values ((q->>'city_id')::uuid, 'moto', 'corrida', me, app.address_snapshot(a), app.address_snapshot(b),
          app.address_point(a), app.address_point(b), (q->>'km')::numeric, q,
          (q->>'price_cents')::int, (q->>'commission_cents')::int, (q->>'partner_cents')::int,
          payment_method, case when payment_method = 'dinheiro' then change_for_cents end, '{}',
          nm, case when nm is not null then phone end, nullif(left(trim(coalesce(notes, '')), 200), ''),
          coalesce(moto_request.women_only, false),
          s.first_ride_top_rated and not exists (select 1 from public.rides r where r.customer_id = me and r.kind = 'moto' and r.status = 'finalizada'),
          coalesce(moto_request.quiet, false))
  returning id into new_id;
  perform app.dispatch_ride(new_id);
  return new_id;
end $$;

-- A oferta mostra viagem tranquila e primeira corrida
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
    'collect_cents', r.price_cents,
    'collect_at', case r.mode when 'enviar' then 'coleta' else 'entrega' end,
    'price_cents', r.price_cents, 'commission_cents', r.commission_cents,
    'quiet', r.quiet, 'first_ride', r.kind = 'moto' and r.first_ride);
$$;
revoke all on function app.ride_offer_details(public.rides, extensions.geography) from public, anon, authenticated;

-- Despacho: igual ao de 20261224090000, sem quem o cliente bloqueou
create or replace function app.dispatch_ride(p_ride uuid)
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
  free_only boolean;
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
  free_only := r.kind = 'encomenda' and app.parcel_free_only(r.city_id);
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
      -- No pico (horário de pico ou movimento alto) a encomenda só vai para quem não está levando comida
      and (not free_only or app.partner_active_orders(p.id) = 0)
      -- Mototáxi: cadastro aprovado, piloto mulher quando pedido e 1ª corrida só com piloto bem avaliado (nos 2 primeiros minutos)
      and (r.kind <> 'moto' or exists (select 1 from public.moto_pilots m where m.partner_id = p.id and m.status = 'aprovado'
             and (not r.women_only or m.is_woman)))
      and (r.kind <> 'moto' or not r.first_ride or r.dispatch_started_at < now() - interval '2 minutes' or coalesce(p.rating, 0) >= 4.7)
      -- Quem o cliente pediu para não receber de novo
      and not exists (select 1 from public.partner_blocks b where b.customer_id = r.customer_id and b.partner_id = p.id)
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

-- ---------------------------------------------------------------------------
-- 3. Parada longa: confere a cada minuto as corridas em viagem
-- ---------------------------------------------------------------------------
create function app.ride_stop_watch()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  x record;
  n int := 0;
begin
  perform app.as_server();
  for x in
    select r.id, r.city_id, r.customer_id, r.status, r.stop_point, r.stop_since, r.stop_alert_at, r.dropoff_point, p.position
    from public.rides r join public.partners p on p.id = r.partner_id
    where r.kind = 'moto' and r.status = 'em_viagem'
      and p.position is not null and p.position_updated_at > now() - interval '2 minutes'
    for update of r skip locked
  loop
    if x.stop_point is null or extensions.st_distance(x.position, x.stop_point) > 60 then
      -- Andou: nova referência
      update public.rides set stop_point = x.position, stop_since = now() where id = x.id;
    elsif x.stop_since < now() - interval '3 minutes'
          and (x.stop_alert_at is null or x.stop_alert_at < x.stop_since)
          and (x.dropoff_point is null or extensions.st_distance(x.position, x.dropoff_point) > 150) then
      update public.rides set stop_alert_at = now(), stop_answer = null, updated_at = now() where id = x.id;
      insert into public.ride_events (ride_id, city_id, status, by_profile, note)
      values (x.id, x.city_id, x.status, null, 'Moto parada há mais de 3 minutos no meio da viagem: perguntamos ao passageiro se está tudo bem');
      begin
        if app.push_enqueue(x.city_id, x.customer_id, 'cliente', 'encomenda', 'Está tudo bem?',
             'A moto está parada há alguns minutos. Toque para responder ou pedir ajuda.',
             jsonb_build_object('url', '/encomenda/' || x.id), 'parada:' || x.id || ':' || to_char(now(), 'YYYYMMDDHH24MI'),
             now() + interval '15 minutes') then
          perform app.push_kick();
        end if;
      exception when others then null;
      end;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function app.ride_stop_watch() from public, anon, authenticated;

select cron.schedule('parada-longa-mototaxi', '* * * * *', 'select app.ride_stop_watch()');

-- Passageiro responde: tudo bem, ou pedir ajuda (vira emergência)
create function public.ride_stop_answer(ride uuid, ok boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  r public.rides;
begin
  select * into r from public.rides x where x.id = ride for update;
  if r.id is null or r.customer_id is distinct from me then raise exception 'Corrida não encontrada'; end if;
  if r.stop_alert_at is null or r.stop_answer is not null then return; end if;
  perform app.as_server();
  update public.rides set stop_answer = case when ok then 'ok' else 'ajuda' end, updated_at = now() where id = r.id;
  insert into public.ride_events (ride_id, city_id, status, by_profile, note)
  values (r.id, r.city_id, r.status, me, case when ok then 'Passageiro disse que está tudo bem' else 'Passageiro pediu ajuda na parada longa' end);
  if not ok then
    perform public.ride_sos(r.id, 'Moto parada no meio da viagem');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4. O detalhe mostra o que é novo (copiado de 20261226100000 e somado)
-- ---------------------------------------------------------------------------
create or replace function app.ride_detail_extra(r public.rides)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('wait_cents', r.wait_cents, 'return_cents', r.return_cents, 'problem', r.problem,
    'returned_at', r.returned_at, 'total_cents', r.price_cents + r.extra_cents,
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
    -- Lote 2
    'quiet', r.quiet, 'first_ride', r.kind = 'moto' and r.first_ride,
    'stop_check', r.customer_id = (select auth.uid()) and r.status = 'em_viagem' and r.stop_alert_at is not null and r.stop_answer is null,
    'blocked', case when r.customer_id = (select auth.uid()) and r.partner_id is not null then
      exists (select 1 from public.partner_blocks b where b.customer_id = r.customer_id and b.partner_id = r.partner_id) end,
    'share', case when r.customer_id = (select auth.uid()) and r.kind = 'moto' then jsonb_build_object(
      'mode', coalesce(sp.share_mode, 'nunca'),
      'now', app.share_now(coalesce(sp.share_mode, 'nunca')),
      'contacts', coalesce((select jsonb_agg(jsonb_build_object('name', t.name, 'phone', t.phone) order by t.position)
                            from public.trusted_contacts t where t.profile_id = r.customer_id), '[]')) end)
  from (select 1) one
  left join public.ride_settings s on s.city_id = r.city_id and s.kind = r.kind
  left join public.safety_prefs sp on sp.profile_id = r.customer_id;
$$;
revoke all on function app.ride_detail_extra(public.rides) from public, anon, authenticated;

-- Permissões das funções novas
revoke all on function public.trusted_contacts_save(jsonb, text) from public, anon;
grant execute on function public.trusted_contacts_save(jsonb, text) to authenticated;
revoke all on function public.my_safety() from public, anon;
grant execute on function public.my_safety() to authenticated;
revoke all on function public.ride_block_partner(uuid, text) from public, anon;
grant execute on function public.ride_block_partner(uuid, text) to authenticated;
revoke all on function public.ride_unblock_partner(uuid) from public, anon;
grant execute on function public.ride_unblock_partner(uuid) to authenticated;
revoke all on function public.moto_request(uuid, uuid, text, integer, integer, text, text, text, boolean, boolean) from public, anon;
grant execute on function public.moto_request(uuid, uuid, text, integer, integer, text, text, text, boolean, boolean) to authenticated;
revoke all on function public.ride_stop_answer(uuid, boolean) from public, anon;
grant execute on function public.ride_stop_answer(uuid, boolean) to authenticated;
