-- Usado só pelo workflow "Demonstração", antes de recarregar o banco de TESTE.
-- O reset remoto do Supabase apaga as tabelas, mas deixa algumas peças para trás
-- (sequência, regras do Storage, tarefas agendadas e pessoas de teste), e aí as
-- migrations falham ao recriar. Aqui tiramos essas sobras.
drop sequence if exists public.order_number_seq cascade;
drop sequence if exists public.ride_number_seq cascade;

do $$
declare pol record;
begin
  for pol in select policyname from pg_policies where schemaname = 'storage' and tablename = 'objects' loop
    execute format('drop policy if exists %I on storage.objects', pol.policyname);
  end loop;
  if to_regclass('cron.job') is not null then
    perform cron.unschedule(jobid) from cron.job;
  end if;
end $$;

do $$
begin
  -- Os dados de operação apontam para as pessoas; limpa antes de apagar as pessoas de teste
  if to_regclass('public.profiles') is not null then
    execute 'truncate public.profiles cascade';
  end if;
end $$;
delete from auth.users where id::text like 'a0000000-0000-0000-0000-%';
