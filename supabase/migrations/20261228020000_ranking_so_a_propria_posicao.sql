-- Ranking do entregador (decisão do Danilo em 28/12, por card): cada entregador vê só a própria posição
-- e as próprias entregas da semana. O pódio com o primeiro nome e o número de entregas dos colegas saiu,
-- porque comparar entregadores pelo nome pode ser lido como cobrança de produtividade.
-- A ordem do ranking e todo o resto de partner_goals_progress ficam iguais.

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
