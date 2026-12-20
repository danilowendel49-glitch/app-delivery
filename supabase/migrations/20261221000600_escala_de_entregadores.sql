-- Escala de entregadores (Danilo, 20/12). Serve para organizar: no interior a operação roda com poucos
-- entregadores, então a cidade abre vagas por dia e horário para não sobrar nem faltar gente.
--  * A cidade define quantos entregadores precisa em cada turno.
--  * O entregador escolhe os turnos que quer.
--  * Ele confirma até 2 horas antes do início. Não confirmou: a vaga abre para outro.
--  * No horário de um turno, a oferta automática só vai para quem está confirmado nele.
--    Horário sem turno cadastrado continua como antes (qualquer entregador online).
-- A confirmação abre 24 horas antes do turno (escolha de construção). Quem pega uma vaga faltando
-- menos de 2 horas já entra confirmado. A central continua podendo passar um pedido na mão.

create table public.shift_slots (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  capacity integer not null check (capacity between 1 and 200),
  note text check (note is null or char_length(note) <= 120),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at and ends_at - starts_at <= interval '16 hours'),
  unique (city_id, starts_at, ends_at)
);
create index shift_slots_city_time on public.shift_slots (city_id, starts_at);

create table public.shift_signups (
  id uuid primary key default gen_random_uuid(),
  slot_id uuid not null references public.shift_slots (id) on delete cascade,
  city_id uuid not null references public.cities (id),
  partner_id uuid not null references public.partners (id),
  status text not null default 'reservado' check (status in ('reservado', 'confirmado', 'liberado', 'cancelado')),
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  released_at timestamptz,
  unique (slot_id, partner_id)
);
create index shift_signups_partner on public.shift_signups (partner_id, status);

alter table public.shift_slots enable row level security;
alter table public.shift_signups enable row level security;

-- A equipe da cidade monta a escala; o entregador aprovado da cidade vê as vagas.
create policy shift_slots_select on public.shift_slots for select to authenticated
  using (app.is_city_staff(city_id) or exists (
    select 1 from public.partners p where p.id = (select auth.uid()) and p.city_id = shift_slots.city_id and p.status = 'aprovado'));
create policy shift_slots_insert on public.shift_slots for insert to authenticated with check (app.is_city_staff(city_id));
create policy shift_slots_update on public.shift_slots for update to authenticated
  using (app.is_city_staff(city_id)) with check (app.is_city_staff(city_id));
create policy shift_slots_delete on public.shift_slots for delete to authenticated using (app.is_city_staff(city_id));
-- As escolhas mudam só pelas funções abaixo; cada um vê as suas e a cidade vê todas.
create policy shift_signups_select on public.shift_signups for select to authenticated
  using (partner_id = (select auth.uid()) or app.is_city_staff(city_id));
grant select, insert, update, delete on public.shift_slots to authenticated;
revoke insert, update, delete on public.shift_signups from anon, authenticated;
grant select on public.shift_signups to authenticated;

create function app.shift_taken(slot uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.shift_signups s where s.slot_id = slot and s.status in ('reservado', 'confirmado');
$$;
revoke all on function app.shift_taken(uuid) from public, anon, authenticated;

-- O entregador pega uma vaga
create function public.partner_shift_take(slot_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  me public.partners := app.me_partner();
  sl public.shift_slots;
  st text;
begin
  if me.status <> 'aprovado' then raise exception 'Seu cadastro ainda não foi aprovado'; end if;
  select * into sl from public.shift_slots where id = partner_shift_take.slot_id for update;
  if sl.id is null or sl.city_id <> me.city_id then raise exception 'Turno não encontrado'; end if;
  if sl.ends_at <= now() then raise exception 'Esse turno já acabou'; end if;
  if exists (select 1 from public.shift_signups s where s.slot_id = sl.id and s.partner_id = me.id and s.status in ('reservado', 'confirmado')) then
    raise exception 'Você já está nesse turno';
  end if;
  if app.shift_taken(sl.id) >= sl.capacity then raise exception 'As vagas desse turno acabaram'; end if;
  -- faltando menos de 2 horas, a vaga já entra confirmada
  st := case when sl.starts_at - interval '2 hours' <= now() then 'confirmado' else 'reservado' end;
  insert into public.shift_signups (slot_id, city_id, partner_id, status, confirmed_at)
  values (sl.id, sl.city_id, me.id, st, case when st = 'confirmado' then now() end)
  on conflict on constraint shift_signups_slot_id_partner_id_key do update
    set status = excluded.status, confirmed_at = excluded.confirmed_at, released_at = null, created_at = now();
  return st;
end $$;

-- O entregador confirma (de 24 horas até 2 horas antes do início)
create function public.partner_shift_confirm(slot_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me public.partners := app.me_partner();
  sl public.shift_slots;
  sg public.shift_signups;
begin
  select * into sl from public.shift_slots where id = partner_shift_confirm.slot_id;
  select * into sg from public.shift_signups s where s.slot_id = partner_shift_confirm.slot_id and s.partner_id = me.id for update;
  if sl.id is null or sg.id is null then raise exception 'Você não está nesse turno'; end if;
  if sg.status = 'confirmado' then return; end if;
  if sg.status <> 'reservado' then raise exception 'Sua vaga nesse turno foi liberada'; end if;
  if now() < sl.starts_at - interval '24 hours' then raise exception 'A confirmação abre 24 horas antes do turno'; end if;
  if now() > sl.starts_at - interval '2 hours' then raise exception 'O prazo para confirmar acabou 2 horas antes do turno'; end if;
  update public.shift_signups set status = 'confirmado', confirmed_at = now() where id = sg.id;
end $$;

-- O entregador desiste antes de o turno começar: a vaga volta
create function public.partner_shift_cancel(slot_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me public.partners := app.me_partner();
  sl public.shift_slots;
begin
  select * into sl from public.shift_slots where id = partner_shift_cancel.slot_id;
  if sl.id is null then raise exception 'Turno não encontrado'; end if;
  if sl.starts_at <= now() then raise exception 'O turno já começou'; end if;
  update public.shift_signups s set status = 'cancelado', released_at = now()
  where s.slot_id = sl.id and s.partner_id = me.id and s.status in ('reservado', 'confirmado');
  if not found then raise exception 'Você não está nesse turno'; end if;
end $$;

-- Roda a cada 5 minutos: quem não confirmou até 2 horas antes perde a vaga
create function app.run_shift_release(at_time timestamptz default now())
returns integer language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.shift_signups s set status = 'liberado', released_at = at_time
  from public.shift_slots sl
  where sl.id = s.slot_id and s.status = 'reservado' and sl.starts_at - interval '2 hours' <= at_time;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function app.run_shift_release(timestamptz) from public, anon, authenticated;
select cron.schedule('escala-liberar-vagas', '*/5 * * * *', 'select app.run_shift_release()');

-- Está liberado para receber oferta agora? Sem turno neste horário, sim. Com turno, só quem confirmou.
create function app.partner_on_shift(pid uuid, city uuid, at_time timestamptz default now())
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.shift_slots sl where sl.city_id = city and sl.starts_at <= at_time and sl.ends_at > at_time)
      or exists (select 1 from public.shift_signups s join public.shift_slots sl on sl.id = s.slot_id
                 where s.partner_id = pid and s.status = 'confirmado' and sl.city_id = city
                   and sl.starts_at <= at_time and sl.ends_at > at_time);
$$;
revoke all on function app.partner_on_shift(uuid, uuid, timestamptz) from public, anon, authenticated;

-- O despacho automático passa a respeitar a escala
create or replace function app.partner_can_take(pid uuid, city uuid, n integer)
returns boolean language sql stable set search_path = '' as $$
  select app.partner_active_orders(pid) + n <= app.city_rule(city, 'partner_max_orders', 2)
     and not exists (select 1 from public.dispatch_offers d where d.partner_id = pid and d.responded_at is null)
     and app.partner_on_shift(pid, city);
$$;

-- Turnos para o app do entregador (hoje e os próximos 7 dias)
create function public.partner_shifts()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me public.partners := app.me_partner();
begin
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', sl.id, 'starts_at', sl.starts_at, 'ends_at', sl.ends_at, 'capacity', sl.capacity, 'note', sl.note,
      'taken', app.shift_taken(sl.id),
      'mine', (select s.status from public.shift_signups s where s.slot_id = sl.id and s.partner_id = me.id),
      'confirm_from', sl.starts_at - interval '24 hours', 'confirm_until', sl.starts_at - interval '2 hours') order by sl.starts_at), '[]')
    from public.shift_slots sl
    where sl.city_id = me.city_id and sl.ends_at > now() and sl.starts_at < now() + interval '8 days');
end $$;

-- Escala da cidade para o painel (um intervalo de dias), com quem está em cada turno
create function public.city_shifts(city uuid, from_day date, days integer default 7)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  t0 timestamptz := from_day::timestamp at time zone 'America/Sao_Paulo';
begin
  if not app.is_city_staff(city) then raise exception 'Sem permissão nesta cidade'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', sl.id, 'starts_at', sl.starts_at, 'ends_at', sl.ends_at, 'capacity', sl.capacity, 'note', sl.note,
      'taken', app.shift_taken(sl.id),
      'confirmed', (select count(*) from public.shift_signups s where s.slot_id = sl.id and s.status = 'confirmado'),
      'people', (select coalesce(jsonb_agg(jsonb_build_object('partner_id', s.partner_id, 'name', coalesce(pf.full_name, 'Entregador'), 'status', s.status)
                   order by s.status, pf.full_name), '[]')
                 from public.shift_signups s join public.profiles pf on pf.id = s.partner_id where s.slot_id = sl.id)) order by sl.starts_at), '[]')
    from public.shift_slots sl
    where sl.city_id = city and sl.starts_at >= t0 and sl.starts_at < t0 + make_interval(days => least(greatest(days, 1), 31)));
end $$;

revoke all on function public.partner_shift_take(uuid), public.partner_shift_confirm(uuid), public.partner_shift_cancel(uuid),
  public.partner_shifts(), public.city_shifts(uuid, date, integer) from public, anon;
grant execute on function public.partner_shift_take(uuid), public.partner_shift_confirm(uuid), public.partner_shift_cancel(uuid),
  public.partner_shifts(), public.city_shifts(uuid, date, integer) to authenticated;
