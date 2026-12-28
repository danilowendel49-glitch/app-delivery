-- Aviso ao cliente em cada etapa do pedido: push na fila só nas etapas que importam.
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

\set dono '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set burger '''5a000000-0000-0000-0000-000000000001'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0 where id = :burger;
select format('[{"product_id": "%s", "quantity": 1}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset
create temp view avisos as
  select message from campaign_sends where profile_id = 'a0000000-0000-0000-0000-000000000006' and ref like 'pedido:%' order by created_at, message;
grant select on avisos to authenticated;

-- Sem celular registrado: o aviso fica guardado para a central de avisos do app (site, notificação desligada)
select pg_temp.login(:cli);
select place_order(:burger, 'retirada', null, :'itens', 'dinheiro_entrega') ->> 'order_id' as o0 \gset
select pg_temp.login(:dono);
select store_accept_order(:'o0');
select pg_temp.logout();
select is((select count(*) from avisos)::int, 1, 'cliente sem celular registrado: o aviso fica guardado para a central de avisos');
delete from campaign_sends where ref like 'pedido:' || :'o0' || ':%';

-- Com celular registrado
insert into push_tokens (token, profile_id) values ('ExponentPushToken[teste]', :cli);
select pg_temp.login(:cli);
select place_order(:burger, 'retirada', null, :'itens', 'dinheiro_entrega') ->> 'order_id' as o1 \gset
select pg_temp.logout();
select number as n1 from orders where id = :'o1' \gset
select is((select count(*) from avisos)::int, 0, 'pedido feito não gera aviso (o cliente acabou de pedir)');

select pg_temp.login(:dono);
select store_accept_order(:'o1');
select pg_temp.logout();
select is((select count(*) from avisos)::int, 1, 'aceitar gera um aviso só (não dois, mesmo passando por aceito e em preparo)');
select ok((select message from avisos limit 1) like '%aceitou seu pedido #' || :'n1' || '%', 'aviso diz que a loja aceitou, com o número');

select pg_temp.login(:dono);
select store_advance_order(:'o1');
select pg_temp.logout();
select ok(exists (select 1 from avisos where message like '%#' || :'n1' || ' está pronto. Pode retirar%'), 'retirada pronta avisa para retirar');

select delivery_code as code1 from orders where id = :'o1' \gset
select pg_temp.login(:dono);
select complete_order(:'o1', :'code1');
select pg_temp.logout();
select ok(exists (select 1 from avisos where message like 'Pedido #' || :'n1' || ' retirado.%'), 'concluído avisa e pede avaliação');
select is((select count(*) from campaign_sends where ref like 'pedido:' || :'o1' || ':%')::int, 3, 'três avisos no pedido de retirada');

-- Recusado
select pg_temp.login(:cli);
select place_order(:burger, 'retirada', null, :'itens', 'dinheiro_entrega') ->> 'order_id' as o2 \gset
select pg_temp.login(:dono);
select store_reject_order(:'o2', 'Acabou o produto');
select pg_temp.logout();
select ok(exists (select 1 from campaign_sends where ref = 'pedido:' || :'o2' || ':recusado' and channel = 'push'), 'recusa avisa o cliente');

-- Cliente não lê a fila
select pg_temp.login(:cli);
select is((select count(*) from campaign_sends)::int, 0, 'cliente não lê a fila de mensagens');

select * from finish();
rollback;
