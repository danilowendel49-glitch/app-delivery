-- Busca por frase no app do cliente: procura nos produtos da cidade sem ligar para acento, olhando nome,
-- descrição, categoria e loja, com preço máximo. Roda com as permissões de quem chama (as regras de
-- acesso de produtos e lojas continuam valendo) e só olha a cidade pedida.

create extension if not exists unaccent with schema extensions;

create function public.search_products(p_city uuid, p_all text[], p_any text[], p_max_cents integer default null, p_cheap_first boolean default false)
returns table (id uuid, name text, price_cents integer, photo_url text, store_id uuid, store_name text)
language sql stable security invoker set search_path = '' as $$
  with base as (
    select p.id, p.name, p.price_cents, p.photo_url, p.store_id, s.name as store_name,
           lower(extensions.unaccent(p.name)) as plain_name,
           lower(extensions.unaccent(concat_ws(' ', p.name, p.description, c.name, s.name))) as hay
    from public.products p
    join public.stores s on s.id = p.store_id
    left join public.menu_categories c on c.id = p.category_id
    where s.city_id = p_city and s.status = 'ativa' and p.active
      and (p_max_cents is null or p.price_cents <= p_max_cents)
  )
  select b.id, b.name, b.price_cents, b.photo_url, b.store_id, b.store_name
  from base b
  where (coalesce(cardinality(p_all), 0) > 0 or coalesce(cardinality(p_any), 0) > 0 or p_max_cents is not null)
    and not exists (select 1 from unnest(coalesce(p_all, '{}')) w where length(w) < 2 or position(w in b.hay) = 0)
    and (coalesce(cardinality(p_any), 0) = 0 or exists (select 1 from unnest(p_any) w where length(w) >= 2 and position(w in b.hay) > 0))
  order by
    case when p_cheap_first then b.price_cents end,
    (select count(*) from unnest(coalesce(p_all, '{}') || coalesce(p_any, '{}')) w where position(w in b.plain_name) > 0) desc,
    b.price_cents
  limit 40;
$$;
revoke all on function public.search_products(uuid, text[], text[], integer, boolean) from public;
grant execute on function public.search_products(uuid, text[], text[], integer, boolean) to anon, authenticated;
