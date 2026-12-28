-- Acompanhar o entregador no mapa (pedido do Danilo, 27/12): com o pedido a caminho, o cliente vê onde o entregador
-- está, quanto falta até a casa dele e quando a posição foi atualizada.
--
-- Cuidados com a localização do entregador (dado pessoal dele):
--   * só o cliente do próprio pedido vê, e só enquanto o pedido está "a caminho" (coletado);
--   * nada de histórico: sai só a última posição, que o app do entregador já manda a cada 20 s;
--   * posição parada há mais de 10 minutos não aparece (celular sem sinal ou desligado);
--   * pedido com motoboy da própria loja não tem posição (o motoboy da loja não usa o app de entregador);
--   * loja e central seguem usando o mapa da cidade, que já existia; nada muda para elas.

create or replace function app.courier_position_ttl() returns interval language sql immutable set search_path = '' as $$ select interval '10 minutes' $$;
revoke all on function app.courier_position_ttl() from public, anon;

create or replace function public.order_courier_location(order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  o public.orders;
  p public.partners;
  dest extensions.geography;
  others integer;
begin
  select * into o from public.orders x where x.id = order_courier_location.order_id;
  if o.id is null or o.customer_id is distinct from (select auth.uid()) then raise exception 'Pedido não encontrado'; end if;

  if o.type <> 'entrega' or o.own_delivery then return jsonb_build_object('tracking', false, 'reason', 'sem_entregador_do_app'); end if;
  if o.status <> 'coletado' or o.partner_id is null then return jsonb_build_object('tracking', false, 'reason', 'ainda_nao_saiu'); end if;

  select * into p from public.partners x where x.id = o.partner_id;
  if p.position is null or p.position_updated_at is null or p.position_updated_at < now() - app.courier_position_ttl() then
    return jsonb_build_object('tracking', false, 'reason', 'sem_sinal', 'arrived', o.partner_at_customer_at is not null);
  end if;

  if o.address_snapshot ? 'lat' and o.address_snapshot->>'lat' is not null and o.address_snapshot->>'lng' is not null then
    dest := extensions.st_setsrid(extensions.st_makepoint((o.address_snapshot->>'lng')::float8, (o.address_snapshot->>'lat')::float8), 4326)::extensions.geography;
  end if;

  -- Outras entregas que o mesmo entregador leva agora (várias entregas de uma vez): só a quantidade, sem endereço
  select count(*)::int into others from public.orders x
  where x.partner_id = o.partner_id and x.status = 'coletado' and x.id <> o.id;

  return jsonb_build_object(
    'tracking', true,
    'lat', app.lat(p.position), 'lng', app.lng(p.position),
    'updated_at', p.position_updated_at,
    'meters_to_address', case when dest is not null then round(extensions.st_distance(p.position, dest))::int end,
    'dest_lat', case when dest is not null then (o.address_snapshot->>'lat')::float8 end,
    'dest_lng', case when dest is not null then (o.address_snapshot->>'lng')::float8 end,
    'other_deliveries', others,
    'arrived', o.partner_at_customer_at is not null);
end $$;
revoke execute on function public.order_courier_location(uuid) from public, anon;
grant execute on function public.order_courier_location(uuid) to authenticated;
