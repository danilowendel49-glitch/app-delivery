-- Demonstração: encomendas ligadas em Orizona (mototáxi segue DESLIGADO), um segundo endereço da Karoline
-- ("Casa da mãe", na Vila Nova) para ela testar levar e buscar, chave Pix do Gabriel e uma encomenda já entregue.
-- Só para o banco de demonstração.
do $$
declare
  orizona uuid := 'c0000000-0000-0000-0000-00000000000a';
  karol uuid := 'a0000000-0000-0000-0000-000000000006';
  gabriel uuid := 'a0000000-0000-0000-0000-000000000008';
  casa public.addresses;
  mae public.addresses;
  s public.ride_settings;
  q jsonb;
  rid uuid;
begin
  perform app.as_server();
  update public.ride_settings set enabled = true where city_id = orizona and kind = 'encomenda';
  update public.partners set tip_pix_key = coalesce(tip_pix_key, '+5562900000008') where id = gabriel;

  insert into public.addresses (profile_id, city_id, neighborhood_id, street, number, reference, location, pin_source, label)
  select karol, orizona, n.id, 'Rua 8', '200', 'portão azul',
    extensions.st_setsrid(extensions.st_makepoint(app.lng(n.center) + 0.0008, app.lat(n.center) - 0.0004), 4326)::extensions.geography, 'mapa', 'Casa da mãe'
  from public.neighborhoods n
  where n.city_id = orizona and n.name = 'Vila Nova'
    and not exists (select 1 from public.addresses a where a.profile_id = karol and a.label = 'Casa da mãe');

  select * into casa from public.addresses where profile_id = karol and coalesce(label, '') <> 'Casa da mãe' order by created_at limit 1;
  select * into mae from public.addresses where profile_id = karol and label = 'Casa da mãe' limit 1;
  if casa.id is null or mae.id is null or exists (select 1 from public.rides where customer_id = karol) then return; end if;

  -- Uma encomenda de ontem, já entregue pelo Gabriel (aparece em Pedidos e na carteira dele)
  select * into s from public.ride_settings where city_id = orizona and kind = 'encomenda';
  q := app.ride_price(s, app.ride_km(app.address_point(casa), app.address_point(mae)), 'M', now() - interval '1 day');
  insert into public.rides (city_id, kind, mode, customer_id, partner_id, status, pickup, dropoff, pickup_point, dropoff_point,
    distance_km, quote, price_cents, commission_cents, partner_cents, payment_method, package, contact_name, contact_phone,
    accepted_at, picked_at, finished_at, created_at, updated_at, customer_rating, received_by)
  values (orizona, 'encomenda', 'enviar', karol, gabriel, 'finalizada', app.address_snapshot(casa), app.address_snapshot(mae),
    app.address_point(casa), app.address_point(mae), (q->>'km')::numeric, q, (q->>'price_cents')::int,
    (q->>'commission_cents')::int, (q->>'partner_cents')::int, 'dinheiro',
    '{"description": "Bolo de aniversário", "size": "M", "declared_cents": 6000}', 'Dona Lúcia', '62900000099',
    now() - interval '1 day 40 minutes', now() - interval '1 day 30 minutes', now() - interval '1 day 15 minutes',
    now() - interval '1 day 45 minutes', now() - interval '1 day 15 minutes', 5, 'Dona Lúcia')
  returning id into rid;
  perform app.ride_wallet((select r from public.rides r where r.id = rid));
end $$;
