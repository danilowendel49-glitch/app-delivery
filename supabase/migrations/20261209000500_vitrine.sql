-- Etapa 4: vitrine do app do cliente

-- Lista de cidades atendidas, para escolher quando o GPS não funciona (pode ser vista antes do login).
create or replace function public.list_cities()
returns table (id uuid, name text, state char(2))
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.state from public.cities c where c.status = 'ativa' order by c.name;
$$;
grant execute on function public.list_cities() to anon, authenticated;

-- O cliente muda a cidade atual (GPS ou escolha). Só cidades ativas.
create or replace function public.set_my_city(city uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'Faça login primeiro'; end if;
  if not exists (select 1 from public.cities where id = city and status = 'ativa') then
    raise exception 'Cidade não atendida';
  end if;
  update public.profiles set city_id = city where id = (select auth.uid());
end $$;
revoke execute on function public.set_my_city(uuid) from anon, public;
grant execute on function public.set_my_city(uuid) to authenticated;

-- Busca rápida por nome de loja e produto
create extension if not exists pg_trgm with schema extensions;
create index if not exists stores_name_trgm on public.stores using gin (name extensions.gin_trgm_ops);
create index if not exists products_name_trgm on public.products using gin (name extensions.gin_trgm_ops);
