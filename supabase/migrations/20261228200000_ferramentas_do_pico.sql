-- Ferramentas do pico (segunda página aprovada pelo Danilo em 28/12, 17h de Brasília: "Sim, quero").
--
-- A página junta num lugar só o que a central usa para segurar um pico: o modo da operação, os ajustes
-- rápidos de cada serviço e o que cada ajuste faria se fosse usado agora. Tudo o que ela faz passa por
-- funções que já existiam (limite de entregas, prazo da cidade, pausa de serviço, chuva, bônus, chamados)
-- e fica no mesmo registro do Monitoramento (monitor_actions), com Desfazer.
--
--   public.city_set_mode(city, mode)     Normal, Pico, Pico forte ou Chuva: um conjunto de ajustes de uma vez
--   public.city_call_pilots(city)        chama os mototaxistas desligados (como já existe para entregadores)
--   public.city_peak_tools(city)         o que a página lê além do city_monitor
--   public.city_monitor_apply / _undo    ganham os passos novos (prazo com minutos, chuva, chamar pilotos)
--
-- Nenhuma regra de dinheiro nova: a chuva liga os valores que o franqueado já definiu (city_set_rain).

-- ------------------------------------------------------------------------------------------------ 1. chamar pilotos desligados
alter table public.partner_calls add column kind text not null default 'entregas' check (kind in ('entregas', 'moto'));
comment on column public.partner_calls.kind is 'Quem foi chamado: entregadores (entregas) ou mototaxistas (moto). Cada um tem a sua espera de 30 min.';

-- O chamado de entregadores continua olhando só os chamados de entregadores
create or replace function app.partner_call_recent(c uuid)
returns public.partner_calls language sql stable security definer set search_path = '' as $$
  select k.* from public.partner_calls k
  where k.city_id = c and k.kind = 'entregas' and k.created_at > now() - interval '30 minutes'
  order by k.created_at desc limit 1;
$$;

create function app.pilot_call_recent(c uuid)
returns public.partner_calls language sql stable security definer set search_path = '' as $$
  select k.* from public.partner_calls k
  where k.city_id = c and k.kind = 'moto' and k.created_at > now() - interval '30 minutes'
  order by k.created_at desc limit 1;
$$;
revoke all on function app.pilot_call_recent(uuid) from public, anon, authenticated;

create function public.city_call_pilots(city uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  last public.partner_calls;
  cid uuid;
  who uuid;
  n int := 0;
  sent boolean := false;
  cname text := (select c.name from public.cities c where c.id = city);
begin
  perform app.require_city_staff(city);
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
  insert into public.partner_calls (city_id, created_by, bonus_cents, kind) values (city, (select auth.uid()), 0, 'moto') returning id into cid;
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
  values (city, (select auth.uid()), 'partner_calls', cid::text, 'chamar_pilotos', null, jsonb_build_object('called', n));
  if sent then perform app.push_kick(); end if;
  return jsonb_build_object('called', n, 'at', now(), 'next_at', now() + interval '30 minutes');
end $$;
revoke all on function public.city_call_pilots(uuid) from public, anon;
grant execute on function public.city_call_pilots(uuid) to authenticated;

-- ------------------------------------------------------------------------------------------------ 2. modos da operação
-- O que cada modo liga. Os números saem das regras da cidade: Pico é o limite do horário de pico
-- (no mínimo 1 a mais que o normal) e Pico forte é mais 1, sempre até 5.
create function app.city_mode_preset(city uuid, mode text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case mode
    when 'pico' then jsonb_build_object('limit', x.peak, 'eta_minutes', 10)
    when 'pico_forte' then jsonb_build_object('limit', least(5, x.peak + 1), 'eta_minutes', 20, 'pause_parcels', true)
    when 'chuva' then jsonb_build_object('eta_minutes', 15, 'rain', true)
    else '{}'::jsonb end
  from (select least(5, greatest(n.v + 1, app.city_rule(city, 'partner_max_orders_peak', greatest(3, n.v))::int)) as peak
        from (select least(5, greatest(1, app.city_rule(city, 'partner_max_orders', 2)::int)) as v) n) x;
$$;
revoke all on function app.city_mode_preset(uuid, text) from public, anon, authenticated;

-- O modo ligado agora é o "Modo ..." do registro que ainda está aberto: não foi desfeito (trocar de modo
-- encerra o anterior) e não passou de 2 horas (todos os ajustes de um modo duram 2 horas e voltam sozinhos).
create function app.city_mode_now(city uuid)
returns public.monitor_actions language sql stable security definer set search_path = '' as $$
  select m.* from public.monitor_actions m
  where m.city_id = city and m.cause = 'ajuste' and m.cause_key like 'modo:%'
    and m.undone_at is null and m.created_at > now() - interval '2 hours'
    and exists (select 1 from jsonb_array_elements(m.steps) s where (s->>'ok')::boolean)
  order by m.created_at desc limit 1;
$$;
revoke all on function app.city_mode_now(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------ 3. passos novos na solução
-- Mesma função do Monitoramento, com: prazo do app com os minutos escolhidos e a volta ao automático,
-- chuva (liga e desliga), bônus desligado na hora, chamar pilotos, e o limite que pode repetir o valor
-- de agora (o modo Pico marca 2 horas mesmo quando o horário de pico cadastrado já deu o mesmo número).
create or replace function public.city_monitor_apply(city uuid, cause text, cause_key text, title text, steps text[],
                                                     subject jsonb default '{}', before_count integer default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  step text;
  done jsonb := '[]';
  ok boolean;
  detail text;
  res jsonb;
  sid uuid;
  oid uuid;
  n int;
  mins int;
  lim int;
  o public.orders;
  x public.rides;
  pick record;
  names text[];
  aid uuid;
  prev_until timestamptz;
  sub jsonb := coalesce(subject, '{}');
begin
  perform app.require_city_staff(city);
  if steps is null or cardinality(steps) = 0 then raise exception 'Escolha pelo menos um passo'; end if;
  if cardinality(steps) > 12 then raise exception 'Passos demais'; end if;
  if cause is null or cause not in ('cozinha', 'sem_entregador', 'loja_nao_aceitou', 'sem_sinal', 'coleta_parada', 'entrega_demorando',
       'corrida_sem_piloto', 'encomenda_sem_entregador', 'corrida_demorando', 'encomenda_demorando', 'emergencia', 'ajuste')
     or cause_key is null or length(cause_key) not between 1 and 80
     or title is null or length(trim(title)) = 0 then
    raise exception 'Causa desconhecida';
  end if;
  if length(sub::text) > 6000 then raise exception 'Pedidos demais de uma vez. Aplique em partes.'; end if;
  foreach step in array steps loop
    ok := true;
    detail := null;
    begin
      case step
        when 'cozinha_cheia' then
          n := 0;
          for sid in
            select s.id from public.stores s
            where s.city_id = city and coalesce(s.busy_extra_minutes, 0) = 0
              and s.id in (select v::uuid from jsonb_array_elements_text(coalesce(sub->'store_ids', '[]')) v)
          loop
            perform public.store_set_busy(sid, 20, 2);
            n := n + 1;
          end loop;
          if n = 0 then raise exception 'As lojas já estavam marcadas como cozinha cheia'; end if;
          detail := case n when 1 then '1 loja com + 20 min no prazo' else n || ' lojas com + 20 min no prazo' end;
        when 'avisar_clientes' then
          res := public.city_notify_late(city);
          n := coalesce((res->>'sent')::int, 0);
          detail := case when n = 0 then 'Todos os atrasados já tinham sido avisados'
                         when n = 1 then '1 cliente avisado da nova previsão' else n || ' clientes avisados da nova previsão' end;
        when 'prazo_cidade' then
          mins := coalesce(nullif(sub->>'eta_minutes', '')::int, 10);
          perform public.city_set_busy(city, 'ligado', mins);
          detail := 'Prazo do app com + ' || mins || ' min por 2 horas';
        when 'prazo_normal' then
          perform public.city_set_busy(city, 'auto');
          detail := 'Prazo do app de volta ao automático';
        when 'chamar_desligados' then
          res := public.city_call_partners(city);
          n := coalesce((res->>'called')::int, 0);
          if n = 0 then raise exception 'Não há entregador desligado para chamar'; end if;
          detail := case n when 1 then '1 entregador chamado' else n || ' entregadores chamados' end;
        when 'chamar_pilotos' then
          res := public.city_call_pilots(city);
          n := coalesce((res->>'called')::int, 0);
          detail := case n when 1 then '1 piloto chamado' else n || ' pilotos chamados' end;
        when 'bonus_pico' then
          res := public.city_peak_boost(city, true);
          detail := 'Bônus de ' || app.brl((res->>'bonus_cents')::int) || ' por entrega até '
            || to_char((res->>'until')::timestamptz at time zone 'America/Sao_Paulo', 'HH24:MI');
        when 'bonus_desligar' then
          if app.peak_boost_until(city) is null then raise exception 'O bônus não estava ligado'; end if;
          perform public.city_peak_boost(city, false);
          detail := 'Bônus por entrega desligado';
        when 'chuva' then
          res := public.city_rain(city);
          if coalesce((res->>'bonus_cents')::int, 0) = 0 and coalesce((res->>'extra_cents')::int, 0) = 0 then
            raise exception 'O franqueado ainda não definiu os valores da chuva';
          end if;
          if (res->>'on')::boolean then raise exception 'A chuva já estava ligada'; end if;
          res := public.city_set_rain(city, true, 2);
          detail := 'Chuva ligada até ' || to_char((res->>'until')::timestamptz at time zone 'America/Sao_Paulo', 'HH24:MI')
            || ': ' || app.brl((res->>'bonus_cents')::int) || ' a mais por entrega e ' || app.brl((res->>'extra_cents')::int) || ' na taxa';
        when 'chuva_desligar' then
          if not ((public.city_rain(city))->>'on')::boolean then raise exception 'A chuva não estava ligada'; end if;
          perform public.city_set_rain(city, false);
          detail := 'Chuva desligada';
        when 'limite' then
          lim := coalesce(nullif(sub->>'limit', '')::int, least(5, app.city_partner_limit(city) + 1));
          mins := coalesce(nullif(sub->>'limit_minutes', '')::int, 120);
          prev_until := case when app.partner_limit_now(city) is not null then
            (select nullif(c.rules->>'partner_max_orders_now_until', '')::timestamptz from public.cities c where c.id = city) end;
          res := public.city_set_partner_limit(city, lim, mins);
          if (res->>'before')::int = lim and not coalesce((sub->>'limit_keep')::boolean, false) then
            raise exception 'O limite já era de % por entregador', lim;
          end if;
          sub := sub || jsonb_build_object('limit', lim, 'limit_before', (res->>'before')::int, 'limit_before_until', prev_until);
          detail := case when (res->>'before')::int = lim then 'Entregas por entregador: ' || lim
                         else 'Entregas por entregador: ' || (res->>'before') || ' para ' || lim end
            || ', até ' || to_char((res->>'until')::timestamptz at time zone 'America/Sao_Paulo', 'HH24:MI');
        when 'limite_normal' then
          res := public.city_set_partner_limit(city, null);
          detail := 'Entregas por entregador de volta para ' || (res->>'now');
        when 'pausar_encomendas', 'pausar_mototaxi' then
          mins := coalesce(nullif(sub->>'minutes', '')::int, 30);
          res := public.city_pause_service(city, case step when 'pausar_encomendas' then 'encomenda' else 'moto' end, mins);
          detail := case step when 'pausar_encomendas' then 'Encomendas novas' else 'Corridas novas' end || ' em pausa até '
            || to_char((res->>'until')::timestamptz at time zone 'America/Sao_Paulo', 'HH24:MI');
        when 'voltar_encomendas', 'voltar_mototaxi' then
          perform public.city_pause_service(city, case step when 'voltar_encomendas' then 'encomenda' else 'moto' end, 0);
          detail := case step when 'voltar_encomendas' then 'Encomendas' else 'Mototáxi' end || ' recebendo de novo';
        when 'passar_pedido' then
          n := 0;
          names := '{}';
          for oid in select v::uuid from jsonb_array_elements_text(coalesce(sub->'order_ids', '[]')) v loop
            select * into o from public.orders t where t.id = oid and t.city_id = city;
            continue when o.id is null;
            select f.partner_id, f.meters into pick from app.order_nearest_free(o) f;
            continue when pick.partner_id is null;
            if o.partner_id is null then perform public.city_assign_partner(o.id, pick.partner_id);
            else perform public.city_reassign_order(o.id, pick.partner_id); end if;
            n := n + 1;
            names := array_append(names, '#' || o.number || ' com ' || (select app.short_name(pf.full_name) from public.profiles pf where pf.id = pick.partner_id));
          end loop;
          if n = 0 then raise exception 'Ninguém livre por perto agora'; end if;
          detail := array_to_string(names, ', ');
        when 'passar_corrida' then
          n := 0;
          names := '{}';
          for oid in select v::uuid from jsonb_array_elements_text(coalesce(sub->'ride_ids', '[]')) v loop
            select * into x from public.rides t where t.id = oid and t.city_id = city;
            continue when x.id is null;
            select f.partner_id, f.meters into pick from app.ride_nearest_free(x) f;
            continue when pick.partner_id is null;
            perform public.city_assign_ride(x.id, pick.partner_id);
            n := n + 1;
            names := array_append(names, '#' || x.number || ' com ' || (select app.short_name(pf.full_name) from public.profiles pf where pf.id = pick.partner_id));
          end loop;
          if n = 0 then raise exception 'Ninguém livre por perto agora'; end if;
          detail := array_to_string(names, ', ');
        else
          raise exception 'Passo desconhecido';
      end case;
    exception when others then
      ok := false;
      if sqlstate = 'P0001' then
        detail := sqlerrm;
      else
        detail := 'Não deu para fazer este passo agora';
        raise warning 'city_monitor_apply: passo % falhou: % (%)', step, sqlerrm, sqlstate;
      end if;
    end;
    done := done || jsonb_build_array(jsonb_build_object('key', step, 'ok', ok, 'detail', detail));
  end loop;
  insert into public.monitor_actions (city_id, cause, cause_key, title, steps, subject, before_count, created_by)
  values (city, cause, left(cause_key, 80), left(trim(title), 80), done, sub, least(100000, greatest(0, coalesce(before_count, 0))), (select auth.uid()))
  returning id into aid;
  return jsonb_build_object('id', aid, 'steps', done);
end $$;

-- Desfazer: igual ao do Monitoramento, e a chuva ligada por aqui também volta.
create or replace function public.city_monitor_undo(action uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  a public.monitor_actions;
  s jsonb;
  sid uuid;
  left_min int;
  back text[] := '{}';
  failed text[] := '{}';
begin
  select * into a from public.monitor_actions m where m.id = action for update;
  if a.id is null or not app.is_city_staff(a.city_id) then raise exception 'Registro não encontrado'; end if;
  if a.undone_at is not null then raise exception 'Isso já foi desfeito'; end if;
  for s in select v from jsonb_array_elements(a.steps) v where (v->>'ok')::boolean loop
    begin
      case s->>'key'
        when 'limite' then
          -- Se antes já havia um limite com hora marcada, volta para ele pelo tempo que faltava
          left_min := ceil(extract(epoch from (nullif(a.subject->>'limit_before_until', '')::timestamptz - now())) / 60);
          if left_min >= 15 then
            perform public.city_set_partner_limit(a.city_id, (a.subject->>'limit_before')::int, least(360, left_min));
          else
            perform public.city_set_partner_limit(a.city_id, null);
          end if;
          back := array_append(back, 'limite de entregas');
        when 'pausar_encomendas' then
          perform public.city_pause_service(a.city_id, 'encomenda', 0);
          back := array_append(back, 'pausa das encomendas');
        when 'pausar_mototaxi' then
          perform public.city_pause_service(a.city_id, 'moto', 0);
          back := array_append(back, 'pausa do mototáxi');
        when 'bonus_pico' then
          perform public.city_peak_boost(a.city_id, false);
          back := array_append(back, 'bônus do pico');
        when 'prazo_cidade' then
          perform public.city_set_busy(a.city_id, 'auto');
          back := array_append(back, 'prazo do app');
        when 'chuva' then
          perform public.city_set_rain(a.city_id, false);
          back := array_append(back, 'chuva');
        when 'cozinha_cheia' then
          for sid in
            select st.id from public.stores st
            where st.city_id = a.city_id and coalesce(st.busy_extra_minutes, 0) > 0
              and st.id in (select v::uuid from jsonb_array_elements_text(coalesce(a.subject->'store_ids', '[]')) v)
          loop
            perform public.store_set_busy(sid, 0, 1);
          end loop;
          back := array_append(back, 'cozinha cheia');
        else null;
      end case;
    exception when others then
      failed := array_append(failed, s->>'key');
      raise warning 'city_monitor_undo: passo % não voltou: % (%)', s->>'key', sqlerrm, sqlstate;
    end;
  end loop;
  if cardinality(back) = 0 then
    if cardinality(failed) > 0 then raise exception 'Não deu para desfazer agora. Tente de novo.'; end if;
    raise exception 'Nada aqui tem como desfazer';
  end if;
  update public.monitor_actions m set undone_at = now(), undone_by = (select auth.uid()) where m.id = a.id;
  return jsonb_build_object('undone', to_jsonb(back), 'failed', to_jsonb(failed));
end $$;

-- ------------------------------------------------------------------------------------------------ 4. trocar de modo
-- Sai do modo anterior desfazendo o que ele ligou e liga o novo. "normal" só desfaz.
create function public.city_set_mode(city uuid, mode text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  cur public.monitor_actions;
  preset jsonb;
  steps text[] := '{}';
  sub jsonb := '{}';
  res jsonb;
begin
  perform app.require_city_staff(city);
  if mode is null or mode not in ('normal', 'pico', 'pico_forte', 'chuva') then raise exception 'Modo desconhecido'; end if;
  -- uma troca por vez na cidade
  perform pg_advisory_xact_lock(hashtext('ops_mode:' || city::text));
  cur := app.city_mode_now(city);
  if cur.id is null and mode = 'normal' then raise exception 'A cidade já está no modo Normal'; end if;
  if cur.id is not null and cur.cause_key = 'modo:' || mode then raise exception 'A cidade já está neste modo'; end if;
  if cur.id is not null then
    begin
      perform public.city_monitor_undo(cur.id);
    exception when others then
      -- nada do modo anterior tinha volta: só encerra o registro
      update public.monitor_actions m set undone_at = now(), undone_by = (select auth.uid()) where m.id = cur.id and m.undone_at is null;
    end;
  end if;
  if mode = 'normal' then return jsonb_build_object('mode', 'normal', 'steps', '[]'::jsonb); end if;

  preset := app.city_mode_preset(city, mode);
  if preset ? 'limit' then
    steps := array_append(steps, 'limite');
    sub := sub || jsonb_build_object('limit', (preset->>'limit')::int, 'limit_minutes', 120, 'limit_keep', true);
  end if;
  if preset ? 'eta_minutes' then
    steps := array_append(steps, 'prazo_cidade');
    sub := sub || jsonb_build_object('eta_minutes', (preset->>'eta_minutes')::int);
  end if;
  if coalesce((preset->>'pause_parcels')::boolean, false)
     -- pausa curta já marcada (15 min pelo Monitoramento, por exemplo) é esticada até o fim do modo; a pausa do
     -- franqueado, sem hora, fica como está
     and exists (select 1 from public.ride_settings s where s.city_id = city and s.kind = 'encomenda' and s.enabled
                   and (not s.paused or s.paused_until < now() + interval '2 hours')) then
    steps := array_append(steps, 'pausar_encomendas');
    sub := sub || jsonb_build_object('minutes', 120);
  end if;
  if coalesce((preset->>'rain')::boolean, false) then steps := array_append(steps, 'chuva'); end if;

  res := public.city_monitor_apply(city, 'ajuste', 'modo:' || mode,
    'Modo ' || case mode when 'pico' then 'Pico' when 'pico_forte' then 'Pico forte' else 'Chuva' end, steps, sub, 0);
  if not exists (select 1 from jsonb_array_elements(res->'steps') s where (s->>'ok')::boolean) then
    raise exception '%', coalesce(res->'steps'->0->>'detail', 'Não deu para ligar este modo agora');
  end if;
  return res || jsonb_build_object('mode', mode);
end $$;
revoke all on function public.city_set_mode(uuid, text) from public, anon;
grant execute on function public.city_set_mode(uuid, text) to authenticated;

-- ------------------------------------------------------------------------------------------------ 5. o que a página lê
create function public.city_peak_tools(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  cur public.monitor_actions;
  pk public.partner_calls;
begin
  perform app.require_city_staff(city);
  cur := app.city_mode_now(city);
  pk := app.pilot_call_recent(city);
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
    'can', jsonb_build_object('admin', app.is_city_admin(city), 'network', app.is_network_admin(),
                              'rain', app.city_can(city, 'taxas'), 'peak', app.city_can(city, 'pico')));
end $$;
revoke all on function public.city_peak_tools(uuid) from public, anon;
grant execute on function public.city_peak_tools(uuid) to authenticated;
