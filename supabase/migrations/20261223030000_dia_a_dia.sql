-- Lote D: dia a dia da loja, da central e do entregador.
-- 1) Limite de dinheiro na mão do entregador (regra da cidade cash_limit_cents, padrão R$ 300,00; 0 = sem limite).
-- 2) Cozinha cheia: a loja soma minutos ao prazo sem fechar.
-- 3) Motoboy não chegou: pedido pronto há N minutos (courier_late_minutes, padrão 20) avisa a central com prioridade.
-- 4) Saúde da operação: entregador parado e pedidos de SOS.
-- 5) SOS do entregador, com a última localização.

-- ------------------------------------------------------------------------------------------------ dinheiro na mão
create or replace function app.cash_limit_cents(city uuid)
returns int language sql stable security definer set search_path = '' as $$
  select greatest(0, coalesce((select nullif(c.rules->>'cash_limit_cents', '')::int from public.cities c where c.id = city), 30000));
$$;

-- Dinheiro recebido de clientes e ainda não entregue à central, na semana em aberto (o fechamento de segunda zera)
create or replace function app.partner_cash_in_hand(pid uuid)
returns int language sql stable security definer set search_path = '' as $$
  select coalesce(-sum(w.amount_cents), 0)::int from public.wallet_entries w
  where w.owner_type = 'parceiro' and w.owner_id = pid and w.week = app.week_of(now())
    and w.kind in ('dinheiro_recebido', 'dinheiro_entregue');
$$;

create or replace function app.partner_block_reason(pid uuid, o public.orders)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select case
       when cardinality(r.only_store_ids) > 0 and not (o.store_id = any (r.only_store_ids)) then 'só entrega para outras lojas'
       when o.store_id = any (r.blocked_store_ids) then 'não entrega para esta loja'
       when o.payment_method = any (r.blocked_payment_methods) then 'não aceita esta forma de pagamento'
       when cardinality(r.only_neighborhood_ids) > 0 and not exists (
              select 1 from public.neighborhoods n
              where n.id = any (r.only_neighborhood_ids) and n.name = o.address_snapshot->>'neighborhood') then 'não entrega neste bairro'
     end
     from public.partner_restrictions r where r.partner_id = pid),
    case when o.payment_method = 'dinheiro_entrega' and app.cash_limit_cents(o.city_id) > 0
              and app.partner_cash_in_hand(pid) >= app.cash_limit_cents(o.city_id)
         then 'atingiu o limite de dinheiro na mão' end);
$$;

create or replace function public.partner_cash_status()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  lim int;
  cash int;
begin
  if p.id is null then raise exception 'Só para entregadores'; end if;
  lim := app.cash_limit_cents(p.city_id);
  cash := app.partner_cash_in_hand(p.id);
  return jsonb_build_object('cash_cents', cash, 'limit_cents', lim, 'blocked', lim > 0 and cash >= lim,
                            'near', lim > 0 and cash >= lim * 0.8 and cash < lim);
end $$;
revoke execute on function public.partner_cash_status() from public, anon;
grant execute on function public.partner_cash_status() to authenticated;

-- ------------------------------------------------------------------------------------------------ cozinha cheia
alter table public.stores
  add column busy_extra_minutes integer not null default 0 check (busy_extra_minutes between 0 and 60),
  add column busy_until timestamptz;
select app.hide_columns('public.stores', array['commission_bp', 'launched_commission_bp', 'unattended_fee_cents',
  'pix_key', 'document', 'gateway_account_id', 'review_note', 'billing_block_prev']);

-- Soma (ou tira) minutos do prazo de preparo. O prazo que o cliente vê é stores.prep_minutes,
-- então o acréscimo entra nele e sai sozinho quando o tempo acaba ou a loja desliga.
create or replace function public.store_set_busy(store uuid, extra_minutes int, hours int default 2)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.stores;
  extra int := coalesce(extra_minutes, 0);
begin
  if not (app.store_can(store, 'pedidos') or app.is_city_staff(app.store_city(store))) then
    raise exception 'Sem acesso a esta loja';
  end if;
  if extra not in (0, 10, 20, 30) then raise exception 'Escolha 10, 20 ou 30 minutos'; end if;
  if hours is null or hours < 1 or hours > 6 then raise exception 'Escolha de 1 a 6 horas'; end if;
  select * into s from public.stores where id = store for update;
  update public.stores set
    prep_minutes = greatest(1, s.prep_minutes - s.busy_extra_minutes + extra),
    busy_extra_minutes = extra,
    busy_until = case when extra > 0 then now() + make_interval(hours => hours) end
  where id = store returning * into s;
  return jsonb_build_object('extra_minutes', s.busy_extra_minutes, 'until', s.busy_until, 'prep_minutes', s.prep_minutes);
end $$;
revoke execute on function public.store_set_busy(uuid, int, int) from public, anon;
grant execute on function public.store_set_busy(uuid, int, int) to authenticated;

create or replace function app.busy_expire()
returns void language sql security definer set search_path = '' as $$
  update public.stores set prep_minutes = greatest(1, prep_minutes - busy_extra_minutes), busy_extra_minutes = 0, busy_until = null
  where busy_extra_minutes > 0 and busy_until is not null and busy_until <= now();
$$;
select cron.schedule('cozinha-cheia-desliga', '* * * * *', $$select app.busy_expire()$$);

-- ------------------------------------------------------------------------------------------------ motoboy não chegou
alter table public.orders add column courier_late_at timestamptz;
select app.hide_columns('public.orders', array['delivery_code']);

create or replace function app.courier_late_minutes(city uuid)
returns int language sql stable security definer set search_path = '' as $$
  select greatest(1, coalesce((select nullif(c.rules->>'courier_late_minutes', '')::int from public.cities c where c.id = city), 20));
$$;

create or replace function public.store_courier_late(order_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.orders := app.store_order_for_update(order_id);
  ready_at timestamptz;
  wait_min int;
begin
  if o.type <> 'entrega' or o.own_delivery then raise exception 'Este pedido não usa entregador do app'; end if;
  if o.status <> 'pronto' then raise exception 'Use este aviso quando o pedido estiver pronto esperando o entregador'; end if;
  if o.partner_at_store_at is not null then raise exception 'O entregador já chegou na loja'; end if;
  ready_at := app.status_at(o.id, 'pronto');
  wait_min := app.courier_late_minutes(o.city_id);
  if ready_at is null or ready_at > now() - make_interval(mins => wait_min) then
    raise exception 'Espere % minutos com o pedido pronto antes de avisar a central', wait_min;
  end if;
  if o.courier_late_at is null then
    perform app.as_server();
    update public.orders set courier_late_at = now(), dispatch_alert = true where id = o.id;
  end if;
  return jsonb_build_object('reported', true, 'wait_minutes', wait_min);
end $$;
revoke execute on function public.store_courier_late(uuid) from public, anon;
grant execute on function public.store_courier_late(uuid) to authenticated;

-- A loja sabe quantos minutos esperar (a regra fica em cities.rules, que a loja não lê)
create or replace function public.store_courier_late_minutes(store uuid)
returns int language plpgsql stable security definer set search_path = '' as $$
begin
  if not (app.store_can(store, 'pedidos') or app.is_city_staff(app.store_city(store))) then
    raise exception 'Sem acesso a esta loja';
  end if;
  return app.courier_late_minutes(app.store_city(store));
end $$;
revoke execute on function public.store_courier_late_minutes(uuid) from public, anon;
grant execute on function public.store_courier_late_minutes(uuid) to authenticated;

-- ------------------------------------------------------------------------------------------------ saúde da operação
create or replace function public.city_health(city uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
begin
  if not app.city_can(city, 'saude') then raise exception 'Sem permissão nesta cidade'; end if;
  return jsonb_build_object(
    'checked_at', now(),
    -- Comanda esperando impressão há mais de 5 minutos: impressora desligada ou programa fechado
    'printers', (select coalesce(jsonb_agg(d order by d.since), '[]') from (
        select s.id as store_id, s.name as store, count(*) as jobs, min(j.created_at) as since
        from public.print_jobs j join public.stores s on s.id = j.store_id
        where j.city_id = city and j.printed_at is null
          and j.created_at < now() - interval '5 minutes' and j.created_at > now() - interval '24 hours'
        group by s.id, s.name) d),
    -- Pedido esperando a loja aceitar há mais de 3 minutos: som desligado ou painel fechado
    'stores', (select coalesce(jsonb_agg(d order by d.since), '[]') from (
        select s.id as store_id, s.name as store, count(*) as orders, min(app.status_at(o.id, 'enviado_loja')) as since
        from public.orders o join public.stores s on s.id = o.store_id
        where o.city_id = city and o.status = 'enviado_loja'
          and app.status_at(o.id, 'enviado_loja') < now() - interval '3 minutes'
        group by s.id, s.name) d),
    -- Reembolso que falhou, ou que está na fila há mais de 30 minutos, ou esperando aprovação há mais de 2 horas
    'refunds', (select coalesce(jsonb_agg(d order by d.since), '[]') from (
        select r.id, o.id as order_id, o.number, s.name as store, r.amount_cents, r.status, r.reason, r.created_at as since
        from public.refunds r join public.payments p on p.id = r.payment_id
        join public.orders o on o.id = p.order_id join public.stores s on s.id = o.store_id
        where o.city_id = city and (r.status = 'falhou'
          or (r.status = 'pendente' and r.created_at < now() - interval '30 minutes')
          or (r.status = 'aguardando_aprovacao' and r.created_at < now() - interval '2 hours'))) d),
    -- Pagamento confirmado em pedido cancelado e sem nenhuma devolução registrada
    'payments', (select coalesce(jsonb_agg(d order by d.since), '[]') from (
        select o.id as order_id, o.number, s.name as store, p.amount_cents, o.updated_at as since
        from public.payments p join public.orders o on o.id = p.order_id join public.stores s on s.id = o.store_id
        where o.city_id = city and p.status = 'confirmado' and p.method in ('pix_online', 'cartao_online') and p.amount_cents > 0
          and o.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado')
          and not exists (select 1 from public.refunds r where r.payment_id = p.id)) d),
    -- Pedido pronto sem entregador há mais de 10 minutos
    'dispatch', (select coalesce(jsonb_agg(d order by d.since), '[]') from (
        select o.id as order_id, o.number, s.name as store, app.status_at(o.id, 'pronto') as since
        from public.orders o join public.stores s on s.id = o.store_id
        where o.city_id = city and o.type = 'entrega' and o.status = 'pronto' and o.partner_id is null and not o.own_delivery
          and app.status_at(o.id, 'pronto') < now() - interval '10 minutes') d),
    -- Loja avisou que o motoboy não chegou
    'courier_late', (select coalesce(jsonb_agg(d order by d.since), '[]') from (
        select o.id as order_id, o.number, s.name as store, o.courier_late_at as since
        from public.orders o join public.stores s on s.id = o.store_id
        where o.city_id = city and o.status = 'pronto' and o.courier_late_at is not null and o.partner_at_store_at is null) d),
    -- Entregador parado: aceitou há mais de 20 minutos e não chegou na loja, ou coletou há mais de 40 e não entregou
    'stalled', (select coalesce(jsonb_agg(d order by d.since), '[]') from (
        select o.id as order_id, o.number, s.name as store, split_part(coalesce(pf.full_name, 'Entregador'), ' ', 1) as partner,
               case when o.status = 'coletado' then 'entrega' else 'coleta' end as stage,
               case when o.status = 'coletado' then app.status_at(o.id, 'coletado') else o.partner_accepted_at end as since
        from public.orders o join public.stores s on s.id = o.store_id left join public.profiles pf on pf.id = o.partner_id
        where o.city_id = city and o.type = 'entrega' and o.partner_id is not null
          and ((o.status in ('aceito', 'em_preparo', 'pronto') and o.partner_at_store_at is null
                and o.partner_accepted_at < now() - interval '20 minutes')
            or (o.status = 'coletado' and app.status_at(o.id, 'coletado') < now() - interval '40 minutes'))) d),
    -- SOS de entregador ainda sem resposta
    'sos', (select coalesce(jsonb_agg(d order by d.since), '[]') from (
        select t.id as ticket_id, split_part(coalesce(pf.full_name, 'Entregador'), ' ', 1) as partner, t.body, t.created_at as since
        from public.support_tickets t left join public.profiles pf on pf.id = t.author_id
        where t.city_id = city and t.status = 'aberto' and t.category = 'sos') d),
    -- Mensagens (WhatsApp, e-mail) que deram erro nas últimas 24 horas
    'messages', (select count(*) from public.campaign_sends m
        where m.city_id = city and m.status = 'falhou' and m.created_at > now() - interval '24 hours'),
    'online_partners', (select count(*) from public.partners pa where pa.city_id = city and pa.online)
  );
end $$;

-- ------------------------------------------------------------------------------------------------ SOS do entregador
alter table public.support_tickets drop constraint support_category_known;
alter table public.support_tickets add constraint support_category_known
  check (category = any (array['duvida', 'sugestao', 'problema', 'sos']));

create or replace function public.partner_occurrence(kind text, note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  label text;
  txt text := nullif(left(trim(coalesce(note, '')), 1000), '');
  pname text;
  subj text;
  ticket uuid;
  place text;
begin
  if p.id is null then raise exception 'Só para entregadores'; end if;
  label := case kind when 'sos' then 'SOS: preciso de ajuda agora'
                     when 'acidente' then 'Sofri um acidente' when 'veiculo' then 'Problema no veículo'
                     when 'roubo' then 'Roubo ou assalto' when 'app' then 'Problema no app'
                     when 'documentos' then 'Atualizar documentos ou veículo' when 'outro' then 'Outro assunto' end;
  if label is null then raise exception 'Escolha o que aconteceu'; end if;
  if kind in ('outro', 'documentos') and txt is null then raise exception 'Conte em poucas palavras o que aconteceu'; end if;

  select split_part(trim(coalesce(pf.full_name, 'Entregador')), ' ', 1) into pname from public.profiles pf where pf.id = p.id;
  subj := 'Entregador · ' || coalesce(nullif(pname, ''), 'Entregador') || ': ' || label;

  -- Tocar duas vezes no mesmo assunto não abre dois chamados
  select t.id into ticket from public.support_tickets t
  where t.author_id = p.id and t.order_id is null and t.subject = subj and t.status = 'aberto';
  if ticket is not null then return ticket; end if;
  -- O SOS nunca é barrado pelo limite de ocorrências abertas
  if kind <> 'sos' and (select count(*) from public.support_tickets t where t.author_id = p.id and t.order_id is null and t.status = 'aberto') >= 3 then
    raise exception 'Você já tem 3 ocorrências abertas. A central vai responder.';
  end if;

  if kind = 'sos' then
    -- Última localização conhecida, para a central saber onde ele está
    place := case when p.position is null then 'Sem localização recente.'
      else 'Última localização (' || to_char(p.position_updated_at at time zone 'America/Sao_Paulo', 'HH24:MI') || '): https://www.google.com/maps?q='
           || round(extensions.st_y(p.position::extensions.geometry)::numeric, 6) || ',' || round(extensions.st_x(p.position::extensions.geometry)::numeric, 6) end;
    txt := left(concat_ws(E'\n', txt, place), 2000);
  end if;

  insert into public.support_tickets (city_id, author_id, subject, category, body)
  values (p.city_id, p.id, subj, case when kind = 'sos' then 'sos' else 'problema' end, coalesce(txt, ''))
  returning id into ticket;

  -- Acidente, veículo, roubo ou SOS com entrega em andamento: acende o aviso dos pedidos na central,
  -- para alguém passar a entrega para outro entregador. Não muda nada no cadastro de quem avisou.
  if kind in ('acidente', 'veiculo', 'roubo', 'sos') then
    perform app.as_server();
    update public.orders set dispatch_alert = true
    where partner_id = p.id and status in ('aceito', 'em_preparo', 'pronto', 'coletado');
  end if;
  return ticket;
end $$;
