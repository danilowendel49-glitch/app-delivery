-- Só para a DEMONSTRAÇÃO: deixa um pedido da cliente de teste "saiu para entrega" com o entregador de teste
-- andando sozinho até a casa dela, para dar para ver o mapa do entregador no app do cliente.
-- A moto anda um pouco a cada 20 s; para sozinha quando o pedido sai de "a caminho" ou depois de 2 horas.
do $$
declare
  cli constant uuid := 'a0000000-0000-0000-0000-000000000006';
  ent constant uuid := 'a0000000-0000-0000-0000-000000000008';
  src public.orders;
  novo uuid := gen_random_uuid();
begin
  select * into src from public.orders
  where customer_id = cli and type = 'entrega' and not own_delivery and address_snapshot->>'lat' is not null
  order by (status = 'entregue') desc, created_at desc limit 1;
  if src.id is null then raise exception 'A cliente de teste não tem pedido com ponto no mapa'; end if;

  perform app.as_server();
  insert into public.orders (id, city_id, store_id, customer_id, partner_id, address_snapshot, type, status,
    subtotal_cents, delivery_fee_cents, total_cents, payment_method)
  values (novo, src.city_id, src.store_id, cli, ent, src.address_snapshot, 'entrega', 'coletado',
    src.subtotal_cents, src.delivery_fee_cents, src.subtotal_cents + src.delivery_fee_cents, 'pix_online');
  insert into public.order_items (order_id, product_id, quantity, unit_price_cents, total_cents, product_snapshot, options_snapshot)
  select novo, product_id, quantity, unit_price_cents, total_cents, product_snapshot, options_snapshot
  from public.order_items where order_id = src.id;

  -- Entregador começa uns 1,5 km ao sul da casa
  update public.partners set online = true, position_updated_at = now(),
    position = app.point((src.address_snapshot->>'lat')::float8 - 0.0135, (src.address_snapshot->>'lng')::float8 - 0.004)
  where id = ent;
  raise notice 'Pedido a caminho: %', novo;

  -- moto andando sozinha (uma instrução só por arquivo: a função vai por execute)
  execute $q$create or replace function app.demo_move_courier()
returns void language plpgsql security definer set search_path = '' as $f$
declare
  o public.orders;
  p public.partners;
  dlat float8; dlng float8; plat float8; plng float8;
begin
  select * into o from public.orders
  where customer_id = 'a0000000-0000-0000-0000-000000000006' and partner_id = 'a0000000-0000-0000-0000-000000000008'
    and status = 'coletado' order by created_at desc limit 1;
  if o.id is null or o.created_at < now() - interval '2 hours' then
    perform cron.unschedule('demo-moto-andando');
    return;
  end if;
  select * into p from public.partners where id = o.partner_id;
  dlat := (o.address_snapshot->>'lat')::float8; dlng := (o.address_snapshot->>'lng')::float8;
  plat := app.lat(p.position); plng := app.lng(p.position);
  -- anda ~6% do que falta (mais devagar perto), até uns 40 m da casa
  if abs(plat - dlat) + abs(plng - dlng) > 0.0004 then
    plat := plat + (dlat - plat) * 0.06; plng := plng + (dlng - plng) * 0.06;
  end if;
  update public.partners set position = app.point(plat, plng), position_updated_at = now() where id = p.id;
end $f$
$q$;
  revoke all on function app.demo_move_courier() from public, anon, authenticated;
  if exists (select 1 from cron.job where jobname = 'demo-moto-andando') then perform cron.unschedule('demo-moto-andando'); end if;
  perform cron.schedule('demo-moto-andando', '20 seconds', 'select app.demo_move_courier()');
end $$;
