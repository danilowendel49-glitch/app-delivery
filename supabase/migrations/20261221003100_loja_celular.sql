-- Loja no celular (briefing, "Painel da loja, no celular"): resumo do dia para a tela "Hoje".
--
-- O dia é o de Brasília. Pedido agendado conta no dia para o qual foi marcado, não no da compra.
-- Para comparar sem enganar, "ontem" é ontem até a mesma hora de agora.
-- Não mostra comissão nem parte da loja: isso fica no extrato, que pede a tela Repasses.

create function public.store_today(store uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  today date := app.sp_day(now());
  -- mesma hora de ontem, no fuso de Brasília
  same_time_yesterday timestamptz := now() - interval '1 day';
begin
  if not app.store_can(store, 'numeros') and not app.is_city_staff(app.store_city(store)) then
    raise exception 'Sem acesso a esta loja';
  end if;
  return (
    with day_orders as (
      select o.id, o.status, o.subtotal_cents, o.created_at,
             app.sp_day(coalesce(o.scheduled_for, o.created_at)) as day
      from public.orders o
      where o.store_id = store
        and coalesce(o.scheduled_for, o.created_at) >= ((today - 1)::timestamp at time zone 'America/Sao_Paulo')
        and o.status not in ('criado', 'aguardando_pagamento')
    ), t as (select * from day_orders where day = today),
    y as (select * from day_orders where day = today - 1 and created_at <= same_time_yesterday)
    select jsonb_build_object(
      'day', today,
      'delivered', (select count(*) from t where status = 'entregue')::int,
      'sold_cents', (select coalesce(sum(subtotal_cents), 0) from t where status = 'entregue')::int,
      'in_progress', (select count(*) from t where status in ('enviado_loja', 'aceito', 'em_preparo', 'pronto', 'coletado'))::int,
      'scheduled', (select count(*) from t where status = 'agendado')::int,
      'cancelled', (select count(*) from t where status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado'))::int,
      'refused', (select count(*) from t where status = 'recusado')::int,
      'yesterday_delivered', (select count(*) from y where status = 'entregue')::int,
      'yesterday_sold_cents', (select coalesce(sum(subtotal_cents), 0) from y where status = 'entregue')::int,
      -- tempos médios de hoje, em minutos (pedidos que já passaram pela etapa)
      'accept_min', (select round(avg(extract(epoch from (a.accepted - a.sent)) / 60) filter (where a.accepted > a.sent))::int
                     from (select app.status_at(t.id, 'enviado_loja') as sent, app.status_at(t.id, 'aceito') as accepted from t) a),
      'prep_min', (select round(avg(extract(epoch from (a.ready - a.accepted)) / 60) filter (where a.ready > a.accepted))::int
                   from (select app.status_at(t.id, 'aceito') as accepted, app.status_at(t.id, 'pronto') as ready from t) a),
      -- 5 produtos mais vendidos hoje (pedidos entregues)
      'top_products', (select coalesce(jsonb_agg(p order by p.qty desc, p.name), '[]') from (
          select coalesce(i.product_snapshot ->> 'name', 'Item') as name, sum(i.quantity)::int as qty, sum(i.total_cents)::int as cents
          from public.order_items i join t on t.id = i.order_id
          where t.status = 'entregue'
          group by 1 order by 2 desc, 1 limit 5) p),
      -- notas recebidas hoje e notas baixas ainda sem resposta (de qualquer dia)
      'ratings_today', (select count(*) from public.reviews r
                        where r.store_id = store and r.store_rating is not null and app.sp_day(r.created_at) = today)::int,
      'rating_avg_today', (select round(avg(r.store_rating), 1) from public.reviews r
                           where r.store_id = store and r.store_rating is not null and app.sp_day(r.created_at) = today),
      'low_unanswered', (select count(*) from public.reviews r
                         where r.store_id = store and r.store_rating <= 2 and r.store_reply is null)::int
    )
  );
end $$;
revoke all on function public.store_today(uuid) from public, anon;
grant execute on function public.store_today(uuid) to authenticated;
