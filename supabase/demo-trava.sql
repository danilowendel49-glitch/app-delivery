-- Usado pelo workflow "Demonstração" ANTES de apagar qualquer coisa.
-- Para com erro se o banco for de verdade, para nunca apagar pedidos, lojas e clientes reais.
do $$
declare
  marca text;
begin
  if to_regclass('app.environment') is not null then
    execute 'select kind from app.environment' into marca;
    -- Recarga anterior que parou no meio: as migrações rodaram num banco vazio (marca 'producao'),
    -- mas os dados de demonstração não entraram. Banco sem nenhuma pessoa e sem nenhum pedido não tem
    -- nada a perder, então pode recarregar. Com qualquer pessoa ou pedido, a trava continua valendo.
    if marca = 'producao' and not exists (select 1 from auth.users)
       and (to_regclass('public.orders') is null or not exists (select 1 from public.orders)) then
      return;
    end if;
    if marca = 'producao' then
      raise exception 'TRAVA: este banco está marcado como de VERDADE (produção). A Demonstração não apaga ele. Use um projeto Supabase só de teste nos segredos DEMO_SUPABASE_*.';
    end if;
    return;
  end if;
  -- Banco sem a marca (antes desta versão): só deixa seguir se não tiver pedidos de gente de fora da demonstração
  if to_regclass('public.orders') is not null and to_regclass('public.profiles') is not null then
    execute $q$
      select case when exists (
        select 1 from public.orders o join auth.users u on u.id = o.customer_id
        where coalesce(u.email, '') not like '%@demo.app.br' and o.customer_id::text not like 'a0000000-%'
      ) then 'producao' end
    $q$ into marca;
    if marca = 'producao' then
      raise exception 'TRAVA: este banco tem pedidos de clientes reais e não tem a marca de demonstração. A Demonstração não apaga ele.';
    end if;
  end if;
end $$;
