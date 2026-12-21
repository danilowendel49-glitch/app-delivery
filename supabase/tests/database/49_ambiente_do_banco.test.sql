-- Marca do banco (demonstração x de verdade): existe uma linha só e o app não mexe nela.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(4);

select is((select count(*) from app.environment)::int, 1, 'existe exatamente uma marca');
select ok((select kind in ('demonstracao', 'producao') from app.environment), 'marca é demonstração ou produção');
select throws_ok($$insert into app.environment (id, kind) values (false, 'producao')$$, '23514', null, 'não dá para criar uma segunda marca');

set local role authenticated;
select throws_ok($$update app.environment set kind = 'demonstracao'$$, '42501', null, 'usuário do app não troca a marca');

select * from finish();
rollback;
