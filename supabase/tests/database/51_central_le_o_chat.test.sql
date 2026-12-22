-- Central lê o chat do pedido: operador e franqueado da cidade leem; outra cidade não; ninguém da central escreve.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(4);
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
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set burger '''5a000000-0000-0000-0000-000000000001'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0 where id = :burger;
select format('[{"product_id": "%s", "quantity": 1}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset

select pg_temp.login(:cli);
select place_order(:burger, 'retirada', null, :'itens', 'dinheiro_entrega') ->> 'order_id' as o1 \gset
select send_order_message(:'o1', 'loja_cliente', 'Pode mandar sem cebola?');

select pg_temp.login(:operador);
select is((select count(*) from order_messages where order_id = :'o1')::int, 1, 'operador da central lê a conversa');
select throws_ok(format($$ select send_order_message(%L, 'loja_cliente', 'Oi, aqui é a central') $$, :'o1'), 'P0001', 'Você não participa desta conversa',
  'central não escreve nas conversas');
select pg_temp.login(:franq_leo);
select is((select count(*) from order_messages where order_id = :'o1')::int, 0, 'franqueado de outra cidade não lê');
select pg_temp.logout();
select is((select count(*) from order_messages where order_id = :'o1')::int, 1, 'a mensagem continua lá');

select * from finish();
rollback;
