-- Lote 1 da comparação com os apps grandes (26/12): encomenda mais segura e clara.
--   * Tipo do item (documento, comida, roupa...), como a categoria da proteção do Uber Flash.
--   * Código de COLETA: quem entrega o item na coleta passa 4 números ao entregador (99Entrega).
--   * Foto do item na coleta e na entrega, vista pelo cliente e pela central (99Entrega exige nas duas pontas).
--   * Conversa cliente x entregador (ou passageiro x piloto) pelo app, sem telefone; a central lê.
-- Código de coleta e fotos ligados por padrão; a cidade pode desligar (ride_settings.pickup_code / photo_proof).
-- Conserto junto: os avisos de encomenda no celular eram barrados pela lista de tipos do push_outbox.

-- ---------------------------------------------------------------------------
-- 0. Avisos de encomenda e de conversa podem entrar na fila do celular
-- ---------------------------------------------------------------------------
alter table public.push_outbox drop constraint push_outbox_kind_check;
alter table public.push_outbox add constraint push_outbox_kind_check
  check (kind in ('pedido_novo', 'lembrete_loja', 'oferta', 'aviso', 'chamado', 'encomenda', 'conversa'));

-- ---------------------------------------------------------------------------
-- 1. Ajustes da cidade
-- ---------------------------------------------------------------------------
alter table public.ride_settings add column pickup_code boolean not null default true;
alter table public.ride_settings add column photo_proof boolean not null default true;

create or replace function public.ride_settings_save(city uuid, kind text, changes jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.ride_settings;
  allowed text[] := array['enabled', 'paused', 'pause_note', 'base_cents', 'per_km_cents', 'min_cents', 'extra_cents',
    'size_m_cents', 'size_g_cents', 'stop_cents', 'wait_free_minutes', 'wait_per_minute_cents', 'return_bp', 'night_bp',
    'holiday_bp', 'rain_bp', 'max_surcharge_bp', 'commission_mode', 'commission_bp', 'commission_fixed_cents',
    'max_declared_cents', 'loss_paid_by', 'max_km', 'search_minutes', 'women_option', 'first_ride_top_rated',
    'pickup_code', 'photo_proof'];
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
    pickup_code = s.pickup_code, photo_proof = s.photo_proof,
    updated_at = now(), updated_by = (select auth.uid())
  where x.city_id = city and x.kind = ride_settings_save.kind;
end $$;
revoke all on function public.ride_settings_save(uuid, text, jsonb) from public, anon;
grant execute on function public.ride_settings_save(uuid, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Código de coleta e fotos na encomenda (colunas reservadas: o app não lê direto, só por ride_detail)
-- ---------------------------------------------------------------------------
alter table public.rides add column pickup_code char(4) not null default lpad(floor(random() * 10000)::int::text, 4, '0');
alter table public.rides add column pickup_code_attempts smallint not null default 0;
alter table public.rides add column pickup_photo text check (pickup_photo is null or length(pickup_photo) <= 300);
alter table public.rides add column dropoff_photo text check (dropoff_photo is null or length(dropoff_photo) <= 300);
comment on column public.rides.pickup_code is 'Código que quem entrega o item na coleta passa ao entregador. Reservado: só sai por ride_detail para o cliente.';

-- Fotos ficam em ride-photos/<id da encomenda>/<coleta|entrega>-<marca>.jpg
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ride-photos', 'ride-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Quem pode mandar foto (o entregador da encomenda em andamento) e quem pode ver (cliente, entregador, central)
create function app.ride_photo_access(name text, writing boolean)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.rides r
    where r.id = app.path_owner(name) and r.kind = 'encomenda'
      and (case when writing
             then r.partner_id = (select auth.uid()) and r.status in ('a_caminho', 'coletado')
             else (select auth.uid()) in (r.customer_id, r.partner_id) or app.is_city_staff(r.city_id) end));
$$;
revoke all on function app.ride_photo_access(text, boolean) from public, anon;
grant execute on function app.ride_photo_access(text, boolean) to authenticated;

create policy ride_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'ride-photos' and app.ride_photo_access(name, true));
create policy ride_photos_select on storage.objects for select to authenticated
  using (bucket_id = 'ride-photos' and app.ride_photo_access(name, false));

-- O entregador grava a foto que acabou de mandar
create function public.partner_ride_photo(ride uuid, stage text, path text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  r public.rides;
begin
  select * into r from public.rides x where x.id = ride and x.partner_id = p.id for update;
  if r.id is null or r.kind <> 'encomenda' then raise exception 'Encomenda não encontrada'; end if;
  if stage not in ('coleta', 'entrega') then raise exception 'Foto da coleta ou da entrega'; end if;
  if path is null or split_part(path, '/', 1) <> r.id::text or path !~ '^[0-9a-f-]{36}/(coleta|entrega)-[a-z0-9]+\.(jpg|png|webp)$' then
    raise exception 'Foto inválida';
  end if;
  if stage = 'coleta' and r.status <> 'a_caminho' then raise exception 'A coleta já foi feita'; end if;
  if stage = 'entrega' and r.status <> 'coletado' then raise exception 'Colete a encomenda primeiro'; end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'ride-photos' and o.name = path) then
    raise exception 'A foto não chegou. Tente de novo.';
  end if;
  perform app.as_server();
  if stage = 'coleta' then
    update public.rides set pickup_photo = path, updated_at = now() where id = r.id;
  else
    update public.rides set dropoff_photo = path, updated_at = now() where id = r.id;
  end if;
  insert into public.ride_events (ride_id, city_id, status, by_profile, note)
  values (r.id, r.city_id, r.status, p.id, case stage when 'coleta' then 'Foto do item na coleta' else 'Foto do item na entrega' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.partner_ride_photo(uuid, text, text) from public, anon;
grant execute on function public.partner_ride_photo(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Passos do entregador: coleta pede o código de coleta e a foto; entrega pede a foto (quando a cidade liga)
-- ---------------------------------------------------------------------------
create or replace function public.partner_ride_step(ride uuid, step text, code text default null, received_by text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  r public.rides;
  s public.ride_settings;
  w int;
begin
  select * into r from public.rides x where x.id = ride and x.partner_id = p.id for update;
  if r.id is null then raise exception 'Encomenda não encontrada'; end if;
  if r.status in ('finalizada', 'devolvida', 'cancelada') then raise exception 'Esta encomenda já terminou'; end if;
  select * into s from public.ride_settings x where x.city_id = r.city_id and x.kind = r.kind;
  perform app.as_server();
  -- Mototáxi: chegou no passageiro, embarcou com o PIN que o passageiro mostra, finalizou no destino
  if r.kind = 'moto' then
    if step = 'cheguei_coleta' then
      if r.status <> 'a_caminho' then raise exception 'O passageiro já embarcou'; end if;
      update public.rides set arrived_pickup_at = coalesce(arrived_pickup_at, now()), updated_at = now() where id = r.id;
      insert into public.ride_events (ride_id, city_id, status, by_profile, note) values (r.id, r.city_id, r.status, p.id, 'Mototaxista chegou');
    elsif step = 'embarcou' then
      if r.status <> 'a_caminho' then raise exception 'O passageiro já embarcou'; end if;
      if r.code_attempts >= 5 then raise exception 'PIN errado muitas vezes. Ligue para a central.'; end if;
      if coalesce(regexp_replace(code, '\D', '', 'g'), '') <> r.delivery_code then
        update public.rides set code_attempts = code_attempts + 1 where id = r.id;
        return jsonb_build_object('ok', false, 'attempts_left', 4 - r.code_attempts);
      end if;
      w := app.ride_wait_cents(r, r.arrived_pickup_at, now());
      update public.rides set status = 'em_viagem', picked_at = now(), arrived_pickup_at = coalesce(arrived_pickup_at, now()),
        wait_cents = wait_cents + w, extra_cents = extra_cents + w, updated_at = now()
      where id = r.id;
    elsif step = 'finalizei' then
      if r.status <> 'em_viagem' then raise exception 'O passageiro ainda não embarcou'; end if;
      update public.rides set status = 'finalizada', finished_at = now(), arrived_dropoff_at = coalesce(arrived_dropoff_at, now()), updated_at = now()
      where id = r.id returning * into r;
      perform app.ride_wallet(r);
      update public.moto_pilots set rides_done = rides_done + 1 where partner_id = p.id;
    else
      raise exception 'Passo inválido';
    end if;
    return jsonb_build_object('ok', true);
  end if;
  if step = 'cheguei_coleta' then
    if r.status <> 'a_caminho' then raise exception 'Você já coletou'; end if;
    update public.rides set arrived_pickup_at = coalesce(arrived_pickup_at, now()), updated_at = now() where id = r.id;
    insert into public.ride_events (ride_id, city_id, status, by_profile, note) values (r.id, r.city_id, r.status, p.id, 'Entregador chegou na coleta');
  elsif step = 'coletei' then
    if r.status <> 'a_caminho' then raise exception 'Você já coletou'; end if;
    if s.photo_proof and r.pickup_photo is null then raise exception 'Tire a foto do item antes de sair'; end if;
    if s.pickup_code then
      if r.pickup_code_attempts >= 5 then raise exception 'Código de coleta errado muitas vezes. Ligue para a central.'; end if;
      if coalesce(regexp_replace(code, '\D', '', 'g'), '') <> r.pickup_code then
        update public.rides set pickup_code_attempts = pickup_code_attempts + 1 where id = r.id;
        return jsonb_build_object('ok', false, 'attempts_left', 4 - r.pickup_code_attempts);
      end if;
    end if;
    w := app.ride_wait_cents(r, r.arrived_pickup_at, now());
    update public.rides set status = 'coletado', picked_at = now(), arrived_pickup_at = coalesce(arrived_pickup_at, now()),
      wait_cents = wait_cents + w, extra_cents = extra_cents + w, updated_at = now()
    where id = r.id;
  elsif step = 'cheguei_entrega' then
    if r.status not in ('coletado', 'devolvendo') then raise exception 'Colete a encomenda primeiro'; end if;
    update public.rides set arrived_dropoff_at = coalesce(arrived_dropoff_at, now()), updated_at = now() where id = r.id;
    insert into public.ride_events (ride_id, city_id, status, by_profile, note)
    values (r.id, r.city_id, r.status, p.id, case r.status when 'devolvendo' then 'Entregador chegou para devolver' else 'Entregador chegou na entrega' end);
  elsif step = 'entreguei' then
    if r.status <> 'coletado' then raise exception 'Colete a encomenda primeiro'; end if;
    if s.photo_proof and r.dropoff_photo is null then raise exception 'Tire a foto do item entregue primeiro'; end if;
    if r.code_attempts >= 5 then raise exception 'Código errado muitas vezes. Ligue para a central confirmar a entrega.'; end if;
    if coalesce(regexp_replace(code, '\D', '', 'g'), '') <> r.delivery_code then
      update public.rides set code_attempts = code_attempts + 1 where id = r.id;
      return jsonb_build_object('ok', false, 'attempts_left', 4 - r.code_attempts);
    end if;
    w := app.ride_wait_cents(r, r.arrived_dropoff_at, now());
    update public.rides set status = 'finalizada', finished_at = now(), arrived_dropoff_at = coalesce(arrived_dropoff_at, now()),
      wait_cents = wait_cents + w, extra_cents = extra_cents + w,
      received_by = nullif(trim(coalesce(partner_ride_step.received_by, '')), ''), updated_at = now()
    where id = r.id returning * into r;
    perform app.ride_wallet(r);
  elsif step = 'devolvi' then
    if r.status <> 'devolvendo' then raise exception 'Esta encomenda não está voltando'; end if;
    update public.rides set status = 'devolvida', returned_at = now(), finished_at = now(), updated_at = now()
    where id = r.id returning * into r;
    perform app.ride_wallet(r);
  else
    raise exception 'Passo inválido';
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------
-- 4. Tipo do item no pedido da encomenda
-- ---------------------------------------------------------------------------
create or replace function public.ride_request(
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
  cat text := coalesce(nullif(package->>'category', ''), 'outro');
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
  if cat not in ('documento', 'comida', 'roupa', 'eletronico', 'remedio', 'chave', 'presente', 'outro') then
    raise exception 'Escolha o tipo do item';
  end if;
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
          jsonb_build_object('description', descr, 'size', sz, 'category', cat, 'declared_cents', declared),
          nm, phone, nullif(trim(coalesce(notes, '')), ''))
  returning id into new_id;
  perform app.dispatch_ride(new_id);
  return new_id;
end $$;
revoke all on function public.ride_request(text, text, uuid, uuid, jsonb, text, text, text, integer, integer, text) from public, anon;
grant execute on function public.ride_request(text, text, uuid, uuid, jsonb, text, text, text, integer, integer, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. O detalhe mostra o código de coleta ao cliente, as fotos e o que a cidade exige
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
    'chat_open', r.partner_id is not null and r.status in ('a_caminho', 'coletado', 'em_viagem', 'devolvendo'))
  from (select 1) one left join public.ride_settings s on s.city_id = r.city_id and s.kind = r.kind;
$$;
revoke all on function app.ride_detail_extra(public.rides) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Conversa da encomenda e da corrida: cliente (ou passageiro) e entregador (ou piloto), sem telefone
-- ---------------------------------------------------------------------------
create table public.ride_messages (
  id bigint generated always as identity primary key,
  ride_id uuid not null references public.rides (id) on delete cascade,
  city_id uuid not null references public.cities (id),
  sender_role text not null check (sender_role in ('cliente', 'entregador')),
  sender_id uuid not null references public.profiles (id),
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index ride_messages_ride_idx on public.ride_messages (ride_id, created_at);
create index ride_messages_city_idx on public.ride_messages (city_id, created_at desc);
create index ride_messages_sender_idx on public.ride_messages (sender_id);
comment on table public.ride_messages is 'Conversa da encomenda/corrida. Escrita só por send_ride_message; a central lê.';
alter table public.ride_messages enable row level security;
alter table public.ride_messages force row level security;
revoke all on public.ride_messages from anon, authenticated;
grant select on public.ride_messages to authenticated;
create policy ride_messages_select on public.ride_messages for select to authenticated
  using (exists (select 1 from public.rides r where r.id = ride_id
                 and ((select auth.uid()) in (r.customer_id, r.partner_id) or app.is_city_staff(r.city_id))));

create function public.send_ride_message(ride uuid, body text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  r public.rides;
  role text;
  txt text := trim(coalesce(body, ''));
  m public.ride_messages;
  other uuid;
begin
  if me is null then raise exception 'Faça login primeiro'; end if;
  select * into r from public.rides x where x.id = ride;
  role := case when r.customer_id = me then 'cliente' when r.partner_id = me then 'entregador' end;
  if r.id is null or role is null then raise exception 'Encomenda não encontrada'; end if;
  if r.partner_id is null then raise exception 'Ainda não tem entregador'; end if;
  if r.status not in ('a_caminho', 'coletado', 'em_viagem', 'devolvendo') then raise exception 'A conversa fecha quando termina'; end if;
  if txt = '' then raise exception 'Escreva a mensagem'; end if;
  if char_length(txt) > 500 then raise exception 'Mensagem muito longa (até 500 letras)'; end if;
  if (select count(*) from public.ride_messages x where x.ride_id = r.id and x.sender_id = me and x.created_at > now() - interval '1 minute') >= 20 then
    raise exception 'Muitas mensagens seguidas. Espere um pouco.';
  end if;
  insert into public.ride_messages (ride_id, city_id, sender_role, sender_id, body)
  values (r.id, r.city_id, role, me, txt) returning * into m;
  -- Avisa a outra ponta no celular (uma vez a cada minuto por conversa)
  other := case role when 'cliente' then r.partner_id else r.customer_id end;
  begin
    if app.push_enqueue(r.city_id, other, case role when 'cliente' then 'parceiro' else 'cliente' end, 'conversa',
         case role when 'cliente' then case r.kind when 'moto' then 'Mensagem do passageiro' else 'Mensagem do cliente' end
              else case r.kind when 'moto' then 'Mensagem do piloto' else 'Mensagem do entregador' end end,
         left(txt, 120),
         jsonb_build_object('url', '/conversa-corrida/' || r.id),
         'conversa:' || r.id || ':' || role || ':' || to_char(now(), 'YYYYMMDDHH24MI'), now() + interval '30 minutes') then
      perform app.push_kick();
    end if;
  exception when others then null;
  end;
  return jsonb_build_object('id', m.id, 'created_at', m.created_at, 'sender_role', m.sender_role);
end $$;
revoke all on function public.send_ride_message(uuid, text) from public, anon;
grant execute on function public.send_ride_message(uuid, text) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.ride_messages;
  end if;
end $$;
