-- Pedir de novo e lojas favoritas no app do cliente.
-- Favoritos: cada cliente guarda as lojas que quer achar rápido. Só ele vê e mexe nos dele.
-- Pedir de novo: monta a sacola a partir de um pedido antigo, com o cardápio e os preços DE HOJE.
-- O que saiu do cardápio, acabou ou mudou de opção fica de fora e o app avisa. Nada é comprado aqui:
-- o pedido novo passa pelo mesmo caminho de sempre (sacola, conferência de preço e pagamento).

create table public.favorite_stores (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  city_id uuid not null references public.cities(id),
  created_at timestamptz not null default now(),
  primary key (profile_id, store_id)
);
create index favorite_stores_store_idx on public.favorite_stores (store_id);
alter table public.favorite_stores enable row level security;
alter table public.favorite_stores force row level security;
create policy favorite_stores_select on public.favorite_stores for select to authenticated
  using (profile_id = (select auth.uid()));
grant select on public.favorite_stores to authenticated;

-- Marca ou desmarca a loja; devolve true se ficou favorita
create function public.toggle_favorite_store(store uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  st public.stores;
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;
  select * into st from public.stores where id = store and status = 'ativa';
  if st.id is null then raise exception 'Loja não encontrada'; end if;
  delete from public.favorite_stores f where f.profile_id = uid and f.store_id = st.id;
  if found then return false; end if;
  if (select count(*) from public.favorite_stores f where f.profile_id = uid) >= 100 then
    raise exception 'Você já tem muitas lojas favoritas. Tire alguma antes de marcar outra.';
  end if;
  insert into public.favorite_stores (profile_id, store_id, city_id) values (uid, st.id, st.city_id);
  return true;
end $$;

create function public.reorder_items(order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  o public.orders;
  st public.stores;
  it record;
  sel jsonb;
  item jsonb;
  priced jsonb;
  items jsonb := '[]';
  missing jsonb := '[]';
begin
  select * into o from public.orders where id = order_id and customer_id = uid;
  if o.id is null then raise exception 'Pedido não encontrado'; end if;
  select * into st from public.stores where id = o.store_id;
  if st.status not in ('ativa', 'pausada') then raise exception 'Esta loja não está mais atendendo pelo app'; end if;

  for it in select i.* from public.order_items i where i.order_id = o.id order by i.id loop
    if it.product_id is null then
      missing := missing || to_jsonb(coalesce(it.product_snapshot->>'name', 'Um item'));
      continue;
    end if;
    -- as opções ficaram guardadas pelo nome: acha as de hoje pelo mesmo grupo e nome
    select coalesce(jsonb_object_agg(x.gid, x.ids), '{}') into sel from (
      select g.id::text as gid, jsonb_agg(op.id::text order by e.ord) as ids
      from jsonb_array_elements(it.options_snapshot) with ordinality as e(v, ord)
      join public.option_groups g on g.product_id = it.product_id and g.name = e.v->>'group'
      join public.options op on op.group_id = g.id and op.name = e.v->>'name' and op.active
      group by g.id) x;
    item := jsonb_build_object('product_id', it.product_id, 'quantity', it.quantity, 'selection', sel, 'notes', it.product_snapshot->>'notes');
    priced := app.price_items(o.store_id, jsonb_build_array(item));
    if jsonb_array_length(priced->'errors') > 0 or jsonb_array_length(priced->'items') = 0
       or jsonb_array_length(priced #> '{items,0,options}') <> jsonb_array_length(it.options_snapshot) then
      missing := missing || to_jsonb(coalesce(it.product_snapshot->>'name', 'Um item'));
      continue;
    end if;
    items := items || (item || jsonb_build_object(
      'name', priced #>> '{items,0,name}', 'photo_url', priced #> '{items,0,photo_url}',
      'unit_cents', (priced #>> '{items,0,unit_price_cents}')::int,
      'options_text', (select coalesce(string_agg(e->>'name', ' · '), '') from jsonb_array_elements(priced #> '{items,0,options}') e)));
  end loop;

  return jsonb_build_object(
    'store', jsonb_build_object('id', st.id, 'name', st.name, 'city_id', st.city_id, 'open', app.store_open_now(st.id)),
    'items', items, 'missing', missing);
end $$;

revoke all on function public.toggle_favorite_store(uuid), public.reorder_items(uuid) from public, anon;
grant execute on function public.toggle_favorite_store(uuid), public.reorder_items(uuid) to authenticated;
