-- Acompanhar o entregador: só o cliente do pedido vê, só a caminho, sem posição velha e sem motoboy da loja.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(16);
create or replace function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
end $$;
create or replace function pg_temp.logout() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

\set cli '''a0000000-0000-0000-0000-000000000006'''
\set outro '''a0000000-0000-0000-0000-000000000020'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set dono '''a0000000-0000-0000-0000-000000000004'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set pedido '''0e000000-0000-0000-0000-000000000130'''
\set pedido2 '''0e000000-0000-0000-0000-000000000131'''
\set proprio '''0e000000-0000-0000-0000-000000000132'''

select app.as_server();
insert into orders (id, city_id, store_id, customer_id, partner_id, address_snapshot, type, status, subtotal_cents, delivery_fee_cents, total_cents, payment_method)
values (:pedido, :orizona, :burger, :cli, :gabriel,
  jsonb_build_object('street', 'Rua 5', 'neighborhood', 'Centro', 'lat', -17.0331, 'lng', -48.2962), 'entrega', 'pronto', 3000, 500, 3500, 'pix_online');
update partners set position = app.point(-17.0350, -48.2962), position_updated_at = now() where id = :gabriel;

-- ------------------------------------------------------------ antes de sair, nada
select pg_temp.login(:cli);
select is((public.order_courier_location(:pedido))->>'tracking', 'false', 'antes de sair para entrega o cliente não vê o entregador');
select is((public.order_courier_location(:pedido))->>'reason', 'ainda_nao_saiu', 'e o motivo diz que ainda não saiu');
select ok(not ((public.order_courier_location(:pedido)) ? 'lat'), 'sem posição antes de sair');

-- ------------------------------------------------------------ a caminho
select pg_temp.logout();
select app.as_server();
update orders set status = 'coletado' where id = :pedido;

select pg_temp.login(:cli);
select is((public.order_courier_location(:pedido))->>'tracking', 'true', 'a caminho o cliente vê o entregador');
select is(round(((public.order_courier_location(:pedido))->>'lat')::numeric, 4), -17.0350::numeric, 'com a posição do entregador');
select ok(((public.order_courier_location(:pedido))->>'meters_to_address')::int between 180 and 240, 'e quanto falta até a casa (uns 210 m)');
select is(((public.order_courier_location(:pedido))->>'other_deliveries')::int, 0, 'sem outras entregas junto');
select is((public.order_courier_location(:pedido))->>'arrived', 'false', 'ainda não chegou');

-- quem não é o cliente do pedido não vê
select pg_temp.login(:outro);
select throws_like(format('select public.order_courier_location(%L)', :pedido), '%não encontrado%', 'outro cliente não vê o entregador');
select pg_temp.login(:dono);
select throws_like(format('select public.order_courier_location(%L)', :pedido), '%não encontrado%', 'a loja não usa esta função');
select pg_temp.login(:gabriel);
select throws_like(format('select public.order_courier_location(%L)', :pedido), '%não encontrado%', 'o entregador não usa esta função');

-- várias entregas de uma vez: o cliente sabe só que há mais uma, sem endereço
select pg_temp.logout();
select app.as_server();
insert into orders (id, city_id, store_id, customer_id, partner_id, address_snapshot, type, status, subtotal_cents, delivery_fee_cents, total_cents, payment_method)
values (:pedido2, :orizona, :burger, :franq, :gabriel,
  jsonb_build_object('street', 'Rua 9', 'neighborhood', 'Centro', 'lat', -17.0300, 'lng', -48.2900), 'entrega', 'coletado', 3000, 500, 3500, 'pix_online');
select pg_temp.login(:cli);
select is(((public.order_courier_location(:pedido))->>'other_deliveries')::int, 1, 'com outra entrega junto, só a quantidade aparece');
select ok(not ((public.order_courier_location(:pedido))::text like '%Rua 9%'), 'o endereço do outro cliente não aparece');

-- posição velha (sem sinal há mais de 10 min) não aparece
select pg_temp.logout();
update partners set position_updated_at = now() - interval '11 minutes' where id = :gabriel;
select pg_temp.login(:cli);
select is((public.order_courier_location(:pedido))->>'reason', 'sem_sinal', 'posição velha não aparece: sem sinal');

-- entregue: a posição some
select pg_temp.logout();
update partners set position_updated_at = now() where id = :gabriel;
select app.as_server();
update orders set status = 'entregue' where id = :pedido;
select pg_temp.login(:cli);
select is((public.order_courier_location(:pedido))->>'tracking', 'false', 'depois da entrega o cliente não vê mais o entregador');

-- motoboy da própria loja: sem acompanhamento
select pg_temp.logout();
update stores set own_delivery = true where id = :burger;
select app.as_server();
insert into orders (id, city_id, store_id, customer_id, partner_id, address_snapshot, type, status, subtotal_cents, delivery_fee_cents, total_cents, payment_method, notes)
values (:proprio, :orizona, :burger, :cli, null,
  jsonb_build_object('street', 'Rua 5', 'neighborhood', 'Centro'), 'entrega', 'coletado', 3000, 500, 3500, 'pix_online', null);
select pg_temp.login(:cli);
select is((public.order_courier_location(:proprio))->>'reason', 'sem_entregador_do_app', 'motoboy da loja não tem acompanhamento no mapa');

select * from finish();
rollback;
