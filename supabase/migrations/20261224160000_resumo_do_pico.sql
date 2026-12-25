-- Resumo automático quando o pico acaba (decisão do Danilo por card, 25/12: no painel e no celular).
-- O pico de uma cidade é o tempo em que vale um horário de pico cadastrado, o movimento alto (falta
-- entregador) ou o bônus ligado na hora. A cada 5 minutos o servidor confere: quando o pico começa,
-- abre um registro; depois de 10 minutos sem pico, fecha, monta o resumo e manda ao gestor da cidade
-- por WhatsApp (o mesmo caminho do resumo do dia). Picos de menos de 15 minutos não viram resumo.

create table public.peak_reports (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  started_at timestamptz not null,
  last_peak_at timestamptz not null,
  had_window boolean not null default false, -- algum horário de pico cadastrado valeu durante esse pico
  ended_at timestamptz,
  summary jsonb,
  created_at timestamptz not null default now(),
  check (ended_at is null or (ended_at >= started_at and summary is not null))
);
create unique index peak_reports_open_idx on public.peak_reports (city_id) where ended_at is null;
create index peak_reports_city_idx on public.peak_reports (city_id, started_at desc);
alter table public.peak_reports enable row level security;
revoke all on public.peak_reports from public, anon, authenticated;

-- Está em pico agora? (horário cadastrado, movimento alto ou bônus ligado na hora)
create function app.in_peak(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select (app.peak_now(c, now())).id is not null
      or coalesce((app.city_capacity(c) ->> 'active')::boolean, false)
      or coalesce(app.peak_boost_until(c, now()) > now(), false);
$$;
revoke all on function app.in_peak(uuid) from public, anon, authenticated;

-- Os números de um pico, de t0 até t1
create function app.peak_summary(c uuid, t0 timestamptz, t1 timestamptz)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  r jsonb;
begin
  with o as (
    select x.*, app.status_at(x.id, 'entregue') as done_at, app.order_promised_at(x) as promised
    from public.orders x where x.city_id = c and x.created_at >= t0 and x.created_at <= t1
      and x.status not in ('criado', 'aguardando_pagamento', 'agendado')
  ), late as (
    select * from o where o.status = 'entregue' and o.done_at > o.promised
  ), rd as (
    select * from public.rides x where x.city_id = c and x.created_at >= t0 and x.created_at <= t1
  ), acts as (
    select a.action, count(*)::int as n from public.audit_log a
    where a.city_id = c and a.at >= t0 and a.at <= t1 + interval '10 minutes'
      and a.action in ('bonus_pico_ligado', 'chamar_entregadores', 'entrega_curta_desfeita', 'avisar_atrasados')
    group by a.action
  )
  select jsonb_build_object(
    'orders', (select count(*) from o)::int,
    'delivered', (select count(*) from o where o.status = 'entregue')::int,
    'late', (select count(*) from late)::int,
    'cancelled', (select count(*) from o where o.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado'))::int,
    'avg_minutes', (select round(avg(extract(epoch from o.done_at - o.created_at) / 60))::int from o where o.done_at is not null),
    'sales_cents', (select coalesce(sum(o.subtotal_cents), 0) from o where app.is_sale(o.status))::bigint,
    'partners', (select count(distinct o.partner_id) from o where o.status = 'entregue' and o.partner_id is not null)::int,
    'parcels', (select count(*) from rd where rd.kind = 'encomenda')::int,
    'rides', (select count(*) from rd where rd.kind = 'moto')::int,
    'rides_cancelled', (select count(*) from rd where rd.status = 'cancelada')::int,
    'late_stores', coalesce((select jsonb_agg(jsonb_build_object('name', t.name, 'late', t.n) order by t.n desc, t.name)
       from (select s.name, count(*)::int as n from late join public.stores s on s.id = late.store_id
             group by s.name order by count(*) desc, s.name limit 3) t), '[]'),
    'cancel_reasons', coalesce((select jsonb_agg(jsonb_build_object('reason', t.reason, 'n', t.n) order by t.n desc, t.reason)
       from (select coalesce(nullif(btrim(o.cancel_reason), ''), 'Sem motivo') as reason, count(*)::int as n from o
             where o.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado')
             group by 1 order by 2 desc, 1 limit 3) t), '[]'),
    'actions', coalesce((select jsonb_object_agg(acts.action, acts.n) from acts), '{}')
  ) into r;
  return r;
end $$;
revoke all on function app.peak_summary(uuid, timestamptz, timestamptz) from public, anon, authenticated;

-- Texto curto para o WhatsApp do gestor
create function app.peak_summary_text(city_name text, t0 timestamptz, t1 timestamptz, s jsonb)
returns text language sql stable set search_path = '' as $$
  select format('Resumo do pico em %s (%s às %s): %s, %s entregues (%s), %s.%s%s%s Veja no painel, em Horários de pico.',
    city_name,
    to_char(t0 at time zone 'America/Sao_Paulo', 'HH24:MI'), to_char(t1 at time zone 'America/Sao_Paulo', 'HH24:MI'),
    case (s->>'orders')::int when 1 then '1 pedido' else (s->>'orders') || ' pedidos' end,
    s->>'delivered',
    case (s->>'late')::int when 0 then 'nenhum atrasado' when 1 then '1 atrasado' else (s->>'late') || ' atrasados' end,
    case (s->>'cancelled')::int when 0 then 'nenhum cancelado' when 1 then '1 cancelado' else (s->>'cancelled') || ' cancelados' end,
    case when s->>'avg_minutes' is not null then format(' Média de %s min do pedido à entrega.', s->>'avg_minutes') else '' end,
    case when jsonb_array_length(s->'late_stores') > 0
         then format(' Mais atrasos: %s (%s).', s->'late_stores'->0->>'name', s->'late_stores'->0->>'late') else '' end,
    case when (s->>'parcels')::int + (s->>'rides')::int > 0
         then format(' Encomendas: %s. Corridas: %s.', s->>'parcels', s->>'rides') else '' end);
$$;
revoke all on function app.peak_summary_text(text, timestamptz, timestamptz, jsonb) from public, anon, authenticated;

-- Roda a cada 5 minutos. Devolve quantos resumos fechou.
create function app.peak_watch()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  c record;
  rep public.peak_reports;
  s jsonb;
  n int := 0;
begin
  perform app.as_server();
  for c in select id, name from public.cities where status = 'ativa' loop
    select * into rep from public.peak_reports p where p.city_id = c.id and p.ended_at is null;
    if app.in_peak(c.id) then
      if rep.id is null then
        insert into public.peak_reports (city_id, started_at, last_peak_at, had_window)
        values (c.id, now(), now(), (app.peak_now(c.id, now())).id is not null);
      else
        update public.peak_reports set last_peak_at = now(),
          had_window = had_window or (app.peak_now(c.id, now())).id is not null where id = rep.id;
      end if;
    elsif rep.id is not null and now() - rep.last_peak_at >= interval '10 minutes' then
      if rep.last_peak_at - rep.started_at < interval '15 minutes' then
        delete from public.peak_reports where id = rep.id;
      else
        s := app.peak_summary(c.id, rep.started_at, rep.last_peak_at) || jsonb_build_object('had_window', rep.had_window);
        update public.peak_reports set ended_at = rep.last_peak_at, summary = s where id = rep.id;
        insert into public.campaign_sends (campaign_id, city_id, profile_id, channel, message, ref)
        select null, c.id, r.profile_id, 'whatsapp', app.peak_summary_text(c.name, rep.started_at, rep.last_peak_at, s),
               'resumo_pico:' || rep.id
        from public.user_roles r where r.city_id = c.id and r.role = 'cidade_admin'
        on conflict (profile_id, ref) where campaign_id is null do nothing;
        n := n + 1;
      end if;
    end if;
  end loop;
  return n;
end $$;
revoke all on function app.peak_watch() from public, anon, authenticated;

select cron.schedule('resumo-do-pico', '*/5 * * * *', 'select app.peak_watch()');

-- Painel: o pico de agora (se houver) e os últimos resumos
create function public.city_peak_reports(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  cur public.peak_reports;
begin
  perform app.require_city_screen(city, 'pico');
  select * into cur from public.peak_reports p where p.city_id = city and p.ended_at is null;
  return jsonb_build_object(
    'current', case when cur.id is null then null else jsonb_build_object(
      'started_at', cur.started_at,
      'summary', app.peak_summary(city, cur.started_at, now()) || jsonb_build_object('had_window', cur.had_window)) end,
    'reports', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'started_at', p.started_at,
        'ended_at', p.ended_at, 'summary', p.summary) order by p.started_at desc)
      from (select * from public.peak_reports p where p.city_id = city and p.ended_at is not null
            order by p.started_at desc limit 10) p), '[]'));
end $$;
revoke all on function public.city_peak_reports(uuid) from public, anon;
grant execute on function public.city_peak_reports(uuid) to authenticated;
