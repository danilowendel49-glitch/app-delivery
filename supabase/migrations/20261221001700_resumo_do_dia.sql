-- Resumo do dia por WhatsApp: toda manhã, às 8h, o dono de cada loja recebe o resumo de ontem
-- da loja dele, e o franqueado recebe o resumo da cidade. Começa desligado: a cidade liga em
-- Taxas e regras > Regras (cities.rules.daily_summary_enabled = 1).
-- As mensagens entram na mesma fila das campanhas (campaign_sends), que já sai como "simulado"
-- enquanto não houver chave do WhatsApp. Não leva dado de cliente.

-- A fila passa a aceitar mensagem que não é de campanha
alter table public.campaign_sends alter column campaign_id drop not null;
create unique index campaign_sends_summary_key on public.campaign_sends (profile_id, ref) where campaign_id is null;

-- Texto do resumo de uma loja num dia (null quando a loja não teve movimento)
create function app.store_day_summary(p_store uuid, p_day date)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  t0 timestamptz := (p_day::timestamp at time zone 'America/Sao_Paulo');
  t1 timestamptz := ((p_day + 1)::timestamp at time zone 'America/Sao_Paulo');
  store_name text;
  sold int; sales bigint; delivered int; cancelled int; prep numeric;
begin
  select s.name into store_name from public.stores s where s.id = p_store;
  select count(*) filter (where app.is_sale(o.status)),
         coalesce(sum(o.subtotal_cents) filter (where app.is_sale(o.status)), 0),
         count(*) filter (where o.status = 'entregue'),
         count(*) filter (where o.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado')
           and exists (select 1 from public.order_events e where e.order_id = o.id and e.status = 'enviado_loja')),
         avg((select extract(epoch from (min(r.at) - min(a.at))) / 60
              from public.order_events a, public.order_events r
              where a.order_id = o.id and a.status = 'aceito' and r.order_id = o.id and r.status = 'pronto'))
    into sold, sales, delivered, cancelled, prep
  from public.orders o where o.store_id = p_store and o.created_at >= t0 and o.created_at < t1;
  if sold = 0 and cancelled = 0 then return null; end if;
  return format('Resumo de %s da loja %s: %s, %s em vendas. %s, %s.%s',
    to_char(p_day, 'DD/MM'), store_name,
    case sold when 1 then '1 pedido' else sold || ' pedidos' end, app.brl(sales::int),
    case delivered when 1 then '1 entregue' else delivered || ' entregues' end,
    case cancelled when 0 then 'nenhum cancelado' when 1 then '1 cancelado' else cancelled || ' cancelados' end,
    case when round(prep) >= 1 then format(' Preparo médio de %s min.', round(prep)) else '' end);
end $$;
revoke all on function app.store_day_summary(uuid, date) from public, anon, authenticated;

-- Texto do resumo da cidade num dia (null quando não houve movimento)
create function app.city_day_summary(p_city uuid, p_day date)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  t0 timestamptz := (p_day::timestamp at time zone 'America/Sao_Paulo');
  t1 timestamptz := ((p_day + 1)::timestamp at time zone 'America/Sao_Paulo');
  city_name text;
  sold int; sales bigint; cancelled int; stores int; partners int; best text;
begin
  select c.name into city_name from public.cities c where c.id = p_city;
  select count(*) filter (where app.is_sale(o.status)),
         coalesce(sum(o.subtotal_cents) filter (where app.is_sale(o.status)), 0),
         count(*) filter (where o.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado')
           and exists (select 1 from public.order_events e where e.order_id = o.id and e.status = 'enviado_loja')),
         count(distinct o.store_id) filter (where app.is_sale(o.status)),
         count(distinct o.partner_id) filter (where o.status = 'entregue')
    into sold, sales, cancelled, stores, partners
  from public.orders o where o.city_id = p_city and o.created_at >= t0 and o.created_at < t1;
  if sold = 0 and cancelled = 0 then return null; end if;
  select s.name into best
  from public.orders o join public.stores s on s.id = o.store_id
  where o.city_id = p_city and o.created_at >= t0 and o.created_at < t1 and app.is_sale(o.status)
  group by s.id, s.name order by sum(o.subtotal_cents) desc, s.name limit 1;
  return format('Resumo de %s em %s: %s, %s em vendas, %s. %s e %s.%s',
    to_char(p_day, 'DD/MM'), city_name,
    case sold when 1 then '1 pedido' else sold || ' pedidos' end, app.brl(sales::int),
    case cancelled when 0 then 'nenhum cancelado' when 1 then '1 cancelado' else cancelled || ' cancelados' end,
    case stores when 1 then '1 loja vendeu' else stores || ' lojas venderam' end,
    case partners when 1 then '1 entregador fez entregas' else partners || ' entregadores fizeram entregas' end,
    case when best is not null then format(' Loja que mais vendeu: %s.', best) else '' end);
end $$;
revoke all on function app.city_day_summary(uuid, date) from public, anon, authenticated;

-- Põe na fila os resumos de um dia (padrão: ontem). Rodar duas vezes não manda em dobro.
create function app.run_daily_summaries(p_day date default ((now() at time zone 'America/Sao_Paulo')::date - 1))
returns integer language plpgsql security definer set search_path = '' as $$
declare
  n int := 0;
  k int;
begin
  perform app.as_server();
  insert into public.campaign_sends (campaign_id, city_id, profile_id, channel, message, ref)
  select null, s.city_id, r.profile_id, 'whatsapp', m.message, format('resumo_loja:%s:%s', s.id, p_day)
  from public.stores s
  join public.user_roles r on r.store_id = s.id and r.role = 'loja_dono'
  cross join lateral (select app.store_day_summary(s.id, p_day) as message) m
  where app.city_rule(s.city_id, 'daily_summary_enabled', 0) = 1 and m.message is not null
  on conflict (profile_id, ref) where campaign_id is null do nothing;
  get diagnostics k = row_count; n := n + k;

  insert into public.campaign_sends (campaign_id, city_id, profile_id, channel, message, ref)
  select null, c.id, r.profile_id, 'whatsapp', m.message, format('resumo_cidade:%s:%s', c.id, p_day)
  from public.cities c
  join public.user_roles r on r.city_id = c.id and r.role = 'cidade_admin'
  cross join lateral (select app.city_day_summary(c.id, p_day) as message) m
  where app.city_rule(c.id, 'daily_summary_enabled', 0) = 1 and m.message is not null
  on conflict (profile_id, ref) where campaign_id is null do nothing;
  get diagnostics k = row_count; n := n + k;
  return n;
end $$;
revoke all on function app.run_daily_summaries(date) from public, anon, authenticated;

-- Todo dia às 8h de Goiás (11h UTC)
select cron.schedule('resumo-do-dia', '0 11 * * *', 'select app.run_daily_summaries()');

-- Prévia para a central: o que sairia hoje (resumo de ontem) e os últimos envios
create function public.city_summary_preview(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  d date := (now() at time zone 'America/Sao_Paulo')::date - 1;
begin
  if not app.is_city_staff(city) then raise exception 'Sem permissão'; end if;
  return jsonb_build_object(
    'day', d,
    'enabled', app.city_rule(city, 'daily_summary_enabled', 0) = 1,
    'city_message', app.city_day_summary(city, d),
    'stores', (select coalesce(jsonb_agg(jsonb_build_object('store', x.name, 'message', x.message,
                  'has_owner', x.has_owner) order by x.name), '[]')
               from (select s.name, app.store_day_summary(s.id, d) as message,
                       exists (select 1 from public.user_roles r where r.store_id = s.id and r.role = 'loja_dono') as has_owner
                     from public.stores s where s.city_id = city_summary_preview.city) x
               where x.message is not null),
    'recent', (select coalesce(jsonb_agg(jsonb_build_object('at', x.created_at, 'to', x.full_name, 'status', x.status,
                  'kind', x.kind) order by x.created_at desc), '[]')
               from (select cs.created_at, p.full_name, cs.status,
                       case when cs.ref like 'resumo_loja:%' then 'loja' else 'cidade' end as kind
                     from public.campaign_sends cs join public.profiles p on p.id = cs.profile_id
                     where cs.city_id = city_summary_preview.city and cs.campaign_id is null
                     order by cs.created_at desc limit 20) x));
end $$;
revoke execute on function public.city_summary_preview(uuid) from public, anon;
grant execute on function public.city_summary_preview(uuid) to authenticated;
