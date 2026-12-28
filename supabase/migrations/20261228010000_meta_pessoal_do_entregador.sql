-- Meta pessoal do entregador (pedido do Danilo em 28/12): na aba Metas só apareciam as metas da cidade,
-- que pagam bônus. Agora o entregador também marca uma meta só dele, em entregas ou em reais, no dia ou
-- na semana, e acompanha quanto falta (como o "earnings goal" do app de entregador do DoorDash).
-- A meta pessoal é só um marcador: não paga nada, não entra na carteira, não muda despacho, nível,
-- ranking nem as metas da cidade. Ninguém além do próprio entregador vê.

create table public.partner_personal_goals (
  partner_id uuid primary key references public.partners (id) on delete cascade,
  kind text not null,
  period text not null,
  target integer not null,
  updated_at timestamptz not null default now(),
  constraint partner_personal_goals_kind check (kind in ('entregas', 'ganhos')),
  constraint partner_personal_goals_period check (period in ('dia', 'semana')),
  -- entregas: 1 a 300; ganhos em centavos: R$ 10,00 a R$ 20.000,00
  constraint partner_personal_goals_target check (
    (kind = 'entregas' and target between 1 and 300) or (kind = 'ganhos' and target between 1000 and 2000000))
);
alter table public.partner_personal_goals enable row level security;
-- Sem leitura direta: só pelas funções abaixo, sempre do próprio entregador.
revoke all on public.partner_personal_goals from anon, authenticated;

-- Ganhos do entregador no dia ou na semana: as mesmas entradas do "Ganhos de hoje" do início.
create or replace function app.partner_earned(pid uuid, period text)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce(sum(w.amount_cents), 0)::int from public.wallet_entries w
  where w.owner_type = 'parceiro' and w.owner_id = pid and w.kind in ('entrega', 'bonus', 'meta')
    and case period when 'dia' then app.sp_day(w.created_at) = app.sp_day(now())
                    else app.week_of(w.created_at) = app.week_of(now()) end;
$$;
revoke all on function app.partner_earned(uuid, text) from public, anon, authenticated;

-- Meta pessoal com o quanto já fez. Null quando não marcou nenhuma.
create or replace function app.partner_personal_goal(pid uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('kind', g.kind, 'period', g.period, 'target', g.target,
    'done', case g.kind
      when 'entregas' then app.partner_delivered_count(pid, g.period, app.sp_day(now()), app.week_of(now()))
      else app.partner_earned(pid, g.period) end)
  from public.partner_personal_goals g where g.partner_id = pid;
$$;
revoke all on function app.partner_personal_goal(uuid) from public, anon, authenticated;

-- Marcar ou trocar a meta pessoal
create or replace function public.partner_set_personal_goal(kind text, period text, target integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
begin
  if p.id is null then raise exception 'Você ainda não é parceiro' using errcode = '42501'; end if;
  if kind not in ('entregas', 'ganhos') or period not in ('dia', 'semana') then
    raise exception 'Escolha entregas ou ganhos, no dia ou na semana' using errcode = '22023';
  end if;
  if kind = 'entregas' and (target is null or target not between 1 and 300) then
    raise exception 'A meta de entregas vai de 1 a 300' using errcode = '22023';
  end if;
  if kind = 'ganhos' and (target is null or target not between 1000 and 2000000) then
    raise exception 'A meta de ganhos vai de R$ 10,00 a R$ 20.000,00' using errcode = '22023';
  end if;
  insert into public.partner_personal_goals as g (partner_id, kind, period, target)
  values (p.id, kind, period, target)
  on conflict (partner_id) do update set kind = excluded.kind, period = excluded.period, target = excluded.target, updated_at = now();
  return app.partner_personal_goal(p.id);
end $$;
revoke execute on function public.partner_set_personal_goal(text, text, integer) from public, anon;
grant execute on function public.partner_set_personal_goal(text, text, integer) to authenticated;

-- Tirar a meta pessoal
create or replace function public.partner_clear_personal_goal()
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
begin
  if p.id is null then raise exception 'Você ainda não é parceiro' using errcode = '42501'; end if;
  delete from public.partner_personal_goals where partner_id = p.id;
end $$;
revoke execute on function public.partner_clear_personal_goal() from public, anon;
grant execute on function public.partner_clear_personal_goal() to authenticated;

-- partner_goals_progress passa a mandar também a meta pessoal ('personal'). O resto fica igual ao de 24/12.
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
