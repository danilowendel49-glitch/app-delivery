-- App do cliente: vitrine sem login (só a cidade escolhida, só leitura), primeiro acesso e excluir conta.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(32);
create or replace function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('request.headers', '{}', true);
end $$;
create or replace function pg_temp.visitor(city text) returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  perform set_config('request.headers', case when city is null then '{}' else json_build_object('x-city', city)::text end, true);
end $$;
create or replace function pg_temp.logout() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.headers', '', true);
end $$;

\set ori '''c0000000-0000-0000-0000-00000000000a'''
\set leo '''c0000000-0000-0000-0000-00000000000b'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set cli_leo '''a0000000-0000-0000-0000-000000000007'''
\set dono '''a0000000-0000-0000-0000-000000000004'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set store_leo '''5b000000-0000-0000-0000-000000000001'''

-- Uma avaliação visível e uma escondida no Burger, para a aba Avaliações
select pg_temp.logout();
delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0 where id = :burger;
select format('[{"product_id": "%s", "quantity": 1}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset
select pg_temp.login(:cli);
select place_order(:burger, 'retirada', null, :'itens', 'dinheiro_entrega') ->> 'order_id' as o1 \gset
select place_order(:burger, 'retirada', null, :'itens', 'dinheiro_entrega') ->> 'order_id' as o2 \gset
select pg_temp.logout();
set local session_replication_role = replica;
update orders set status = 'entregue' where id in (:'o1', :'o2');
set local session_replication_role = origin;
insert into reviews (city_id, order_id, store_id, customer_id, store_rating, comment, hidden) values
  (:ori, :'o1', :burger, :cli, 5, 'Muito bom', false),
  (:ori, :'o2', :burger, :cli, 1, 'Escondida', true);

-- 1) Visitante sem cidade não vê nada (como antes)
select pg_temp.visitor(null);
select is((select count(*) from stores)::int, 0, 'visitante sem cidade não vê lojas');
select is((select count(*) from products)::int, 0, '... nem produtos');

-- 2) Visitante com a cidade escolhida vê a vitrine dela
select pg_temp.visitor(:ori);
select is((select count(*) from stores)::int, 7, 'visitante em Orizona vê as 7 lojas de Orizona');
select is((select count(*) from stores where city_id = :leo)::int, 0, '... nenhuma de Leopoldo');
select is((select count(*) from products where store_id = :store_leo)::int, 0, '... nem produto de Leopoldo pelo id da loja');
select ok((select count(*) from products where store_id = :burger) > 0, 'vê o cardápio do Burger');
select ok((select count(*) from option_groups) > 0, 'vê os complementos');
select lives_ok($$ select count(*) from product_components $$, 'vê a lista dos combos');
select ok((select count(*) from neighborhoods where city_id = :ori) > 0, 'vê os bairros atendidos e a taxa');
select is((select count(*) from neighborhoods where city_id = :leo)::int, 0, '... só da cidade escolhida');
select is((select count(*) from cities)::int, 1, 'vê só a cidade escolhida');
select is((select count(*) from store_reviews(:burger))::int, 1, 'aba Avaliações: só a avaliação visível');
select is((select comment from store_reviews(:burger) limit 1), 'Muito bom', '... com o comentário');

-- 3) O que continua fechado para o visitante
select is((select count(*) from orders)::int, 0, 'visitante não vê pedidos');
select is((select count(*) from profiles)::int, 0, '... nem clientes');
select is((select count(*) from reviews)::int, 1, 'na tabela de avaliações só vê a visível');
select throws_ok($$ select commission_bp from stores $$, '42501', null, 'não lê a comissão da loja');
select throws_ok($$ update stores set name = 'x' $$, '42501', null, 'não altera loja');
select throws_ok($$ insert into favorite_stores (profile_id, store_id, city_id) values (gen_random_uuid(), '5a000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-00000000000a') $$,
  '42501', null, 'não grava nada');
select throws_ok(format($$ select place_order(%L, 'retirada', null, %L, 'dinheiro_entrega') $$, :burger, :'itens'), '42501', null, 'não faz pedido sem login');

-- Cidade inválida ou pausada no cabeçalho não abre nada
select pg_temp.visitor('isto-nao-e-cidade');
select is((select count(*) from stores)::int, 0, 'cabeçalho com lixo não abre a vitrine');
select pg_temp.logout();
update cities set status = 'pausada' where id = :leo;
select pg_temp.visitor(:leo);
select is((select count(*) from stores)::int, 0, 'cidade pausada não aparece');
select pg_temp.logout();
update cities set status = 'ativa' where id = :leo;

-- 4) Logado, a cidade é a do perfil: o cabeçalho é ignorado
select pg_temp.login(:cli);
select set_config('request.headers', json_build_object('x-city', :leo)::text, true);
select is((select count(*) from stores where city_id = :leo)::int, 0, 'cliente de Orizona não vê Leopoldo mandando o cabeçalho');

-- 5) Primeiro acesso: nome e termos
select pg_temp.logout();
update profiles set full_name = null, terms_version = null where id = :cli_leo;
select pg_temp.login(:cli_leo);
select ok((select (my_signup_state() ->> 'needs_name')::boolean and (my_signup_state() ->> 'needs_terms')::boolean), 'cliente novo precisa de nome e aceite');
select throws_ok($$ select complete_signup('Ana Souza', false) $$, 'P0001', 'Para continuar, aceite os termos de uso e a política de privacidade', 'sem aceite não continua');
select throws_ok($$ select complete_signup(' ', true) $$, 'P0001', 'Informe seu nome', 'sem nome não continua');
select lives_ok($$ select complete_signup('  Ana   Souza ', true) $$, 'com nome e aceite continua');
select ok((select not (my_signup_state() ->> 'needs_name')::boolean and not (my_signup_state() ->> 'needs_terms')::boolean
           and my_signup_state() ->> 'full_name' = 'Ana Souza'), 'nome guardado arrumado e termos aceitos');

-- 6) Excluir a conta
select pg_temp.login(:dono);
select throws_ok($$ select delete_my_account('EXCLUIR') $$, 'P0001', 'Esta conta também é de loja, entregador ou equipe. Fale com a central para excluir.', 'dono de loja não exclui pelo app do cliente');
select pg_temp.login(:cli);
select throws_ok($$ select delete_my_account('sim') $$, 'P0001', 'Digite EXCLUIR para confirmar', 'precisa confirmar');
select pg_temp.logout();
set local session_replication_role = replica;
update orders set status = 'entregue' where customer_id = :cli and status not in ('entregue', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado');
set local session_replication_role = origin;
select pg_temp.login(:cli);
select lives_ok($$ select delete_my_account('excluir') $$, 'cliente sem pedido em andamento exclui a conta');
select pg_temp.logout();
select ok((select full_name = 'Conta excluída' and phone is null and cpf is null and email is null and city_id is null from profiles where id = :cli)
  and (select phone is null and banned_until = 'infinity' from auth.users where id = :cli)
  and not exists (select 1 from addresses where profile_id = :cli)
  and exists (select 1 from orders where customer_id = :cli), 'dados pessoais apagados, login desligado, pedidos guardados');

select * from finish();
rollback;
