-- Resumo da semana escrito pela IA: no Dashboard da cidade, o botão "Escrever o resumo da semana" pede à
-- inteligência artificial um texto curto com o que foi bem, o que pede atenção e o que fazer.
-- A IA NÃO muda nada: só escreve. O que vai para ela é montado aqui no banco, a partir dos mesmos números
-- do Dashboard (últimos 7 dias contra os 7 anteriores). Só números da cidade e nomes de lojas, bairros e
-- produtos; nenhum dado de cliente ou de entregador. Liga por cidade (regra "ai_report_enabled").

alter table public.ai_usage drop constraint ai_usage_kind_check;
alter table public.ai_usage add constraint ai_usage_kind_check check (kind in ('copiloto', 'avaliacao', 'resumo'));

create function public.week_ai_context(p_city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  c public.cities;
  d jsonb;
  m jsonb;
  v_limit integer;
begin
  -- Mesma porta do Dashboard: equipe da cidade com a tela liberada e segundo fator em dia
  perform app.require_city_staff(p_city);
  select * into c from public.cities where id = p_city;
  if coalesce(c.rules ->> 'ai_report_enabled', '0') <> '1' then
    return jsonb_build_object('error', 'O resumo da semana com inteligência artificial está desligado nesta cidade.', 'code', 'desligado');
  end if;
  v_limit := least(200, greatest(1, coalesce(
    case when c.rules ->> 'ai_report_daily_limit' ~ '^\d{1,3}$' then (c.rules ->> 'ai_report_daily_limit')::int end, 20)));
  if (select count(*) from public.ai_usage u where u.city_id = p_city and u.kind = 'resumo' and u.created_at > now() - interval '24 hours') >= v_limit then
    return jsonb_build_object('error', 'O resumo já foi pedido muitas vezes hoje. Tente de novo amanhã.', 'code', 'limite');
  end if;

  d := public.city_dashboard(p_city, '7d');
  m := public.city_dashboard_more(p_city, '7d');
  return jsonb_build_object(
    'city_id', p_city, 'city', c.name,
    'sold_cents', d -> 'sold_cents', 'sold_prev_cents', d -> 'sold_prev_cents',
    'orders', d -> 'orders', 'orders_prev', d -> 'orders_prev',
    'commission_cents', d -> 'commission_cents', 'commission_prev_cents', d -> 'commission_prev_cents',
    'cancelled', d -> 'cancelled',
    'avg_accept_min', d -> 'avg_accept_min', 'avg_delivery_min', d -> 'avg_delivery_min',
    'stores_total', d -> 'stores_total', 'partners_total', d -> 'partners_total',
    'customers', m -> 'customers', 'stores', m -> 'stores', 'neighborhoods', m -> 'neighborhoods',
    'products', m -> 'products', 'rating', m -> 'rating', 'payments', m -> 'payments',
    'cancel_reasons', m -> 'cancel_reasons',
    'days', (select coalesce(jsonb_agg(jsonb_build_object('day', left(p ->> 'at', 10), 'sold', p -> 'sold', 'orders', p -> 'orders')), '[]'::jsonb)
             from jsonb_array_elements(m -> 'series') p where not (p ->> 'future')::boolean),
    'open_tickets', (select count(*) from public.support_tickets t where t.city_id = p_city and t.status = 'aberto'),
    'tickets_week', (select count(*) from public.support_tickets t where t.city_id = p_city and t.created_at > now() - interval '7 days'));
end $$;
revoke all on function public.week_ai_context(uuid) from public, anon;
grant execute on function public.week_ai_context(uuid) to authenticated;
