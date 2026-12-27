-- Segmentos da cidade (27/12): só o administrador da cidade cria, muda, esconde e apaga; segmento com loja não some.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(10);
create or replace function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
end $$;
create or replace function pg_temp.logout() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set novo '''5e000000-0000-0000-0000-0000000000f1'''

select has_column('public', 'segments', 'active', 'segmento pode ser escondido');

-- Franqueado da cidade cria
select pg_temp.login(:franq);
select lives_ok($$ insert into segments (id, city_id, name, position) values ('5e000000-0000-0000-0000-0000000000f1', 'c0000000-0000-0000-0000-00000000000a', 'Pastelaria', 99) $$,
  'administrador da cidade cria segmento');
select lives_ok($$ update segments set active = false, name = 'Pastéis' where id = '5e000000-0000-0000-0000-0000000000f1' $$, 'e esconde e renomeia');
select throws_ok($$ insert into segments (city_id, name) values ('c0000000-0000-0000-0000-00000000000a', 'X') $$, '23514', null, 'nome curto demais é recusado');

-- Franqueado de outra cidade, loja e cliente não mexem
select pg_temp.login(:franq_leo);
update segments set name = 'Invadido' where id = :novo;
select throws_ok($$ insert into segments (city_id, name) values ('c0000000-0000-0000-0000-00000000000a', 'De fora') $$, '42501', null, 'franqueado de outra cidade não cria');
select pg_temp.login(:loja);
update segments set name = 'Invadido' where id = :novo;
select pg_temp.login(:cli);
update segments set active = true where id = :novo;
delete from segments where id = :novo;
select pg_temp.logout();
select is((select name || '/' || active from segments where id = :novo), 'Pastéis/false', 'outra cidade, loja e cliente não mudam nem apagam');

-- Cliente continua lendo os segmentos da cidade
select pg_temp.login(:cli);
select ok((select count(*) from segments where city_id = :orizona) > 0, 'cliente lê os segmentos');

-- Segmento em uso não é apagado (principal ou adicional)
select pg_temp.login(:franq);
select throws_ok(format('delete from segments where id = %L', (select segment_id from stores where id = :burger)), 'P0001', null, 'segmento principal de uma loja não é apagado');
select pg_temp.logout();
update stores set extra_segment_ids = array[:novo::uuid] where id = :burger;
select pg_temp.login(:franq);
select throws_ok($$ delete from segments where id = '5e000000-0000-0000-0000-0000000000f1' $$, 'P0001', null, 'segmento adicional de uma loja não é apagado');
select pg_temp.logout();
update stores set extra_segment_ids = '{}' where id = :burger;
select pg_temp.login(:franq);
delete from segments where id = :novo;
select pg_temp.logout();
select is((select count(*)::int from segments where id = :novo), 0, 'segmento sem loja é apagado pelo administrador');

select * from finish();
rollback;
