-- Etapa 3: cardápio (docs/02-especificacao.md, seção 6)

-- "Esgotado hoje" volta sozinho: guardamos até quando o produto fica esgotado.
alter table public.products drop column sold_out_today;
alter table public.products add column sold_out_until timestamptz;
comment on column public.products.sold_out_until is 'Esgotado até esta hora (normalmente o fim do dia). Nulo = disponível.';

-- Como as opções de um grupo somam no preço:
--   soma  = cada opção escolhida soma seu preço (adicionais)
--   maior = vale o preço da opção mais cara (pizza meio a meio pelo maior)
--   media = vale a média dos preços escolhidos (pizza meio a meio pela média)
create type public.option_pricing as enum ('soma', 'maior', 'media');
alter table public.option_groups add column pricing public.option_pricing not null default 'soma';
alter table public.option_groups
  add constraint option_groups_required_min check (not required or min_choices >= 1);

alter table public.menu_categories add column active boolean not null default true;
alter table public.menu_categories
  add constraint menu_categories_hours check ((available_from is null) = (available_to is null));

-- Produto e categoria precisam ser da mesma loja
create or replace function app.products_same_store()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.category_id is not null and not exists (
    select 1 from public.menu_categories c where c.id = new.category_id and c.store_id = new.store_id
  ) then
    raise exception 'A categoria não é desta loja';
  end if;
  return new;
end $$;
create trigger products_same_store before insert or update on public.products
  for each row execute function app.products_same_store();

-- Produto disponível agora para o cliente
create or replace function public.product_available(p public.products)
returns boolean language sql stable set search_path = '' as $$
  select p.active and (p.sold_out_until is null or p.sold_out_until <= now()) and (p.stock is null or p.stock > 0);
$$;

create index on public.menu_categories (store_id, position);
create index on public.option_groups (product_id, position);
create index on public.options (group_id, position);

-- ---------------------------------------------------------------------------
-- Fotos do cardápio (Supabase Storage). Caminho: <store_id>/<arquivo>
-- Qualquer um pode ver a foto (vai no app); só a equipe da loja ou da cidade envia e apaga.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('menu-photos', 'menu-photos', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create or replace function app.path_store(name text)
returns uuid language plpgsql immutable set search_path = '' as $$
begin
  return split_part(name, '/', 1)::uuid;
exception when others then
  return null;
end $$;

create policy menu_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'menu-photos' and app.can_manage_store(app.path_store(name)));
create policy menu_photos_update on storage.objects for update to authenticated
  using (bucket_id = 'menu-photos' and app.can_manage_store(app.path_store(name)))
  with check (bucket_id = 'menu-photos' and app.can_manage_store(app.path_store(name)));
create policy menu_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'menu-photos' and app.can_manage_store(app.path_store(name)));

grant execute on all functions in schema app to authenticated;
