-- Cadastro de produtos com IA: o histórico de leituras é por loja e só o servidor grava.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(7);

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

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set loja_ori '''a0000000-0000-0000-0000-000000000004'''
\set cli_ori '''a0000000-0000-0000-0000-000000000006'''
\set loja1 '''5a000000-0000-0000-0000-000000000001'''
\set loja2 '''5a000000-0000-0000-0000-000000000002'''

-- O servidor (chave de serviço) registra uma leitura em cada loja de Orizona
insert into menu_imports (city_id, store_id, sources, products_read, model)
  select city_id, id, 1, 12, 'teste' from stores where id in (:loja1, :loja2);

select pg_temp.login(:loja_ori);
select is((select count(*)::int from menu_imports), 1, 'a loja vê só as leituras dela');
select is((select store_id from menu_imports), :loja1::uuid, 'e é a da própria loja');
select throws_ok(
  format($$insert into menu_imports (city_id, store_id) select city_id, id from stores where id = '%s'$$, :loja1),
  '42501', null, 'a loja não grava leitura (não consegue apagar o próprio limite diário)');
select throws_ok($$delete from menu_imports$$, '42501', null, 'nem apaga');

select pg_temp.login(:cli_ori);
select is((select count(*)::int from menu_imports), 0, 'cliente não vê leituras');

select pg_temp.login(:franq_leo);
select is((select count(*)::int from menu_imports), 0, 'franqueado de outra cidade não vê');

select pg_temp.login(:rede);
select is((select count(*)::int from menu_imports), 2, 'a rede vê todas');

select pg_temp.logout();
select * from finish();
rollback;
