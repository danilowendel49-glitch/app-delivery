-- Prova que ninguém de Orizona enxerga ou mexe em nada de Leopoldo de Bulhões (e vice-versa).
-- Usa os dados de teste de supabase/seed. Rodar com: pnpm db:test
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(43);

-- Entra como uma pessoa de teste (como se tivesse feito login)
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

-- ids de teste
\set ori '''c0000000-0000-0000-0000-00000000000a'''
\set leo '''c0000000-0000-0000-0000-00000000000b'''
\set rede '''a0000000-0000-0000-0000-000000000001'''
\set fran_ori '''a0000000-0000-0000-0000-000000000002'''
\set loja_ori '''a0000000-0000-0000-0000-000000000004'''
\set cli_ori '''a0000000-0000-0000-0000-000000000006'''
\set cli_leo '''a0000000-0000-0000-0000-000000000007'''
\set ent_ori '''a0000000-0000-0000-0000-000000000008'''
\set oper_ori '''a0000000-0000-0000-0000-000000000010'''
\set store_leo '''5b000000-0000-0000-0000-000000000001'''
\set store_ori '''5a000000-0000-0000-0000-000000000001'''

-- ---------------------------------------------------------------------------
-- Visitante sem login não vê nada
-- ---------------------------------------------------------------------------
set local role anon;
select is((select count(*) from stores)::int, 0, 'visitante sem login não vê lojas');
select is((select count(*) from orders)::int, 0, 'visitante sem login não vê pedidos');
select pg_temp.logout();

-- ---------------------------------------------------------------------------
-- Cliente de Orizona
-- ---------------------------------------------------------------------------
select pg_temp.login(:cli_ori);
select is((select count(*) from stores)::int, 5, 'cliente de Orizona vê as 5 lojas de Orizona');
select is((select count(*) from stores where city_id = :leo)::int, 0, 'cliente de Orizona não vê lojas de Leopoldo');
select is((select count(*) from products p join stores s on s.id = p.store_id where s.city_id = :leo)::int, 0, '... nem produtos de Leopoldo');
select is((select count(*) from products where store_id = :store_leo)::int, 0, '... nem buscando produto pelo id da loja');
select is((select count(*) from option_groups)::int, 5, '... complementos só das lojas de Orizona');
select is((select count(*) from cities where id = :leo)::int, 0, '... nem a cidade de Leopoldo');
select is((select count(*) from segments where city_id = :leo)::int, 0, '... nem segmentos de Leopoldo');
select is((select count(*) from neighborhoods where city_id = :leo)::int, 0, '... nem bairros de Leopoldo');
select is((select count(*) from orders)::int, 1, 'cliente de Orizona vê só o próprio pedido');
select is((select count(*) from profiles)::int, 1, 'cliente vê só o próprio perfil');
select throws_ok(
  $$insert into orders (city_id, store_id, customer_id, subtotal_cents, total_cents, payment_method)
    values ('c0000000-0000-0000-0000-00000000000b', '5b000000-0000-0000-0000-000000000001',
            'a0000000-0000-0000-0000-000000000006', 1000, 1000, 'dinheiro_entrega')$$,
  '42501', null, 'cliente de Orizona não consegue pedir em loja de Leopoldo');
select throws_ok(
  $$insert into orders (city_id, store_id, customer_id, subtotal_cents, total_cents, payment_method)
    values ('c0000000-0000-0000-0000-00000000000a', '5a000000-0000-0000-0000-000000000002',
            'a0000000-0000-0000-0000-000000000006', 1000, 1000, 'dinheiro_entrega')$$,
  '42501', null, 'nem na própria cidade o cliente grava pedido direto (só pelo place_order, que confere os preços)');
select pg_temp.logout();

-- ---------------------------------------------------------------------------
-- Cliente de Leopoldo (o espelho)
-- ---------------------------------------------------------------------------
select pg_temp.login(:cli_leo);
select is((select count(*) from stores)::int, 5, 'cliente de Leopoldo vê as 5 lojas de Leopoldo');
select is((select count(*) from stores where city_id = :ori)::int, 0, 'cliente de Leopoldo não vê lojas de Orizona');
select is((select count(*) from orders where city_id = :ori)::int, 0, 'cliente de Leopoldo não vê pedidos de Orizona');
select pg_temp.logout();

-- ---------------------------------------------------------------------------
-- Franqueado de Orizona
-- ---------------------------------------------------------------------------
select pg_temp.login(:fran_ori);
select is((select count(*) from stores where city_id = :leo)::int, 0, 'franqueado de Orizona não vê lojas de Leopoldo');
select is((select count(*) from stores)::int, 5, 'franqueado de Orizona vê as lojas da cidade dele');
select is((select count(*) from orders where city_id = :leo)::int, 0, 'franqueado de Orizona não vê pedidos de Leopoldo');
select is((select count(*) from partners where city_id = :leo)::int, 0, '... nem entregadores de Leopoldo');
select is((select count(*) from profiles where id = :cli_leo)::int, 0, '... nem o cadastro do cliente de Leopoldo');
select is((select count(*) from coupons where city_id = :leo)::int, 0, '... nem cupons de Leopoldo');
select is((select count(*) from audit_log where city_id = :leo)::int, 0, '... nem o registro de auditoria de Leopoldo');
select throws_ok(
  $$insert into stores (city_id, name) values ('c0000000-0000-0000-0000-00000000000b', 'Loja intrusa')$$,
  '42501', null, 'franqueado de Orizona não cria loja em Leopoldo');
select throws_ok(
  $$insert into neighborhoods (city_id, name) values ('c0000000-0000-0000-0000-00000000000b', 'Bairro intruso')$$,
  '42501', null, 'franqueado de Orizona não cria bairro em Leopoldo');
select is_empty(
  $$update neighborhoods set delivery_fee_cents = 1 where city_id = 'c0000000-0000-0000-0000-00000000000b' returning id$$,
  'franqueado de Orizona não muda taxa de Leopoldo');
select is_empty(
  $$update stores set commission_bp = 1 where city_id = 'c0000000-0000-0000-0000-00000000000b' returning id$$,
  'franqueado de Orizona não muda comissão de loja de Leopoldo');
select throws_ok(
  $$insert into user_roles (profile_id, role, city_id) values ('a0000000-0000-0000-0000-000000000006', 'cidade_operador', 'c0000000-0000-0000-0000-00000000000b')$$,
  '42501', null, 'franqueado de Orizona não dá acesso a Leopoldo para ninguém');
select throws_ok(
  $$insert into user_roles (profile_id, role) values ('a0000000-0000-0000-0000-000000000006', 'rede_admin')$$,
  '42501', null, 'franqueado não se promove a dono da rede');
select lives_ok(
  $$update stores set commission_bp = 900 where id = '5a000000-0000-0000-0000-000000000001'$$,
  'franqueado de Orizona muda a comissão de loja de Orizona');
select pg_temp.logout();

-- ---------------------------------------------------------------------------
-- Operador de Orizona
-- ---------------------------------------------------------------------------
select pg_temp.login(:oper_ori);
select is((select count(*) from orders where city_id = :leo)::int, 0, 'operador de Orizona não vê pedidos de Leopoldo');
select throws_ok(
  $$insert into neighborhoods (city_id, name) values ('c0000000-0000-0000-0000-00000000000a', 'Novo bairro')$$,
  '42501', null, 'operador não muda bairros e taxas (só o franqueado)');
select pg_temp.logout();

-- ---------------------------------------------------------------------------
-- Dono de loja de Orizona
-- ---------------------------------------------------------------------------
select pg_temp.login(:loja_ori);
select is((select count(*) from orders where store_id = :store_ori)::int, 1, 'dono da loja vê os pedidos da loja dele');
select is((select count(*) from orders where city_id = :leo)::int, 0, 'dono da loja não vê pedidos de Leopoldo');
select is((select count(*) from orders where store_id <> :store_ori)::int, 0, 'dono da loja não vê pedidos de outras lojas de Orizona');
select is_empty(
  $$update products set price_cents = 1 where store_id = '5b000000-0000-0000-0000-000000000001' returning id$$,
  'dono de loja de Orizona não mexe no cardápio de loja de Leopoldo');
select throws_ok(
  $$update stores set commission_bp = 0 where id = '5a000000-0000-0000-0000-000000000001'$$,
  null, null, 'dono da loja não muda a própria comissão');
select lives_ok(
  $$update products set price_cents = 3990 where store_id = '5a000000-0000-0000-0000-000000000001' and name = 'Item simples'$$,
  'dono da loja muda o preço no próprio cardápio');
select pg_temp.logout();

-- ---------------------------------------------------------------------------
-- Entregador de Orizona
-- ---------------------------------------------------------------------------
select pg_temp.login(:ent_ori);
select is((select count(*) from orders)::int, 0, 'entregador não vê pedidos que não são dele');
select is((select count(*) from partners)::int, 1, 'entregador vê só o próprio cadastro');
select throws_ok(
  $$update partners set status = 'aprovado', rating = 5.0 where id = 'a0000000-0000-0000-0000-000000000008'$$,
  null, null, 'entregador não muda a própria nota');
select pg_temp.logout();

-- ---------------------------------------------------------------------------
-- Dono da rede vê tudo
-- ---------------------------------------------------------------------------
select pg_temp.login(:rede);
select is((select count(*) from stores)::int, 10, 'dono da rede vê as lojas das duas cidades');
select pg_temp.logout();

select * from finish();
rollback;
