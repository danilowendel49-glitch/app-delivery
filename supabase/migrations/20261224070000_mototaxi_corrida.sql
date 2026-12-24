-- Mototáxi, etapas 6 e 7: a corrida de passageiro (pedir, PIN de embarque, viagem, finalizar) e a segurança
-- (botão de emergência, piloto mulher quando a cidade ligar, 1ª corrida só com piloto bem avaliado).
-- Segue DESLIGADO por cidade: moto_request recusa enquanto a rede não ligar o mototáxi.
-- Escolhas (espelhando 99 e Uber Moto): um passageiro por vez, só com capacete; PIN de 4 números que o passageiro
-- mostra ao piloto para começar; sem taxa de cancelamento no começo; espera grátis igual à da encomenda.

alter table public.rides add column women_only boolean not null default false;
alter table public.rides add column first_ride boolean not null default false;
alter table public.rides add column sos_at timestamptz;
alter table public.rides add column sos_by text check (sos_by in ('cliente', 'entregador'));
grant select (women_only, first_ride, sos_at) on public.rides to authenticated;
alter table public.rides drop constraint rides_problem_check;
alter table public.rides add constraint rides_problem_check check (problem is null or problem in
  ('ninguem_na_coleta', 'item_diferente', 'ninguem_na_entrega', 'endereco_errado', 'recusou_receber',
   'passageiro_nao_veio', 'passageiro_sem_condicao'));

-- 1. Pedir a corrida (para si ou para outra pessoa)
create function public.moto_request(
  from_address uuid, to_address uuid, payment_method text, expected_price_cents integer,
  change_for_cents integer default null, notes text default null,
  passenger_name text default null, passenger_phone text default null, women_only boolean default false)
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
                            contact_name, contact_phone, notes, women_only, first_ride)
  values ((q->>'city_id')::uuid, 'moto', 'corrida', me, app.address_snapshot(a), app.address_snapshot(b),
          app.address_point(a), app.address_point(b), (q->>'km')::numeric, q,
          (q->>'price_cents')::int, (q->>'commission_cents')::int, (q->>'partner_cents')::int,
          payment_method, case when payment_method = 'dinheiro' then change_for_cents end, '{}',
          nm, case when nm is not null then phone end, nullif(left(trim(coalesce(notes, '')), 200), ''),
          coalesce(moto_request.women_only, false),
          s.first_ride_top_rated and not exists (select 1 from public.rides r where r.customer_id = me and r.kind = 'moto' and r.status = 'finalizada'))
  returning id into new_id;
  perform app.dispatch_ride(new_id);
  return new_id;
end $$;
revoke all on function public.moto_request(uuid, uuid, text, integer, integer, text, text, text, boolean) from public, anon;
grant execute on function public.moto_request(uuid, uuid, text, integer, integer, text, text, text, boolean) to authenticated;

-- 2. Botão de emergência: passageiro ou piloto, durante a corrida. Avisa a central na hora (alerta vermelho).
create function public.ride_sos(ride uuid, note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  r public.rides;
  who text;
begin
  select * into r from public.rides x where x.id = ride for update;
  who := case when r.customer_id = me then 'cliente' when r.partner_id = me then 'entregador' end;
  if r.id is null or who is null then raise exception 'Corrida não encontrada'; end if;
  if r.status not in ('a_caminho', 'em_viagem', 'coletado', 'devolvendo') then raise exception 'A corrida não está em andamento'; end if;
  perform app.as_server();
  update public.rides set sos_at = coalesce(sos_at, now()), sos_by = coalesce(sos_by, who), dispatch_alert = true, updated_at = now() where id = r.id;
  insert into public.ride_events (ride_id, city_id, status, by_profile, note)
  values (r.id, r.city_id, r.status, me, 'EMERGÊNCIA (' || case who when 'cliente' then 'passageiro' else 'piloto' end || ')'
          || coalesce(': ' || nullif(left(trim(coalesce(note, '')), 200), ''), ''));
end $$;
revoke all on function public.ride_sos(uuid, text) from public, anon;
grant execute on function public.ride_sos(uuid, text) to authenticated;

-- 3. O detalhe mostra a emergência, as opções e o Pix do piloto também durante a viagem
create or replace function app.ride_detail_extra(r public.rides)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('wait_cents', r.wait_cents, 'return_cents', r.return_cents, 'problem', r.problem,
    'returned_at', r.returned_at, 'total_cents', r.price_cents + r.extra_cents,
    'wait_free_minutes', (select s.wait_free_minutes from public.ride_settings s where s.city_id = r.city_id and s.kind = r.kind),
    'wait_per_minute_cents', (select s.wait_per_minute_cents from public.ride_settings s where s.city_id = r.city_id and s.kind = r.kind),
    'return_bp', (select s.return_bp from public.ride_settings s where s.city_id = r.city_id and s.kind = r.kind),
    'sos_at', r.sos_at, 'women_only', r.women_only,
    'moto_pix_key', case when r.kind = 'moto' and r.payment_method = 'pix_direto' and r.status = 'em_viagem'
      and (select auth.uid()) in (r.customer_id, r.partner_id) then (select p.tip_pix_key from public.partners p where p.id = r.partner_id) end);
$$;
revoke all on function app.ride_detail_extra(public.rides) from public, anon, authenticated;

-- 4. Lista da cidade mostra a emergência primeiro
create or replace function public.city_rides(city uuid, only_open boolean default true)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if city is null or not app.is_city_staff(city) then raise exception 'Sem acesso a esta cidade'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'number', r.number, 'kind', r.kind, 'mode', r.mode, 'status', r.status,
      'price_cents', r.price_cents + r.extra_cents, 'commission_cents', r.commission_cents, 'payment_method', r.payment_method,
      'pickup', r.pickup->>'neighborhood', 'dropoff', r.dropoff->>'neighborhood', 'distance_km', r.distance_km,
      'description', r.package->>'description', 'size', r.package->>'size', 'declared_cents', (r.package->>'declared_cents')::int,
      'customer', cp.full_name, 'partner', pp.full_name, 'dispatch_alert', r.dispatch_alert, 'sos_at', r.sos_at,
      'women_only', r.women_only,
      'created_at', r.created_at, 'accepted_at', r.accepted_at, 'finished_at', r.finished_at, 'cancel_reason', r.cancel_reason)
      order by (r.sos_at is not null and r.status in ('a_caminho', 'em_viagem', 'coletado', 'devolvendo')) desc, r.dispatch_alert desc, r.created_at desc), '[]')
    from (select * from public.rides x where x.city_id = city
            and (not only_open or x.status in ('procurando', 'a_caminho', 'coletado', 'em_viagem', 'devolvendo')
                 or x.created_at > now() - interval '12 hours')
          order by x.created_at desc limit 200) r
    left join public.profiles cp on cp.id = r.customer_id
    left join public.profiles pp on pp.id = r.partner_id);
end $$;

-- 5. A central também confirma o fim de uma corrida em viagem (piloto sem bateria, por exemplo)
create or replace function public.city_finish_ride(ride uuid, note text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.rides;
begin
  select * into r from public.rides x where x.id = ride for update;
  if r.id is null or not app.is_city_staff(r.city_id) then raise exception 'Encomenda não encontrada'; end if;
  if r.status <> (case r.kind when 'moto' then 'em_viagem' else 'coletado' end) then
    raise exception '%', case r.kind when 'moto' then 'Só dá para encerrar uma corrida em viagem' else 'Só dá para confirmar uma encomenda já coletada' end;
  end if;
  if length(trim(coalesce(note, ''))) < 3 then raise exception 'Diga como foi confirmado'; end if;
  perform app.as_server();
  update public.rides set status = 'finalizada', finished_at = now(), updated_at = now() where id = r.id returning * into r;
  insert into public.ride_events (ride_id, city_id, status, by_profile, note)
  values (r.id, r.city_id, 'finalizada', (select auth.uid()),
          case r.kind when 'moto' then 'Central encerrou a corrida: ' else 'Central confirmou a entrega: ' end || left(trim(note), 150));
  perform app.ride_wallet(r);
end $$;

-- 5b. A central só passa corrida de passageiro para mototaxista aprovado
create or replace function public.city_assign_ride(ride uuid, partner uuid)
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
  if r.kind = 'moto' and not exists (select 1 from public.moto_pilots m where m.partner_id = pa.id and m.status = 'aprovado') then
    raise exception 'Corrida de passageiro só vai para mototaxista aprovado';
  end if;
  perform app.as_server();
  update public.dispatch_offers set responded_at = now(), response = 'cancelado' where ride_id = r.id and responded_at is null;
  update public.rides set partner_id = pa.id, status = 'a_caminho', accepted_at = now(), arrived_pickup_at = null,
    dispatch_alert = false, updated_at = now()
  where id = r.id;
  insert into public.ride_events (ride_id, city_id, status, by_profile, note)
  values (r.id, r.city_id, 'a_caminho', (select auth.uid()), 'Central passou a encomenda para outro entregador');
end $$;

-- 5c. Linha do tempo com as palavras do mototáxi
create or replace function app.rides_events_trigger()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.status <> old.status then
    if new.status = 'devolvendo' then return null; end if;  -- o evento da volta já sai com o motivo
    insert into public.ride_events (ride_id, city_id, status, by_profile, note)
    values (new.id, new.city_id, new.status, (select auth.uid()), case new.status
      when 'procurando' then case when tg_op = 'INSERT' then 'Pedido feito' when new.kind = 'moto' then 'Procurando outro piloto' else 'Procurando outro entregador' end
      when 'a_caminho' then case new.kind when 'moto' then 'Piloto a caminho' else 'Entregador a caminho da coleta' end
      when 'coletado' then 'Encomenda coletada'
      when 'em_viagem' then 'Passageiro embarcou'
      when 'finalizada' then case new.kind when 'moto' then 'Corrida finalizada' else 'Encomenda entregue' end
      when 'devolvida' then 'Encomenda devolvida a quem enviou'
      when 'cancelada' then 'Cancelada' || coalesce(': ' || new.cancel_reason, '')
      else null end);
  end if;
  return null;
end $$;

-- 6. Despacho, passos e imprevistos do piloto (redefinidos com a parte do mototáxi)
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
      -- Mototáxi: cadastro aprovado, piloto mulher quando pedido e 1ª corrida só com piloto bem avaliado (nos 2 primeiros minutos)
      and (r.kind <> 'moto' or exists (select 1 from public.moto_pilots m where m.partner_id = p.id and m.status = 'aprovado'
             and (not r.women_only or m.is_woman)))
      and (r.kind <> 'moto' or not r.first_ride or r.dispatch_started_at < now() - interval '2 minutes' or coalesce(p.rating, 0) >= 4.7)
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

create or replace function public.partner_ride_step(ride uuid, step text, code text default null, received_by text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  r public.rides;
  w int;
begin
  select * into r from public.rides x where x.id = ride and x.partner_id = p.id for update;
  if r.id is null then raise exception 'Encomenda não encontrada'; end if;
  if r.status in ('finalizada', 'devolvida', 'cancelada') then raise exception 'Esta encomenda já terminou'; end if;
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

create or replace function public.partner_ride_problem(ride uuid, kind text, note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  r public.rides;
  s public.ride_settings;
  back int;
  w int;
  waited numeric;
begin
  select * into r from public.rides x where x.id = ride and x.partner_id = p.id for update;
  if r.id is null then raise exception 'Encomenda não encontrada'; end if;
  select * into s from public.ride_settings x where x.city_id = r.city_id and x.kind = r.kind;
  perform app.as_server();
  -- Mototáxi: passageiro não apareceu (depois da espera grátis) ou sem condição de viajar (antes de embarcar)
  if r.kind = 'moto' then
    if kind not in ('passageiro_nao_veio', 'passageiro_sem_condicao') then raise exception 'Imprevisto desconhecido'; end if;
    if r.status <> 'a_caminho' then raise exception 'Só antes do embarque. Em viagem, use o botão de emergência.'; end if;
    if kind = 'passageiro_nao_veio' then
      if r.arrived_pickup_at is null then raise exception 'Marque que chegou primeiro'; end if;
      if extract(epoch from now() - r.arrived_pickup_at) / 60 < s.wait_free_minutes then
        raise exception 'Espere pelo menos % minutos antes de cancelar', s.wait_free_minutes;
      end if;
    end if;
    update public.rides set status = 'cancelada', problem = partner_ride_problem.kind, cancelled_at = now(), cancelled_by = 'entregador',
      cancel_reason = case partner_ride_problem.kind when 'passageiro_nao_veio' then 'Passageiro não apareceu' else 'Passageiro sem condição de viajar' end
                      || coalesce(': ' || nullif(left(trim(coalesce(note, '')), 120), ''), ''),
      updated_at = now()
    where id = r.id;
    return jsonb_build_object('ok', true, 'status', 'cancelada');
  end if;
  if kind in ('ninguem_na_coleta', 'item_diferente') then
    if r.status <> 'a_caminho' or r.arrived_pickup_at is null then raise exception 'Marque que chegou na coleta primeiro'; end if;
    waited := extract(epoch from now() - r.arrived_pickup_at) / 60;
    if kind = 'ninguem_na_coleta' and waited < s.wait_free_minutes then
      raise exception 'Espere pelo menos % minutos na coleta antes de cancelar', s.wait_free_minutes;
    end if;
    update public.rides set status = 'cancelada', problem = partner_ride_problem.kind, cancelled_at = now(), cancelled_by = 'entregador',
      cancel_reason = case partner_ride_problem.kind when 'ninguem_na_coleta' then 'Ninguém na coleta' else 'Item diferente do combinado' end
                      || coalesce(': ' || nullif(left(trim(coalesce(note, '')), 120), ''), ''),
      updated_at = now()
    where id = r.id;
    return jsonb_build_object('ok', true, 'status', 'cancelada');
  elsif kind in ('ninguem_na_entrega', 'endereco_errado', 'recusou_receber') then
    if r.status <> 'coletado' then raise exception 'Só depois de coletar'; end if;
    if kind = 'ninguem_na_entrega' then
      if r.arrived_dropoff_at is null then raise exception 'Marque que chegou na entrega primeiro'; end if;
      if extract(epoch from now() - r.arrived_dropoff_at) / 60 < s.wait_free_minutes then
        raise exception 'Espere pelo menos % minutos e tente falar com quem recebe', s.wait_free_minutes;
      end if;
    end if;
    back := round(r.price_cents * s.return_bp / 10000.0)::int;
    w := app.ride_wait_cents(r, r.arrived_dropoff_at, now());
    update public.rides set status = 'devolvendo', problem = partner_ride_problem.kind,
      return_cents = return_cents + back, wait_cents = wait_cents + w, extra_cents = extra_cents + back + w,
      arrived_dropoff_at = null, updated_at = now()
    where id = r.id;
    insert into public.ride_events (ride_id, city_id, status, by_profile, note)
    values (r.id, r.city_id, 'devolvendo', p.id, case kind when 'ninguem_na_entrega' then 'Ninguém para receber'
              when 'endereco_errado' then 'Endereço não encontrado' else 'Quem recebe recusou' end
              || coalesce(': ' || nullif(left(trim(coalesce(note, '')), 120), ''), ''));
    return jsonb_build_object('ok', true, 'status', 'devolvendo', 'return_cents', back);
  end if;
  raise exception 'Imprevisto desconhecido';
end $$;
