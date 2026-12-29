-- Cozinha cheia e pergunta ao cliente sozinhas (decisões do Danilo por voz, 29/12 10h57 Brasília: "sim, pode"): ferramenta 'cozinha' do
-- automático do pico. Loja com 2 ou mais pedidos que passaram do tempo de preparo ganha + 20 min no prazo por
-- 30 min e volta sozinha (app.busy_expire). Começa com a pessoa ("Você") em toda cidade; só o franqueado passa para
-- "Sozinho". Fica no registro com a marca automático, e o Desfazer da central tira a cozinha cheia.
-- É diferente da cozinha cheia por volume de 23/12 (app.kitchen_auto, 8 pedidos na cozinha), que continua igual.
--
-- Pergunta ao cliente sozinha (decisão do Danilo por voz, 29/12 10h57: "Sim, pode", com o tempo editável por cidade):
-- ferramenta 'perguntar'. Pedido do app que passou do tempo de aceite e a loja não perguntou dentro do prazo da cidade
-- (reconfirm_ask_minutes, 1 a 10, padrão 2, em Taxas e regras): em vez de cancelar, o sistema manda ao cliente o
-- "ainda deseja o pedido?". O cliente responde como se a loja tivesse perguntado (customer_answer_reconfirm).

-- Lojas com 2 ou mais pedidos passando do preparo agora (aceito há mais que o tempo de preparo da loja)
create function app.late_kitchens(city uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('store_id', x.id, 'name', x.name, 'late', x.late) order by x.late desc, x.name), '[]')
  from (
    select s.id, s.name, count(*)::int as late
    from public.orders o join public.stores s on s.id = o.store_id
    where o.city_id = city and s.city_id = city and o.status in ('aceito', 'em_preparo') and coalesce(s.busy_extra_minutes, 0) = 0
      and coalesce(app.status_at(o.id, 'aceito'), app.status_at(o.id, 'em_preparo')) + make_interval(mins => s.prep_minutes) < now()
    group by s.id, s.name having count(*) >= 2
  ) x;
$$;
revoke all on function app.late_kitchens(uuid) from public, anon, authenticated;

alter table public.city_autopilot drop constraint city_autopilot_tools_check;
alter table public.city_autopilot add constraint city_autopilot_tools_check
  check (tools <@ array['limite', 'chamar', 'encomendas', 'pilotos', 'caminho', 'avisar', 'trocar', 'cozinha', 'perguntar']);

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
    if not (t <@ array['limite', 'chamar', 'encomendas', 'pilotos', 'caminho', 'avisar', 'trocar', 'cozinha', 'perguntar']) then raise exception 'Ferramenta desconhecida'; end if;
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

create or replace function app.autopilot_more_plan(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  pending int := app.late_pending(city);
  silent int;
  swappable int;
  kitchens jsonb;
  nk int;
  locked int;
begin
  kitchens := app.late_kitchens(city);
  select count(*)::int into locked from public.orders o
  where o.city_id = city and o.status = 'enviado_loja' and o.source = 'app' and app.accept_deadline(o) < now()
    and not exists (select 1 from public.order_reconfirms r where r.order_id = o.id);
  nk := jsonb_array_length(kitchens);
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
                     else silent || ' pedidos com o entregador sem sinal antes da coleta' end),
    jsonb_build_object('key', 'cozinha', 'due', nk > 0 and not app.autopilot_held(city, 'ajuste:cozinha'),
      'count', nk, 'subject', jsonb_build_object('store_ids', (select coalesce(jsonb_agg(k->'store_id'), '[]') from jsonb_array_elements(kitchens) k)),
      'reason', case when nk = 0 then null
                     when app.autopilot_held(city, 'ajuste:cozinha') then 'alguém da central mexeu há pouco, o sistema espera 30 min'
                     when nk = 1 then (kitchens->0->>'name') || ' com ' || (kitchens->0->>'late') || ' pedidos passando do preparo'
                     else nk || ' lojas com 2 ou mais pedidos passando do preparo' end),
    -- Quem age é o relógio dos pedidos (app.run_order_timers), na hora exata em que a janela da loja fecha
    jsonb_build_object('key', 'perguntar', 'due', false, 'count', locked, 'minutes', app.reconfirm_ask_minutes(city),
      'reason', case when locked = 0 then null when locked = 1 then '1 pedido travado esperando a loja perguntar'
                     else locked || ' pedidos travados esperando a loja perguntar' end));
end $$;
revoke all on function app.autopilot_more_plan(uuid) from public, anon, authenticated;

create or replace function app.autopilot_more_run(city uuid)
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
  sid uuid;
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
      elsif s->>'key' = 'cozinha' then
        -- + 20 min no prazo da loja por 30 min (app.busy_expire volta sozinho); a loja que já tem cozinha cheia fica como está
        names := '{}'; moved := '{}';
        for sid in select v::uuid from jsonb_array_elements_text(s #> '{subject,store_ids}') v loop
          update public.stores st set prep_minutes = st.prep_minutes + 20, busy_extra_minutes = 20, busy_until = now() + interval '30 minutes'
          where st.id = sid and st.city_id = city and coalesce(st.busy_extra_minutes, 0) = 0;
          continue when not found;
          moved := array_append(moved, sid);
          names := array_append(names, (select st.name from public.stores st where st.id = sid));
        end loop;
        continue when cardinality(moved) = 0;
        insert into public.monitor_actions (city_id, cause, cause_key, title, steps, subject, before_count, source, created_by)
        values (city, 'ajuste', 'ajuste:cozinha', left('Porque havia ' || (s->>'reason'), 80),
                jsonb_build_array(jsonb_build_object('key', 'cozinha_cheia', 'ok', true,
                  'detail', left(array_to_string(names, ', ') || ' com + 20 min no prazo por 30 min', 300))),
                jsonb_build_object('store_ids', to_jsonb(moved)), cardinality(moved), 'automatico', null);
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

-- O relógio dos pedidos: quando a janela da loja perguntar fecha e a cidade deixou "perguntar" com o sistema,
-- o sistema pergunta (em vez de cancelar). O resto é igual ao de 20261229010000.
create function app.system_ask_customer(o public.orders, at_time timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare
  until_at timestamptz := at_time + make_interval(mins => app.reconfirm_answer_minutes(o.city_id));
begin
  insert into public.order_reconfirms (order_id, city_id, store_id, customer_id, asked_by, asked_at, expires_at)
  values (o.id, o.city_id, o.store_id, o.customer_id, null, at_time, until_at)
  on conflict (order_id) do nothing;
  if not found then return; end if;
  insert into public.campaign_sends (campaign_id, city_id, profile_id, channel, message, ref, title, url)
  values (null, o.city_id, o.customer_id, 'push',
          format('A loja demorou para aceitar o pedido #%s. Você ainda quer? Responda no app até %s.', o.number,
                 to_char(until_at at time zone 'America/Sao_Paulo', 'HH24:MI')),
          format('pedido:%s:pergunta', o.id), (select s.name from public.stores s where s.id = o.store_id), '/pedido/' || o.id)
  on conflict (profile_id, ref) where campaign_id is null do nothing;
  insert into public.order_events (order_id, status, by_profile, note)
  values (o.id, o.status, null, 'A loja não respondeu a tempo: o sistema perguntou ao cliente se ainda quer o pedido');
end $$;
revoke all on function app.system_ask_customer(public.orders, timestamptz) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION app.run_order_timers(at_time timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  n int := 0;
  k int;
  rec public.orders;
begin
  perform app.as_server();
  -- Pix/cartão sem confirmação em 10 minutos
  update public.orders o set status = 'cancelado_sistema', cancel_reason = 'Pagamento não confirmado em 10 minutos', updated_at = at_time
  from public.payments p
  where p.order_id = o.id and o.status = 'aguardando_pagamento' and p.status = 'pendente' and p.expires_at <= at_time;
  get diagnostics k = row_count; n := n + k;

  -- Janela da loja perguntar fechou sem pergunta: com "perguntar" no automático da cidade, o sistema pergunta
  for rec in
    select x.* from public.orders x join public.city_autopilot a on a.city_id = x.city_id
    where x.status = 'enviado_loja' and x.source = 'app' and a.enabled and 'perguntar' = any (a.tools)
      and not exists (select 1 from public.order_reconfirms r where r.order_id = x.id)
      and app.accept_deadline(x) + make_interval(mins => app.reconfirm_ask_minutes(x.city_id)) <= at_time
  loop
    perform app.system_ask_customer(rec, at_time);
    n := n + 1;
  end loop;

  -- Loja não aceitou no tempo da cidade: o pedido trava e a loja tem alguns minutos para perguntar ao cliente.
  -- Cancela quando a janela de perguntar fecha sem pergunta (só pedidos do app; lançado cancela no tempo),
  -- ou quando o cliente não respondeu a tempo. O reembolso sai sozinho.
  update public.orders o set status = 'cancelado_sistema', cancel_reason = 'A loja não aceitou a tempo', updated_at = at_time
  where o.status = 'enviado_loja'
    and (
      (not exists (select 1 from public.order_reconfirms r where r.order_id = o.id)
        and app.accept_deadline(o) + case when o.source = 'app'
              then make_interval(mins => app.reconfirm_ask_minutes(o.city_id)) else interval '0' end <= at_time)
      or exists (select 1 from public.order_reconfirms r where r.order_id = o.id and r.answer is null and r.expires_at <= at_time)
    );
  get diagnostics k = row_count; n := n + k;

  -- Pedido agendado: entra na fila da loja na hora marcada menos o tempo de preparo
  update public.orders o set status = 'enviado_loja', updated_at = at_time
  where o.status = 'agendado' and app.order_release_at(o.store_id, o.type, o.scheduled_for) <= at_time;
  get diagnostics k = row_count; n := n + k;
  return n;
end $function$;
