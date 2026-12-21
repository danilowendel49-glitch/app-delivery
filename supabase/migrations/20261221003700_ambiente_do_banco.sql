-- Marca se este banco é de DEMONSTRAÇÃO ou de VERDADE (produção).
-- O workflow "Demonstração" apaga o banco antes de recarregar; ele lê esta marca e se recusa
-- a rodar num banco de verdade (veja supabase/demo-trava.sql).
--
-- Regra da marca, na hora que esta migração roda:
--   - banco que já tem as contas de demonstração (@demo.app.br)  -> 'demonstracao'
--   - qualquer outro (banco novo de verdade)                      -> 'producao'
-- O recarregamento da demonstração aplica as migrações num banco vazio (fica 'producao') e logo
-- depois supabase/demo/00_ambiente.sql troca para 'demonstracao'.
-- Só o servidor (dono do banco) muda a marca; o app não enxerga o schema app.

create table app.environment (
  id boolean primary key default true check (id),
  kind text not null check (kind in ('demonstracao', 'producao')),
  changed_at timestamptz not null default now()
);
comment on table app.environment is
  'Uma linha só: demonstracao ou producao. O workflow Demonstração se recusa a apagar um banco producao.';
revoke all on table app.environment from public, anon, authenticated;

insert into app.environment (kind)
select case when exists (select 1 from auth.users u where u.email like '%@demo.app.br') then 'demonstracao' else 'producao' end;
