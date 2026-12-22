-- Endereço no mapa: ponto dentro da cidade, bairro sugerido pelo ponto e localização ao vivo só na entrega.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(25);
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
\set outro_entregador '''a0000000-0000-0000-0000-000000000011'''
\set dono '''a0000000-0000-0000-0000-000000000004'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''

-- ---------------------------------------------------------------- ponto do endereço
select pg_temp.login(:cli);
select ok(public.check_pin(:orizona, -17.0335, -48.2960), 'ponto no centro de Orizona vale');
select ok(not public.check_pin(:orizona, -16.6221, -48.7437), 'ponto em Leopoldo não vale para Orizona');
select is(public.neighborhood_at(:orizona, -17.0440, -48.3091), (select id from neighborhoods where city_id = :orizona and name = 'Campo Formoso'),
  'bairro sugerido é o de centro mais perto');
select is(public.neighborhood_at(:orizona, -17.3, -48.0), null, 'longe de todo bairro: sem sugestão');

insert into addresses (profile_id, city_id, neighborhood_id, street, reference, label, location, pin_source, pin_accuracy_m)
values (:cli, :orizona, (select id from neighborhoods where city_id = :orizona and name = 'Centro'), 'Rua do Teste', 'portão azul', 'Casa',
  'SRID=4326;POINT(-48.2962 -17.0331)', 'mapa', 8);
select is((select round(lat::numeric, 4) from addresses where street = 'Rua do Teste'), -17.0331::numeric, 'latitude sai pronta para o app');
select is((select round(lng::numeric, 4) from addresses where street = 'Rua do Teste'), -48.2962::numeric, 'longitude sai pronta para o app');
select throws_like($$insert into addresses (profile_id, city_id, street, reference, location)
  values ('a0000000-0000-0000-0000-000000000006', 'c0000000-0000-0000-0000-00000000000a', 'Rua Longe', 'x', 'SRID=4326;POINT(-48.7437 -16.6221)')$$,
  '%fora da cidade%', 'gravar ponto de outra cidade é recusado');
select throws_like($$update addresses set location = 'SRID=4326;POINT(-48.7437 -16.6221)' where street = 'Rua do Teste'$$,
  '%fora da cidade%', 'mudar o ponto para outra cidade é recusado');
update addresses set location = null where street = 'Rua do Teste';
select is((select pin_source from addresses where street = 'Rua do Teste'), null, 'sem ponto, a origem do ponto é limpa');
select throws_ok($$update addresses set lat = 1 where street = 'Rua do Teste'$$, null, 'lat não é gravada pelo app');

select ok((public.city_center_point(:orizona)) ? 'lat', 'o mapa sabe onde abrir em Orizona');

-- ---------------------------------------------------------------- localização ao vivo
select pg_temp.logout();
select app.as_server();
insert into orders (id, city_id, store_id, customer_id, partner_id, address_snapshot, type, status, subtotal_cents, delivery_fee_cents, total_cents, payment_method)
values ('0e000000-0000-0000-0000-000000000066', :orizona, :burger, :cli, :gabriel,
  jsonb_build_object('street', 'Rua 5', 'neighborhood', 'Centro', 'lat', -17.0331, 'lng', -48.2962), 'entrega', 'pronto', 3000, 500, 3500, 'pix_online');

select pg_temp.login(:cli);
select throws_like($$select public.share_my_location('0e000000-0000-0000-0000-000000000066', -17.03, -48.29)$$,
  '%sai para entrega%', 'antes de sair para entrega não compartilha');

select pg_temp.logout();
select app.as_server();
update orders set status = 'coletado' where id = '0e000000-0000-0000-0000-000000000066';

select pg_temp.login(:outro);
select throws_like($$select public.share_my_location('0e000000-0000-0000-0000-000000000066', -17.03, -48.29)$$,
  '%não encontrado%', 'outro cliente não compartilha no pedido alheio');

select pg_temp.login(:cli);
select throws_like($$select public.share_my_location('0e000000-0000-0000-0000-000000000066', -16.6221, -48.7437)$$,
  '%fora da cidade%', 'ponto ao vivo fora da cidade é recusado');
select is((public.share_my_location('0e000000-0000-0000-0000-000000000066', -17.0350, -48.2962, 12))->>'sharing', 'true', 'cliente liga o compartilhamento');
select is((public.order_live_location('0e000000-0000-0000-0000-000000000066'))->>'sharing', 'true', 'cliente vê o próprio ponto');
select throws_ok($$select * from order_live_locations$$, '42501', null, 'ninguém lê a tabela direto');

select pg_temp.login(:gabriel);
select is((public.order_live_location('0e000000-0000-0000-0000-000000000066'))->>'sharing', 'true', 'entregador do pedido vê o ponto ao vivo');
select ok(((public.order_live_location('0e000000-0000-0000-0000-000000000066'))->>'meters_from_address')::int between 180 and 240,
  'entregador vê a distância até o endereço (uns 210 m)');

select pg_temp.login(:outro_entregador);
select throws_like($$select public.order_live_location('0e000000-0000-0000-0000-000000000066')$$, '%não encontrado%', 'outro entregador não vê');
select pg_temp.login(:dono);
select throws_like($$select public.order_live_location('0e000000-0000-0000-0000-000000000066')$$, '%não encontrado%', 'a loja não vê o ponto ao vivo');

-- o cliente desliga quando quiser
select pg_temp.login(:cli);
select public.share_my_location('0e000000-0000-0000-0000-000000000066', -17.0350, -48.2962);
select public.stop_sharing_location('0e000000-0000-0000-0000-000000000066');
select is((public.order_live_location('0e000000-0000-0000-0000-000000000066'))->>'sharing', 'false', 'cliente desliga e o ponto some');

-- ponto parado há mais de 10 minutos deixa de valer e a limpeza apaga
select public.share_my_location('0e000000-0000-0000-0000-000000000066', -17.0350, -48.2962);
select pg_temp.logout();
update order_live_locations set updated_at = now() - interval '11 minutes' where order_id = '0e000000-0000-0000-0000-000000000066';
select pg_temp.login(:gabriel);
select is((public.order_live_location('0e000000-0000-0000-0000-000000000066'))->>'sharing', 'false', 'ponto velho não aparece para o entregador');
select pg_temp.logout();
select ok(app.purge_live_locations() >= 1, 'limpeza apaga o ponto velho');

-- desliga sozinho na entrega
select pg_temp.login(:cli);
select public.share_my_location('0e000000-0000-0000-0000-000000000066', -17.0350, -48.2962);
select pg_temp.logout();
select app.as_server();
update orders set status = 'entregue' where id = '0e000000-0000-0000-0000-000000000066';
select is((select count(*)::int from order_live_locations where order_id = '0e000000-0000-0000-0000-000000000066'), 0, 'na entrega o ponto ao vivo é apagado');


select * from finish();
rollback;
