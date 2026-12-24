-- Encomendas, etapa 2: imprevistos, devolução, espera cobrada e link para acompanhar sem login.
--
-- Espelhando Uber Flash e 99Entrega:
--   * Espera: os primeiros minutos são grátis (padrão 3); depois R$ 0,50 por minuto (até 15 minutos cobrados),
--     na coleta e na entrega. A cidade muda os valores.
--   * Ninguém na entrega, endereço errado ou quem recebe recusou: o entregador volta com o item para quem enviou
--     e a volta custa + 50% do valor (a cidade muda). Ninguém na coleta: cancela sem custo para o cliente.
--   * Item diferente do combinado (proibido, maior que a bag): o entregador não leva e cancela.
--   * Link para quem vai receber acompanhar sem instalar o app (sem código, sem telefone, sem endereço completo).
--
-- Escolha minha: espera e devolução entram inteiras para o entregador (é tempo e caminho dele);
-- a parte do app continua só sobre o preço da encomenda.

-- ---------------------------------------------------------------------------
-- 1. Espera cobrada
-- ---------------------------------------------------------------------------
create function app.ride_wait_cents(r public.rides, from_at timestamptz, until_at timestamptz)
returns integer language sql stable set search_path = '' as $$
  select coalesce((
    select least(15, greatest(0, floor(extract(epoch from until_at - from_at) / 60)::int - s.wait_free_minutes)) * s.wait_per_minute_cents
    from public.ride_settings s where s.city_id = r.city_id and s.kind = r.kind and from_at is not null and until_at is not null), 0);
$$;
revoke all on function app.ride_wait_cents(public.rides, timestamptz, timestamptz) from public, anon, authenticated;

alter table public.rides add column wait_cents integer not null default 0 check (wait_cents >= 0);
alter table public.rides add column return_cents integer not null default 0 check (return_cents >= 0);
alter table public.rides add column problem text check (problem is null or problem in
  ('ninguem_na_coleta', 'item_diferente', 'ninguem_na_entrega', 'endereco_errado', 'recusou_receber'));
alter table public.rides add column returned_at timestamptz;
alter table public.rides add constraint rides_extra_split check (extra_cents = wait_cents + return_cents);
grant select (wait_cents, return_cents, problem, returned_at) on public.rides to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Passos do entregador, agora com espera, devolução e a volta
-- ---------------------------------------------------------------------------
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
revoke all on function public.partner_ride_step(uuid, text, text, text) from public, anon;
grant execute on function public.partner_ride_step(uuid, text, text, text) to authenticated;

-- Imprevisto: na coleta cancela; na entrega volta com o item para quem enviou
create function public.partner_ride_problem(ride uuid, kind text, note text default null)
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
revoke all on function public.partner_ride_problem(uuid, text, text) from public, anon;
grant execute on function public.partner_ride_problem(uuid, text, text) to authenticated;

-- A volta acontece no endereço de coleta: o mapa do entregador passa a apontar para lá
create or replace function app.rides_events_trigger()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.status <> old.status then
    if new.status = 'devolvendo' then return null; end if;  -- o evento da volta já sai com o motivo
    insert into public.ride_events (ride_id, city_id, status, by_profile, note)
    values (new.id, new.city_id, new.status, (select auth.uid()), case new.status
      when 'procurando' then case when tg_op = 'INSERT' then 'Pedido feito' else 'Procurando outro entregador' end
      when 'a_caminho' then 'Entregador a caminho da coleta'
      when 'coletado' then 'Encomenda coletada'
      when 'em_viagem' then 'Passageiro embarcou'
      when 'finalizada' then case new.kind when 'moto' then 'Corrida finalizada' else 'Encomenda entregue' end
      when 'devolvida' then 'Encomenda devolvida a quem enviou'
      when 'cancelada' then 'Cancelada' || coalesce(': ' || new.cancel_reason, '')
      else null end);
  end if;
  return null;
end $$;

-- Aviso ao cliente também na volta e na devolução
create or replace function app.rides_push_trigger()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  t text;
  b text;
begin
  if new.status = old.status then return null; end if;
  t := case new.status
    when 'a_caminho' then 'Entregador a caminho'
    when 'coletado' then 'Encomenda coletada'
    when 'devolvendo' then 'Não deu para entregar'
    when 'finalizada' then 'Encomenda entregue'
    when 'devolvida' then 'Encomenda devolvida'
    when 'cancelada' then 'Encomenda cancelada' else null end;
  if t is null then return null; end if;
  b := case new.status
    when 'a_caminho' then 'Ele vai até ' || coalesce(new.pickup->>'neighborhood', 'a coleta') || ' buscar.'
    when 'coletado' then 'Está indo para ' || coalesce(new.dropoff->>'neighborhood', 'a entrega') || '.'
    when 'devolvendo' then 'O entregador está voltando com o item para a coleta.'
    when 'finalizada' then 'Tudo certo. Conte como foi.'
    when 'devolvida' then 'O item voltou para a coleta.'
    else coalesce(new.cancel_reason, 'Toque para ver.') end;
  if app.push_enqueue(new.city_id, new.customer_id, 'cliente', 'encomenda', t, b,
       jsonb_build_object('url', '/encomenda/' || new.id), 'encomenda:' || new.id || ':' || new.status, now() + interval '2 hours') then
    perform app.push_kick();
  end if;
  return null;
exception when others then
  return null;
end $$;

-- A central também confirma a devolução (entregador sem sinal, por exemplo)
create function public.city_finish_return(ride uuid, note text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.rides;
begin
  select * into r from public.rides x where x.id = ride for update;
  if r.id is null or not app.is_city_staff(r.city_id) then raise exception 'Encomenda não encontrada'; end if;
  if r.status <> 'devolvendo' then raise exception 'Esta encomenda não está voltando'; end if;
  if length(trim(coalesce(note, ''))) < 3 then raise exception 'Diga como foi confirmado'; end if;
  perform app.as_server();
  update public.rides set status = 'devolvida', returned_at = now(), finished_at = now(), updated_at = now() where id = r.id returning * into r;
  insert into public.ride_events (ride_id, city_id, status, by_profile, note)
  values (r.id, r.city_id, 'devolvida', (select auth.uid()), 'Central confirmou a devolução: ' || left(trim(note), 150));
  perform app.ride_wallet(r);
end $$;
revoke all on function public.city_finish_return(uuid, text) from public, anon;
grant execute on function public.city_finish_return(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Detalhe com espera, volta e imprevisto
-- ---------------------------------------------------------------------------
create or replace function app.ride_detail_extra(r public.rides)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('wait_cents', r.wait_cents, 'return_cents', r.return_cents, 'problem', r.problem,
    'returned_at', r.returned_at, 'total_cents', r.price_cents + r.extra_cents,
    'wait_free_minutes', (select s.wait_free_minutes from public.ride_settings s where s.city_id = r.city_id and s.kind = r.kind),
    'wait_per_minute_cents', (select s.wait_per_minute_cents from public.ride_settings s where s.city_id = r.city_id and s.kind = r.kind),
    'return_bp', (select s.return_bp from public.ride_settings s where s.city_id = r.city_id and s.kind = r.kind));
$$;
revoke all on function app.ride_detail_extra(public.rides) from public, anon, authenticated;

alter function public.ride_detail(uuid) rename to ride_detail_base;
revoke all on function public.ride_detail_base(uuid) from public, anon, authenticated;
create function public.ride_detail(ride uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  base jsonb := public.ride_detail_base(ride);
begin
  return base || app.ride_detail_extra((select r from public.rides r where r.id = ride));
end $$;
revoke all on function public.ride_detail(uuid) from public, anon;
grant execute on function public.ride_detail(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Link para acompanhar sem login (para quem vai receber)
-- ---------------------------------------------------------------------------
create table public.ride_track_links (
  ride_id uuid primary key references public.rides (id) on delete cascade,
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index ride_track_links_created_by_idx on public.ride_track_links (created_by);
alter table public.ride_track_links enable row level security;
alter table public.ride_track_links force row level security;
revoke all on public.ride_track_links from anon, authenticated;

create function public.ride_track_link(ride uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  r public.rides;
  tk text;
begin
  select * into r from public.rides x where x.id = ride;
  if r.id is null or uid is null or not (r.customer_id = uid or app.is_city_staff(r.city_id)) then
    raise exception 'Encomenda não encontrada';
  end if;
  insert into public.ride_track_links (ride_id, created_by) values (r.id, uid) on conflict (ride_id) do nothing;
  select l.token into tk from public.ride_track_links l where l.ride_id = r.id;
  return tk;
end $$;
revoke all on function public.ride_track_link(uuid) from public, anon;
grant execute on function public.ride_track_link(uuid) to authenticated;

-- Só o andamento: bairros, primeiro nome e moto do entregador e onde ele está enquanto anda.
-- Vale até 12 horas depois de terminar e no máximo 3 dias.
create function public.track_ride(token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  r public.rides;
  pa public.partners;
  pp public.profiles;
  moving boolean;
begin
  if token is null or token !~ '^[0-9a-f]{64}$' then return null; end if;
  select x.* into r from public.ride_track_links l join public.rides x on x.id = l.ride_id where l.token = track_ride.token;
  if r.id is null then return null; end if;
  if r.created_at < now() - interval '3 days' or coalesce(r.finished_at, r.cancelled_at) < now() - interval '12 hours' then
    return jsonb_build_object('expired', true);
  end if;
  select * into pa from public.partners x where x.id = r.partner_id;
  select * into pp from public.profiles x where x.id = r.partner_id;
  moving := r.status in ('a_caminho', 'coletado', 'devolvendo');
  return jsonb_build_object(
    'number', r.number, 'kind', r.kind, 'mode', r.mode, 'status', r.status,
    'pickup', r.pickup->>'neighborhood', 'dropoff', r.dropoff->>'neighborhood',
    'description', r.package->>'description', 'contact', split_part(coalesce(r.contact_name, ''), ' ', 1),
    'partner', case when pa.id is not null then jsonb_build_object('name', split_part(coalesce(pp.full_name, 'Entregador'), ' ', 1),
      'vehicle_model', pa.vehicle_model, 'plate', pa.plate,
      'lat', case when moving then app.lat(pa.position) end, 'lng', case when moving then app.lng(pa.position) end) end,
    'events', (select coalesce(jsonb_agg(jsonb_build_object('status', e.status, 'note', e.note, 'at', e.at) order by e.at, e.id), '[]')
               from public.ride_events e where e.ride_id = r.id));
end $$;
revoke all on function public.track_ride(text) from public;
grant execute on function public.track_ride(text) to anon, authenticated;
