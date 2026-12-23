-- Cadastro pela cidade: o operador com a tela "Lojas e entregadores" cadastra loja; quem aprova é o franqueado.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(8);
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
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

-- Operador de sempre (sem lista de telas) cadastra
select pg_temp.login(:operador);
select is(city_create_store(:orizona, 'Loja do Operador', null, null, '(62) 99999-7001', 'Bia') ->> 'owner', 'convite',
  'operador cadastra loja e o dono fica como convite');
select pg_temp.logout();
select is((select status::text from stores where name = 'Loja do Operador'), 'em_analise', 'a loja nasce em análise');
select pg_temp.login(:operador);
select is(jsonb_array_length(pending_invites(:orizona)), 1, 'operador vê o convite');
select throws_ok(format($$select city_review_store(%L, true)$$, (select id from stores where name = 'Loja do Operador')), null, null,
  'mas não aprova a loja');

-- Convite de outra pessoa: o operador não cancela
select pg_temp.login(:franq);
select city_create_store(:orizona, 'Loja do Franqueado', null, null, '(62) 99999-7002') ->> 'owner' as o2 \gset
select pg_temp.login(:operador);
select throws_ok(format($$select cancel_invite(%L)$$, (select x ->> 'id' from jsonb_array_elements(pending_invites(:orizona)) x where x ->> 'store' = 'Loja do Franqueado')), 'Você não pode cancelar este convite',
  'operador não cancela convite que o franqueado criou');
select lives_ok(format($$select cancel_invite(%L)$$, (select x ->> 'id' from jsonb_array_elements(pending_invites(:orizona)) x where x ->> 'store' = 'Loja do Operador')),
  'mas cancela o que ele mesmo criou');

-- Subgerente sem a tela "Lojas e entregadores"
select pg_temp.logout();
update user_roles set permissions = array['dashboard'] where profile_id = :operador and role = 'cidade_operador';
select pg_temp.login(:operador);
select throws_ok(format($$select city_create_store(%L, 'Loja Y', null, null, '62999997003')$$, :orizona),
  'Esta tela não está liberada para você. Fale com o franqueado.', 'subgerente sem a tela não cadastra loja');
select throws_ok(format($$select pending_invites(%L)$$, :orizona),
  'Esta tela não está liberada para você. Fale com o franqueado.', 'nem vê os convites');

select * from finish();
rollback;
