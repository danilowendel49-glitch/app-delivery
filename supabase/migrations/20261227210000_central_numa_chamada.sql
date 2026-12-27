-- Central de pedidos, melhorias 1 e 2 do levantamento de 27/12 (Danilo aprovou por voz "Sim, quero").
-- Nenhuma regra nova: só junta o que a tela já lia e mostra quem está livre perto da loja.

-- 1. Uma chamada só para a Central.
-- Antes a tela fazia 7 pedidos ao servidor a cada mudança (pedidos, avisos, atenção, capacidade, encomendas,
-- marcas do pedido...). No 4G fraco isso pesa. Agora vem tudo de uma vez, já cortado no que a tela usa:
-- do endereço do cliente só sai o bairro.
create or replace function public.city_central(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  since timestamptz := (app.sp_today()::timestamp) at time zone 'America/Sao_Paulo';
  list jsonb;
  ids uuid[];
begin
  perform app.require_city_staff(city);
  select coalesce(jsonb_agg(x.j order by x.created_at desc), '[]'::jsonb), coalesce(array_agg(x.id), '{}')
    into list, ids
  from (
    select o.id, o.created_at, jsonb_build_object(
      'id', o.id, 'number', o.number, 'status', o.status, 'type', o.type, 'store_id', o.store_id, 'partner_id', o.partner_id,
      'total_cents', o.total_cents, 'payment_method', o.payment_method, 'created_at', o.created_at, 'updated_at', o.updated_at,
      'scheduled_for', o.scheduled_for, 'dispatch_alert', o.dispatch_alert, 'rush_at', o.rush_at,
      'address_snapshot', jsonb_build_object('neighborhood', o.address_snapshot->>'neighborhood'),
      'cancel_reason', o.cancel_reason, 'source', o.source, 'has_drink', o.has_drink, 'own_delivery', o.own_delivery,
      'stores', jsonb_build_object('name', s.name, 'logo_url', s.logo_url)) as j
    from public.orders o join public.stores s on s.id = o.store_id
    where o.city_id = city
      and (o.status in ('enviado_loja', 'aceito', 'em_preparo', 'pronto', 'coletado') or o.created_at >= since)
    order by o.created_at desc
    limit 300) x;
  return jsonb_build_object(
    'checked_at', now(),
    'orders', list,
    'flags', case when cardinality(ids) > 0 then public.city_order_flags(city, ids) else '[]'::jsonb end,
    'alerts', public.city_alerts(city),
    'watch', public.city_watch(city),
    'capacity', public.city_capacity(city),
    'rides', public.city_rides(city, true));
end $$;
revoke execute on function public.city_central(uuid) from public, anon;
grant execute on function public.city_central(uuid) to authenticated;

-- 2. Os 3 entregadores livres mais perto da loja, para o botão "Passar" da fila.
-- "Livre" é a mesma conta do quadro "Entregadores livres" (app.city_capacity): aprovado, ligado nas entregas,
-- com sinal nos últimos 5 min e com vaga para mais uma entrega. Quem tem restrição para este pedido fica de fora.
-- O nome sai curto ("João S.", app.short_name das encomendas): a central não precisa do nome inteiro para escolher.
create or replace function public.city_nearest_partners(order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  o public.orders;
  st public.stores;
begin
  select * into o from public.orders where id = order_id;
  if o.id is null then raise exception 'Pedido não encontrado'; end if;
  perform app.require_city_staff(o.city_id);
  select * into st from public.stores where id = o.store_id;
  return (select coalesce(jsonb_agg(x order by x.meters), '[]'::jsonb) from (
    select p.id,
           app.short_name(pf.full_name) as name,
           round(extensions.st_distance(p.position, st.location)::numeric) as meters,
           app.partner_active_orders(p.id) as active
    from public.partners p join public.profiles pf on pf.id = p.id
    where p.city_id = o.city_id and p.status = 'aprovado' and p.online and p.work_mode = 'entregas'
      and p.position is not null and p.position_updated_at > now() - interval '5 minutes'
      and app.partner_can_take(p.id, o.city_id, 1)
      and app.partner_allowed(p.id, o)
    order by extensions.st_distance(p.position, st.location)
    limit 3) x);
end $$;
revoke execute on function public.city_nearest_partners(uuid) from public, anon;
grant execute on function public.city_nearest_partners(uuid) to authenticated;
