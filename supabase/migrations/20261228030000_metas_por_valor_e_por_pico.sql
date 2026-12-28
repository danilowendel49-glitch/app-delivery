-- Metas da cidade por valor e por horário de pico (regra aprovada pelo Danilo em 28/12, por card).
--   * Quem paga é a operação da cidade, como nas metas de entregas que já existiam.
--   * Meta por valor ('ganhos'): conta só o que o entregador ganhou com as entregas. Bônus de pico,
--     de chuva, de outra meta e gorjeta não entram na conta.
--   * Meta de pico ('pico'): conta as entregas concluídas dentro do horário que a cidade marcar.
--   * O bônus cai uma vez só por dia (ou por semana) na carteira, com teto de R$ 100,00 por meta.
--   * Nasce desligada: a cidade liga quando quiser. Quem não bate não perde nada, e a meta não
--     muda quem recebe pedido primeiro (o despacho não lê esta tabela).
-- As metas de entregas antigas seguem exatamente como estavam.

alter table public.partner_goals
  add column kind text not null default 'entregas',
  add column from_time time;

alter table public.partner_goals
  add constraint partner_goals_kind_check check (kind in ('entregas', 'ganhos', 'pico')),
  -- Teto do bônus nos dois tipos novos
  add constraint partner_goals_bonus_cap_check check (kind = 'entregas' or bonus_cents <= 10000),
  -- Meta por valor: alvo em centavos, de R$ 10,00 a R$ 20.000,00
  add constraint partner_goals_ganhos_check check (kind <> 'ganhos' or (target between 1000 and 2000000 and from_time is null)),
  -- Meta de pico: sempre do dia, com começo e fim do horário
  add constraint partner_goals_pico_check check (kind <> 'pico'
    or (period = 'dia' and from_time is not null and until_time is not null and from_time < until_time)),
  add constraint partner_goals_from_time_check check (from_time is null or kind = 'pico');

-- Os tipos novos sempre nascem desligados, venha o cadastro de onde vier
create or replace function app.partner_goals_start_off()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.kind <> 'entregas' then new.active := false; end if;
  return new;
end $$;
create trigger partner_goals_start_off before insert on public.partner_goals
  for each row execute function app.partner_goals_start_off();

-- Quanto o entregador ganhou só com entregas (sem bônus, meta nem gorjeta) no dia ou na semana
create or replace function app.partner_delivery_earned(pid uuid, period text, day date, wk date)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce(sum(w.amount_cents), 0)::int from public.wallet_entries w
  where w.owner_type = 'parceiro' and w.owner_id = pid and w.kind = 'entrega'
    and case period when 'dia' then app.sp_day(w.created_at) = day else app.week_of(w.created_at) = wk end;
$$;
revoke all on function app.partner_delivery_earned(uuid, text, date, date) from public, anon, authenticated;

-- Entregas concluídas dentro do horário (pela hora do evento 'entregue', fuso de São Paulo)
create or replace function app.partner_delivered_in_window(pid uuid, day date, t_from time, t_until time)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.orders o
  where o.partner_id = pid and o.status = 'entregue' and o.type = 'entrega'
    and exists (select 1 from public.order_events e
                where e.order_id = o.id and e.status = 'entregue' and app.sp_day(e.at) = day
                  and (e.at at time zone 'America/Sao_Paulo')::time between t_from and t_until);
$$;
revoke all on function app.partner_delivered_in_window(uuid, date, time, time) from public, anon, authenticated;

-- O quanto o entregador já fez de uma meta, na unidade dela (entregas ou centavos)
create or replace function app.partner_goal_done(g public.partner_goals, pid uuid, day date, wk date)
returns integer language sql stable security definer set search_path = '' as $$
  select case g.kind
    when 'ganhos' then app.partner_delivery_earned(pid, g.period, day, wk)
    when 'pico' then app.partner_delivered_in_window(pid, day, g.from_time, g.until_time)
    else app.partner_delivered_count(pid, g.period, day, wk) end;
$$;
revoke all on function app.partner_goal_done(public.partner_goals, uuid, date, date) from public, anon, authenticated;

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

  -- Metas: a de pico já confere o horário na contagem; nas outras, until_time é o limite do dia
  for g in select * from public.partner_goals pg where pg.city_id = new.city_id and pg.active
             and (pg.weekdays is null or extract(dow from now() at time zone 'America/Sao_Paulo')::smallint = any (pg.weekdays))
             and (pg.kind = 'pico' or pg.until_time is null or (now() at time zone 'America/Sao_Paulo')::time <= pg.until_time) loop
    done := app.partner_goal_done(g, new.partner_id, day, wk);
    if done >= g.target then
      -- A referência única (meta + dia ou semana) garante que o bônus cai uma vez só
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
    'personal', app.partner_personal_goal(p.id),
    'goals', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', g.id, 'title', g.title, 'kind', g.kind, 'period', g.period, 'target', g.target, 'bonus_cents', g.bonus_cents,
        'from_time', to_char(g.from_time, 'HH24:MI'),
        'until_time', to_char(g.until_time, 'HH24:MI'),
        'done', app.partner_goal_done(g, p.id, today, wk),
        'paid', exists (select 1 from public.wallet_entries w where w.owner_type = 'parceiro' and w.owner_id = p.id
                 and w.ref = 'meta:' || g.id || ':' || case g.period when 'dia' then today::text else wk::text end))
        order by g.period, g.kind, g.target), '[]')
      from public.partner_goals g where g.city_id = p.city_id and g.active and (g.weekdays is null or dow = any (g.weekdays))),
    -- Só a posição do próprio entregador: nome e número dos colegas não saem mais do banco
    'ranking_total', (select count(*)::int from public.partners pr where pr.city_id = p.city_id and pr.status = 'aprovado'),
    'ranking', (select coalesce(jsonb_agg(jsonb_build_object('pos', r.pos, 'me', true, 'deliveries', r.deliveries)), '[]') from (
      select row_number() over (order by count(o.id) desc, pr.rating desc nulls last, pr.id) as pos,
             pr.id = p.id as me, count(o.id) as deliveries
      from public.partners pr
      left join public.orders o on o.partner_id = pr.id and o.status = 'entregue'
        and exists (select 1 from public.order_events e where e.order_id = o.id and e.status = 'entregue' and app.week_of(e.at) = wk)
      where pr.city_id = p.city_id and pr.status = 'aprovado'
      group by pr.id, pr.rating) r
      where r.me));
end $$;
