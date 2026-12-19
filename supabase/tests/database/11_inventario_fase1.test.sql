-- Comissão separada do pedido lançado, números da loja, clientes da cidade e equipe da loja.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(22);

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
\set cli_leo '''a0000000-0000-0000-0000-000000000007'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set loja_leo '''a0000000-0000-0000-0000-000000000005'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set commission_bp = 1200, is_open = true where id = :burger;

-- ---------------------------------------------------------------------------
-- Comissão do lançado
-- ---------------------------------------------------------------------------
select pg_temp.login(:loja);
select throws_ok(format($$update stores set launched_commission_bp = 0 where id = '%s'$$, :burger),
  'Comissão, situação e conta de pagamento da loja só a cidade altera', 'loja não muda a própria comissão do lançado');

select launch_order(:burger, '62 99999-1111', 'Ana Souza', 'retirada', subtotal_cents => 10000, confirmed => true) ->> 'order_id' as o1 \gset
select is((select commission_cents from orders where id = :'o1'), 1200, 'sem regra própria, o lançado paga a comissão normal (12%)');

select pg_temp.login(:franq);
select lives_ok(format($$update stores set launched_commission_bp = 500 where id = '%s'$$, :burger), 'a cidade define a comissão do lançado');
select pg_temp.login(:loja);
select launch_order(:burger, '62 99999-2222', 'Bia Lima', 'retirada', subtotal_cents => 10000, confirmed => true) ->> 'order_id' as o2 \gset
select is((select commission_cents from orders where id = :'o2'), 500, 'com a regra, o lançado paga 5%');
select is((select source from orders where id = :'o2'), 'lancado_loja', 'pedido marcado como lançado pela loja');
select pg_temp.logout();
select is((select (split ->> 'commission_cents')::int from payments where order_id = :'o2'), 500, 'a divisão do pagamento usa a mesma comissão');
select is(app.commission_bp_for((select s from stores s where id = :burger), 'app'), 1200, 'pedido do app continua na comissão normal');
select is(app.commission_bp_for((select s from stores s where id = :burger), 'lancado_cidade'), 500, 'lançado pela central usa a comissão do lançado');

-- ---------------------------------------------------------------------------
-- Números da loja
-- ---------------------------------------------------------------------------
update orders set status = 'pronto' where id in (:'o1', :'o2');
update orders set status = 'entregue' where id in (:'o1', :'o2');
select pg_temp.login(:loja);
select is((store_dashboard(:burger, 30) ->> 'orders')::int >= 2, true, 'dono vê os pedidos entregues da loja');
select is((store_dashboard(:burger, 30) ->> 'sold_cents')::int >= 20000, true, 'e o total vendido');
select is(jsonb_array_length(store_dashboard(:burger, 30) -> 'top_customers') >= 2, true, 'lista dos clientes mais fiéis');
select pg_temp.login(:loja_leo);
select throws_ok(format($$select store_dashboard('%s', 30)$$, :burger), 'Sem acesso a esta loja', 'loja de outra cidade não vê');
select pg_temp.login(:cli);
select throws_ok(format($$select store_dashboard('%s', 30)$$, :burger), 'Sem acesso a esta loja', 'cliente não vê');

-- ---------------------------------------------------------------------------
-- Clientes da cidade
-- ---------------------------------------------------------------------------
select pg_temp.login(:franq);
select is((city_customers(:orizona) ->> 'total')::int >= 3, true, 'franqueado vê os clientes da cidade');
select is((city_customers(:orizona, 'Bia') ->> 'total')::int, 1, 'busca por nome');
select is((select count(*) from jsonb_array_elements(city_customers(:orizona) -> 'rows') r where r ->> 'id' = :cli_leo)::int, 0,
  'cliente de outra cidade não aparece');
select pg_temp.login(:franq_leo);
select throws_ok(format($$select city_customers('%s')$$, :orizona), 'Sem acesso a esta cidade', 'franqueado de outra cidade não vê');
select pg_temp.login(:loja);
select throws_ok(format($$select city_customers('%s')$$, :orizona), 'Sem acesso a esta cidade', 'loja não vê a lista de clientes');

-- ---------------------------------------------------------------------------
-- Equipe da loja
-- ---------------------------------------------------------------------------
select lives_ok(format($$select store_add_staff('%s', '(62) 90000-0006')$$, :burger), 'dono adiciona funcionário pelo telefone');
select is(jsonb_array_length(store_team(:burger)), 2, 'equipe mostra dono e funcionário');
select pg_temp.login(:cli);
select throws_ok(format($$select store_add_staff('%s', '62 90000-0007')$$, :burger), 'Só o dono da loja adiciona funcionários', 'funcionário não adiciona gente');
select pg_temp.login(:loja);
select lives_ok(format($$select store_remove_staff((select (j ->> 'role_id')::uuid from jsonb_array_elements(store_team('%s')) j where j ->> 'role' = 'loja_funcionario'))$$, :burger),
  'dono remove o funcionário');

select * from finish();
rollback;
