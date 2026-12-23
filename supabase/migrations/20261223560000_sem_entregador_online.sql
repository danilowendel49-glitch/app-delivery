-- Sem entregador online: o cliente e a loja ficam sabendo com sinceridade, em vez de o pedido parecer parado.
-- As funções só dizem sim ou não: não mostram quem são os entregadores nem onde estão.

create function app.city_has_courier_online(city uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.partners p where p.city_id = city and p.status = 'aprovado' and p.online);
$$;
revoke all on function app.city_has_courier_online(uuid) from public, anon, authenticated;

-- Para quem pode ver o pedido (cliente, loja, central): verdadeiro quando o pedido de entrega está com a loja,
-- ainda não tem entregador e não há nenhum entregador online na cidade.
create function public.order_waiting_courier(p_order uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select o.type = 'entrega' and not o.own_delivery and o.partner_id is null
       and o.status in ('enviado_loja', 'aceito', 'em_preparo', 'pronto')
       and not app.city_has_courier_online(o.city_id)
    from public.orders o where o.id = p_order and app.can_view_order(o.id)), false);
$$;
revoke all on function public.order_waiting_courier(uuid) from public, anon;
grant execute on function public.order_waiting_courier(uuid) to authenticated;
