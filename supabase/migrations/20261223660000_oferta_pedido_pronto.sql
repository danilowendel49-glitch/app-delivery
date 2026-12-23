-- Oferta ao entregador: dizia "Pedido pronto para buscar" quando o preparo passava do tempo previsto,
-- mesmo com a loja ainda preparando (achado na bateria de testes de 23/12). Agora a oferta diz se a loja
-- já marcou pronto (is_ready) e o app mostra "Ainda em preparo" no caso do atraso.
-- O tempo que falta também contava a partir da última mudança do pedido (cada rodada do despacho
-- muda o pedido), então um pedido atrasado aparecia como "fica pronto em 15 min". Agora conta do aceite da loja.
create or replace function app.offer_details(o public.orders, partner_pos extensions.geography)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  st public.stores;
  pickup numeric;
  drop_km numeric;
  ready int;
begin
  select * into st from public.stores where id = o.store_id;
  pickup := app.km(partner_pos, st.location);
  drop_km := app.km(st.location, app.order_destination(o));
  ready := case o.status when 'pronto' then 0
             else greatest(0, st.prep_minutes - (extract(epoch from now() - coalesce(
               -- conta do início do preparo; updated_at muda a cada rodada do despacho e zerava a conta
               (select min(e.at) from public.order_events e where e.order_id = o.id and e.status in ('aceito', 'em_preparo')),
               o.created_at)) / 60)::int) end;
  return jsonb_build_object(
    'order_number', o.number,
    'store_name', st.name,
    'store_address', st.address,
    'neighborhood', o.address_snapshot->>'neighborhood',
    'pickup_km', pickup,
    'delivery_km', drop_km,
    'total_km', coalesce(pickup, 0) + coalesce(drop_km, 0),
    'minutes', ceil((coalesce(pickup, 0) + coalesce(drop_km, 0)) / 25.0 * 60 + 4)::int,
    'ready_in_minutes', ready,
    -- só "pronto" quando a loja marcou pronto; atrasado na cozinha não é pronto para buscar
    'is_ready', o.status = 'pronto',
    'paid_online', o.payment_method in ('pix_online', 'cartao_online'),
    'payment_method', o.payment_method,
    'collect_cents', case when o.payment_method in ('dinheiro_entrega', 'cartao_entrega') then o.total_cents else 0 end,
    'items', (select coalesce(sum(i.quantity), 0) from public.order_items i where i.order_id = o.id));
end $function$;
