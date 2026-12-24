-- A meta do entregador contava as entregas pela última alteração do pedido (updated_at).
-- Uma avaliação, um ajuste ou uma carga de dados depois da entrega jogava pedidos antigos
-- para "hoje" e para "esta semana", e a meta era paga antes da hora (na demonstração, a
-- meta do dia e a da semana pagaram R$ 70 com só 4 entregas). Agora a meta conta pela hora
-- da entrega (evento 'entregue' em order_events), igual ao "Hoje" do entregador.
-- Decisão do Danilo em 24/12. Valores, regras e o resto das funções ficam iguais.

-- Entregas feitas pelo entregador no dia ou na semana, pela hora do evento 'entregue'
create or replace function app.partner_delivered_count(pid uuid, period text, day date, wk date)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.orders o
  where o.partner_id = pid and o.status = 'entregue' and o.type = 'entrega'
    and exists (select 1 from public.order_events e
                where e.order_id = o.id and e.status = 'entregue'
                  and case period when 'dia' then app.sp_day(e.at) = day else app.week_of(e.at) = wk end);
$$;
revoke all on function app.partner_delivered_count(uuid, text, date, date) from public, anon, authenticated;

create or replace function app.orders_wallet_trigger()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  wk date := app.week_of(now());
  g public.partner_goals;
  done int;
  day date := app.sp_day(now());
begin
  if new.status <> 'entregue' or old.status = 'entregue' or new.type <> 'entrega' or new.partner_id is null then
    return null;
  end if;
  insert into public.wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, order_id, week, ref)
  values (new.city_id, 'parceiro', new.partner_id, 'entrega', coalesce(new.partner_amount_cents, 0) - new.partner_bonus_cents, new.id, wk, 'entrega:' || new.id);
  if new.partner_bonus_cents > 0 then
    insert into public.wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, order_id, week, ref)
    values (new.city_id, 'parceiro', new.partner_id, 'bonus', new.partner_bonus_cents, new.id, wk, 'bonus:' || new.id);
  end if;
  -- Dinheiro na mão do entregador: ele repassa no fechamento de segunda
  if new.payment_method = 'dinheiro_entrega' then
    insert into public.wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, order_id, week, ref)
    values (new.city_id, 'parceiro', new.partner_id, 'dinheiro_recebido', -new.total_cents, new.id, wk, 'dinheiro:' || new.id);
  end if;

  for g in select * from public.partner_goals pg where pg.city_id = new.city_id and pg.active
             and (pg.weekdays is null or extract(dow from now() at time zone 'America/Sao_Paulo')::smallint = any (pg.weekdays))
             and (pg.until_time is null or (now() at time zone 'America/Sao_Paulo')::time <= pg.until_time) loop
    done := app.partner_delivered_count(new.partner_id, g.period::text, day, wk);
    if done >= g.target then
      insert into public.wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, week, ref)
      values (new.city_id, 'parceiro', new.partner_id, 'meta', g.bonus_cents, wk,
              'meta:' || g.id || ':' || case g.period when 'dia' then day::text else wk::text end)
      on conflict do nothing;
    end if;
  end loop;
  return null;
end $$;

create or replace function public.partner_goals_progress()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  today date := app.sp_day(now());
  wk date := app.week_of(now());
  dow smallint := extract(dow from now() at time zone 'America/Sao_Paulo');
begin
  return jsonb_build_object(
    'level', app.partner_level(p),
    'rating', p.rating,
    'accept_rate', p.accept_rate,
    'rain_bonus_cents', app.rain_bonus(p.city_id),
    'rain_until', (select c.rules->>'rain_until' from public.cities c where c.id = p.city_id),
    'city', (select c.name from public.cities c where c.id = p.city_id),
    'goals', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', g.id, 'title', g.title, 'period', g.period, 'target', g.target, 'bonus_cents', g.bonus_cents,
        'until_time', to_char(g.until_time, 'HH24:MI'),
        'done', app.partner_delivered_count(p.id, g.period::text, today, wk),
        'paid', exists (select 1 from public.wallet_entries w where w.owner_type = 'parceiro' and w.owner_id = p.id
                 and w.ref = 'meta:' || g.id || ':' || case g.period when 'dia' then today::text else wk::text end))
        order by g.period, g.target), '[]')
      from public.partner_goals g where g.city_id = p.city_id and g.active and (g.weekdays is null or dow = any (g.weekdays))),
    'ranking', (select coalesce(jsonb_agg(r order by r.pos), '[]') from (
      select row_number() over (order by count(o.id) desc, pr.rating desc nulls last, pr.id) as pos,
             pr.id = p.id as me,
             split_part(coalesce(pf.full_name, 'Parceiro'), ' ', 1)
               || coalesce(' ' || left(nullif(split_part(pf.full_name, ' ', 2), ''), 1) || '.', '') as name,
             pr.rating, count(o.id) as deliveries
      from public.partners pr join public.profiles pf on pf.id = pr.id
      left join public.orders o on o.partner_id = pr.id and o.status = 'entregue'
        and exists (select 1 from public.order_events e where e.order_id = o.id and e.status = 'entregue' and app.week_of(e.at) = wk)
      where pr.city_id = p.city_id and pr.status = 'aprovado'
      group by pr.id, pf.full_name, pr.rating) r
      where r.pos <= 3 or r.me));
end $$;
