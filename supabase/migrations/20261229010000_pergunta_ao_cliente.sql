-- Pedido que passou do tempo de aceite (decisão do Danilo, 29/12):
--   1. Trava: a loja não aceita mais depois do tempo da cidade (auto_cancel_minutes, padrão 6).
--   2. A loja pode perguntar ao cliente, dentro do app, se ele ainda quer o pedido (Sim / Não).
--      Tem até reconfirm_ask_minutes (padrão 2) depois do tempo acabar para perguntar.
--   3. O cliente tem reconfirm_answer_minutes (padrão 5) para responder.
--      Sim: o pedido conta como aceito, entra em preparo e imprime.
--      Não ou sem resposta: cancela como hoje ("A loja não aceitou a tempo"), e o reembolso sai sozinho.
--   Pedido lançado (telefone/WhatsApp) não tem a pergunta: esse cliente não usa o app.

-- ------------------------------------------------------------------------------------------------ prazos
create function app.accept_deadline(o public.orders)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select (select max(e.at) from public.order_events e where e.order_id = o.id and e.status = 'enviado_loja')
         + make_interval(mins => app.auto_cancel_minutes(o.city_id));
$$;
revoke all on function app.accept_deadline(public.orders) from public, anon, authenticated;

create function app.reconfirm_ask_minutes(city uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select least(10, greatest(1, app.city_rule(city, 'reconfirm_ask_minutes', 2)))::int;
$$;
revoke all on function app.reconfirm_ask_minutes(uuid) from public, anon, authenticated;

create function app.reconfirm_answer_minutes(city uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select least(15, greatest(2, app.city_rule(city, 'reconfirm_answer_minutes', 5)))::int;
$$;
revoke all on function app.reconfirm_answer_minutes(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------ pergunta ao cliente
create table public.order_reconfirms (
  order_id uuid primary key references public.orders(id) on delete cascade,
  city_id uuid not null references public.cities(id),
  store_id uuid not null references public.stores(id),
  customer_id uuid not null references public.profiles(id),
  asked_by uuid references public.profiles(id),
  asked_at timestamptz not null default now(),
  expires_at timestamptz not null,
  answer text check (answer in ('sim', 'nao')),
  answered_at timestamptz,
  check ((answer is null) = (answered_at is null))
);
comment on table public.order_reconfirms is 'Loja perguntou ao cliente se ainda quer o pedido que passou do tempo de aceite. Só as funções escrevem.';
create index order_reconfirms_city_idx on public.order_reconfirms (city_id, asked_at);
create index order_reconfirms_store_idx on public.order_reconfirms (store_id, asked_at);
create index order_reconfirms_customer_idx on public.order_reconfirms (customer_id);
create index order_reconfirms_asked_by_idx on public.order_reconfirms (asked_by) where asked_by is not null;
alter table public.order_reconfirms enable row level security;
alter table public.order_reconfirms force row level security;
create policy order_reconfirms_select on public.order_reconfirms for select to authenticated using (
  customer_id = (select auth.uid()) or app.is_store_staff(store_id) or app.is_city_staff(city_id)
);
grant select on public.order_reconfirms to authenticated;
create trigger audit_order_reconfirms after insert or update or delete on public.order_reconfirms
  for each row execute function app.audit();

-- ------------------------------------------------------------------------------------------------ aceitar trava no tempo
create or replace function public.store_accept_order(order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.orders := app.store_order_for_update(order_id);
begin
  if o.status <> 'enviado_loja' then raise exception 'Este pedido não está esperando aceite'; end if;
  if now() > app.accept_deadline(o) then
    raise exception 'O tempo para aceitar acabou. Pergunte ao cliente se ele ainda quer o pedido.';
  end if;
  update public.orders set status = 'aceito', updated_at = now() where id = o.id;
  update public.orders set status = 'em_preparo', updated_at = now() where id = o.id;
  insert into public.print_jobs (city_id, store_id, order_id) values (o.city_id, o.store_id, o.id);
end $$;

-- A loja (ou a central) pergunta ao cliente. Só depois do tempo acabar e antes da janela fechar.
create function public.store_ask_customer(order_id uuid)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  o public.orders := app.store_order_for_update(order_id);
  deadline timestamptz;
  until_at timestamptz;
  store_name text;
begin
  if o.status <> 'enviado_loja' then raise exception 'Este pedido não está esperando aceite'; end if;
  if o.source <> 'app' then raise exception 'Pedido lançado: fale com o cliente pelo telefone dele'; end if;
  if exists (select 1 from public.order_reconfirms r where r.order_id = o.id) then
    raise exception 'A pergunta já foi enviada ao cliente';
  end if;
  deadline := app.accept_deadline(o);
  if now() <= deadline then raise exception 'Ainda dá para aceitar o pedido normalmente'; end if;
  if now() > deadline + make_interval(mins => app.reconfirm_ask_minutes(o.city_id)) then
    raise exception 'O prazo para perguntar ao cliente acabou';
  end if;
  until_at := now() + make_interval(mins => app.reconfirm_answer_minutes(o.city_id));
  insert into public.order_reconfirms (order_id, city_id, store_id, customer_id, asked_by, expires_at)
  values (o.id, o.city_id, o.store_id, o.customer_id, auth.uid(), until_at);
  store_name := (select s.name from public.stores s where s.id = o.store_id);
  insert into public.campaign_sends (campaign_id, city_id, profile_id, channel, message, ref, title, url)
  values (null, o.city_id, o.customer_id, 'push',
          format('A loja demorou para aceitar o pedido #%s. Você ainda quer? Responda no app até %s.', o.number,
                 to_char(until_at at time zone 'America/Sao_Paulo', 'HH24:MI')),
          format('pedido:%s:pergunta', o.id), store_name, '/pedido/' || o.id)
  on conflict (profile_id, ref) where campaign_id is null do nothing;
  return until_at;
end $$;
revoke execute on function public.store_ask_customer(uuid) from public, anon;
grant execute on function public.store_ask_customer(uuid) to authenticated;

-- O cliente responde. Sim: entra em preparo e imprime. Não: cancela como a falta de aceite.
create function public.customer_answer_reconfirm(order_id uuid, wants boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  r public.order_reconfirms;
begin
  select * into o from public.orders where id = order_id for update;
  if o.id is null or o.customer_id is distinct from auth.uid() then raise exception 'Pedido não encontrado'; end if;
  select * into r from public.order_reconfirms x where x.order_id = o.id for update;
  if r.order_id is null then raise exception 'A loja não fez nenhuma pergunta sobre este pedido'; end if;
  if r.answer is not null then raise exception 'Você já respondeu'; end if;
  if o.status <> 'enviado_loja' or now() > r.expires_at then raise exception 'O tempo para responder acabou'; end if;
  update public.order_reconfirms set answer = case when wants then 'sim' else 'nao' end, answered_at = now()
  where public.order_reconfirms.order_id = o.id;
  -- O cliente não muda status pelo app; quem muda aqui é o servidor, em nome da resposta dele.
  perform app.as_server();
  if wants then
    update public.orders set status = 'aceito', updated_at = now() where id = o.id;
    update public.orders set status = 'em_preparo', updated_at = now() where id = o.id;
    insert into public.print_jobs (city_id, store_id, order_id) values (o.city_id, o.store_id, o.id);
    return 'em_preparo';
  end if;
  update public.orders set status = 'cancelado_sistema', cancel_reason = 'A loja não aceitou a tempo e o cliente desistiu', updated_at = now()
  where id = o.id;
  return 'cancelado_sistema';
end $$;
revoke execute on function public.customer_answer_reconfirm(uuid, boolean) from public, anon;
grant execute on function public.customer_answer_reconfirm(uuid, boolean) to authenticated;

-- ------------------------------------------------------------------------------------------------ relógio
CREATE OR REPLACE FUNCTION app.run_order_timers(at_time timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  n int := 0;
  k int;
begin
  perform app.as_server();
  -- Pix/cartão sem confirmação em 10 minutos
  update public.orders o set status = 'cancelado_sistema', cancel_reason = 'Pagamento não confirmado em 10 minutos', updated_at = at_time
  from public.payments p
  where p.order_id = o.id and o.status = 'aguardando_pagamento' and p.status = 'pendente' and p.expires_at <= at_time;
  get diagnostics k = row_count; n := n + k;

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

-- ------------------------------------------------------------------------------------------------ saúde da loja
create or replace function public.store_health(store uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  since timestamptz := now() - interval '30 days';
  s public.stores;
  total int; cancelled int; unaccepted int; late int; timed int; issues int;
  accept_min numeric; prep_min numeric; rating numeric; reviews int;
  cancel_pct numeric; late_pct numeric; issue_pct numeric; score int;
begin
  if not app.can_edit_store(store, 'numeros') then raise exception 'Sem acesso a esta loja'; end if;
  select * into s from public.stores where id = store;

  -- Não aceitou a tempo (cancelado pelo relógio) também conta como falha da loja (decisão do Danilo, 29/12)
  select count(*),
         count(*) filter (where o.status in ('cancelado_loja', 'recusado')
                            or (o.status = 'cancelado_sistema' and o.cancel_reason like 'A loja não aceitou a tempo%')),
         count(*) filter (where o.status = 'cancelado_sistema' and o.cancel_reason like 'A loja não aceitou a tempo%')
  into total, cancelled, unaccepted
  from public.orders o
  where o.store_id = store and o.created_at >= since and o.status not in ('criado', 'aguardando_pagamento');

  -- Preparo: do aceite até o pronto. Atrasado = passou do prazo da loja em mais de 10 minutos.
  select count(*), count(*) filter (where x.ready - x.accepted > make_interval(mins => s.prep_minutes + 10)),
         round(avg(extract(epoch from (x.ready - x.accepted)) / 60)::numeric, 0),
         round(avg(extract(epoch from (x.accepted - x.sent)) / 60) filter (where x.sent is not null and x.accepted > x.sent)::numeric, 1)
  into timed, late, prep_min, accept_min
  from (select app.status_at(o.id, 'enviado_loja') as sent, app.status_at(o.id, 'aceito') as accepted, app.status_at(o.id, 'pronto') as ready
        from public.orders o where o.store_id = store and o.created_at >= since) x
  where x.accepted is not null and x.ready is not null and x.ready > x.accepted;

  select count(*) into issues from public.order_issues i where i.store_id = store and i.created_at >= since;
  select round(avg(r.store_rating), 1), count(*) into rating, reviews
  from public.reviews r where r.store_id = store and r.store_rating is not null and r.created_at >= since;

  cancel_pct := case when total > 0 then round(100.0 * cancelled / total, 1) else 0 end;
  late_pct := case when timed > 0 then round(100.0 * late / timed, 1) else 0 end;
  issue_pct := case when total > 0 then round(100.0 * issues / total, 1) else 0 end;
  -- Nota de 0 a 100. Só aparece com pelo menos 5 pedidos no período.
  if total >= 5 then
    score := greatest(0, round(100
      - least(40, cancel_pct * 2)
      - least(25, late_pct * 0.5)
      - least(10, issue_pct)
      - case when rating is null then 0 else least(25, (5 - rating) * 10) end)::int);
  end if;
  return jsonb_build_object('days', 30, 'orders', total, 'score', score,
    'cancel_pct', cancel_pct, 'cancelled', cancelled, 'unaccepted', unaccepted,
    'late_pct', late_pct, 'prep_min', prep_min, 'prep_goal_min', s.prep_minutes - s.busy_extra_minutes,
    'accept_min', accept_min, 'issues', issues, 'issue_pct', issue_pct,
    'rating', rating, 'reviews', reviews);
end $$;
revoke execute on function public.store_health(uuid) from public, anon;
grant execute on function public.store_health(uuid) to authenticated;

-- ------------------------------------------------------------------------------------------------ ritmo da loja
-- A loja passa a saber quanto tempo tem para perguntar e quanto o cliente tem para responder.
create or replace function public.store_pace(store uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  s public.stores;
  r jsonb;
begin
  if not (app.store_can(store, 'pedidos') or app.is_city_staff(app.store_city(store))) then
    raise exception 'Sem acesso a esta loja';
  end if;
  select * into s from public.stores where id = store;
  select c.rules into r from public.cities c where c.id = s.city_id;
  return jsonb_build_object(
    'accept_minutes', greatest(1, coalesce(nullif(r->>'accept_minutes', '')::int, 3)),
    'auto_cancel_minutes', app.auto_cancel_minutes(s.city_id),
    'reconfirm_ask_minutes', app.reconfirm_ask_minutes(s.city_id),
    'reconfirm_answer_minutes', app.reconfirm_answer_minutes(s.city_id),
    'kitchen_mode', coalesce(nullif(r->>'kitchen_full_mode', ''), 'prazo'),
    'kitchen_limit', least(50, greatest(2, coalesce(nullif(r->>'kitchen_full_orders', '')::int, 8))),
    'kitchen_load', app.kitchen_load(store),
    'kitchen_auto_kind', s.kitchen_auto_kind,
    'kitchen_auto_at', s.kitchen_auto_at);
end $$;
revoke execute on function public.store_pace(uuid) from public, anon;
grant execute on function public.store_pace(uuid) to authenticated;
