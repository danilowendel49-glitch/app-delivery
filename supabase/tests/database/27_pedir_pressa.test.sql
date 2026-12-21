-- Pedir pressa: pedido de entrega pronto e parado; avisa a central e abre a busca no raio máximo.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;


select plan(13);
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

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set reuber '''a0000000-0000-0000-0000-000000000011'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set burger '''5a000000-0000-0000-0000-000000000001'''

-- Só o Reuber online, a 3 km da loja: fora do raio inicial de 2 km, dentro do máximo de 5 km
update partners set online = false;
select pg_temp.login(:reuber);
select partner_set_online(true, -17.0601, -48.2962);

select pg_temp.login(:franq);
select launch_order(:burger, '62 99999-1111', 'Ana Souza', 'entrega',
  neighborhood => (select id from neighborhoods where city_id = :orizona order by name limit 1),
  street => 'Rua 5', number => '30', subtotal_cents => 5000, confirmed => true) ->> 'order_id' as o1 \gset
select launch_order(:burger, '62 99999-1111', 'Ana Souza', 'retirada', subtotal_cents => 3000, confirmed => true) ->> 'order_id' as o2 \gset
select pg_temp.logout();
select app.run_dispatch();
select is((select count(*)::int from dispatch_offers where order_id = :'o1'), 0, 'entregador a 3 km ainda não recebe a oferta');

select pg_temp.login(:loja);
select throws_ok(format('select store_rush_order(%L)', :'o1'), 'Pedir pressa vale para pedido de entrega que já está pronto', 'antes de ficar pronto não dá para pedir pressa');
select pg_temp.logout();
update orders set status = 'pronto' where id in (:'o1', :'o2');

select pg_temp.login(:cli);
select throws_ok(format('select store_rush_order(%L)', :'o1'), 'Pedido não encontrado', 'o cliente não pede pressa');
select pg_temp.login(:gabriel);
select throws_ok(format('select store_rush_order(%L)', :'o1'), 'Pedido não encontrado', 'o entregador também não');
select pg_temp.login(:loja);
select throws_ok(format('select store_rush_order(%L)', :'o2'), 'Pedir pressa vale para pedido de entrega que já está pronto', 'retirada no balcão não tem pressa de entregador');
select is(store_rush_order(:'o1'), 'sem_entregador', 'a loja pede pressa no pedido pronto sem entregador');
select pg_temp.logout();
select ok((select dispatch_alert and rush_at is not null from orders where id = :'o1'), 'o pedido fica marcado para a central');
select is((select partner_id from dispatch_offers where order_id = :'o1' and responded_at is null), :reuber::uuid, 'a oferta sai na hora para o entregador mais longe');
select is((select note from order_events where order_id = :'o1' order by id desc limit 1), 'Pediram pressa: pedido pronto sem entregador', 'fica na linha do tempo do pedido');
select is((select dispatch_bonus_cents from orders where id = :'o1'), 0, 'pedir pressa não cria bônus nem muda valor');

select pg_temp.login(:loja);
select throws_ok(format('select store_rush_order(%L)', :'o1'), 'Você já pediu pressa neste pedido. Aguarde alguns minutos.', 'não dá para ficar insistindo');
select pg_temp.logout();

-- Com entregador a caminho: só avisa
update orders set rush_at = now() - interval '6 minutes', partner_id = :reuber where id = :'o1';
select pg_temp.login(:franq);
select is(store_rush_order(:'o1'), 'com_entregador', 'depois de 5 minutos a central também pode pedir pressa');
select pg_temp.logout();
select is((select note from order_events where order_id = :'o1' order by id desc limit 1), 'Pediram pressa: pedido pronto esperando o entregador', 'e a linha do tempo diz que já tem entregador');

select * from finish();
rollback;
