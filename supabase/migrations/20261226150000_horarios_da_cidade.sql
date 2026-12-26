-- Horário de funcionamento da cidade e controle da central sobre abrir e fechar lojas (26/12, pedido do Danilo).
--
-- 1. Horário da cidade (city_hours): cada cidade coordena o próprio horário, por dia da semana, independente
--    das outras (ex.: Orizona seg–sáb 08:00–23:00, domingo 10:00–23:00). Fora dele nenhuma loja da cidade recebe
--    pedido, nem agendado. Cidade sem horário cadastrado funciona o dia todo (como antes).
-- 2. Datas especiais (special_hours): feriado ou evento com horário especial ou "fechado o dia todo", para a
--    cidade inteira ou para uma loja. Trocam o horário normal só naquele dia.
-- 3. Fechada pela central (stores.city_closed_until): a central fecha a loja por um tempo, até o fim do dia ou
--    até ela mesma reabrir. Enquanto valer, o botão da loja não reabre.
-- 4. Fechamento automático: a loja que deixa passar pedidos seguidos sem aceitar (cities.rules.auto_close_missed,
--    padrão 2, 0 desliga) tem o botão desligado sozinho. A própria loja pode religar quando voltar.
-- 5. Histórico (store_open_log): toda abertura e fechamento, quem fez e por quê.
-- Nenhuma regra de dinheiro muda aqui.

-- ------------------------------------------------------------------------------------------------ 1. horário da cidade
create table public.city_hours (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  opens_at time not null,
  closes_at time not null
);
comment on table public.city_hours is
  'Horário de funcionamento do app na cidade, por dia da semana (0 = domingo). Sem nenhuma linha: o dia todo. Dia sem linha (com outras cadastradas): o app fica fechado nesse dia.';
create index city_hours_city_idx on public.city_hours (city_id, weekday);
alter table public.city_hours enable row level security;
-- Informação pública (o cliente vê "o app abre às 8h"); só se escreve pelas funções abaixo
create policy city_hours_select on public.city_hours for select to anon, authenticated using (true);
revoke insert, update, delete on public.city_hours from anon, authenticated;

-- ------------------------------------------------------------------------------------------------ 2. datas especiais
create table public.special_hours (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id) on delete cascade,
  store_id uuid references public.stores (id) on delete cascade,
  day date not null,
  closed boolean not null default true,
  opens_at time,
  closes_at time,
  note text check (note is null or length(note) <= 80),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  check (closed or (opens_at is not null and closes_at is not null))
);
comment on table public.special_hours is
  'Feriado ou evento: horário especial ou fechado o dia todo. store_id nulo vale para a cidade inteira.';
create unique index special_hours_unique on public.special_hours (city_id, coalesce(store_id, '00000000-0000-0000-0000-000000000000'), day);
alter table public.special_hours enable row level security;
create policy special_hours_select on public.special_hours for select to anon, authenticated using (true);
revoke insert, update, delete on public.special_hours from anon, authenticated;

-- ------------------------------------------------------------------------------------------------ 3. fechada pela central
alter table public.stores
  add column city_closed_until timestamptz,
  add column city_closed_reason text check (city_closed_reason is null or length(city_closed_reason) <= 120),
  add column city_closed_by uuid references public.profiles (id);
comment on column public.stores.city_closed_until is
  'A central fechou a loja até este momento (infinity = até a central reabrir). Só a central e o servidor alteram.';
-- Coluna nova em stores: refaz a lista de colunas reservadas (regra do projeto)
select app.hide_columns('public.stores', array['commission_bp', 'launched_commission_bp', 'unattended_fee_cents',
  'pix_key', 'document', 'gateway_account_id', 'review_note', 'billing_block_prev']);

create function app.stores_city_lock_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (new.city_closed_until is distinct from old.city_closed_until
      or new.city_closed_reason is distinct from old.city_closed_reason
      or new.city_closed_by is distinct from old.city_closed_by)
     and not app.is_server() and not app.is_city_staff(old.city_id) then
    raise exception 'Só a central da cidade fecha ou reabre a loja por aqui';
  end if;
  return new;
end $$;
create trigger stores_city_lock_guard before update on public.stores
  for each row execute function app.stores_city_lock_guard();

-- ------------------------------------------------------------------------------------------------ regra de horário
-- Janelas de um dia. Sem loja: as da cidade (data especial > semana > o dia todo). Com loja: as da loja.
create function app.day_windows(p_city uuid, p_store uuid, p_day date)
returns table (opens_at time, closes_at time) language plpgsql stable security definer set search_path = '' as $$
declare
  sp public.special_hours;
begin
  select * into sp from public.special_hours x
  where x.city_id = p_city and x.day = p_day and x.store_id is not distinct from p_store;
  if sp.id is not null then
    if not sp.closed then
      opens_at := sp.opens_at; closes_at := sp.closes_at; return next;
    end if;
    return;
  end if;
  if p_store is null then
    if not exists (select 1 from public.city_hours h where h.city_id = p_city) then
      opens_at := '00:00'; closes_at := '00:00'; return next;  -- 00:00 às 00:00 = o dia todo
      return;
    end if;
    return query select h.opens_at, h.closes_at from public.city_hours h
      where h.city_id = p_city and h.weekday = extract(dow from p_day)::int;
  else
    return query select h.opens_at, h.closes_at from public.store_hours h
      where h.store_id = p_store and h.weekday = extract(dow from p_day)::int;
  end if;
end $$;
revoke all on function app.day_windows(uuid, uuid, date) from public, anon, authenticated;

-- Dentro de alguma janela? Janela que passa da meia-noite (abre >= fecha) continua na madrugada seguinte.
create function app.windows_open(p_city uuid, p_store uuid, at_time timestamptz)
returns boolean language sql stable security definer set search_path = '' as $$
  with c as (select (at_time at time zone coalesce(ci.time_zone, 'America/Sao_Paulo')) as local
             from public.cities ci where ci.id = p_city)
  select coalesce((select
    exists (select 1 from app.day_windows(p_city, p_store, c.local::date) w
            where (w.opens_at < w.closes_at and c.local::time >= w.opens_at and c.local::time < w.closes_at)
               or (w.opens_at >= w.closes_at and c.local::time >= w.opens_at))
    or exists (select 1 from app.day_windows(p_city, p_store, c.local::date - 1) w
            where w.opens_at > w.closes_at and c.local::time < w.closes_at)
  from c), false);
$$;
revoke all on function app.windows_open(uuid, uuid, timestamptz) from public, anon, authenticated;

create function app.city_open_at(p_city uuid, at_time timestamptz default now())
returns boolean language sql stable security definer set search_path = '' as $$
  select app.windows_open(p_city, null, at_time);
$$;
revoke all on function app.city_open_at(uuid, timestamptz) from public, anon, authenticated;

-- A loja deveria estar aberta agora pelo horário? (horário da cidade E da loja, com as datas especiais;
-- não olha o botão, a pausa nem a central). Usada também para aceitar pedido agendado.
create or replace function app.store_scheduled_open(s uuid, at_time timestamptz default now())
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select app.windows_open(st.city_id, null, at_time) and app.windows_open(st.city_id, st.id, at_time)
                   from public.stores st where st.id = s), false);
$$;
revoke all on function app.store_scheduled_open(uuid, timestamptz) from public, anon, authenticated;

-- Por que a loja está (ou não) recebendo pedido agora. A ordem é a que a central precisa ver primeiro.
create function app.store_open_state(s uuid, at_time timestamptz default now())
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select case
      when st.status <> 'ativa' then 'inativa'
      when st.city_closed_until is not null and st.city_closed_until > at_time then 'fechada_central'
      when not app.windows_open(st.city_id, null, at_time) then 'cidade_fechada'
      when not app.windows_open(st.city_id, st.id, at_time) then 'fora_do_horario'
      when not st.is_open then 'botao_desligado'
      when st.paused_until is not null and st.paused_until > at_time then 'pausada'
      else 'aberta' end
    from public.stores st where st.id = s), 'inativa');
$$;
revoke all on function app.store_open_state(uuid, timestamptz) from public, anon, authenticated;

-- Mesma assinatura de antes (todos os pedidos passam por aqui): agora com o horário da cidade e a central
create or replace function app.store_open_now(s uuid, at_time timestamptz default now())
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select st.is_open
      and (st.paused_until is null or st.paused_until <= at_time)
      and (st.city_closed_until is null or st.city_closed_until <= at_time)
      and app.store_scheduled_open(s, at_time)
    from public.stores st where st.id = s), false);
$$;

-- Para os apps: quem está aberto agora, na conta do servidor (antes cada app fazia a conta sozinho)
create function public.store_open_states(store_ids uuid[])
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'open', app.store_open_state(s.id) = 'aberta',
           'state', case when app.store_open_state(s.id) in ('fechada_central', 'botao_desligado', 'pausada') then 'fechada'
                         else app.store_open_state(s.id) end)), '[]')
  from public.stores s where s.id = any (store_ids[1:500]);
$$;
revoke all on function public.store_open_states(uuid[]) from public;
grant execute on function public.store_open_states(uuid[]) to anon, authenticated;

-- Para o app do cliente: a cidade está funcionando agora? E quando abre de novo hoje?
create function public.city_open_now(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  local timestamp := now() at time zone coalesce((select c.time_zone from public.cities c where c.id = city), 'America/Sao_Paulo');
  nxt time;
begin
  if app.city_open_at(city) then
    return jsonb_build_object('open', true);
  end if;
  select min(w.opens_at) into nxt from app.day_windows(city, null, local::date) w where w.opens_at > local::time;
  return jsonb_build_object('open', false, 'opens_today_at', to_char(nxt, 'HH24:MI'));
end $$;
revoke all on function public.city_open_now(uuid) from public;
grant execute on function public.city_open_now(uuid) to anon, authenticated;

-- ------------------------------------------------------------------------------------------------ 5. histórico
create table public.store_open_log (
  id bigint generated always as identity primary key,
  city_id uuid not null references public.cities (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  at timestamptz not null default now(),
  action text not null check (action in ('abriu', 'fechou', 'pausou', 'central_fechou', 'central_reabriu', 'fechou_sozinha')),
  actor_id uuid,
  who text not null check (who in ('loja', 'central', 'sistema')),
  reason text,
  until timestamptz
);
comment on table public.store_open_log is 'Toda abertura e fechamento de loja: quem fez (loja, central ou o sistema) e por quê.';
create index store_open_log_city_idx on public.store_open_log (city_id, at desc);
create index store_open_log_store_idx on public.store_open_log (store_id, at desc);
alter table public.store_open_log enable row level security;
create policy store_open_log_select on public.store_open_log for select to authenticated
  using (app.is_city_staff(city_id) or app.is_store_staff(store_id));
revoke insert, update, delete on public.store_open_log from anon, authenticated;

create function app.stores_open_log()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  who text := case when nullif(current_setting('app.open_by', true), '') is not null then current_setting('app.open_by', true)
                   when app.is_server() then 'sistema'
                   when app.is_city_staff(new.city_id) and not app.is_store_staff(new.id) then 'central'
                   else 'loja' end;
  why text := nullif(current_setting('app.open_reason', true), '');
  act text;
begin
  if new.city_closed_until is distinct from old.city_closed_until then
    act := case when new.city_closed_until is not null and new.city_closed_until > now() then 'central_fechou' else 'central_reabriu' end;
    insert into public.store_open_log (city_id, store_id, action, actor_id, who, reason, until)
    values (new.city_id, new.id, act, (select auth.uid()), 'central', coalesce(new.city_closed_reason, why),
            case when act = 'central_fechou' then new.city_closed_until end);
  end if;
  if new.is_open is distinct from old.is_open then
    act := case when new.is_open then 'abriu' when who = 'sistema' then 'fechou_sozinha' else 'fechou' end;
    insert into public.store_open_log (city_id, store_id, action, actor_id, who, reason)
    values (new.city_id, new.id, act, (select auth.uid()), who,
            coalesce(why, case when new.status = 'bloqueada' and old.status <> 'bloqueada' then 'Loja bloqueada' end));
  elsif new.paused_until is distinct from old.paused_until and new.paused_until is not null and new.paused_until > now() then
    insert into public.store_open_log (city_id, store_id, action, actor_id, who, reason, until)
    values (new.city_id, new.id, 'pausou', (select auth.uid()), who,
            coalesce(why, case when new.kitchen_auto_kind = 'pausa' and new.kitchen_auto_at is distinct from old.kitchen_auto_at
                               then 'Cozinha cheia' end), new.paused_until);
  end if;
  return new;
end $$;
create trigger stores_open_log after update of is_open, paused_until, city_closed_until on public.stores
  for each row execute function app.stores_open_log();

-- ------------------------------------------------------------------------------------------------ funções da central
-- Salva o horário da cidade inteiro (substitui). Lista vazia = sem horário (o dia todo). Só o franqueado.
create function public.city_save_hours(city uuid, hours jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  h jsonb;
begin
  if not app.is_city_admin(city) then
    raise exception 'Só o franqueado muda o horário da cidade';
  end if;
  if jsonb_typeof(coalesce(hours, '[]')) <> 'array' or jsonb_array_length(coalesce(hours, '[]')) > 21 then
    raise exception 'Horário inválido';
  end if;
  for h in select * from jsonb_array_elements(coalesce(hours, '[]')) loop
    if (h->>'weekday')::int not between 0 and 6 or (h->>'opens_at') is null or (h->>'closes_at') is null then
      raise exception 'Preencha o dia, a hora de abrir e a de fechar';
    end if;
    if (h->>'opens_at')::time = (h->>'closes_at')::time and (h->>'opens_at')::time <> '00:00' then
      raise exception 'A hora de abrir e a de fechar não podem ser iguais';
    end if;
  end loop;
  delete from public.city_hours where city_id = city;
  insert into public.city_hours (city_id, weekday, opens_at, closes_at)
  select city, (j.h->>'weekday')::int, (j.h->>'opens_at')::time, (j.h->>'closes_at')::time
  from jsonb_array_elements(coalesce(hours, '[]')) as j(h);
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, after)
  values (city, (select auth.uid()), 'city_hours', city::text, 'horario_da_cidade', coalesce(hours, '[]'));
end $$;
revoke all on function public.city_save_hours(uuid, jsonb) from public, anon;
grant execute on function public.city_save_hours(uuid, jsonb) to authenticated;

-- Data especial da cidade (store nulo) ou de uma loja. Franqueado para a cidade; central para uma loja.
create function public.city_save_special(city uuid, day date, closed boolean, opens_at time default null,
  closes_at time default null, note text default null, store uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  sid uuid;
begin
  if store is null and not app.is_city_admin(city) then
    raise exception 'Só o franqueado muda o horário da cidade';
  end if;
  if store is not null and not (app.is_city_staff(city) and app.store_city(store) = city) then
    raise exception 'Sem acesso a esta loja';
  end if;
  if day < app.sp_day(now()) or day > app.sp_day(now()) + 400 then
    raise exception 'Escolha uma data de hoje até um ano para a frente';
  end if;
  if not closed and (opens_at is null or closes_at is null or opens_at = closes_at) then
    raise exception 'Informe a hora de abrir e a de fechar';
  end if;
  insert into public.special_hours (city_id, store_id, day, closed, opens_at, closes_at, note, created_by)
  values (city, store, day, closed, case when closed then null else opens_at end, case when closed then null else closes_at end,
          nullif(btrim(note), ''), (select auth.uid()))
  on conflict (city_id, coalesce(store_id, '00000000-0000-0000-0000-000000000000'), day) do update
    set closed = excluded.closed, opens_at = excluded.opens_at, closes_at = excluded.closes_at, note = excluded.note,
        created_by = excluded.created_by, created_at = now()
  returning id into sid;
  return sid;
end $$;
revoke all on function public.city_save_special(uuid, date, boolean, time, time, text, uuid) from public, anon;
grant execute on function public.city_save_special(uuid, date, boolean, time, time, text, uuid) to authenticated;

create function public.city_remove_special(special uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  sp public.special_hours;
begin
  select * into sp from public.special_hours x where x.id = special;
  if sp.id is null or not app.is_city_staff(sp.city_id) or (sp.store_id is null and not app.is_city_admin(sp.city_id)) then
    raise exception 'Data não encontrada';
  end if;
  delete from public.special_hours where id = special;
end $$;
revoke all on function public.city_remove_special(uuid) from public, anon;
grant execute on function public.city_remove_special(uuid) to authenticated;

-- Fim do dia de operação: 5h da manhã seguinte no fuso da cidade (pega quem fecha depois da meia-noite)
create function app.city_day_end(city uuid, at_time timestamptz default now())
returns timestamptz language sql stable security definer set search_path = '' as $$
  select ((((at_time at time zone tz) - interval '5 hours')::date + 1)::timestamp + interval '5 hours') at time zone tz
  from (select coalesce((select c.time_zone from public.cities c where c.id = city), 'America/Sao_Paulo') as tz) z;
$$;
revoke all on function app.city_day_end(uuid, timestamptz) from public, anon, authenticated;

-- A central fecha a loja. minutes: 1 a 720; nulo = até o fim do dia; 0 = até a central reabrir.
create function public.city_close_store(store uuid, minutes integer default null, reason text default null)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  c uuid := app.store_city(store);
  until_at timestamptz;
begin
  if c is null or not app.is_city_staff(c) then
    raise exception 'Sem acesso a esta loja';
  end if;
  if minutes is not null and (minutes < 0 or minutes > 720) then
    raise exception 'Escolha até 12 horas';
  end if;
  if reason is not null and length(btrim(reason)) > 120 then
    raise exception 'Motivo muito longo (até 120 letras)';
  end if;
  until_at := case when minutes is null then app.city_day_end(c) when minutes = 0 then 'infinity'::timestamptz
                   else now() + make_interval(mins => minutes) end;
  update public.stores set city_closed_until = until_at, city_closed_reason = nullif(btrim(reason), ''),
    city_closed_by = (select auth.uid())
  where id = store;
  return until_at;
end $$;
revoke all on function public.city_close_store(uuid, integer, text) from public, anon;
grant execute on function public.city_close_store(uuid, integer, text) to authenticated;

-- A central reabre: tira o fechamento dela e, com switch_on, liga também o botão da loja
create function public.city_reopen_store(store uuid, switch_on boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c uuid := app.store_city(store);
begin
  if c is null or not app.is_city_staff(c) then
    raise exception 'Sem acesso a esta loja';
  end if;
  perform set_config('app.open_by', 'central', true);
  update public.stores set city_closed_until = null, city_closed_reason = null, city_closed_by = null,
    is_open = case when switch_on and status = 'ativa' then true else is_open end,
    paused_until = case when switch_on then null else paused_until end
  where id = store;
  perform set_config('app.open_by', '', true);
end $$;
revoke all on function public.city_reopen_store(uuid, boolean) from public, anon;
grant execute on function public.city_reopen_store(uuid, boolean) to authenticated;

-- Horário da loja salvo pela central (substitui). Vale o mesmo formato do horário da cidade.
create function public.city_save_store_hours(store uuid, hours jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c uuid := app.store_city(store);
  h jsonb;
begin
  if c is null or not app.is_city_staff(c) then
    raise exception 'Sem acesso a esta loja';
  end if;
  if jsonb_typeof(coalesce(hours, '[]')) <> 'array' or jsonb_array_length(coalesce(hours, '[]')) > 21 then
    raise exception 'Horário inválido';
  end if;
  for h in select * from jsonb_array_elements(coalesce(hours, '[]')) loop
    if (h->>'weekday')::int not between 0 and 6 or (h->>'opens_at') is null or (h->>'closes_at') is null
       or ((h->>'opens_at')::time = (h->>'closes_at')::time and (h->>'opens_at')::time <> '00:00') then
      raise exception 'Preencha a hora de abrir e a de fechar (diferentes) em todos os períodos';
    end if;
  end loop;
  delete from public.store_hours where store_id = store;
  insert into public.store_hours (store_id, weekday, opens_at, closes_at)
  select store, (j.h->>'weekday')::int, (j.h->>'opens_at')::time, (j.h->>'closes_at')::time
  from jsonb_array_elements(coalesce(hours, '[]')) as j(h);
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, after)
  values (c, (select auth.uid()), 'store_hours', store::text, 'horario_pela_central', coalesce(hours, '[]'));
end $$;
revoke all on function public.city_save_store_hours(uuid, jsonb) from public, anon;
grant execute on function public.city_save_store_hours(uuid, jsonb) to authenticated;

-- Copia o horário da cidade para as lojas escolhidas (substitui o horário delas). Só o franqueado.
create function public.city_apply_hours_to_stores(city uuid, store_ids uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare
  ids uuid[];
begin
  if not app.is_city_admin(city) then
    raise exception 'Só o franqueado copia o horário da cidade para as lojas';
  end if;
  if not exists (select 1 from public.city_hours h where h.city_id = city) then
    raise exception 'Cadastre primeiro o horário da cidade';
  end if;
  select array_agg(s.id) into ids from public.stores s where s.city_id = city and s.id = any (store_ids);
  if ids is null then return 0; end if;
  delete from public.store_hours where store_id = any (ids);
  insert into public.store_hours (store_id, weekday, opens_at, closes_at)
  select s, h.weekday, h.opens_at, h.closes_at from unnest(ids) s cross join public.city_hours h where h.city_id = city;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, after)
  values (city, (select auth.uid()), 'store_hours', null, 'horario_da_cidade_nas_lojas', jsonb_build_object('stores', ids));
  return array_length(ids, 1);
end $$;
revoke all on function public.city_apply_hours_to_stores(uuid, uuid[]) from public, anon;
grant execute on function public.city_apply_hours_to_stores(uuid, uuid[]) to authenticated;

-- Quadro "Horários e abertura" da central: cada loja agora, o horário de hoje e o histórico
create function public.city_hours_board(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  local timestamp := now() at time zone coalesce((select c.time_zone from public.cities c where c.id = city), 'America/Sao_Paulo');
  today date := local::date;
begin
  if not app.is_city_staff(city) then
    raise exception 'Sem acesso a esta cidade';
  end if;
  return jsonb_build_object(
    'now', now(),
    'city_open', app.city_open_at(city),
    'hours', coalesce((select jsonb_agg(jsonb_build_object('weekday', h.weekday, 'opens_at', to_char(h.opens_at, 'HH24:MI'),
                'closes_at', to_char(h.closes_at, 'HH24:MI')) order by h.weekday, h.opens_at)
              from public.city_hours h where h.city_id = city), '[]'),
    'special', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'day', x.day, 'closed', x.closed,
                'opens_at', to_char(x.opens_at, 'HH24:MI'), 'closes_at', to_char(x.closes_at, 'HH24:MI'), 'note', x.note,
                'store_id', x.store_id, 'store', (select s.name from public.stores s where s.id = x.store_id)) order by x.day)
              from public.special_hours x where x.city_id = city and x.day >= today), '[]'),
    'auto_close_missed', app.city_rule(city, 'auto_close_missed', 2)::int,
    'stores', coalesce((select jsonb_agg(jsonb_build_object(
                'id', s.id, 'name', s.name, 'logo_url', s.logo_url, 'status', s.status, 'is_open', s.is_open,
                'paused_until', s.paused_until, 'state', app.store_open_state(s.id),
                'should_be_open', app.store_scheduled_open(s.id),
                'city_closed_until', case when s.city_closed_until > now() then s.city_closed_until end,
                'city_closed_reason', case when s.city_closed_until > now() then s.city_closed_reason end,
                'today', coalesce((select jsonb_agg(jsonb_build_object('opens_at', to_char(w.opens_at, 'HH24:MI'), 'closes_at', to_char(w.closes_at, 'HH24:MI')) order by w.opens_at)
                          from app.day_windows(city, s.id, today) w), '[]'),
                'hours', coalesce((select jsonb_agg(jsonb_build_object('weekday', h.weekday, 'opens_at', to_char(h.opens_at, 'HH24:MI'),
                          'closes_at', to_char(h.closes_at, 'HH24:MI')) order by h.weekday, h.opens_at)
                          from public.store_hours h where h.store_id = s.id), '[]'),
                'last_order_at', (select max(o.created_at) from public.orders o where o.store_id = s.id),
                'missed_today', (select count(*) from public.orders o where o.store_id = s.id and o.status = 'cancelado_sistema'
                          and o.cancel_reason = 'A loja não aceitou a tempo' and o.created_at >= today::timestamp at time zone 'America/Sao_Paulo'),
                'last_change', (select jsonb_build_object('action', l.action, 'who', l.who, 'at', l.at, 'reason', l.reason)
                          from public.store_open_log l where l.store_id = s.id order by l.at desc limit 1)
              ) order by s.name) from public.stores s where s.city_id = city and s.status in ('ativa', 'pausada')), '[]'),
    'log', coalesce((select jsonb_agg(x order by x.at desc) from (
              select l.at, l.action, l.who, l.reason, l.until, s.name as store,
                     (select p.full_name from public.profiles p where p.id = l.actor_id and l.who = 'central') as by_name
              from public.store_open_log l join public.stores s on s.id = l.store_id
              where l.city_id = city order by l.at desc limit 60) x), '[]'));
end $$;
revoke all on function public.city_hours_board(uuid) from public, anon;
grant execute on function public.city_hours_board(uuid) to authenticated;

-- ------------------------------------------------------------------------------------------------ 4. fechamento automático
-- Loja deixou passar N pedidos seguidos sem aceitar: o botão desliga sozinho (a loja religa quando voltar)
create function app.orders_missed_close()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  n int := least(10, greatest(0, app.city_rule(new.city_id, 'auto_close_missed', 2)::int));
  missed int;
  total int;
begin
  if n = 0 then return new; end if;
  select count(*) filter (where x.status = 'cancelado_sistema' and x.cancel_reason = 'A loja não aceitou a tempo'), count(*)
    into missed, total
  from (select o.status, o.cancel_reason from public.orders o
        where o.store_id = new.store_id and o.status not in ('criado', 'aguardando_pagamento', 'agendado')
          and o.created_at > now() - interval '6 hours'
        order by o.created_at desc limit n) x;
  if total = n and missed = n then
    perform set_config('app.open_by', 'sistema', true);
    perform set_config('app.open_reason', format('Não aceitou %s pedidos seguidos', n), true);
    update public.stores set is_open = false where id = new.store_id and is_open;
    perform set_config('app.open_by', '', true);
    perform set_config('app.open_reason', '', true);
  end if;
  return new;
end $$;
create trigger orders_missed_close after update of status on public.orders
  for each row when (new.status = 'cancelado_sistema' and old.status = 'enviado_loja' and new.cancel_reason = 'A loja não aceitou a tempo')
  execute function app.orders_missed_close();

-- A loja vê de onde vem o horário do app e se a central fechou (no painel e no celular)
create function public.store_hours_info(store uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  c uuid := app.store_city(store);
  local timestamp := now() at time zone 'America/Sao_Paulo';
begin
  if c is null or not (app.is_store_staff(store) or app.is_city_staff(c)) then
    raise exception 'Sem acesso a esta loja';
  end if;
  return (select jsonb_build_object(
    'city', (select ci.name from public.cities ci where ci.id = c),
    'city_hours', coalesce((select jsonb_agg(jsonb_build_object('weekday', h.weekday, 'opens_at', to_char(h.opens_at, 'HH24:MI'),
                    'closes_at', to_char(h.closes_at, 'HH24:MI')) order by h.weekday, h.opens_at)
                  from public.city_hours h where h.city_id = c), '[]'),
    'special', coalesce((select jsonb_agg(jsonb_build_object('day', x.day, 'closed', x.closed, 'opens_at', to_char(x.opens_at, 'HH24:MI'),
                    'closes_at', to_char(x.closes_at, 'HH24:MI'), 'note', x.note, 'only_store', x.store_id is not null) order by x.day)
                  from public.special_hours x where x.city_id = c and (x.store_id is null or x.store_id = store)
                    and x.day between local::date and local::date + 45), '[]'),
    'state', app.store_open_state(store),
    'city_closed_until', case when s.city_closed_until > now() then s.city_closed_until end,
    'city_closed_reason', case when s.city_closed_until > now() then s.city_closed_reason end)
  from public.stores s where s.id = store);
end $$;
revoke all on function public.store_hours_info(uuid) from public, anon;
grant execute on function public.store_hours_info(uuid) to authenticated;

-- Botão da loja: com a central fechando, não reabre (e diz até quando). O histórico guarda quem mexeu.
create or replace function public.set_store_open(store uuid, open boolean, pause_minutes integer default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.stores;
begin
  if not (app.store_can(store, 'pedidos') or app.is_city_staff(app.store_city(store))) then
    raise exception 'Sem permissão';
  end if;
  if pause_minutes is not null and (pause_minutes < 0 or pause_minutes > 240) then
    raise exception 'Pausa de no máximo 4 horas';
  end if;
  select * into s from public.stores x where x.id = store;
  if open and (pause_minutes is null or pause_minutes = 0) and s.city_closed_until > now() and not app.is_city_staff(s.city_id) then
    raise exception '%', case when s.city_closed_until = 'infinity' then 'A central fechou a loja. Fale com a central para reabrir.'
      else format('A central fechou a loja até %s. Fale com a central para reabrir antes.',
                  to_char(s.city_closed_until at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI')) end;
  end if;
  perform set_config('app.open_by', case when app.store_can(store, 'pedidos') then 'loja' else 'central' end, true);
  perform app.as_server();
  update public.stores set is_open = open,
    paused_until = case when pause_minutes > 0 then now() + make_interval(mins => pause_minutes) else null end
  where id = store;
  perform set_config('app.open_by', '', true);
end $$;
