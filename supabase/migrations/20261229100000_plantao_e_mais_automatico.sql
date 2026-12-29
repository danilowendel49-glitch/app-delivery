-- Estudo do operador de 29/12 (pedido do Danilo por voz, 29/12 00h35-00h38 Brasília: operar a Central e o
-- Monitoramento em movimento baixo, médio e alto, ver como dividir a operação entre as pessoas e o que dá para
-- automatizar no lugar do operador).
--
-- 1. Plantão: cada pessoa da equipe da cidade tem um posto (Tudo, Comida, ou Encomendas e mototáxi), escolhido
--    pelo franqueado, e marca quando está no plantão. A Central mostra quem está cuidando de quê agora, avisa
--    quando um serviço está sem ninguém, e cada um pode filtrar a fila pelo seu posto.
-- 2. Automático do pico com duas ferramentas novas, que só o franqueado liga (começam com a pessoa):
--    "avisar" (avisa sozinho o cliente cujo pedido passou da previsão, uma vez por pedido) e
--    "trocar" (passa a coleta do entregador que está sem sinal há 5 min ou mais para o livre mais perto da loja).
--    Nenhuma das duas custa dinheiro; tudo fica no registro do Monitoramento com a marca "automático".

-- ------------------------------------------------------------------------------------------------ 1. plantão
create table public.city_desk_posts (
  city_id uuid not null references public.cities (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  -- tudo | comida | encomenda | moto (as mesmas abas da fila da Central)
  post text not null default 'tudo' check (post in ('tudo', 'comida', 'encomenda', 'moto')),
  on_duty boolean not null default false,
  duty_since timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  primary key (city_id, profile_id)
);
comment on table public.city_desk_posts is 'Posto de cada pessoa da equipe da cidade na Central (tudo, comida, encomendas ou mototáxi) e se está no plantão agora. Escrita só pelas funções city_desk_*.';
create index city_desk_posts_profile_idx on public.city_desk_posts (profile_id);
create index city_desk_posts_updated_by_idx on public.city_desk_posts (updated_by);
alter table public.city_desk_posts enable row level security;
alter table public.city_desk_posts force row level security;
revoke all on public.city_desk_posts from anon, authenticated;
grant select on public.city_desk_posts to authenticated;
create policy city_desk_posts_select on public.city_desk_posts for select to authenticated using (app.is_city_staff(city_id));

-- Quem é da equipe desta cidade (franqueado ou operador), sem olhar o papel direto em outro lugar.
create function app.city_desk_member(city uuid, pid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_roles r
                 where r.city_id = city and r.profile_id = pid and r.role in ('cidade_admin', 'cidade_operador'));
$$;
revoke all on function app.city_desk_member(uuid, uuid) from public, anon, authenticated;

-- O plantão da cidade agora: a equipe com o posto de cada um, quem está no plantão e o que está sem ninguém.
create function public.city_desk(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  people jsonb;
  uncovered text[];
begin
  perform app.require_city_staff(city);
  select coalesce(jsonb_agg(jsonb_build_object(
           'profile_id', r.profile_id, 'name', app.short_name(p.full_name), 'admin', r.role = 'cidade_admin',
           'post', coalesce(d.post, 'tudo'), 'on_duty', coalesce(d.on_duty, false), 'duty_since', d.duty_since,
           'me', r.profile_id = me)
           order by coalesce(d.on_duty, false) desc, (r.role = 'cidade_admin') desc, p.full_name), '[]'::jsonb)
  into people
  from (select distinct on (x.profile_id) x.profile_id, x.role from public.user_roles x
        where x.city_id = city and x.role in ('cidade_admin', 'cidade_operador')
        order by x.profile_id, (x.role = 'cidade_admin') desc) r
  join public.profiles p on p.id = r.profile_id
  left join public.city_desk_posts d on d.city_id = city and d.profile_id = r.profile_id;
  -- Com ao menos uma pessoa no plantão, diz qual serviço ficou sem ninguém (sem ninguém no plantão, não acusa nada:
  -- a cidade ainda não usa o plantão)
  if exists (select 1 from public.city_desk_posts d where d.city_id = city and d.on_duty) then
    -- comida sempre; encomendas e mototáxi só quando o serviço está ligado na cidade
    select array_agg(s order by s) into uncovered
    from (select 'comida' as s union all
          select r.kind from public.ride_settings r where r.city_id = city and r.enabled and r.kind in ('encomenda', 'moto')) x
    where not exists (select 1 from public.city_desk_posts d where d.city_id = city and d.on_duty and d.post in ('tudo', s));
  end if;
  return jsonb_build_object('people', people, 'uncovered', to_jsonb(coalesce(uncovered, '{}'::text[])),
                            'can_assign', app.is_city_admin(city));
end $$;
revoke all on function public.city_desk(uuid) from public, anon;
grant execute on function public.city_desk(uuid) to authenticated;

-- O franqueado escolhe o posto de cada pessoa da equipe.
create function public.city_desk_set_post(city uuid, person uuid, post text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_city_admin(city);
  if post is null or post not in ('tudo', 'comida', 'encomenda', 'moto') then raise exception 'Posto inválido'; end if;
  if not app.city_desk_member(city, person) then raise exception 'Esta pessoa não é da equipe desta cidade'; end if;
  insert into public.city_desk_posts (city_id, profile_id, post, updated_by)
  values (city, person, post, (select auth.uid()))
  on conflict (city_id, profile_id) do update set post = excluded.post, updated_at = now(), updated_by = excluded.updated_by;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (city, (select auth.uid()), 'city_desk_posts', person::text, 'posto_na_central', null, jsonb_build_object('post', post));
end $$;
revoke all on function public.city_desk_set_post(uuid, uuid, text) from public, anon;
grant execute on function public.city_desk_set_post(uuid, uuid, text) to authenticated;

-- Cada pessoa da equipe entra e sai do próprio plantão.
create function public.city_desk_duty(city uuid, on_duty boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  perform app.require_city_staff(city);
  if on_duty is null then raise exception 'Diga se entra ou sai do plantão'; end if;
  if not app.city_desk_member(city, me) then raise exception 'Só quem é da equipe desta cidade entra no plantão'; end if;
  insert into public.city_desk_posts (city_id, profile_id, on_duty, duty_since, updated_by)
  values (city, me, on_duty, case when on_duty then now() end, me)
  on conflict (city_id, profile_id) do update set on_duty = excluded.on_duty,
    duty_since = case when excluded.on_duty then coalesce(case when city_desk_posts.on_duty then city_desk_posts.duty_since end, now()) end,
    updated_at = now(), updated_by = me;
  return public.city_desk(city);
end $$;
revoke all on function public.city_desk_duty(uuid, boolean) from public, anon;
grant execute on function public.city_desk_duty(uuid, boolean) to authenticated;

-- Quem sai da equipe sai do plantão junto (a linha some com a pessoa fora de user_roles)
create function app.city_desk_cleanup()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.role in ('cidade_admin', 'cidade_operador') and old.city_id is not null
     and not app.city_desk_member(old.city_id, old.profile_id) then
    delete from public.city_desk_posts d where d.city_id = old.city_id and d.profile_id = old.profile_id;
  end if;
  return old;
end $$;
revoke all on function app.city_desk_cleanup() from public, anon, authenticated;
create trigger user_roles_city_desk_cleanup after delete on public.user_roles
  for each row execute function app.city_desk_cleanup();

-- ------------------------------------------------------------------------------------------------ 2. núcleos sem checagem de pessoa
-- Avisar os atrasados: o mesmo de city_notify_late (24/12), agora num núcleo que o relógio do automático também usa.
create function app.notify_late(city uuid, actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  sname text;
  eta timestamptz;
  n int := 0;
  already int := 0;
  got int;
begin
  for o in select * from app.late_orders(city) loop
    sname := (select s.name from public.stores s where s.id = o.store_id);
    eta := app.order_new_eta(o);
    insert into public.campaign_sends (campaign_id, city_id, profile_id, channel, message, ref, title, url)
    values (null, city, o.customer_id, 'push',
            format('Seu pedido #%s da %s atrasou por causa do movimento. A nova previsão é até %s. Desculpe a espera!',
                   o.number, sname, to_char(eta at time zone 'America/Sao_Paulo', 'HH24:MI')),
            'atraso:' || o.id, 'Seu pedido atrasou', '/pedido/' || o.id)
    on conflict (profile_id, ref) where campaign_id is null do nothing;
    get diagnostics got = row_count;
    if got > 0 then n := n + 1; else already := already + 1; end if;
  end loop;
  if n > 0 then
    insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
    values (city, actor, 'campaign_sends', city::text, 'avisar_atrasados', null, jsonb_build_object('sent', n));
  end if;
  return jsonb_build_object('sent', n, 'already', already);
end $$;
revoke all on function app.notify_late(uuid, uuid) from public, anon, authenticated;

create or replace function public.city_notify_late(city uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_city_staff(city);
  return app.notify_late(city, (select auth.uid()));
end $$;
revoke all on function public.city_notify_late(uuid) from public, anon;
grant execute on function public.city_notify_late(uuid) to authenticated;

-- Atrasados que ainda não receberam o aviso (o mesmo de city_late_pending, sem a checagem de pessoa)
create function app.late_pending(city uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::int from app.late_orders(city) o
  where not exists (select 1 from public.campaign_sends c where c.campaign_id is null
                      and c.profile_id = o.customer_id and c.ref = 'atraso:' || o.id);
$$;
revoke all on function app.late_pending(uuid) from public, anon, authenticated;

-- Trocar o entregador sem sinal: a parte que mexe no pedido, igual à de city_reassign_order (28/12).
create function app.reassign_order(oid uuid, pid uuid, actor uuid, note text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  p public.partners;
  st public.stores;
  km numeric;
begin
  select * into o from public.orders where id = oid for update;
  select * into p from public.partners x where x.id = pid;
  select * into st from public.stores where id = o.store_id;
  km := app.km(st.location, app.order_destination(o));
  perform app.as_server();
  update public.dispatch_offers set responded_at = now(), response = 'cancelado' where dispatch_offers.order_id = o.id and responded_at is null;
  update public.orders set partner_id = p.id, partner_accepted_at = now(), partner_at_store_at = null, dispatch_alert = false,
    partner_amount_cents = app.partner_pay(o.city_id, km) + o.dispatch_bonus_cents + o.delivery_surcharge_cents,
    partner_bonus_cents = o.dispatch_bonus_cents + app.rain_bonus(o.city_id) + app.peak_bonus(o.city_id),
    partner_km = coalesce(app.km(p.position, st.location), 0) + coalesce(km, 0), updated_at = now()
  where id = o.id;
  insert into public.order_events (order_id, status, by_profile, note) values (o.id, o.status, actor, note);
end $$;
revoke all on function app.reassign_order(uuid, uuid, uuid, text) from public, anon, authenticated;

create or replace function public.city_reassign_order(order_id uuid, partner_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  old public.partners;
  p public.partners;
  silent int;
begin
  select * into o from public.orders where id = order_id for update;
  perform app.require_city_staff(o.city_id);
  if o.partner_id is null then raise exception 'Este pedido ainda não tem entregador'; end if;
  if o.type <> 'entrega' or o.status not in ('aceito', 'em_preparo', 'pronto') then
    raise exception 'Só dá para trocar o entregador antes da coleta';
  end if;
  if o.partner_id = city_reassign_order.partner_id then raise exception 'O pedido já está com este entregador'; end if;
  select * into old from public.partners x where x.id = o.partner_id;
  silent := greatest(1, app.city_rule(o.city_id, 'watch_gps_minutes', 5)::int);
  if old.position_updated_at is not null and old.position_updated_at > now() - make_interval(mins => silent) then
    raise exception 'O entregador deste pedido está com sinal. A troca só vale depois de % min sem sinal.', silent;
  end if;
  select * into p from public.partners x where x.id = city_reassign_order.partner_id;
  if p.id is null or p.city_id <> o.city_id or p.status <> 'aprovado' then raise exception 'Entregador não encontrado nesta cidade'; end if;
  if not app.partner_allowed(p.id, o) then
    raise exception 'Este entregador tem uma restrição que não deixa pegar este pedido (%). Escolha outro.', app.partner_block_reason(p.id, o);
  end if;
  perform app.reassign_order(o.id, p.id, (select auth.uid()), 'Central trocou o entregador: o anterior ficou sem sinal');
end $$;
revoke all on function public.city_reassign_order(uuid, uuid) from public, anon;
grant execute on function public.city_reassign_order(uuid, uuid) to authenticated;

-- Pedidos antes da coleta com o entregador sem sinal há o tempo da regra da cidade (padrão 5 min)
create function app.silent_orders(city uuid)
returns setof public.orders language sql stable security definer set search_path = '' as $$
  select o.* from public.orders o join public.partners p on p.id = o.partner_id
  where o.city_id = city and o.type = 'entrega' and not o.own_delivery and o.status in ('aceito', 'em_preparo', 'pronto')
    and (p.position_updated_at is null
         or p.position_updated_at <= now() - make_interval(mins => greatest(1, app.city_rule(city, 'watch_gps_minutes', 5)::int)))
    -- quem acabou de aceitar ainda não teve tempo de mandar a posição
    and o.partner_accepted_at <= now() - make_interval(mins => greatest(1, app.city_rule(city, 'watch_gps_minutes', 5)::int));
$$;
revoke all on function app.silent_orders(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------ 3. automático com avisar e trocar
alter table public.city_autopilot drop constraint city_autopilot_tools_check;
alter table public.city_autopilot add constraint city_autopilot_tools_check
  check (tools <@ array['limite', 'chamar', 'encomendas', 'pilotos', 'caminho', 'avisar', 'trocar']);

create or replace function public.city_autopilot_save(city uuid, changes jsonb)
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
    if not (t <@ array['limite', 'chamar', 'encomendas', 'pilotos', 'caminho', 'avisar', 'trocar']) then raise exception 'Ferramenta desconhecida'; end if;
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

-- O que avisar e trocar fariam agora (a página mostra; o relógio aplica quando a ferramenta está com o sistema)
create function app.autopilot_more_plan(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  pending int := app.late_pending(city);
  silent int;
  swappable int;
begin
  select count(*), count(*) filter (where exists (select 1 from app.order_nearest_free(o) f))
  into silent, swappable from app.silent_orders(city) o;
  return jsonb_build_array(
    jsonb_build_object('key', 'avisar', 'due', pending > 0 and not app.autopilot_held(city, 'ajuste:avisar'),
      'count', pending,
      'reason', case when pending = 0 then null
                     when app.autopilot_held(city, 'ajuste:avisar') then 'alguém da central mexeu há pouco, o sistema espera 30 min'
                     when pending = 1 then '1 cliente passou da previsão e ainda não foi avisado'
                     else pending || ' clientes passaram da previsão e ainda não foram avisados' end),
    jsonb_build_object('key', 'trocar', 'due', swappable > 0 and not app.autopilot_held(city, 'ajuste:trocar'),
      'count', silent,
      'reason', case when silent = 0 then null
                     when swappable = 0 then 'ninguém livre perto da loja agora'
                     when app.autopilot_held(city, 'ajuste:trocar') then 'alguém da central mexeu há pouco, o sistema espera 30 min'
                     when silent = 1 then '1 pedido com o entregador sem sinal antes da coleta'
                     else silent || ' pedidos com o entregador sem sinal antes da coleta' end));
end $$;
revoke all on function app.autopilot_more_plan(uuid) from public, anon, authenticated;

create function app.autopilot_more_run(city uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  a public.city_autopilot := app.autopilot_of(city);
  plan jsonb := app.autopilot_more_plan(city);
  s jsonb;
  res jsonb;
  o public.orders;
  pick record;
  names text[];
  moved uuid[];
  k int;
  n int := 0;
begin
  if not a.enabled then return 0; end if;
  if not pg_try_advisory_xact_lock(hashtext('autopilot-more:' || city::text)) then return 0; end if;
  for s in select v from jsonb_array_elements(plan) v where (v->>'due')::boolean and (v->>'key') = any (a.tools) loop
    begin
      if s->>'key' = 'avisar' then
        res := app.notify_late(city, null);
        k := coalesce((res->>'sent')::int, 0);
        continue when k = 0;
        insert into public.monitor_actions (city_id, cause, cause_key, title, steps, subject, before_count, source, created_by)
        values (city, 'ajuste', 'ajuste:avisar', left('Porque ' || (s->>'reason'), 80),
                jsonb_build_array(jsonb_build_object('key', 'avisar_clientes', 'ok', true,
                  'detail', case when k = 1 then '1 cliente avisado da nova previsão' else k || ' clientes avisados da nova previsão' end)),
                '{}', k, 'automatico', null);
        n := n + 1;
      elsif s->>'key' = 'trocar' then
        names := '{}'; moved := '{}';
        for o in select * from app.silent_orders(city) order by partner_accepted_at loop
          select f.partner_id, f.meters into pick from app.order_nearest_free(o) f;
          continue when pick.partner_id is null;
          perform app.reassign_order(o.id, pick.partner_id, null, 'O sistema trocou o entregador: o anterior ficou sem sinal');
          moved := array_append(moved, o.id);
          names := array_append(names, '#' || o.number || ' com ' || (select app.short_name(pf.full_name) from public.profiles pf where pf.id = pick.partner_id));
        end loop;
        continue when cardinality(moved) = 0;
        insert into public.monitor_actions (city_id, cause, cause_key, title, steps, subject, before_count, source, created_by)
        values (city, 'ajuste', 'ajuste:trocar', left('Porque havia ' || (s->>'reason'), 80),
                jsonb_build_array(jsonb_build_object('key', 'passar_pedido', 'ok', true, 'detail', left(array_to_string(names, ', '), 300))),
                jsonb_build_object('order_ids', to_jsonb(moved)), cardinality(moved), 'automatico', null);
        n := n + 1;
      end if;
    exception when others then
      raise warning 'automatico do pico: passo % não aplicado na cidade %: %', s->>'key', city, sqlerrm;
    end;
  end loop;
  return n;
end $$;
revoke all on function app.autopilot_more_run(uuid) from public, anon, authenticated;

-- O relógio de 1 min passa também pelas duas ferramentas novas
create or replace function app.autopilot_tick()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  c uuid;
  n int := 0;
begin
  perform app.as_server();
  for c in select x.city_id from public.city_autopilot x where x.enabled loop
    n := n + app.autopilot_run(c) + app.autopilot_more_run(c);
  end loop;
  return n;
end $$;
revoke all on function app.autopilot_tick() from public, anon, authenticated;

-- A página das Ferramentas recebe o plano das duas novas junto com o resto (mesma resposta, chave a mais)
create function public.city_autopilot_more(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_city_staff(city);
  return app.autopilot_more_plan(city);
end $$;
revoke all on function public.city_autopilot_more(uuid) from public, anon;
grant execute on function public.city_autopilot_more(uuid) to authenticated;
