-- Central numa chamada só (city_central) e os 3 entregadores livres mais perto da loja (city_nearest_partners).
-- Melhorias 1 e 2 do levantamento da Central (27/12). Confere quem vê e que só sai o necessário.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(16);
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
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set leo '''a0000000-0000-0000-0000-000000000009'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set ad1 '''ad000000-0000-0000-0000-000000000001'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0, free_delivery_above_cents = null where id = :burger;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select :ad1, :cli, :orizona, n.id, 'Rua 5', '30' from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
delete from delivery_surcharges where city_id = :orizona;
update partners set status = 'aprovado', work_mode = 'entregas', city_id = :orizona where id in (:gabriel, :leo);
update profiles set full_name = 'Gabriel Martins Rocha' where id = :gabriel;

-- Pedido aceito pela loja, ainda sem entregador
select pg_temp.login(:cli);
select (place_order(:burger, 'entrega', :ad1,
  (select jsonb_build_array(jsonb_build_object('product_id', id, 'quantity', 1)) from products where store_id = :burger and name = 'Item simples'),
  'cartao_entrega') ->> 'order_id') as o1 \gset
select pg_temp.login(:dono);
select store_accept_order(:'o1');
select pg_temp.logout();

-- Gabriel bem perto da loja, Leo mais longe
select extensions.st_y(location::extensions.geometry) as slat, extensions.st_x(location::extensions.geometry) as slng
from stores where id = :burger \gset
select pg_temp.login(:gabriel);
select partner_set_online(true, :slat, :slng);
select pg_temp.login(:leo);
select partner_set_online(true, :slat + 0.02, :slng);
select pg_temp.logout();

-- ---------------------------------------------------------------- city_central: quem vê
select pg_temp.login(:cli);
select throws_ok(format('select city_central(%L)', :orizona), null, 'Sem acesso a esta cidade', 'cliente não abre a Central');
select pg_temp.login(:dono);
select throws_ok(format('select city_central(%L)', :orizona), null, 'Sem acesso a esta cidade', 'loja não abre a Central');
select pg_temp.login(:franq_leo);
select throws_ok(format('select city_central(%L)', :orizona), null, 'Sem acesso a esta cidade', 'franqueado de outra cidade não abre');

-- ---------------------------------------------------------------- city_central: o que vem
select pg_temp.login(:franq);
select city_central(:orizona) as c \gset
select ok(exists (select 1 from jsonb_array_elements(:'c'::jsonb -> 'orders') x where x ->> 'id' = :'o1'), 'o pedido de hoje aparece');
select is((select x -> 'stores' ->> 'name' from jsonb_array_elements(:'c'::jsonb -> 'orders') x where x ->> 'id' = :'o1'),
          (select name from stores where id = :burger), 'vem com o nome da loja');
select is((select array(select jsonb_object_keys(x -> 'address_snapshot')) from jsonb_array_elements(:'c'::jsonb -> 'orders') x where x ->> 'id' = :'o1'),
          array['neighborhood'], 'do endereço do cliente só sai o bairro');
select is((select x -> 'address_snapshot' ->> 'neighborhood' from jsonb_array_elements(:'c'::jsonb -> 'orders') x where x ->> 'id' = :'o1'),
          'Campo Formoso', 'o bairro vem certo');
select ok(:'c'::jsonb ?& array['alerts', 'watch', 'capacity', 'rides', 'flags'], 'avisos, atenção, capacidade, encomendas e marcas na mesma resposta');
select ok(not exists (select 1 from jsonb_array_elements(:'c'::jsonb -> 'orders') x where x ? 'delivery_code'), 'código de entrega não sai');
select pg_temp.logout();

-- ---------------------------------------------------------------- mais perto da loja
select pg_temp.login(:cli);
select throws_ok(format('select city_nearest_partners(%L)', :'o1'), null, 'Sem acesso a esta cidade', 'cliente não vê os entregadores');
select pg_temp.login(:franq_leo);
select throws_ok(format('select city_nearest_partners(%L)', :'o1'), null, 'Sem acesso a esta cidade', 'franqueado de outra cidade não vê');

select pg_temp.login(:franq);
select is((select array(select x ->> 'id' from jsonb_array_elements(city_nearest_partners(:'o1')) x)),
          array[:gabriel, :leo]::text[], 'os livres, o mais perto da loja primeiro');
select is((select x ->> 'name' from jsonb_array_elements(city_nearest_partners(:'o1')) x where x ->> 'id' = :gabriel),
          'Gabriel M.', 'nome curto, sem o sobrenome inteiro');

-- Quem está sem sinal há mais de 5 min ou já tem oferta na tela não conta como livre
select pg_temp.logout();
update partners set position_updated_at = now() - interval '6 minutes' where id = :leo;
select pg_temp.login(:franq);
select is((select array(select x ->> 'id' from jsonb_array_elements(city_nearest_partners(:'o1')) x)),
          array[:gabriel]::text[], 'sem sinal há 6 min fica de fora');
select pg_temp.logout();
update partners set online = false where id = :gabriel;
select pg_temp.login(:franq);
select is(city_nearest_partners(:'o1'), '[]'::jsonb, 'ninguém livre: lista vazia');

-- Passar para o primeiro da lista usa a função que já existia
select pg_temp.logout();
update partners set online = true, position_updated_at = now() where id = :gabriel;
select pg_temp.login(:franq);
select lives_ok(format('select city_assign_partner(%L, %L)', :'o1', :gabriel), 'passar para o mais perto funciona');
select pg_temp.logout();

select * from finish();
rollback;
