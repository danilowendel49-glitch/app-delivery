-- Automático do pico (28/12): o sistema usa sozinho, dentro de limites, as mesmas ferramentas da página
-- Ferramentas do pico. Pedido do Danilo: "o próprio sistema no momento de pique consiga aumentar automaticamente
-- a quantidade de entrega por entregador".
--
-- Como funciona:
--   - Começa DESLIGADO em toda cidade. Só o franqueado (ou a rede) liga, escolhe quais ferramentas o sistema usa
--     sozinho e os limites (quantos pedidos esperando, há quanto tempo, e o teto de entregas por entregador).
--   - A cada minuto o sistema olha a cidade. Com "aperto" (N pedidos prontos esperando entregador há M minutos
--     ou mais), usa as ferramentas marcadas: sobe 1 entrega por entregador (até o teto), chama quem está
--     desligado e, por último, pausa as encomendas novas por 30 min. No mototáxi, chama os pilotos desligados
--     quando uma corrida espera piloto.
--   - Tudo o que ele faz tem hora para acabar (as mesmas voltas automáticas das ferramentas), fica no registro
--     com a marca "automático" e o motivo, e pode ser desfeito por quem está na central.
--   - Bônus e chuva custam dinheiro: ficam sempre com uma pessoa.

-- ------------------------------------------------------------------------------------------------ 1. núcleos
-- As ferramentas conferiam quem chamava e faziam o serviço na mesma função. O automático roda sem ninguém logado,
-- então o serviço foi para funções internas (app.*, sem acesso pelo app) e as públicas só conferem e repassam.
create function app.set_partner_limit(city uuid, max_orders integer, minutes integer, actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  before_n int;
  until_at timestamptz;
begin
  before_n := app.city_partner_limit(city);
  if max_orders is null then
    update public.cities set rules = coalesce(rules, '{}') - 'partner_max_orders_now' - 'partner_max_orders_now_until' where id = city;
  else
    if max_orders < 1 or max_orders > 5 then raise exception 'O limite de entregas ao mesmo tempo vai de 1 a 5'; end if;
    if minutes is null or minutes < 15 or minutes > 360 then raise exception 'Escolha de 15 minutos a 6 horas'; end if;
    until_at := now() + make_interval(mins => minutes);
    update public.cities set rules = coalesce(rules, '{}')
      || jsonb_build_object('partner_max_orders_now', max_orders, 'partner_max_orders_now_until', until_at) where id = city;
  end if;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (city, actor, 'cities', city::text, 'limite_de_entregas_agora',
          jsonb_build_object('limit', before_n), jsonb_build_object('limit', max_orders, 'until', until_at));
  return jsonb_build_object('before', before_n, 'now', app.city_partner_limit(city), 'until', until_at);
end $$;
revoke all on function app.set_partner_limit(uuid, integer, integer, uuid) from public, anon, authenticated;

create or replace function public.city_set_partner_limit(city uuid, max_orders integer, minutes integer default 120)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_city_staff(city);
  return app.set_partner_limit(city, max_orders, minutes, (select auth.uid()));
end $$;

-- as_admin: quem chama é o franqueado (pode mexer na pausa sem hora, que é dele)
create function app.pause_service(city uuid, kind text, minutes integer, actor uuid, as_admin boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.ride_settings;
  until_at timestamptz;
begin
  select * into s from public.ride_settings x where x.city_id = city and x.kind = pause_service.kind for update;
  if s.city_id is null then raise exception 'Serviço desconhecido'; end if;
  if not s.enabled then raise exception 'Este serviço está desligado nesta cidade'; end if;
  if coalesce(minutes, 0) = 0 then
    if s.paused and s.paused_until is null and not as_admin then
      raise exception 'Este serviço foi pausado pelo franqueado. Só ele volta.';
    end if;
    update public.ride_settings x set paused = false, paused_until = null, pause_note = null,
      updated_at = now(), updated_by = actor
    where x.city_id = city and x.kind = pause_service.kind;
  else
    if minutes < 10 or minutes > 180 then raise exception 'Escolha de 10 minutos a 3 horas'; end if;
    if s.paused and s.paused_until is null and not as_admin then
      raise exception 'Este serviço já está pausado pelo franqueado';
    end if;
    until_at := now() + make_interval(mins => minutes);
    update public.ride_settings x set paused = true, paused_until = until_at,
      pause_note = 'Muito movimento agora. Voltamos por volta das ' || to_char(until_at at time zone 'America/Sao_Paulo', 'HH24:MI') || '.',
      updated_at = now(), updated_by = actor
    where x.city_id = city and x.kind = pause_service.kind;
  end if;
  return jsonb_build_object('paused', until_at is not null, 'until', until_at);
end $$;
revoke all on function app.pause_service(uuid, text, integer, uuid, boolean) from public, anon, authenticated;

create or replace function public.city_pause_service(city uuid, kind text, minutes integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_city_staff(city);
  return app.pause_service(city, kind, minutes, (select auth.uid()), app.is_city_admin(city));
end $$;

create function app.call_partners(city uuid, actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  last public.partner_calls;
  cid uuid;
  who uuid;
  n int := 0;
  sent boolean := false;
  bonus int := app.peak_bonus(city);
  cname text := (select c.name from public.cities c where c.id = city);
  msg text;
begin
  -- uma cidade por vez: dois cliques ao mesmo tempo não viram dois chamados
  perform pg_advisory_xact_lock(hashtext('partner_call:' || city::text));
  last := app.partner_call_recent(city);
  if last.id is not null then
    raise exception 'Os entregadores já foram chamados às %. Dá para chamar de novo a partir das %.',
      to_char(last.created_at at time zone 'America/Sao_Paulo', 'HH24:MI'),
      to_char((last.created_at + interval '30 minutes') at time zone 'America/Sao_Paulo', 'HH24:MI');
  end if;
  insert into public.partner_calls (city_id, created_by, bonus_cents) values (city, actor, bonus) returning id into cid;
  msg := case when bonus > 0 then format('Se puder, fique online. Agora cada entrega paga + %s. Sem obrigação.', app.brl(bonus))
              else 'Se puder, fique online para receber pedidos. Sem obrigação.' end;
  for who in
    select p.id from public.partners p
    where p.city_id = city and p.status = 'aprovado' and not p.online and not p.moto_only
  loop
    n := n + 1;
    if app.push_enqueue(city, who, 'parceiro', 'chamado', left(format('Muito pedido em %s agora', cname), 80), msg,
                        jsonb_build_object('url', '/'), 'chamado:' || cid, now() + interval '30 minutes') then
      sent := true;
    end if;
  end loop;
  update public.partner_calls set called = n where id = cid;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (city, actor, 'partner_calls', cid::text, 'chamar_entregadores', null,
          jsonb_build_object('called', n, 'bonus_cents', bonus));
  if sent then perform app.push_kick(); end if;
  return jsonb_build_object('called', n, 'at', now(), 'next_at', now() + interval '30 minutes');
end $$;
revoke all on function app.call_partners(uuid, uuid) from public, anon, authenticated;

create or replace function public.city_call_partners(city uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_city_staff(city);
  return app.call_partners(city, (select auth.uid()));
end $$;

create function app.call_pilots(city uuid, actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  last public.partner_calls;
  cid uuid;
  who uuid;
  n int := 0;
  sent boolean := false;
  cname text := (select c.name from public.cities c where c.id = city);
begin
  if not exists (select 1 from public.ride_settings s where s.city_id = city and s.kind = 'moto' and s.enabled) then
    raise exception 'O mototáxi está desligado nesta cidade';
  end if;
  -- uma cidade por vez: dois cliques ao mesmo tempo não viram dois chamados
  perform pg_advisory_xact_lock(hashtext('pilot_call:' || city::text));
  last := app.pilot_call_recent(city);
  if last.id is not null then
    raise exception 'Os pilotos já foram chamados às %. Dá para chamar de novo a partir das %.',
      to_char(last.created_at at time zone 'America/Sao_Paulo', 'HH24:MI'),
      to_char((last.created_at + interval '30 minutes') at time zone 'America/Sao_Paulo', 'HH24:MI');
  end if;
  insert into public.partner_calls (city_id, created_by, bonus_cents, kind) values (city, actor, 0, 'moto') returning id into cid;
  for who in
    select p.id from public.partners p join public.moto_pilots m on m.partner_id = p.id
    where p.city_id = city and p.status = 'aprovado' and m.status = 'aprovado' and not p.online
  loop
    n := n + 1;
    if app.push_enqueue(city, who, 'parceiro', 'chamado', left(format('Passageiro esperando em %s', cname), 80),
                        'Se puder, fique online no mototáxi. Sem obrigação.',
                        jsonb_build_object('url', '/'), 'chamado:' || cid, now() + interval '30 minutes') then
      sent := true;
    end if;
  end loop;
  if n = 0 then raise exception 'Não há piloto desligado para chamar'; end if;
  update public.partner_calls set called = n where id = cid;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (city, actor, 'partner_calls', cid::text, 'chamar_pilotos', null, jsonb_build_object('called', n));
  if sent then perform app.push_kick(); end if;
  return jsonb_build_object('called', n, 'at', now(), 'next_at', now() + interval '30 minutes');
end $$;
revoke all on function app.call_pilots(uuid, uuid) from public, anon, authenticated;

create or replace function public.city_call_pilots(city uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_city_staff(city);
  return app.call_pilots(city, (select auth.uid()));
end $$;

-- ------------------------------------------------------------------------------------------------ 2. o que o franqueado escolhe
create table public.city_autopilot (
  city_id uuid primary key references public.cities(id) on delete cascade,
  enabled boolean not null default false,
  -- ferramentas que o sistema usa sozinho: limite, chamar, encomendas, pilotos
  tools text[] not null default '{limite,chamar}'
    check (tools <@ array['limite', 'chamar', 'encomendas', 'pilotos']),
  -- "aperto": tantos pedidos prontos esperando entregador há tantos minutos ou mais
  min_waiting integer not null default 5 check (min_waiting between 2 and 30),
  wait_minutes integer not null default 3 check (wait_minutes between 1 and 20),
  -- teto das entregas por entregador quando é o sistema que sobe
  max_limit integer not null default 4 check (max_limit between 2 and 5),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
comment on table public.city_autopilot is 'Automático do pico por cidade: ligado ou não, quais ferramentas o sistema usa sozinho e os limites. Só o franqueado muda (city_autopilot_save).';
create index city_autopilot_updated_by_idx on public.city_autopilot (updated_by);
alter table public.city_autopilot enable row level security;
alter table public.city_autopilot force row level security;
-- A equipe da cidade lê; ninguém escreve direto (só city_autopilot_save).
revoke all on public.city_autopilot from anon, authenticated;
grant select on public.city_autopilot to authenticated;
create policy city_autopilot_select on public.city_autopilot for select to authenticated using (app.is_city_staff(city_id));

create function app.autopilot_of(city uuid)
returns public.city_autopilot language plpgsql stable security definer set search_path = '' as $$
declare
  a public.city_autopilot;
begin
  select * into a from public.city_autopilot x where x.city_id = city;
  if a.city_id is null then
    a.city_id := city; a.enabled := false; a.tools := array['limite', 'chamar'];
    a.min_waiting := 5; a.wait_minutes := 3; a.max_limit := 4;
  end if;
  return a;
end $$;
revoke all on function app.autopilot_of(uuid) from public, anon, authenticated;

-- changes: { enabled, tools: [...], min_waiting, wait_minutes, max_limit } (só o que mudou)
create function public.city_autopilot_save(city uuid, changes jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  a public.city_autopilot;
  before public.city_autopilot;
  t text[];
begin
  if city is null or not app.is_city_admin(city) then
    raise exception 'Só o franqueado muda o que o sistema faz sozinho';
  end if;
  if changes is null or jsonb_typeof(changes) <> 'object' then raise exception 'Nada para salvar'; end if;
  a := app.autopilot_of(city);
  before := a;
  if changes ? 'enabled' then a.enabled := coalesce((changes->>'enabled')::boolean, false); end if;
  if changes ? 'tools' then
    if jsonb_typeof(changes->'tools') <> 'array' then raise exception 'Lista de ferramentas inválida'; end if;
    select coalesce(array_agg(distinct v order by v), '{}') into t from jsonb_array_elements_text(changes->'tools') v;
    if not (t <@ array['limite', 'chamar', 'encomendas', 'pilotos']) then raise exception 'Ferramenta desconhecida'; end if;
    a.tools := t;
  end if;
  if changes ? 'min_waiting' then a.min_waiting := (changes->>'min_waiting')::int; end if;
  if changes ? 'wait_minutes' then a.wait_minutes := (changes->>'wait_minutes')::int; end if;
  if changes ? 'max_limit' then a.max_limit := (changes->>'max_limit')::int; end if;
  if a.min_waiting is null or a.min_waiting not between 2 and 30 then raise exception 'Escolha de 2 a 30 pedidos esperando'; end if;
  if a.wait_minutes is null or a.wait_minutes not between 1 and 20 then raise exception 'Escolha de 1 a 20 minutos de espera'; end if;
  if a.max_limit is null or a.max_limit not between 2 and 5 then raise exception 'O teto de entregas por entregador vai de 2 a 5'; end if;
  insert into public.city_autopilot (city_id, enabled, tools, min_waiting, wait_minutes, max_limit, updated_at, updated_by)
  values (city, a.enabled, a.tools, a.min_waiting, a.wait_minutes, a.max_limit, now(), (select auth.uid()))
  on conflict (city_id) do update set enabled = excluded.enabled, tools = excluded.tools, min_waiting = excluded.min_waiting,
    wait_minutes = excluded.wait_minutes, max_limit = excluded.max_limit, updated_at = now(), updated_by = excluded.updated_by;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (city, (select auth.uid()), 'city_autopilot', city::text, 'automatico_do_pico',
          jsonb_build_object('enabled', before.enabled, 'tools', before.tools, 'min_waiting', before.min_waiting,
                             'wait_minutes', before.wait_minutes, 'max_limit', before.max_limit),
          jsonb_build_object('enabled', a.enabled, 'tools', a.tools, 'min_waiting', a.min_waiting,
                             'wait_minutes', a.wait_minutes, 'max_limit', a.max_limit));
  return jsonb_build_object('enabled', a.enabled, 'tools', a.tools, 'min_waiting', a.min_waiting,
                            'wait_minutes', a.wait_minutes, 'max_limit', a.max_limit);
end $$;
revoke all on function public.city_autopilot_save(uuid, jsonb) from public, anon;
grant execute on function public.city_autopilot_save(uuid, jsonb) to authenticated;

-- A pessoa manda: se alguém da central mexeu numa ferramenta à mão, ou desfez o que o sistema fez nela, o sistema
-- deixa essa ferramenta quieta por 30 min (senão ele refaria no minuto seguinte o que a pessoa acabou de desfazer).
create function app.autopilot_held(city uuid, ckey text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.monitor_actions m
    where m.city_id = city and m.cause_key = ckey
      and ((m.source = 'manual' and m.created_at > now() - interval '30 minutes')
        or (m.source = 'automatico' and m.undone_at > now() - interval '30 minutes')));
$$;
revoke all on function app.autopilot_held(uuid, text) from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------ 3. o que o sistema faria agora
-- Uma conta só, usada pelo relógio (que aplica o que está marcado como "sozinho") e pela página (que mostra a
-- sugestão nas ferramentas que ficaram com a pessoa). Cada passo vem com `due` (é hora) e o motivo.
create function app.autopilot_plan(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  a public.city_autopilot := app.autopilot_of(city);
  late int;          -- prontos esperando entregador há wait_minutes ou mais
  oldest timestamptz;
  free int;
  online int;
  offline int;
  lim int := app.city_partner_limit(city);
  lim_until timestamptz;
  parcels public.ride_settings;
  moto public.ride_settings;
  rides_late int;
  pilots_off int;
  tight boolean;
  why text;
  recent_raise boolean;
  held_limit boolean := app.autopilot_held(city, 'ajuste:limite');
  held_parcels boolean := app.autopilot_held(city, 'ajuste:encomenda');
  held_text constant text := 'alguém da central mexeu há pouco, o sistema espera 30 min';
  steps jsonb := '[]';
  mins int;
begin
  select count(*), min(t.since) into late, oldest
  from (select coalesce(app.status_at(o.id, 'pronto'), o.updated_at) as since
        from public.orders o
        where o.city_id = city and o.type = 'entrega' and not o.own_delivery and o.partner_id is null
          and o.status = 'pronto' and o.scheduled_for is null) t
  where t.since <= now() - make_interval(mins => a.wait_minutes);
  select count(*) filter (where app.partner_can_take(p.id, city, 1)), count(*) into free, online
  from public.partners p
  where p.city_id = city and p.status = 'aprovado' and p.online and p.work_mode = 'entregas'
    and p.position_updated_at > now() - interval '5 minutes';
  select count(*) into offline from public.partners p
  where p.city_id = city and p.status = 'aprovado' and not p.online and not p.moto_only;
  select nullif(c.rules->>'partner_max_orders_now_until', '')::timestamptz into lim_until from public.cities c where c.id = city;
  if app.partner_limit_now(city) is null then lim_until := null; end if;
  select * into parcels from public.ride_settings s where s.city_id = city and s.kind = 'encomenda';
  select * into moto from public.ride_settings s where s.city_id = city and s.kind = 'moto';

  tight := late >= a.min_waiting;
  mins := greatest(a.wait_minutes, floor(extract(epoch from (now() - oldest)) / 60)::int);
  why := late || ' prontos esperando entregador há ' || mins || ' min e '
    || case free when 0 then 'nenhum com vaga' when 1 then 'só 1 com vaga' else 'só ' || free || ' com vaga' end;
  -- depois de subir, espera 5 min para ver o efeito antes de subir de novo
  recent_raise := exists (select 1 from public.monitor_actions m
                          where m.city_id = city and m.source = 'automatico' and m.cause_key = 'ajuste:limite'
                            and m.created_at > now() - interval '5 minutes');

  -- 1. uma entrega a mais por entregador: quando os que têm vaga não dão conta dos que esperam. (Pedido pronto
  --    parado há minutos com entregador "com vaga" quer dizer que ele está longe ou não está aceitando.)
  steps := steps || jsonb_build_array(jsonb_build_object('key', 'limite',
    'due', tight and online > 0 and late > free and lim < a.max_limit and not recent_raise and not held_limit,
    'reason', case when not tight then null
                   when online = 0 then 'nenhum entregador ligado'
                   when late <= free then 'os entregadores com vaga dão conta'
                   when lim >= a.max_limit then 'já está no teto de ' || a.max_limit
                   when held_limit then held_text
                   when recent_raise then 'subiu há pouco, esperando o efeito'
                   else why end,
    'subject', jsonb_build_object('limit', least(a.max_limit, lim + 1),
      -- se alguém já tinha marcado um limite até mais tarde, a volta não fica mais curta por causa do sistema
      'limit_minutes', least(360, greatest(60, coalesce(ceil(extract(epoch from (lim_until - now())) / 60)::int, 0))))));

  -- 2. chamar quem está desligado: quando os que têm vaga não dão conta
  steps := steps || jsonb_build_array(jsonb_build_object('key', 'chamar',
    'due', tight and late > free and offline > 0 and (app.partner_call_recent(city)).id is null,
    'reason', case when not tight then null
                   when late <= free then 'os entregadores com vaga dão conta'
                   when offline = 0 then 'não há ninguém desligado'
                   when (app.partner_call_recent(city)).id is not null then 'já foram chamados há menos de 30 min'
                   else why end));

  -- 3. último degrau: pausar as encomendas novas, quando não dá mais para subir o limite
  steps := steps || jsonb_build_array(jsonb_build_object('key', 'encomendas',
    'due', tight and online > 0 and late > free and coalesce(parcels.enabled, false) and not coalesce(parcels.paused, false)
           and (lim >= a.max_limit or not ('limite' = any (a.tools))) and not held_parcels,
    'reason', case when not tight then null
                   when not coalesce(parcels.enabled, false) then 'as encomendas estão desligadas'
                   when coalesce(parcels.paused, false) then 'as encomendas já estão em pausa'
                   when late <= free then 'os entregadores com vaga dão conta'
                   when lim < a.max_limit and 'limite' = any (a.tools) then 'antes o sistema sobe as entregas por entregador'
                   when held_parcels then held_text
                   else why end));

  -- 4. mototáxi: corrida esperando piloto há 2 min ou mais e piloto desligado para chamar
  select count(*) into rides_late from public.rides r
  where r.city_id = city and r.kind = 'moto' and r.status = 'procurando' and r.partner_id is null
    and r.created_at <= now() - interval '2 minutes';
  select count(*) into pilots_off from public.partners p join public.moto_pilots m on m.partner_id = p.id
  where p.city_id = city and p.status = 'aprovado' and m.status = 'aprovado' and not p.online;
  steps := steps || jsonb_build_array(jsonb_build_object('key', 'pilotos',
    'due', rides_late > 0 and coalesce(moto.enabled, false) and pilots_off > 0 and (app.pilot_call_recent(city)).id is null,
    'reason', case when rides_late = 0 then null
                   when pilots_off = 0 then 'não há piloto desligado'
                   when (app.pilot_call_recent(city)).id is not null then 'já foram chamados há menos de 30 min'
                   else rides_late || case when rides_late = 1 then ' corrida esperando' else ' corridas esperando' end || ' piloto há 2 min ou mais' end));

  return jsonb_build_object('tight', tight, 'late', late, 'free', free, 'online', online, 'steps', steps);
end $$;
revoke all on function app.autopilot_plan(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------ 4. o relógio
-- Aplica, numa cidade, os passos que estão na hora e que o franqueado deixou com o sistema. Cada passo vira uma
-- linha do registro (a mesma chave do ajuste feito à mão, com source = 'automatico' e o motivo no título), para
-- aparecer nas duas páginas e ter o mesmo Desfazer.
create function app.autopilot_run(city uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  a public.city_autopilot := app.autopilot_of(city);
  plan jsonb;
  s jsonb;
  res jsonb;
  step text;
  ckey text;
  detail text;
  sub jsonb;
  prev_until timestamptz;
  n int := 0;
begin
  if not a.enabled then return 0; end if;
  -- uma cidade por vez (o relógio não atropela a si mesmo)
  if not pg_try_advisory_xact_lock(hashtext('autopilot:' || city::text)) then return 0; end if;
  plan := app.autopilot_plan(city);
  for s in select v from jsonb_array_elements(plan->'steps') v
           where (v->>'due')::boolean and (v->>'key') = any (a.tools)
  loop
    sub := '{}';
    begin
      case s->>'key'
        when 'limite' then
          prev_until := case when app.partner_limit_now(city) is not null then
            (select nullif(c.rules->>'partner_max_orders_now_until', '')::timestamptz from public.cities c where c.id = city) end;
          res := app.set_partner_limit(city, (s#>>'{subject,limit}')::int, (s#>>'{subject,limit_minutes}')::int, null);
          step := 'limite'; ckey := 'ajuste:limite';
          sub := jsonb_build_object('limit', (s#>>'{subject,limit}')::int, 'limit_before', (res->>'before')::int, 'limit_before_until', prev_until);
          detail := 'Entregas por entregador: ' || (res->>'before') || ' para ' || (s#>>'{subject,limit}')
            || ', até ' || to_char((res->>'until')::timestamptz at time zone 'America/Sao_Paulo', 'HH24:MI');
        when 'chamar' then
          res := app.call_partners(city, null);
          step := 'chamar_desligados'; ckey := 'ajuste:chamar';
          detail := case (res->>'called')::int when 1 then '1 entregador chamado' else (res->>'called') || ' entregadores chamados' end;
        when 'encomendas' then
          res := app.pause_service(city, 'encomenda', 30, null, false);
          step := 'pausar_encomendas'; ckey := 'ajuste:encomenda';
          detail := 'Encomendas novas em pausa até ' || to_char((res->>'until')::timestamptz at time zone 'America/Sao_Paulo', 'HH24:MI');
        when 'pilotos' then
          res := app.call_pilots(city, null);
          step := 'chamar_pilotos'; ckey := 'ajuste:pilotos';
          detail := case (res->>'called')::int when 1 then '1 piloto chamado' else (res->>'called') || ' pilotos chamados' end;
        else continue;
      end case;
    exception when others then
      -- um passo que não deu (alguém chamou no mesmo segundo, por exemplo) não derruba os outros; fica no log do banco
      raise warning 'automatico do pico: passo % não aplicado na cidade %: %', s->>'key', city, sqlerrm;
      continue;
    end;
    insert into public.monitor_actions (city_id, cause, cause_key, title, steps, subject, before_count, source, created_by)
    values (city, 'ajuste', ckey, left('Porque havia ' || (s->>'reason'), 80),
            jsonb_build_array(jsonb_build_object('key', step, 'ok', true, 'detail', detail)), sub,
            coalesce((plan->>'late')::int, 0), 'automatico', null);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function app.autopilot_run(uuid) from public, anon, authenticated;

create function app.autopilot_tick()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  c uuid;
  n int := 0;
begin
  perform app.as_server();
  for c in select x.city_id from public.city_autopilot x where x.enabled loop
    n := n + app.autopilot_run(c);
  end loop;
  return n;
end $$;
revoke all on function app.autopilot_tick() from public, anon, authenticated;
select cron.schedule('automatico-do-pico', '* * * * *', 'select app.autopilot_tick()');

-- ------------------------------------------------------------------------------------------------ 5. a página
-- city_peak_tools ganha o bloco do automático: o que o franqueado escolheu, o que o sistema faria agora e
-- quantas vezes ele agiu hoje.
create or replace function public.city_peak_tools(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  cur public.monitor_actions;
  pk public.partner_calls;
  a public.city_autopilot;
begin
  perform app.require_city_staff(city);
  cur := app.city_mode_now(city);
  pk := app.pilot_call_recent(city);
  a := app.autopilot_of(city);
  return jsonb_build_object(
    'mode', case when cur.id is null then jsonb_build_object('key', 'normal')
      else jsonb_build_object('key', substr(cur.cause_key, 6), 'since', cur.created_at, 'until', cur.created_at + interval '2 hours',
        'steps', cur.steps,
        'by', case when cur.created_by is not null then
          (select split_part(coalesce(nullif(trim(p.full_name), ''), 'Alguém da central'), ' ', 1) from public.profiles p where p.id = cur.created_by) end) end,
    'presets', jsonb_build_object('pico', app.city_mode_preset(city, 'pico'), 'pico_forte', app.city_mode_preset(city, 'pico_forte'),
                                  'chuva', app.city_mode_preset(city, 'chuva')),
    'rain', public.city_rain(city),
    'short_radius', public.city_short_radius(city),
    'pilot_call', case when pk.id is not null then
      jsonb_build_object('at', pk.created_at, 'called', pk.called, 'next_at', pk.created_at + interval '30 minutes') end,
    'autopilot', jsonb_build_object('enabled', a.enabled, 'tools', to_jsonb(a.tools), 'min_waiting', a.min_waiting,
      'wait_minutes', a.wait_minutes, 'max_limit', a.max_limit, 'plan', app.autopilot_plan(city),
      'today', (select count(*) from public.monitor_actions m
                where m.city_id = city and m.source = 'automatico'
                  and m.created_at >= date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')),
    'can', jsonb_build_object('admin', app.is_city_admin(city), 'network', app.is_network_admin(),
                              'rain', app.city_can(city, 'taxas'), 'peak', app.city_can(city, 'pico')));
end $$;
