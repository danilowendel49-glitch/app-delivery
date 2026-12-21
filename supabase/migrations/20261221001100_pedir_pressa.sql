-- Pedir pressa: quando o pedido de entrega está pronto e parado na loja, a loja (ou a central) toca em
-- "Pedir pressa". O pedido fica marcado para a central e, se ainda não tem entregador, a busca abre
-- direto no raio máximo da cidade e a oferta sai de novo. Não mexe em valor nenhum.
-- Para não virar botão de insistência, vale uma vez a cada 5 minutos por pedido.

alter table public.orders add column rush_at timestamptz;

create function public.store_rush_order(order_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  step numeric;
begin
  select * into o from public.orders where id = order_id for update;
  if o.id is null or not (app.is_store_staff(o.store_id) or app.is_city_staff(o.city_id)) then
    raise exception 'Pedido não encontrado';
  end if;
  if o.type <> 'entrega' or o.status <> 'pronto' then
    raise exception 'Pedir pressa vale para pedido de entrega que já está pronto';
  end if;
  if o.rush_at is not null and o.rush_at > now() - interval '5 minutes' then
    raise exception 'Você já pediu pressa neste pedido. Aguarde alguns minutos.';
  end if;
  perform app.as_server();
  if o.partner_id is null then
    -- volta o relógio da busca o bastante para o raio já começar no máximo
    step := greatest(1, app.city_rule(o.city_id, 'dispatch_step_seconds', 30));
    update public.orders set rush_at = now(), dispatch_alert = true,
      dispatch_started_at = least(coalesce(dispatch_started_at, now()),
        now() - make_interval(secs => (step * ceil(greatest(0, app.city_rule(o.city_id, 'dispatch_radius_km', 5) - app.city_rule(o.city_id, 'dispatch_start_radius_km', 2))
                                                   / greatest(0.1, app.city_rule(o.city_id, 'dispatch_radius_step_km', 1))))::double precision))
    where id = o.id;
  else
    update public.orders set rush_at = now() where id = o.id;
  end if;
  insert into public.order_events (order_id, status, by_profile, note)
  values (o.id, o.status, (select auth.uid()),
    case when o.partner_id is null then 'Pediram pressa: pedido pronto sem entregador' else 'Pediram pressa: pedido pronto esperando o entregador' end);
  if o.partner_id is null then
    perform app.run_dispatch();
    return 'sem_entregador';
  end if;
  return 'com_entregador';
end $$;
revoke all on function public.store_rush_order(uuid) from public, anon;
grant execute on function public.store_rush_order(uuid) to authenticated;
