-- Regras de dinheiro de 21/12: quem paga o frete grátis e limites do pedido lançado pela loja.
-- (O bônus de indicação depois do primeiro pedido está no teste 09.)
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(17);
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

\set franqueado '''a0000000-0000-0000-0000-000000000002'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update neighborhoods set delivery_fee_cents = 700, free_delivery_eligible = true where city_id = :orizona and name = 'Campo Formoso';
select id as bairro from neighborhoods where city_id = :orizona and name = 'Campo Formoso' \gset
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
values ('ad000000-0000-0000-0000-000000000001', :cli, :orizona, :'bairro', 'Rua 5, Qd. 12', '30');
update stores set free_delivery_above_cents = 2000, commission_bp = 800, min_order_cents = 1000 where id = :burger;
select id as simples from products where store_id = :burger and name = 'Item simples' \gset
select format('[{"product_id": "%s", "quantity": 2}]', :'simples') as itens \gset
select format('[{"product_id": "%s", "quantity": 1}]', :'simples') as um \gset

-- ---------------------------------------------------------------------------
-- Frete grátis: configurado na loja, a loja paga
-- ---------------------------------------------------------------------------
select is((select free_delivery_paid_by from stores where id = :burger), 'loja', 'o padrão é a loja pagar o frete grátis dela');
select pg_temp.login(:cli);
select quote_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens') as q \gset
select is((:'q'::jsonb ->> 'delivery_fee_cents')::int, 0, 'o cliente não paga a entrega');
select is((:'q'::jsonb ->> 'free_delivery_store_cents')::int, 700, 'e a entrega de R$ 7,00 fica por conta da loja');
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'dinheiro_entrega') ->> 'order_id' as p1 \gset
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'um', 'dinheiro_entrega') ->> 'order_id' as p0 \gset
select pg_temp.logout();
select is((select free_delivery_store_cents from orders where id = :'p1'), 700, 'o pedido guarda o valor que a loja paga');
-- R$ 24,00 - 8% (R$ 1,92) - R$ 7,00 = R$ 15,08
select is((select (split ->> 'store_cents')::int from payments where order_id = :'p1'), 1508, 'o valor da entrega sai do repasse da loja');
select is((select free_delivery_store_cents from orders where id = :'p0'), 0, 'pedido abaixo do valor paga entrega normal e não desconta nada da loja');

-- Só a cidade escolhe quem paga
select pg_temp.login(:loja);
select throws_ok(format($$update stores set free_delivery_paid_by = 'operacao' where id = %L$$, :burger),
  'Comissão, situação e conta de pagamento da loja só a cidade altera', 'a loja não passa a conta para a operação');
select pg_temp.login(:cli);
update orders set free_delivery_store_cents = 0 where id = :'p1';
select pg_temp.logout();
select is((select free_delivery_store_cents from orders where id = :'p1'), 700, 'ninguém mexe nesse valor direto no pedido');
select pg_temp.login(:franqueado);
select lives_ok(format($$update stores set free_delivery_paid_by = 'operacao' where id = %L$$, :burger), 'o franqueado passa o frete grátis para a operação');
select is((select x ->> 'free_delivery_paid_by' from jsonb_array_elements(city_store_fees(:orizona)) x where x ->> 'id' = :burger::text),
  'operacao', 'e vê a escolha na tela de taxas');
select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'dinheiro_entrega') ->> 'order_id' as p2 \gset
select pg_temp.logout();
select is((select format('%s %s', free_delivery_store_cents, delivery_fee_cents) from orders where id = :'p2'), '0 0',
  'pago pela operação: cliente segue sem pagar e a loja não é descontada');
select is((select (split ->> 'store_cents')::int from payments where order_id = :'p2'), 2208, 'a loja recebe a parte dela inteira');

-- ---------------------------------------------------------------------------
-- Pedido lançado pela loja: limites da cidade
-- ---------------------------------------------------------------------------
select pg_temp.login(:loja);
select lives_ok(format($$select launch_order(%L, '62988887777', 'Cliente do telefone', 'retirada', null, null, null, null, null, 9000, null, 'dinheiro_entrega', null, false, 'pedido grande')$$, :burger),
  'sem limite configurado, a loja lança normalmente');
select pg_temp.login(:franqueado);
update cities set rules = rules || '{"launch_max_cents": 5000, "launch_daily_limit": 2}' where id = :orizona;
select pg_temp.login(:loja);
select throws_ok(format($$select launch_order(%L, '62988887777', 'Cliente do telefone', 'retirada', null, null, null, null, null, 9000, null, 'dinheiro_entrega', null, false, 'pedido grande')$$, :burger),
  'A cidade aceita pedido lançado pela loja de até R$ 50,00. Para um valor maior, fale com a central.', 'valor acima do limite da cidade não passa');
select lives_ok(format($$select launch_order(%L, '62988887777', 'Cliente do telefone', 'retirada', null, null, null, null, null, 3000, null, 'dinheiro_entrega', null, false, 'segundo do dia')$$, :burger),
  'dentro do valor e do limite do dia, passa');
select throws_ok(format($$select launch_order(%L, '62988887777', 'Cliente do telefone', 'retirada', null, null, null, null, null, 3000, null, 'dinheiro_entrega', null, false, 'terceiro do dia')$$, :burger),
  'A loja já lançou 2 pedidos hoje, que é o limite da cidade. Para lançar mais, fale com a central.', 'o terceiro do dia esbarra no limite');
select pg_temp.login(:franqueado);
select lives_ok(format($$select launch_order(%L, '62988887777', 'Cliente do telefone', 'retirada', null, null, null, null, null, 9000, null, 'dinheiro_entrega', null, false, 'pela central')$$, :burger),
  'a central lança sem esses limites');

select * from finish();
rollback;
