-- Lote 3 da comparação com os apps grandes (26/12): agendar e pedir de novo.
-- Espelha o "Reservar" do Uber e o agendamento da 99/Lalamove:
--   1. Agendar encomenda ou corrida de 30 minutos até 7 dias antes. O preço é o da tabela na hora de chamar
--      (a tela mostra a estimativa de agora). 15 minutos antes, o app faz o pedido sozinho em nome do cliente,
--      pelas mesmas funções de sempre (ride_request e moto_request), e avisa no celular. Se não der
--      (serviço desligado, corrida em andamento), avisa o motivo.
--   2. Pedir de novo: a partir de uma encomenda ou corrida antiga, a tela nova já vem com os mesmos endereços
--      (e o mesmo item, na encomenda).
-- Nada de dinheiro muda: o preço continua saindo da tabela da cidade.

create table public.ride_schedules (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  customer_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('encomenda', 'moto')),
  scheduled_for timestamptz not null,
  args jsonb not null,
  estimate_cents integer not null check (estimate_cents >= 0),
  pickup_neighborhood text,
  dropoff_neighborhood text,
  status text not null default 'agendada' check (status in ('agendada', 'chamada', 'cancelada', 'falhou')),
  ride_id uuid references public.rides (id) on delete set null,
  fail_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ride_schedules_due_idx on public.ride_schedules (scheduled_for) where status = 'agendada';
create index ride_schedules_customer_idx on public.ride_schedules (customer_id, scheduled_for desc);
create index ride_schedules_city_idx on public.ride_schedules (city_id, scheduled_for);
create index ride_schedules_ride_idx on public.ride_schedules (ride_id);
comment on table public.ride_schedules is 'Encomendas e corridas agendadas. Escrita só por funções; o pedido sai 15 min antes pelas funções normais.';
alter table public.ride_schedules enable row level security;
alter table public.ride_schedules force row level security;
revoke all on public.ride_schedules from anon, authenticated;
grant select (id, city_id, customer_id, kind, scheduled_for, estimate_cents, pickup_neighborhood, dropoff_neighborhood,
              status, ride_id, fail_reason, created_at) on public.ride_schedules to authenticated;
create policy ride_schedules_select on public.ride_schedules for select to authenticated
  using (customer_id = (select auth.uid()) or app.is_city_staff(city_id));

-- Agendar: confere o serviço, os endereços e o horário agora; o resto é conferido de novo na hora de chamar
create function public.ride_schedule(kind text, args jsonb, scheduled_for timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  q jsonb;
  a public.addresses;
  b public.addresses;
  pm text := args->>'payment_method';
  clean jsonb;
  new_id uuid;
begin
  if me is null then raise exception 'Faça login primeiro'; end if;
  if kind not in ('encomenda', 'moto') then raise exception 'Serviço desconhecido'; end if;
  if scheduled_for < now() + interval '30 minutes' then raise exception 'Agende com pelo menos 30 minutos de antecedência'; end if;
  if scheduled_for > now() + interval '7 days' then raise exception 'Dá para agendar até 7 dias antes'; end if;
  if pm is null or pm not in ('dinheiro', 'pix_direto') then raise exception 'Forma de pagamento inválida'; end if;
  q := app.ride_check(kind, (args->>'from_address')::uuid, (args->>'to_address')::uuid,
                      case kind when 'moto' then 'P' else coalesce(nullif(args->'package'->>'size', ''), 'P') end);
  if (select count(*) from public.ride_schedules s where s.customer_id = me and s.status = 'agendada') >= 3 then
    raise exception 'Você já tem 3 agendamentos. Cancele um para agendar outro.';
  end if;
  if exists (select 1 from public.ride_schedules s where s.customer_id = me and s.status = 'agendada' and s.kind = ride_schedule.kind
             and abs(extract(epoch from s.scheduled_for - ride_schedule.scheduled_for)) < 30 * 60) then
    raise exception 'Você já tem um agendamento perto desse horário';
  end if;
  if kind = 'encomenda' then
    if coalesce(args->>'mode', '') not in ('enviar', 'buscar') then raise exception 'Escolha enviar ou buscar'; end if;
    if length(trim(coalesce(args->'package'->>'description', ''))) < 3 then raise exception 'Diga o que vai ser levado'; end if;
    if length(trim(coalesce(args->>'contact_name', ''))) < 2 then raise exception 'Informe o nome do contato'; end if;
    clean := jsonb_build_object('mode', args->>'mode', 'from_address', args->>'from_address', 'to_address', args->>'to_address',
      'package', args->'package', 'contact_name', args->>'contact_name', 'contact_phone', args->>'contact_phone',
      'payment_method', pm, 'change_for_cents', args->'change_for_cents', 'notes', args->>'notes');
  else
    clean := jsonb_build_object('from_address', args->>'from_address', 'to_address', args->>'to_address',
      'payment_method', pm, 'change_for_cents', args->'change_for_cents', 'notes', args->>'notes',
      'passenger_name', args->>'passenger_name', 'passenger_phone', args->>'passenger_phone',
      'women_only', coalesce((args->>'women_only')::boolean, false), 'quiet', coalesce((args->>'quiet')::boolean, false));
  end if;
  select * into a from public.addresses x where x.id = (args->>'from_address')::uuid;
  select * into b from public.addresses x where x.id = (args->>'to_address')::uuid;
  insert into public.ride_schedules (city_id, customer_id, kind, scheduled_for, args, estimate_cents, pickup_neighborhood, dropoff_neighborhood)
  values ((q->>'city_id')::uuid, me, kind, date_trunc('minute', scheduled_for), clean, (q->>'price_cents')::int,
          (select n.name from public.neighborhoods n where n.id = a.neighborhood_id),
          (select n.name from public.neighborhoods n where n.id = b.neighborhood_id))
  returning id into new_id;
  return new_id;
end $$;

create function public.ride_schedule_cancel(schedule uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  x public.ride_schedules;
begin
  select * into x from public.ride_schedules s where s.id = schedule for update;
  if x.id is null or x.customer_id is distinct from me then raise exception 'Agendamento não encontrado'; end if;
  if x.status <> 'agendada' then raise exception 'Esse agendamento já foi chamado ou cancelado'; end if;
  update public.ride_schedules set status = 'cancelada', updated_at = now() where id = x.id;
end $$;

create function public.my_ride_schedules()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'scheduled_for', s.scheduled_for,
      'estimate_cents', s.estimate_cents, 'pickup_neighborhood', s.pickup_neighborhood, 'dropoff_neighborhood', s.dropoff_neighborhood,
      'status', s.status, 'ride_id', s.ride_id, 'fail_reason', s.fail_reason,
      'description', s.args->'package'->>'description') order by s.scheduled_for), '[]')
  from public.ride_schedules s
  where s.customer_id = (select auth.uid())
    and (s.status = 'agendada' or s.scheduled_for > now() - interval '1 day');
$$;

-- A central vê o que está agendado na cidade (sem telefone)
create function public.city_ride_schedules(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_city_staff(city) then raise exception 'Sem acesso a esta cidade'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'scheduled_for', s.scheduled_for,
      'estimate_cents', s.estimate_cents, 'pickup_neighborhood', s.pickup_neighborhood, 'dropoff_neighborhood', s.dropoff_neighborhood,
      'status', s.status, 'customer', (select split_part(p.full_name, ' ', 1) from public.profiles p where p.id = s.customer_id))
      order by s.scheduled_for)
    from public.ride_schedules s
    where s.city_id = city and s.status = 'agendada'), '[]');
end $$;

-- A cada minuto: chama o que vence em 15 minutos, em nome do cliente, pelas funções normais
create function app.run_ride_schedules()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  x public.ride_schedules;
  a jsonb;
  q jsonb;
  rid uuid;
  n int := 0;
  claims text := current_setting('request.jwt.claims', true);
begin
  for x in
    select * from public.ride_schedules s
    where s.status = 'agendada' and s.scheduled_for <= now() + interval '15 minutes'
    order by s.scheduled_for
    for update skip locked
  loop
    a := x.args;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', x.customer_id, 'role', 'authenticated')::text, true);
      q := app.ride_check(x.kind, (a->>'from_address')::uuid, (a->>'to_address')::uuid,
                          case x.kind when 'moto' then 'P' else coalesce(nullif(a->'package'->>'size', ''), 'P') end);
      if x.kind = 'encomenda' then
        rid := public.ride_request('encomenda', a->>'mode', (a->>'from_address')::uuid, (a->>'to_address')::uuid,
          a->'package', a->>'contact_name', a->>'contact_phone', a->>'payment_method', (q->>'price_cents')::int,
          nullif(a->>'change_for_cents', '')::int, a->>'notes');
      else
        rid := public.moto_request((a->>'from_address')::uuid, (a->>'to_address')::uuid, a->>'payment_method', (q->>'price_cents')::int,
          nullif(a->>'change_for_cents', '')::int, a->>'notes', a->>'passenger_name', a->>'passenger_phone',
          coalesce((a->>'women_only')::boolean, false), coalesce((a->>'quiet')::boolean, false));
      end if;
      perform set_config('request.jwt.claims', coalesce(claims, ''), true);
      update public.ride_schedules set status = 'chamada', ride_id = rid, updated_at = now() where id = x.id;
      insert into public.ride_events (ride_id, city_id, status, by_profile, note)
      values (rid, x.city_id, 'procurando', null, 'Pedido agendado para ' || to_char(x.scheduled_for at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI'));
      begin
        if app.push_enqueue(x.city_id, x.customer_id, 'cliente', 'encomenda',
             case x.kind when 'moto' then 'Chamando seu mototáxi agendado' else 'Chamando o entregador da sua encomenda agendada' end,
             'Preço de agora: R$ ' || replace(to_char((q->>'price_cents')::int / 100.0, 'FM999990.00'), '.', ',') || '. Toque para acompanhar.',
             jsonb_build_object('url', '/encomenda/' || rid), 'agendada:' || x.id, x.scheduled_for + interval '1 hour') then
          perform app.push_kick();
        end if;
      exception when others then null;
      end;
      n := n + 1;
    exception when others then
      perform set_config('request.jwt.claims', coalesce(claims, ''), true);
      update public.ride_schedules set status = 'falhou', fail_reason = left(sqlerrm, 200), updated_at = now() where id = x.id;
      begin
        if app.push_enqueue(x.city_id, x.customer_id, 'cliente', 'encomenda',
             case x.kind when 'moto' then 'Não deu para chamar seu mototáxi agendado' else 'Não deu para chamar sua encomenda agendada' end,
             left(sqlerrm, 160), jsonb_build_object('url', case x.kind when 'moto' then '/moto/nova' else '/encomenda/nova' end),
             'agendada:' || x.id, x.scheduled_for + interval '1 hour') then
          perform app.push_kick();
        end if;
      exception when others then null;
      end;
    end;
  end loop;
  return n;
end $$;
revoke all on function app.run_ride_schedules() from public, anon, authenticated;

select cron.schedule('encomendas-agendadas', '* * * * *', 'select app.run_ride_schedules()');

-- Pedir de novo: acha os endereços salvos do cliente nos mesmos pontos e devolve o que preencher
create function public.ride_repeat(ride uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  r public.rides;
begin
  select * into r from public.rides x where x.id = ride;
  if r.id is null or r.customer_id is distinct from me then raise exception 'Pedido não encontrado'; end if;
  return jsonb_build_object('kind', r.kind, 'mode', r.mode,
    'from_address', (select a.id from public.addresses a where a.profile_id = me and a.city_id = r.city_id
                       and r.pickup_point is not null and app.address_point(a) is not null
                       and extensions.st_dwithin(app.address_point(a), r.pickup_point, 25)
                     order by extensions.st_distance(app.address_point(a), r.pickup_point) limit 1),
    'to_address', (select a.id from public.addresses a where a.profile_id = me and a.city_id = r.city_id
                     and r.dropoff_point is not null and app.address_point(a) is not null
                     and extensions.st_dwithin(app.address_point(a), r.dropoff_point, 25)
                   order by extensions.st_distance(app.address_point(a), r.dropoff_point) limit 1),
    'package', case when r.kind = 'encomenda' then jsonb_build_object('description', r.package->>'description',
       'size', r.package->>'size', 'category', r.package->>'category') end,
    'contact_name', case when r.kind = 'encomenda' then r.contact_name end,
    'contact_phone', case when r.kind = 'encomenda' then r.contact_phone end,
    'payment_method', r.payment_method);
end $$;

revoke all on function public.ride_schedule(text, jsonb, timestamptz) from public, anon;
grant execute on function public.ride_schedule(text, jsonb, timestamptz) to authenticated;
revoke all on function public.ride_schedule_cancel(uuid) from public, anon;
grant execute on function public.ride_schedule_cancel(uuid) to authenticated;
revoke all on function public.my_ride_schedules() from public, anon;
grant execute on function public.my_ride_schedules() to authenticated;
revoke all on function public.city_ride_schedules(uuid) from public, anon;
grant execute on function public.city_ride_schedules(uuid) to authenticated;
revoke all on function public.ride_repeat(uuid) from public, anon;
grant execute on function public.ride_repeat(uuid) to authenticated;
