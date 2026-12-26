-- Lote 4 (parte 2) da comparação com os apps grandes: decisões do Danilo de 26/12 (cards, todas na recomendada).
--   D1. Parada a mais: valor fixo da cidade (demo R$ 2,00) mais os km a mais do caminho, até 3 paradas,
--       na encomenda e na corrida. Com parada, o preço único da corrida curta não vale.
--   D2. Ida e volta na encomenda: a volta custa 50% do trecho de ida (sem as paradas); a cidade muda a %.
--       O destino da ida vira a última parada e a encomenda termina de volta na coleta, com o código do cliente.
--   D3. Mudar o destino no meio da corrida de mototáxi: o passageiro vê o novo preço (km do caminho) antes
--       de confirmar e o piloto recebe o aviso com a nova rota. Até 3 mudanças por corrida.

alter table public.ride_settings add column round_trip_bp integer not null default 5000 check (round_trip_bp between 0 and 10000);

alter table public.rides add column stops jsonb not null default '[]' check (jsonb_typeof(stops) = 'array' and jsonb_array_length(stops) <= 4);
alter table public.rides add column stops_cents integer not null default 0 check (stops_cents >= 0);
alter table public.rides add column round_trip boolean not null default false;
alter table public.rides add column round_trip_cents integer not null default 0 check (round_trip_cents >= 0);
alter table public.rides add column destination_changes smallint not null default 0 check (destination_changes between 0 and 3);
grant select (stops, stops_cents, round_trip, round_trip_cents, destination_changes) on public.rides to authenticated;

-- Preço com paradas e volta, a partir do preço por km (app.ride_price)
create function app.ride_total(s public.ride_settings, km numeric, size text, n_stops integer, back_km numeric, at_time timestamptz)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  base jsonb;
  stops_c int := greatest(coalesce(n_stops, 0), 0) * s.stop_cents;
  back_c int := 0;
  total int;
  commission int;
begin
  -- Preço único é só para a corrida curta direta
  if coalesce(n_stops, 0) > 0 then s.flat_enabled := false; end if;
  base := app.ride_price(s, km, size, at_time);
  if back_km is not null then
    back_c := (round((base->>'price_cents')::int * s.round_trip_bp / 10000.0 / 10.0) * 10)::int;
  end if;
  total := (base->>'price_cents')::int + stops_c + back_c;
  commission := case s.commission_mode when 'fixo' then least(s.commission_fixed_cents, total)
                     else round(total * s.commission_bp / 10000.0)::int end;
  return base || jsonb_build_object('out_km', km, 'back_km', back_km, 'km', km + coalesce(back_km, 0),
    'stop_count', coalesce(n_stops, 0), 'stop_cents', s.stop_cents, 'stops_cents', stops_c,
    'round_trip', back_km is not null, 'round_trip_bp', s.round_trip_bp, 'round_trip_cents', back_c,
    'trip_cents', (base->>'price_cents')::int,
    'price_cents', total, 'commission_cents', commission, 'partner_cents', total - commission);
end $$;
revoke all on function app.ride_total(public.ride_settings, numeric, text, integer, numeric, timestamptz) from public, anon, authenticated;

-- Fotografia das paradas no pedido (a volta guarda o destino da ida como última parada)
create function app.ride_stops_json(stops uuid[], outbound uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x.j order by x.o), '[]') from (
    select app.address_snapshot(a) || jsonb_build_object('kind', 'parada', 'done_at', null) j, s.o
    from unnest(coalesce(stops, '{}'::uuid[])) with ordinality s(id, o) join public.addresses a on a.id = s.id
    union all
    select app.address_snapshot(a) || jsonb_build_object('kind', 'ida', 'done_at', null), 99
    from public.addresses a where a.id = outbound
  ) x;
$$;
revoke all on function app.ride_stops_json(uuid[], uuid) from public, anon, authenticated;

create or replace function public.ride_settings_save(city uuid, kind text, changes jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.ride_settings;
  allowed text[] := array['enabled', 'paused', 'pause_note', 'base_cents', 'per_km_cents', 'min_cents', 'extra_cents',
    'size_m_cents', 'size_g_cents', 'stop_cents', 'wait_free_minutes', 'wait_per_minute_cents', 'return_bp', 'night_bp',
    'holiday_bp', 'rain_bp', 'max_surcharge_bp', 'commission_mode', 'commission_bp', 'commission_fixed_cents',
    'max_declared_cents', 'loss_paid_by', 'max_km', 'search_minutes', 'women_option', 'first_ride_top_rated',
    'pickup_code', 'photo_proof', 'cancel_fee_cents', 'cancel_free_minutes', 'flat_enabled', 'flat_cents', 'flat_km', 'round_trip_bp'];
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
  if changes ? 'round_trip_bp' and ride_settings_save.kind <> 'encomenda' then raise exception 'Ida e volta é só na encomenda'; end if;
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
    flat_enabled = s.flat_enabled, flat_cents = s.flat_cents, flat_km = s.flat_km, round_trip_bp = s.round_trip_bp,
    updated_at = now(), updated_by = (select auth.uid())
  where x.city_id = city and x.kind = ride_settings_save.kind;
end $$;
revoke all on function public.ride_settings_save(uuid, text, jsonb) from public, anon;
grant execute on function public.ride_settings_save(uuid, text, jsonb) to authenticated;

create function app.ride_route_check(k text, from_address uuid, to_address uuid, size text, stops uuid[], round_trip boolean)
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
  st public.addresses;
  sid uuid;
  prev uuid := from_address;
  ppt extensions.geography;
  n int := coalesce(cardinality(stops), 0);
  back numeric;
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
  -- Seguro de acidentes vencido para o mototáxi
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
  -- Paradas no caminho (decisão 1 de 26/12): até 3, endereços do próprio cliente, na mesma cidade
  if n > 3 then raise exception 'No máximo 3 paradas'; end if;
  if coalesce(round_trip, false) and k <> 'encomenda' then raise exception 'Ida e volta é só na encomenda'; end if;
  km := 0;
  ppt := pa;
  foreach sid in array coalesce(stops, '{}'::uuid[]) loop
    select * into st from public.addresses x where x.id = sid and x.profile_id = me;
    if st.id is null then raise exception 'Escolha o endereço da parada'; end if;
    if st.city_id <> a.city_id then raise exception 'As paradas precisam ser na mesma cidade'; end if;
    if st.id = prev then raise exception 'Duas paradas seguidas no mesmo endereço'; end if;
    if app.address_point(st) is null then raise exception 'Marque no mapa o ponto da parada'; end if;
    km := km + app.ride_km(ppt, app.address_point(st));
    ppt := app.address_point(st);
    prev := st.id;
  end loop;
  if prev = b.id then raise exception 'A última parada é igual ao destino'; end if;
  km := km + app.ride_km(ppt, pb);
  back := case when coalesce(round_trip, false) then app.ride_km(pb, pa) end;
  if km + coalesce(back, 0) > s.max_km then raise exception 'Distância maior que o limite da cidade (% km)', s.max_km; end if;
  return app.ride_total(s, km, coalesce(size, 'P'), n, back, now()) || jsonb_build_object(
    'city_id', a.city_id, 'minutes', ceil((km + coalesce(back, 0)) / 25.0 * 60 + 5 + n * 3)::int,
    -- D7: sem apólice de carga, no máximo R$ 500 mesmo que a cidade tenha posto mais antes
    'max_declared_cents', case when app.insurance_ok(a.city_id, 'carga') then s.max_declared_cents else least(s.max_declared_cents, 50000) end,
    'loss_paid_by', s.loss_paid_by,
    'prior_fee_cents', coalesce((select sum(f.amount_cents) from public.ride_fees f
                                 where f.customer_id = me and f.city_id = a.city_id and f.status = 'pendente'), 0)::int);
end $$;
revoke all on function app.ride_route_check(text, uuid, uuid, text, uuid[], boolean) from public, anon, authenticated;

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
    'quiet', r.quiet, 'first_ride', r.kind = 'moto' and r.first_ride,
    -- Paradas e ida e volta: só os bairros antes do aceite
    'stop_count', jsonb_array_length(r.stops) - case when r.round_trip then 1 else 0 end, 'round_trip', r.round_trip,
    'stop_neighborhoods', (select coalesce(jsonb_agg(x->>'neighborhood'), '[]') from jsonb_array_elements(r.stops) x));
$$;
revoke all on function app.ride_offer_details(public.rides, extensions.geography) from public, anon, authenticated;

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
    'charged_fee_cents', case when r.customer_id = (select auth.uid()) then (select f.amount_cents from public.ride_fees f where f.ride_id = r.id) end,
    -- Lote 4b
    'stops', r.stops, 'stops_cents', r.stops_cents, 'round_trip', r.round_trip, 'round_trip_cents', r.round_trip_cents,
    'next_stop', (select min(o.i)::int - 1 from jsonb_array_elements(r.stops) with ordinality o(x, i) where o.x->>'done_at' is null),
    'destination_changes', r.destination_changes, 'round_trip_bp', s.round_trip_bp, 'stop_cents_each', s.stop_cents,
    'can_change_destination', r.kind = 'moto' and r.customer_id = (select auth.uid()) and r.status in ('a_caminho', 'em_viagem') and r.destination_changes < 3)
  from (select 1) one
  left join public.ride_settings s on s.city_id = r.city_id and s.kind = r.kind
  left join public.safety_prefs sp on sp.profile_id = r.customer_id;
$$;
revoke all on function app.ride_detail_extra(public.rides) from public, anon, authenticated;

-- A conferência antiga segue valendo (agendadas, pedir de novo): sem paradas nem volta
create or replace function app.ride_check(k text, from_address uuid, to_address uuid, size text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.ride_route_check(k, from_address, to_address, size, null, false);
$$;
revoke all on function app.ride_check(text, uuid, uuid, text) from public, anon, authenticated;

drop function public.ride_quote(text, uuid, uuid, text);
create function public.ride_quote(kind text, from_address uuid, to_address uuid, size text default 'P',
                                  stops uuid[] default null, round_trip boolean default false)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.ride_route_check(kind, from_address, to_address, size, stops, round_trip);
$$;
revoke all on function public.ride_quote(text, uuid, uuid, text, uuid[], boolean) from public, anon;
grant execute on function public.ride_quote(text, uuid, uuid, text, uuid[], boolean) to authenticated;

-- Pedidos com paradas e ida e volta (copiados de 20261226100000 e 20261226110000)
drop function public.ride_request(text, text, uuid, uuid, jsonb, text, text, text, integer, integer, text);
create function public.ride_request(
  kind text, mode text, from_address uuid, to_address uuid,
  package jsonb, contact_name text, contact_phone text,
  payment_method text, expected_price_cents integer,
  change_for_cents integer default null, notes text default null,
  stops uuid[] default null, round_trip boolean default false)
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
  q := app.ride_route_check(kind, from_address, to_address, sz, stops, round_trip);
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
  -- Ida e volta: o destino da ida vira a última parada e a encomenda termina de volta na coleta
  insert into public.rides (city_id, kind, mode, customer_id, pickup, dropoff, pickup_point, dropoff_point, distance_km, quote,
                            price_cents, commission_cents, partner_cents, payment_method, change_for_cents, package,
                            contact_name, contact_phone, notes, stops, stops_cents, round_trip, round_trip_cents)
  values ((q->>'city_id')::uuid, kind, mode, me, app.address_snapshot(a),
          case when coalesce(round_trip, false) then app.address_snapshot(a) else app.address_snapshot(b) end,
          app.address_point(a), case when coalesce(round_trip, false) then app.address_point(a) else app.address_point(b) end,
          (q->>'km')::numeric, q,
          (q->>'price_cents')::int, (q->>'commission_cents')::int, (q->>'partner_cents')::int,
          payment_method, case when payment_method = 'dinheiro' then change_for_cents end,
          jsonb_build_object('description', descr, 'size', sz, 'category', cat, 'declared_cents', declared),
          nm, phone, nullif(trim(coalesce(notes, '')), ''),
          app.ride_stops_json(stops, case when coalesce(round_trip, false) then b.id end),
          (q->>'stops_cents')::int, coalesce(round_trip, false), (q->>'round_trip_cents')::int)
  returning id into new_id;
  perform app.dispatch_ride(new_id);
  return new_id;
end $$;
revoke all on function public.ride_request(text, text, uuid, uuid, jsonb, text, text, text, integer, integer, text, uuid[], boolean) from public, anon;
grant execute on function public.ride_request(text, text, uuid, uuid, jsonb, text, text, text, integer, integer, text, uuid[], boolean) to authenticated;

drop function public.moto_request(uuid, uuid, text, integer, integer, text, text, text, boolean, boolean);
create function public.moto_request(
  from_address uuid, to_address uuid, payment_method text, expected_price_cents integer,
  change_for_cents integer default null, notes text default null,
  passenger_name text default null, passenger_phone text default null, women_only boolean default false,
  quiet boolean default false, stops uuid[] default null)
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
  q := app.ride_route_check('moto', from_address, to_address, 'P', stops, false);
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
                            contact_name, contact_phone, notes, women_only, first_ride, quiet, stops, stops_cents)
  values ((q->>'city_id')::uuid, 'moto', 'corrida', me, app.address_snapshot(a), app.address_snapshot(b),
          app.address_point(a), app.address_point(b), (q->>'km')::numeric, q,
          (q->>'price_cents')::int, (q->>'commission_cents')::int, (q->>'partner_cents')::int,
          payment_method, case when payment_method = 'dinheiro' then change_for_cents end, '{}',
          nm, case when nm is not null then phone end, nullif(left(trim(coalesce(notes, '')), 200), ''),
          coalesce(moto_request.women_only, false),
          s.first_ride_top_rated and not exists (select 1 from public.rides r where r.customer_id = me and r.kind = 'moto' and r.status = 'finalizada'),
          coalesce(moto_request.quiet, false), app.ride_stops_json(stops, null), (q->>'stops_cents')::int)
  returning id into new_id;
  perform app.dispatch_ride(new_id);
  return new_id;
end $$;
revoke all on function public.moto_request(uuid, uuid, text, integer, integer, text, text, text, boolean, boolean, uuid[]) from public, anon;
grant execute on function public.moto_request(uuid, uuid, text, integer, integer, text, text, text, boolean, boolean, uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Entregador ou piloto marca que passou na parada (na ordem)
-- ---------------------------------------------------------------------------
create function public.partner_ride_stop(ride uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  r public.rides;
  i int;
  x jsonb;
begin
  select * into r from public.rides y where y.id = ride and y.partner_id = p.id for update;
  if r.id is null then raise exception 'Corrida não encontrada'; end if;
  if r.status not in ('coletado', 'em_viagem') then
    raise exception '%', case r.kind when 'moto' then 'O passageiro ainda não embarcou' else 'Colete a encomenda primeiro' end;
  end if;
  select o.i::int - 1, o.x into i, x from jsonb_array_elements(r.stops) with ordinality o(x, i) where o.x->>'done_at' is null order by o.i limit 1;
  if i is null then raise exception 'Não há parada pendente'; end if;
  perform app.as_server();
  update public.rides set stops = jsonb_set(stops, array[i::text, 'done_at'], to_jsonb(now())), updated_at = now() where id = r.id;
  insert into public.ride_events (ride_id, city_id, status, by_profile, note)
  values (r.id, r.city_id, r.status, p.id, case when x->>'kind' = 'ida' then 'Chegou no destino da ida. Voltando para a coleta'
    else 'Passou na parada ' || (i + 1) || coalesce(' · ' || (x->>'neighborhood'), '') end);
  return jsonb_build_object('ok', true, 'left', (select count(*) from jsonb_array_elements(r.stops) y where y->>'done_at' is null) - 1);
end $$;
revoke all on function public.partner_ride_stop(uuid) from public, anon;
grant execute on function public.partner_ride_stop(uuid) to authenticated;

-- Não fecha no destino com parada pendente (a central ainda pode finalizar pelo painel)
create function app.rides_stops_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not distinct from new.partner_id and new.status <> 'devolvendo'
     and exists (select 1 from jsonb_array_elements(new.stops) x where x->>'done_at' is null)
     and ((new.status = 'finalizada' and old.status <> 'finalizada')
          or (new.arrived_dropoff_at is not null and old.arrived_dropoff_at is null)) then
    raise exception 'Marque antes as paradas do caminho';
  end if;
  return new;
end $$;
revoke all on function app.rides_stops_guard() from public, anon, authenticated;
create trigger rides_stops_guard before update of status, arrived_dropoff_at on public.rides
  for each row execute function app.rides_stops_guard();

-- ---------------------------------------------------------------------------
-- D3: mudar o destino da corrida de mototáxi
-- ---------------------------------------------------------------------------
create function app.ride_destination_price(r public.rides, to_address uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  b public.addresses;
  s public.ride_settings;
  pb extensions.geography;
  pos extensions.geography;
  cur extensions.geography;
  km numeric := 0;
  x jsonb;
  q jsonb;
begin
  if r.id is null or r.customer_id is distinct from me then raise exception 'Corrida não encontrada'; end if;
  if r.kind <> 'moto' then raise exception 'Mudar o destino é só no mototáxi'; end if;
  if r.status not in ('a_caminho', 'em_viagem') then raise exception 'Esta corrida não pode mais mudar de destino'; end if;
  if r.destination_changes >= 3 then raise exception 'O destino já mudou 3 vezes. Termine esta corrida e peça outra.'; end if;
  select * into b from public.addresses a where a.id = to_address and a.profile_id = me;
  if b.id is null then raise exception 'Escolha o novo destino'; end if;
  if b.city_id <> r.city_id then raise exception 'O novo destino precisa ser na mesma cidade'; end if;
  if (r.dropoff->>'address_id')::uuid = b.id then raise exception 'Esse já é o destino da corrida'; end if;
  pb := app.address_point(b);
  if pb is null then raise exception 'Marque no mapa o ponto do novo destino'; end if;
  select * into s from public.ride_settings y where y.city_id = r.city_id and y.kind = 'moto';
  -- Km do caminho: o que já andou (da coleta até o piloto agora) e daqui até o novo destino, pelas paradas que faltam
  if r.status = 'em_viagem' then
    select pa.position into pos from public.partners pa
    where pa.id = r.partner_id and pa.position_updated_at > now() - interval '2 minutes';
  end if;
  cur := r.pickup_point;
  if pos is not null then
    km := app.ride_km(r.pickup_point, pos);
    cur := pos;
  end if;
  for x in select y from jsonb_array_elements(r.stops) y where pos is null or y->>'done_at' is null loop
    km := km + app.ride_km(cur, app.point((x->>'lat')::float8, (x->>'lng')::float8));
    cur := app.point((x->>'lat')::float8, (x->>'lng')::float8);
  end loop;
  km := km + app.ride_km(cur, pb);
  if km > s.max_km then raise exception 'Distância maior que o limite da cidade (% km)', s.max_km; end if;
  q := app.ride_total(s, km, 'P', jsonb_array_length(r.stops), null, r.created_at);
  return q || jsonb_build_object('old_price_cents', r.price_cents, 'diff_cents', (q->>'price_cents')::int - r.price_cents,
    'neighborhood', (select n.name from public.neighborhoods n where n.id = b.neighborhood_id));
end $$;
revoke all on function app.ride_destination_price(public.rides, uuid) from public, anon, authenticated;

create function public.ride_destination_quote(ride uuid, to_address uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  r public.rides;
begin
  select * into r from public.rides x where x.id = ride;
  return app.ride_destination_price(r, to_address);
end $$;
revoke all on function public.ride_destination_quote(uuid, uuid) from public, anon;
grant execute on function public.ride_destination_quote(uuid, uuid) to authenticated;

create function public.ride_change_destination(ride uuid, to_address uuid, expected_price_cents integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.rides;
  b public.addresses;
  q jsonb;
  money text;
begin
  select * into r from public.rides x where x.id = ride for update;
  q := app.ride_destination_price(r, to_address);
  if expected_price_cents is distinct from (q->>'price_cents')::int then
    raise exception 'O preço mudou para R$ %. Confira de novo.', replace(to_char((q->>'price_cents')::int / 100.0, 'FM999990.00'), '.', ',');
  end if;
  select * into b from public.addresses x where x.id = to_address;
  money := replace(to_char((q->>'price_cents')::int / 100.0, 'FM999990.00'), '.', ',');
  perform app.as_server();
  update public.rides set dropoff = app.address_snapshot(b), dropoff_point = app.address_point(b),
    distance_km = (q->>'km')::numeric, price_cents = (q->>'price_cents')::int, commission_cents = (q->>'commission_cents')::int,
    partner_cents = (q->>'partner_cents')::int, quote = quote || jsonb_build_object('destination_change', q),
    destination_changes = destination_changes + 1, stop_point = null, stop_since = null, updated_at = now()
  where id = r.id;
  insert into public.ride_events (ride_id, city_id, status, by_profile, note)
  values (r.id, r.city_id, r.status, r.customer_id, 'Destino mudou para ' || coalesce(q->>'neighborhood', 'outro endereço') || '. Novo preço R$ ' || money);
  begin
    if r.partner_id is not null and app.push_enqueue(r.city_id, r.partner_id, 'parceiro', 'encomenda', 'O passageiro mudou o destino',
         'Novo destino: ' || coalesce(q->>'neighborhood', 'outro endereço') || '. A corrida agora é R$ ' || money || '.',
         jsonb_build_object('url', '/corrida/' || r.id), 'destino:' || r.id || ':' || (r.destination_changes + 1), now() + interval '30 minutes') then
      perform app.push_kick();
    end if;
  exception when others then null;
  end;
  return jsonb_build_object('ok', true, 'price_cents', (q->>'price_cents')::int);
end $$;
revoke all on function public.ride_change_destination(uuid, uuid, integer) from public, anon;
grant execute on function public.ride_change_destination(uuid, uuid, integer) to authenticated;
