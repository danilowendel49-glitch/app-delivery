-- Vitrine do cliente: lista de cidades, troca de cidade e sacola presa à cidade.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(10);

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

-- Uma cidade ainda em implantação não pode aparecer nem ser escolhida
insert into cities (id, name, state, status)
  values ('c0000000-0000-0000-0000-0000000000ff', 'Cidade Futura', 'GO', 'implantacao');

-- Visitante sem login vê só as cidades ativas
set local role anon;
select is((select count(*) from list_cities())::int, 2, 'visitante vê as 2 cidades ativas');
select is((select count(*) from list_cities() where name = 'Cidade Futura')::int, 0,
  'cidade em implantação não aparece na lista');
select throws_ok($$select set_my_city('c0000000-0000-0000-0000-00000000000b')$$, '42501', null,
  'visitante não pode trocar cidade');
reset role;

select pg_temp.login('a0000000-0000-0000-0000-000000000006');

-- Sacola em Orizona funciona; sacola com loja de outra cidade é barrada
select lives_ok(
  $$insert into carts (profile_id, store_id, city_id, items)
    values ('a0000000-0000-0000-0000-000000000006', '5a000000-0000-0000-0000-000000000001',
            'c0000000-0000-0000-0000-00000000000a', '[]')$$,
  'cliente de Orizona guarda sacola de loja de Orizona');
select throws_ok(
  $$insert into carts (profile_id, store_id, city_id, items)
    values ('a0000000-0000-0000-0000-000000000006', '5b000000-0000-0000-0000-000000000001',
            'c0000000-0000-0000-0000-00000000000a', '[]')$$,
  '42501', null, 'sacola não aceita loja de outra cidade');

select throws_ok($$select set_my_city('c0000000-0000-0000-0000-0000000000ff')$$,
  'Cidade não atendida', 'não dá para escolher cidade em implantação');

-- Viajou para Leopoldo
select lives_ok($$select set_my_city('c0000000-0000-0000-0000-00000000000b')$$, 'cliente troca para Leopoldo');
select is((select city_id from profiles where id = 'a0000000-0000-0000-0000-000000000006'),
  'c0000000-0000-0000-0000-00000000000b'::uuid, 'cidade do perfil mudou');
select is((select count(*) from stores where city_id = 'c0000000-0000-0000-0000-00000000000a')::int, 0,
  'depois da troca, lojas de Orizona somem');
select throws_ok(
  $$insert into carts (profile_id, store_id, city_id, items)
    values ('a0000000-0000-0000-0000-000000000006', '5a000000-0000-0000-0000-000000000002',
            'c0000000-0000-0000-0000-00000000000a', '[]')$$,
  '42501', null, 'não cria sacola da cidade antiga');

select pg_temp.logout();
select * from finish();
rollback;
