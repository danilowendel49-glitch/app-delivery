-- Chave do despacho automático: desligada por padrão, ligada só na cidade de teste, e só a rede altera.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(9);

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

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set leo_ent '''a0000000-0000-0000-0000-000000000009'''
\set lanchonete '''5b000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''

delete from store_hours where store_id = :lanchonete;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :lanchonete, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true where id = :lanchonete;

select is((select app.city_rule(:orizona, 'auto_dispatch', 0)), 1::numeric, 'cidade de teste (Orizona): despacho automático ligado');
select is((select app.city_rule(:leopoldo, 'auto_dispatch', 0)), 0::numeric, 'fora do teste (Leopoldo): desligado por padrão');

-- Entregador de Leopoldo online, em cima da loja
select pg_temp.login(:leo_ent);
select partner_set_online(true, -16.6211, -48.7439);

-- Pedido de entrega em Leopoldo, já em preparo
select pg_temp.login(:franq_leo);
select launch_order(:lanchonete, '62 99999-3333', 'Caio Reis', 'entrega',
  neighborhood => (select id from neighborhoods where city_id = :leopoldo order by name limit 1),
  street => 'Rua 1', number => '10', subtotal_cents => 5000, confirmed => true) ->> 'order_id' as o1 \gset
select pg_temp.logout();
select app.run_dispatch();
select is((select count(*)::int from dispatch_offers where order_id = :'o1'), 0, 'chave desligada: nenhuma oferta sai sozinha');
select ok((select dispatch_alert from orders where id = :'o1'), 'o pedido aparece na central como sem entregador');

-- A central passa na mão
select pg_temp.login(:franq_leo);
select lives_ok(format($$select city_assign_partner('%s', '%s')$$, :'o1', :leo_ent), 'a central escolhe o entregador');
select is((select partner_id from orders where id = :'o1'), :leo_ent::uuid, 'pedido com o entregador escolhido');

-- Só a rede liga a chave
select throws_ok(format($$update cities set rules = rules || '{"auto_dispatch": 1}' where id = '%s'$$, :leopoldo),
  'Só a rede liga ou desliga o despacho automático', 'o franqueado não liga o despacho automático');
select lives_ok(format($$update cities set rules = rules || '{"accept_minutes": 4}' where id = '%s'$$, :leopoldo), 'as outras regras da cidade ele continua alterando');
select pg_temp.login(:rede);
select lives_ok(format($$update cities set rules = rules || '{"auto_dispatch": 1}' where id = '%s'$$, :leopoldo), 'a rede liga depois da revisão');
select pg_temp.logout();

select * from finish();
rollback;
