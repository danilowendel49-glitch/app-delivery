-- Cadastro manual do cardápio mais fácil (pedido do Danilo em 22/12):
-- 1) Complementos prontos: a loja cria um bloco de escolha uma vez (ex.: "Adicionais") e usa em vários produtos.
--    Mudou o preço no complemento pronto, muda em todos os produtos que usam.
-- 2) Assistente de pizzaria: tamanhos, sabores com preço por tamanho, massas e bordas. O banco monta
--    uma pizza por tamanho na categoria, com os blocos de escolha certos.
-- 3) "Peça também": produtos sugeridos junto (ex.: bebida com o lanche), por produto ou por categoria.
--
-- Os blocos continuam copiados em cada produto (option_groups/options), então o preço do pedido,
-- a sacola, o "pedir de novo" e o snapshot seguem iguais. As colunas novas só ligam a cópia à origem.

-- ---------------------------------------------------------------------------
-- 1) Complementos prontos
-- ---------------------------------------------------------------------------
create table public.option_sets (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  min_choices integer not null default 0 check (min_choices >= 0),
  max_choices integer not null default 1 check (max_choices between 1 and 50),
  required boolean not null default false,
  pricing public.option_pricing not null default 'soma',
  position integer not null default 0,
  created_at timestamptz not null default now(),
  check (max_choices >= min_choices),
  check (not required or min_choices >= 1)
);
create index option_sets_store_idx on public.option_sets (store_id, position);

create table public.option_set_items (
  id uuid primary key default gen_random_uuid(),
  set_id uuid not null references public.option_sets (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  description text check (char_length(description) <= 200),
  price_cents integer not null default 0 check (price_cents between 0 and 10000000),
  active boolean not null default true,
  position integer not null default 0
);
create index option_set_items_set_idx on public.option_set_items (set_id, position);

alter table public.option_sets enable row level security;
alter table public.option_sets force row level security;
alter table public.option_set_items enable row level security;
alter table public.option_set_items force row level security;
-- Só a equipe da loja (com a tela Cardápio) e a central veem e mudam. O cliente vê as cópias nos produtos.
create policy option_sets_select on public.option_sets for select to authenticated
  using (app.can_edit_store(store_id, 'cardapio'));
create policy option_set_items_select on public.option_set_items for select to authenticated
  using (exists (select 1 from public.option_sets s where s.id = option_set_items.set_id and app.can_edit_store(s.store_id, 'cardapio')));
-- Gravar só pelas funções abaixo (para a cópia nos produtos andar junto)
create policy option_sets_delete on public.option_sets for delete to authenticated
  using (app.can_edit_store(store_id, 'cardapio'));
revoke all on public.option_sets, public.option_set_items from anon, public;
grant select, delete on public.option_sets to authenticated;
grant select on public.option_set_items to authenticated;
create trigger option_sets_audit after insert or update or delete on public.option_sets
  for each row execute function app.audit();

-- Ligação da cópia com a origem. source_key marca o que o assistente de pizzaria gerou.
alter table public.option_groups
  add column set_id uuid references public.option_sets (id) on delete set null,
  add column source_key text check (char_length(source_key) <= 60);
alter table public.options
  add column set_item_id uuid references public.option_set_items (id) on delete set null,
  add column source_key text check (char_length(source_key) <= 60),
  add column description text check (char_length(description) <= 200);
create index option_groups_set_idx on public.option_groups (set_id) where set_id is not null;
create index options_set_item_idx on public.options (set_item_id) where set_item_id is not null;
comment on column public.option_groups.set_id is 'Cópia de um complemento pronto: muda junto quando a loja edita o complemento pronto.';
comment on column public.options.description is 'Texto curto da opção (ex.: ingredientes do sabor da pizza).';

-- A cópia só pode apontar para um complemento pronto da mesma loja do produto
create function app.option_link_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'option_groups' then
    if new.set_id is not null and not exists (
      select 1 from public.option_sets s join public.products p on p.store_id = s.store_id
      where s.id = new.set_id and p.id = new.product_id) then
      raise exception 'Complemento pronto não encontrado';
    end if;
  elsif new.set_item_id is not null and not exists (
      select 1 from public.option_set_items i join public.option_groups g on g.set_id = i.set_id
      where i.id = new.set_item_id and g.id = new.group_id) then
    raise exception 'Opção do complemento pronto não encontrada';
  end if;
  return new;
end $$;
create trigger option_groups_link_guard before insert or update of set_id, product_id on public.option_groups
  for each row execute function app.option_link_guard();
create trigger options_link_guard before insert or update of set_item_id, group_id on public.options
  for each row execute function app.option_link_guard();

-- Copia o complemento pronto para dentro de um bloco do produto (cria ou atualiza)
create function app.sync_option_group(g_id uuid, st public.option_sets)
returns void language plpgsql security definer set search_path = '' as $$
declare
  it public.option_set_items;
begin
  update public.option_groups set name = st.name, min_choices = st.min_choices, max_choices = st.max_choices,
    required = st.required, pricing = st.pricing
  where id = g_id;
  -- Opções que saíram do complemento pronto saem do produto
  delete from public.options o where o.group_id = g_id and o.set_item_id is not null
    and not exists (select 1 from public.option_set_items i where i.id = o.set_item_id and i.set_id = st.id);
  for it in select * from public.option_set_items i where i.set_id = st.id order by i.position loop
    update public.options set name = it.name, description = it.description, price_cents = it.price_cents,
      active = it.active, position = it.position
    where group_id = g_id and set_item_id = it.id;
    if not found then
      insert into public.options (group_id, name, description, price_cents, active, position, set_item_id)
      values (g_id, it.name, it.description, it.price_cents, it.active, it.position, it.id);
    end if;
  end loop;
end $$;
revoke execute on function app.sync_option_group(uuid, public.option_sets) from public, anon, authenticated;

-- Salva o complemento pronto e atualiza todos os produtos que usam. Devolve o id.
-- data: {id?, store_id, name, min_choices, max_choices, required, pricing, items: [{id?, name, description, price_cents, active}]}
create function public.store_save_option_set(data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  sid uuid := coalesce(nullif(data->>'id', '')::uuid, gen_random_uuid());
  store uuid := (data->>'store_id')::uuid;
  st public.option_sets;
  item jsonb;
  pos integer := 0;
  keep uuid[] := '{}';
  iid uuid;
  g record;
  mn integer := coalesce((data->>'min_choices')::int, 0);
  req boolean := coalesce((data->>'required')::boolean, false);
begin
  if store is null or not app.can_edit_store(store, 'cardapio') then raise exception 'Sem permissão para mudar o cardápio desta loja'; end if;
  if exists (select 1 from public.option_sets s where s.id = sid and s.store_id <> store) then raise exception 'Complemento não encontrado'; end if;
  if jsonb_typeof(data->'items') is distinct from 'array' or jsonb_array_length(data->'items') = 0 then
    raise exception 'Coloque pelo menos uma opção no complemento';
  end if;
  if jsonb_array_length(data->'items') > 200 then raise exception 'Use no máximo 200 opções num complemento'; end if;
  if req and mn < 1 then mn := 1; end if;
  insert into public.option_sets as s (id, store_id, name, min_choices, max_choices, required, pricing, position)
  values (sid, store, trim(data->>'name'), mn, coalesce((data->>'max_choices')::int, 1), req,
          coalesce(data->>'pricing', 'soma')::public.option_pricing,
          coalesce((select max(x.position) + 1 from public.option_sets x where x.store_id = store), 0))
  on conflict (id) do update set name = excluded.name, min_choices = excluded.min_choices, max_choices = excluded.max_choices,
    required = excluded.required, pricing = excluded.pricing
  returning * into st;

  for item in select * from jsonb_array_elements(data->'items') loop
    if trim(coalesce(item->>'name', '')) = '' then raise exception 'Toda opção precisa de um nome'; end if;
    iid := coalesce(nullif(item->>'id', '')::uuid, gen_random_uuid());
    if exists (select 1 from public.option_set_items i where i.id = iid and i.set_id <> sid) then raise exception 'Opção não encontrada'; end if;
    insert into public.option_set_items as i (id, set_id, name, description, price_cents, active, position)
    values (iid, sid, trim(item->>'name'), nullif(trim(coalesce(item->>'description', '')), ''),
            coalesce((item->>'price_cents')::int, 0), coalesce((item->>'active')::boolean, true), pos)
    on conflict (id) do update set name = excluded.name, description = excluded.description,
      price_cents = excluded.price_cents, active = excluded.active, position = excluded.position;
    keep := keep || iid;
    pos := pos + 1;
  end loop;
  -- Primeiro tira dos produtos as opções que saíram, depois apaga da origem
  delete from public.options o using public.option_groups og
  where o.group_id = og.id and og.set_id = sid and o.set_item_id is not null and o.set_item_id <> all (keep);
  delete from public.option_set_items i where i.set_id = sid and i.id <> all (keep);

  for g in select og.id from public.option_groups og where og.set_id = sid loop
    perform app.sync_option_group(g.id, st);
  end loop;
  return sid;
end $$;

-- Coloca o complemento pronto nos produtos escolhidos (quem já tem fica como está). Devolve quantos ganharam.
create function public.store_apply_option_set(set_id uuid, product_ids uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare
  st public.option_sets;
  p record;
  gid uuid;
  n integer := 0;
begin
  select * into st from public.option_sets s where s.id = store_apply_option_set.set_id;
  if st.id is null or not app.can_edit_store(st.store_id, 'cardapio') then raise exception 'Complemento não encontrado'; end if;
  for p in
    select pr.id from public.products pr
    where pr.id = any (product_ids) and pr.store_id = st.store_id
      and not exists (select 1 from public.option_groups og where og.product_id = pr.id and og.set_id = st.id)
  loop
    insert into public.option_groups (product_id, name, min_choices, max_choices, required, pricing, position, set_id)
    values (p.id, st.name, st.min_choices, st.max_choices, st.required, st.pricing,
            coalesce((select max(og.position) + 1 from public.option_groups og where og.product_id = p.id), 0), st.id)
    returning id into gid;
    perform app.sync_option_group(gid, st);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Tira o complemento pronto dos produtos escolhidos. Devolve quantos perderam.
create function public.store_remove_option_set(set_id uuid, product_ids uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare
  st public.option_sets;
  n integer;
begin
  select * into st from public.option_sets s where s.id = store_remove_option_set.set_id;
  if st.id is null or not app.can_edit_store(st.store_id, 'cardapio') then raise exception 'Complemento não encontrado'; end if;
  delete from public.option_groups og using public.products pr
  where og.set_id = st.id and pr.id = og.product_id and pr.store_id = st.store_id and og.product_id = any (product_ids);
  get diagnostics n = row_count;
  return n;
end $$;

revoke execute on function public.store_save_option_set(jsonb), public.store_apply_option_set(uuid, uuid[]),
  public.store_remove_option_set(uuid, uuid[]) from public, anon;
grant execute on function public.store_save_option_set(jsonb), public.store_apply_option_set(uuid, uuid[]),
  public.store_remove_option_set(uuid, uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 2) Assistente de pizzaria
-- ---------------------------------------------------------------------------
-- A categoria vira "categoria de pizza" quando tem pizza_config. Cada tamanho vira um produto nela.
alter table public.menu_categories add column pizza_config jsonb;
alter table public.products add column pizza_size text check (char_length(pizza_size) <= 20);
create unique index products_pizza_size_idx on public.products (category_id, pizza_size) where pizza_size is not null;
comment on column public.menu_categories.pizza_config is 'Assistente de pizzaria: tamanhos, sabores com preço por tamanho, massas e bordas.';
comment on column public.products.pizza_size is 'Pizza montada pelo assistente: qual tamanho da categoria este produto é.';

-- Cria ou atualiza um bloco gerado pelo assistente dentro do produto
create function app.pizza_group(prod uuid, key text, gname text, mn integer, mx integer, pr public.option_pricing, pos integer, opts jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  gid uuid;
  o jsonb;
  i integer := 0;
  keys text[] := '{}';
begin
  if opts is null or jsonb_array_length(opts) = 0 then
    delete from public.option_groups where product_id = prod and source_key = key;
    return;
  end if;
  select id into gid from public.option_groups where product_id = prod and source_key = key;
  if gid is null then
    insert into public.option_groups (product_id, name, min_choices, max_choices, required, pricing, position, source_key)
    values (prod, gname, mn, mx, mn > 0, pr, pos, key) returning id into gid;
  else
    update public.option_groups set name = gname, min_choices = mn, max_choices = mx, required = mn > 0, pricing = pr, position = pos
    where id = gid;
  end if;
  for o in select * from jsonb_array_elements(opts) loop
    update public.options set name = o->>'name', description = o->>'description', price_cents = (o->>'price_cents')::int,
      active = (o->>'active')::boolean, position = i
    where group_id = gid and source_key = o->>'key';
    if not found then
      insert into public.options (group_id, name, description, price_cents, active, position, source_key)
      values (gid, o->>'name', o->>'description', (o->>'price_cents')::int, (o->>'active')::boolean, i, o->>'key');
    end if;
    keys := keys || (o->>'key');
    i := i + 1;
  end loop;
  delete from public.options where group_id = gid and (source_key is null or source_key <> all (keys));
end $$;
revoke execute on function app.pizza_group(uuid, text, text, integer, integer, public.option_pricing, integer, jsonb) from public, anon, authenticated;

-- Salva o assistente de pizzaria da categoria e monta uma pizza por tamanho. Devolve quantas pizzas ficaram.
-- config: {pricing: maior|media, sizes: [{key, name, slices, max_flavors}],
--          flavors: [{key, name, description, active, prices: {size_key: centavos}}],
--          crusts: [{key, name, active, prices: {size_key: centavos}}], doughs: [{key, name, price_cents, active}]}
-- Sabor ou borda sem preço num tamanho não aparece naquele tamanho (borda grátis = preço 0).
create function public.store_save_pizza_menu(category_id uuid, config jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  cat public.menu_categories;
  sz jsonb;
  pid uuid;
  n integer := 0;
  pos integer := 0;
  sizes text[] := '{}';
  rule public.option_pricing;
  flavors jsonb;
  crusts jsonb;
  doughs jsonb;
  maxf integer;
begin
  select * into cat from public.menu_categories c where c.id = store_save_pizza_menu.category_id;
  if cat.id is null or not app.can_edit_store(cat.store_id, 'cardapio') then raise exception 'Categoria não encontrada'; end if;
  if coalesce(config->>'pricing', '') not in ('maior', 'media') then
    raise exception 'Escolha como cobrar a pizza de mais de um sabor: pelo mais caro ou pela média';
  end if;
  rule := (config->>'pricing')::public.option_pricing;
  if jsonb_typeof(config->'sizes') is distinct from 'array' or jsonb_array_length(config->'sizes') not between 1 and 8 then
    raise exception 'Cadastre de 1 a 8 tamanhos';
  end if;
  if jsonb_typeof(config->'flavors') is distinct from 'array' or jsonb_array_length(config->'flavors') not between 1 and 200 then
    raise exception 'Cadastre de 1 a 200 sabores';
  end if;
  if jsonb_array_length(coalesce(config->'crusts', '[]')) > 30 or jsonb_array_length(coalesce(config->'doughs', '[]')) > 10 then
    raise exception 'Muitas bordas ou massas';
  end if;
  -- Conferência de nomes, chaves e preços
  if exists (select 1 from jsonb_array_elements(config->'sizes') e
             where trim(coalesce(e->>'name', '')) = '' or coalesce(e->>'key', '') !~ '^[a-z0-9-]{1,20}$'
                or coalesce((e->>'max_flavors')::int, 0) not between 1 and 4
                or coalesce((e->>'slices')::int, 1) not between 1 and 32) then
    raise exception 'Confira os tamanhos: nome, pedaços (1 a 32) e sabores por pizza (1 a 4)';
  end if;
  if (select count(distinct e->>'key') from jsonb_array_elements(config->'sizes') e) <> jsonb_array_length(config->'sizes') then
    raise exception 'Tamanho repetido';
  end if;
  if exists (select 1 from jsonb_array_elements((config->'flavors') || coalesce(config->'crusts', '[]') || coalesce(config->'doughs', '[]')) e
             where trim(coalesce(e->>'name', '')) = '' or coalesce(e->>'key', '') !~ '^[a-z0-9-]{1,40}$'
                or char_length(e->>'name') > 80 or char_length(coalesce(e->>'description', '')) > 200
                or (e ? 'prices' and jsonb_typeof(e->'prices') <> 'object')) then
    raise exception 'Todo sabor, borda e massa precisa de um nome (até 80 letras)';
  end if;
  if exists (select 1 from (values ('flavors'), ('crusts'), ('doughs')) as l(k)
             where (select count(distinct e->>'key') from jsonb_array_elements(coalesce(config->l.k, '[]')) e)
                   <> jsonb_array_length(coalesce(config->l.k, '[]'))) then
    raise exception 'Sabor, borda ou massa repetido';
  end if;
  if exists (select 1 from jsonb_array_elements((config->'flavors') || coalesce(config->'crusts', '[]')) e,
                  jsonb_each(coalesce(e->'prices', '{}')) p
             where jsonb_typeof(p.value) <> 'number' or (p.value)::numeric <> trunc((p.value)::numeric)
                or (p.value)::numeric not between 0 and 10000000) then
    raise exception 'Preço inválido em algum sabor ou borda';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(config->'doughs', '[]')) e
             where jsonb_typeof(coalesce(e->'price_cents', '0')) <> 'number' or coalesce((e->>'price_cents')::numeric, 0) not between 0 and 10000000) then
    raise exception 'Preço inválido em alguma massa';
  end if;

  update public.menu_categories set pizza_config = config where id = cat.id;

  for sz in select * from jsonb_array_elements(config->'sizes') loop
    sizes := sizes || (sz->>'key');
    maxf := (sz->>'max_flavors')::int;
    -- Sabores com preço neste tamanho
    select coalesce(jsonb_agg(jsonb_build_object('key', 'f-' || (f->>'key'), 'name', trim(f->>'name'),
             'description', nullif(trim(coalesce(f->>'description', '')), ''), 'price_cents', (f->'prices'->>(sz->>'key'))::int,
             'active', coalesce((f->>'active')::boolean, true)) order by ord), '[]')
      into flavors
      from jsonb_array_elements(config->'flavors') with ordinality as t(f, ord)
      where f->'prices' ? (sz->>'key') and jsonb_typeof(f->'prices'->(sz->>'key')) = 'number';
    if jsonb_array_length(flavors) = 0 then
      raise exception 'O tamanho % não tem nenhum sabor com preço', sz->>'name';
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('key', 'c-' || (c->>'key'), 'name', trim(c->>'name'), 'description', null,
             'price_cents', (c->'prices'->>(sz->>'key'))::int, 'active', coalesce((c->>'active')::boolean, true)) order by ord), '[]')
      into crusts from jsonb_array_elements(coalesce(config->'crusts', '[]')) with ordinality as t(c, ord)
      where c->'prices' ? (sz->>'key') and jsonb_typeof(c->'prices'->(sz->>'key')) = 'number';
    select coalesce(jsonb_agg(jsonb_build_object('key', 'd-' || (d->>'key'), 'name', trim(d->>'name'), 'description', null,
             'price_cents', coalesce((d->>'price_cents')::int, 0), 'active', coalesce((d->>'active')::boolean, true)) order by ord), '[]')
      into doughs from jsonb_array_elements(coalesce(config->'doughs', '[]')) with ordinality as t(d, ord);

    select id into pid from public.products p where p.category_id = cat.id and p.pizza_size = sz->>'key';
    if pid is null then
      insert into public.products (store_id, category_id, name, description, price_cents, unit, active, position, pizza_size)
      values (cat.store_id, cat.id, 'Pizza ' || trim(sz->>'name'), null, 0, 'unidade', true, pos, sz->>'key')
      returning id into pid;
    end if;
    update public.products set
      name = 'Pizza ' || trim(sz->>'name'),
      description = concat_ws(' · ',
        case when coalesce((sz->>'slices')::int, 0) > 0 then (sz->>'slices') || ' pedaços' end,
        case when maxf > 1 then 'até ' || maxf || ' sabores' else '1 sabor' end),
      price_cents = 0, position = pos
    where id = pid;
    perform app.pizza_group(pid, 'pizza:sabores', case when maxf > 1 then 'Escolha até ' || maxf || ' sabores' else 'Escolha o sabor' end,
                            1, maxf, rule, 0, flavors);
    perform app.pizza_group(pid, 'pizza:massa', 'Massa', 1, 1, 'soma', 1, doughs);
    perform app.pizza_group(pid, 'pizza:borda', 'Borda', 0, 1, 'soma', 2, crusts);
    n := n + 1;
    pos := pos + 1;
  end loop;
  -- Tamanho que saiu do assistente sai do cardápio (pedidos antigos guardam nome e preço)
  delete from public.products p where p.category_id = cat.id and p.pizza_size is not null and p.pizza_size <> all (sizes);
  return n;
end $$;
revoke execute on function public.store_save_pizza_menu(uuid, jsonb) from public, anon;
grant execute on function public.store_save_pizza_menu(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 3) Peça também (venda casada sugerida, nunca obrigatória)
-- ---------------------------------------------------------------------------
alter table public.products add column suggested_ids uuid[] not null default '{}'
  check (cardinality(suggested_ids) <= 6);
alter table public.menu_categories add column suggested_ids uuid[] not null default '{}'
  check (cardinality(suggested_ids) <= 6);
comment on column public.products.suggested_ids is 'Peça também: produtos sugeridos ao cliente depois de colocar este na sacola.';
comment on column public.menu_categories.suggested_ids is 'Peça também da categoria: vale para os produtos dela que não têm sugestão própria.';

-- Sugestão só de produto da mesma loja, sem repetir e sem sugerir ele mesmo
create function app.suggested_same_store() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if cardinality(new.suggested_ids) = 0 then return new; end if;
  if (select count(distinct x) from unnest(new.suggested_ids) x) <> cardinality(new.suggested_ids) then
    raise exception 'Produto repetido nas sugestões';
  end if;
  if new.id = any (new.suggested_ids) and tg_table_name = 'products' then
    raise exception 'O produto não pode sugerir ele mesmo';
  end if;
  if exists (select 1 from unnest(new.suggested_ids) x
             where not exists (select 1 from public.products p where p.id = x and p.store_id = new.store_id)) then
    raise exception 'Só dá para sugerir produtos desta loja';
  end if;
  return new;
end $$;
create trigger products_suggested_guard before insert or update of suggested_ids on public.products
  for each row execute function app.suggested_same_store();
create trigger menu_categories_suggested_guard before insert or update of suggested_ids on public.menu_categories
  for each row execute function app.suggested_same_store();

-- ---------------------------------------------------------------------------
-- Duplicar produto leva junto a ligação com os complementos prontos, a descrição das opções e o "peça também".
-- A cópia de uma pizza do assistente vira um produto comum (sem tamanho do assistente).
-- ---------------------------------------------------------------------------
create or replace function public.store_duplicate_product(product_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  src public.products;
  new_id uuid := gen_random_uuid();
  g record;
  gid uuid;
begin
  select * into src from public.products p where p.id = store_duplicate_product.product_id;
  if src.id is null or not app.can_edit_store(src.store_id, 'cardapio') then
    raise exception 'Produto não encontrado';
  end if;
  -- A cópia nasce escondida do app, para a loja ajustar antes de mostrar
  insert into public.products (id, store_id, category_id, name, description, price_cents, original_price_cents, photo_url, active,
    stock, position, is_drink, unit, adults_only, stock_min, weight_step_grams, weight_min_grams, expires_on, batch,
    available_from, available_to, custom_fields, print_description, suggested_ids)
  values (new_id, src.store_id, src.category_id, left(src.name, 110) || ' (cópia)', src.description, src.price_cents, src.original_price_cents,
    src.photo_url, false, src.stock, src.position + 1, src.is_drink, src.unit, src.adults_only, src.stock_min, src.weight_step_grams,
    src.weight_min_grams, src.expires_on, src.batch, src.available_from, src.available_to, src.custom_fields, src.print_description, src.suggested_ids);
  for g in select * from public.option_groups og where og.product_id = src.id loop
    gid := gen_random_uuid();
    insert into public.option_groups (id, product_id, name, min_choices, max_choices, required, position, pricing, set_id)
    values (gid, new_id, g.name, g.min_choices, g.max_choices, g.required, g.position, g.pricing, g.set_id);
    insert into public.options (group_id, name, description, price_cents, active, position, stock, photo_url, set_item_id)
    select gid, o.name, o.description, o.price_cents, o.active, o.position, o.stock, o.photo_url, case when g.set_id is not null then o.set_item_id end
    from public.options o where o.group_id = g.id;
  end loop;
  insert into public.product_components (product_id, component_id, quantity, position)
  select new_id, c.component_id, c.quantity, c.position from public.product_components c where c.product_id = src.id;
  if src.combo_discount_bp is not null then
    update public.products set combo_discount_bp = src.combo_discount_bp where id = new_id;
  end if;
  return new_id;
end $$;
