-- Funcionários da loja com permissão por tela: cada um só usa as telas que o dono liberou.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(30);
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
-- Quantas linhas uma alteração direta mexeu (0 = a regra de acesso barrou)
create or replace function pg_temp.touched(sql text) returns bigint language plpgsql as $$
declare n bigint;
begin
  execute sql;
  get diagnostics n = row_count;
  return n;
end $$;

\set dono '''a0000000-0000-0000-0000-000000000004'''
\set outro_dono '''a0000000-0000-0000-0000-000000000005'''
\set func '''a0000000-0000-0000-0000-000000000014'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0 where id = :burger;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select 'ad000000-0000-0000-0000-000000000038', :cli, :orizona, n.id, 'Rua 8', '38' from neighborhoods n where n.city_id = :orizona and n.name = 'Centro';
select format('[{"product_id": "%s", "quantity": 1}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset
insert into payouts (city_id, owner_type, owner_id, week, period_end, amount_cents) values (:orizona, 'loja', :burger, '2026-12-07', '2026-12-13', 12345);
insert into coupons (city_id, store_id, code, type, value) values (:orizona, :burger, 'TESTE38', 'valor', 500);

select pg_temp.login(:cli);
select place_order(:burger, 'retirada', null, :'itens', 'dinheiro_entrega') ->> 'order_id' as o1 \gset
select place_order(:burger, 'retirada', null, :'itens', 'dinheiro_entrega') ->> 'order_id' as o2 \gset
select place_order(:burger, 'retirada', null, :'itens', 'dinheiro_entrega') ->> 'order_id' as o3 \gset
select pg_temp.logout();
update orders set status = 'aceito' where id = :'o3';
update orders set status = 'em_preparo' where id = :'o3';
update orders set status = 'pronto' where id = :'o3';
update orders set status = 'entregue' where id = :'o3';
insert into reviews (city_id, order_id, store_id, customer_id, store_rating) values (:orizona, :'o3', :burger, :cli, 3);

-- 1) Funcionário novo começa com Pedidos e Cardápio
select pg_temp.login(:dono);
select store_add_staff(:burger, '62900000014');
select role_id as rid from jsonb_to_recordset(store_team(:burger)) as t(role_id uuid, role text) where role = 'loja_funcionario' \gset
select role_id as rid_dono from jsonb_to_recordset(store_team(:burger)) as t(role_id uuid, role text) where role = 'loja_dono' \gset
select is((select screens from jsonb_to_recordset(store_team(:burger)) as t(role_id uuid, screens text[]) where role_id = :'rid'),
          array['pedidos', 'cardapio'], 'funcionário novo entra com Pedidos e Cardápio');

select pg_temp.login(:func);
select lives_ok(format($$ select store_accept_order(%L) $$, :'o1'), 'com Pedidos, aceita pedido');
select is(pg_temp.touched($$ update products set description = 'x' where store_id = '5a000000-0000-0000-0000-000000000001' and name = 'Item simples' $$), 1::bigint, 'com Cardápio, edita produto');
select is(pg_temp.touched($$ update stores set prep_minutes = 33 where id = '5a000000-0000-0000-0000-000000000001' $$), 0::bigint, 'sem Horários e loja, não muda os dados da loja');
select is(pg_temp.touched($$ update store_hours set closes_at = '22:00' where store_id = '5a000000-0000-0000-0000-000000000001' $$), 0::bigint, 'nem os horários');
select is((select count(*) from payouts where owner_id = :burger), 0::bigint, 'sem Repasses, não vê repasse');
select is((select count(*) from coupons where store_id = :burger), 0::bigint, 'sem Cupons, não vê cupom');
select throws_ok(format($$ insert into coupons (city_id, store_id, code, type, value) values (%L, %L, 'FUNC38', 'valor', 100) $$, :orizona, :burger),
  '42501', null, 'nem cria cupom');
select throws_ok(format($$ select store_dashboard(%L, 7) $$, :burger), 'Sem acesso a esta loja', 'sem Dashboard, não vê os números');
select is(pg_temp.touched(format($$ update reviews set store_reply = 'Obrigado' where order_id = %L $$, :'o3')), 0::bigint, 'sem Avaliações, não responde avaliação');
select is((select store_reply from reviews where order_id = :'o3'), null, 'e a resposta não foi gravada');
select throws_ok(format($$ select store_team(%L) $$, :burger), 'Só o dono da loja vê a equipe', 'Equipe é só do dono');

-- 2) Só o dono muda as telas
select throws_ok(format($$ select store_set_staff_screens(%L, array['repasses']) $$, :'rid'), 'Só o dono da loja muda as telas de um funcionário', 'funcionário não muda as próprias telas');
select is(pg_temp.touched(format($$ update user_roles set permissions = array['repasses'] where id = %L $$, :'rid')), 0::bigint, 'nem alterando direto');
select pg_temp.login(:outro_dono);
select throws_ok(format($$ select store_set_staff_screens(%L, array['repasses']) $$, :'rid'), 'Só o dono da loja muda as telas de um funcionário', 'dono de outra loja não muda');
select pg_temp.login(:dono);
select throws_ok(format($$ select store_set_staff_screens(%L, array['pedidos', 'cofre']) $$, :'rid'), 'Tela desconhecida', 'tela que não existe é recusada');
select throws_ok(format($$ select store_set_staff_screens(%L, array['pedidos']) $$, :'rid_dono'), 'Só o dono da loja muda as telas de um funcionário', 'as telas do dono não mudam');
select lives_ok(format($$ select store_set_staff_screens(%L, array['repasses', 'numeros', 'numeros', 'avaliacoes', 'cupons', 'dados']) $$, :'rid'), 'o dono troca as telas');
select is((select permissions from user_roles where id = :'rid'), array['numeros', 'cupons', 'avaliacoes', 'repasses', 'dados'], 'gravadas sem repetição e na ordem do menu');

-- 3) Com as telas trocadas
select pg_temp.login(:func);
select throws_ok(format($$ select store_accept_order(%L) $$, :'o2'), 'Pedido não encontrado', 'sem Pedidos, não aceita pedido');
select throws_ok(format($$ select set_store_open(%L, false) $$, :burger), null, null, 'nem fecha a loja');
select is(pg_temp.touched($$ update products set description = 'y' where store_id = '5a000000-0000-0000-0000-000000000001' and name = 'Item simples' $$), 0::bigint, 'sem Cardápio, não edita produto');
select is((select amount_cents from payouts where owner_id = :burger), 12345, 'com Repasses, vê o repasse');
select is((select count(*) from coupons where store_id = :burger), 1::bigint, 'com Cupons, vê o cupom');
select lives_ok(format($$ select store_dashboard(%L, 7) $$, :burger), 'com Dashboard, vê os números');
select lives_ok(format($$ update reviews set store_reply = 'Obrigado' where order_id = %L $$, :'o3'), 'com Avaliações, responde');
select is(pg_temp.touched($$ update stores set prep_minutes = 33 where id = '5a000000-0000-0000-0000-000000000001' $$), 1::bigint, 'com Horários e loja, muda os dados');
select throws_ok($$ update stores set pix_key = 'func@exemplo.com' where id = '5a000000-0000-0000-0000-000000000001' $$,
  'A chave Pix da loja só o dono ou a cidade altera', 'mas a chave Pix continua só do dono');

-- 4) O dono segue com tudo
select pg_temp.login(:dono);
select lives_ok(format($$ select store_accept_order(%L) $$, :'o2'), 'o dono aceita pedido');
select is((select count(*) from payouts where owner_id = :burger), 1::bigint, 'e vê o repasse');

select * from finish();
rollback;
