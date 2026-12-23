-- Pedido em grupo: uma pessoa abre o grupo em uma loja e manda o link; cada convidado escolhe os próprios
-- itens; quem abriu fecha o grupo, leva tudo para a sacola e paga o pedido inteiro, como um pedido comum
-- (regra do dono em 23/12: uma pessoa paga tudo). Taxa de entrega, cupom e pagamento não mudam em nada:
-- o pedido final é feito pelo caminho de sempre (place_order), com o nome de cada pessoa na observação do item.
--
-- Só as funções abaixo mexem nas tabelas. Os participantes veem só o primeiro nome uns dos outros.

create table public.group_orders (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  store_id uuid not null references public.stores (id) on delete cascade,
  host_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'aberto' check (status in ('aberto', 'fechado', 'cancelado')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '6 hours'
);
create index on public.group_orders (host_id, status);
create index on public.group_orders (store_id);
create index on public.group_orders (city_id);
create index on public.group_orders (expires_at);

create table public.group_order_items (
  id bigint generated always as identity primary key,
  group_id uuid not null references public.group_orders (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  -- só o que o cliente escolheu (produto, quantidade, opções, observação); preço é sempre calculado na hora
  item jsonb not null check (jsonb_typeof(item) = 'object'),
  created_at timestamptz not null default now()
);
create index on public.group_order_items (group_id, profile_id);
create index on public.group_order_items (profile_id);

alter table public.group_orders enable row level security;
alter table public.group_order_items enable row level security;
-- sem policy: só as funções abaixo leem e gravam

create function app.first_name(p_profile uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(split_part(trim(p.full_name), ' ', 1), ''), 'Convidado') from public.profiles p where p.id = p_profile;
$$;
revoke all on function app.first_name(uuid) from public, anon, authenticated;

-- Abre um grupo na loja. Quem já tem um grupo aberto nessa loja recebe o mesmo.
create function public.group_order_create(store uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  st public.stores;
  v_id uuid;
begin
  if me is null then raise exception 'Entre na sua conta para pedir em grupo'; end if;
  select * into st from public.stores s where s.id = store and s.status = 'ativa';
  if st.id is null then raise exception 'Loja não encontrada'; end if;
  perform pg_advisory_xact_lock(hashtextextended('group:' || me::text, 0));
  select g.id into v_id from public.group_orders g
   where g.host_id = me and g.store_id = st.id and g.status in ('aberto', 'fechado') and g.expires_at > now()
   order by g.created_at desc limit 1;
  if v_id is not null then return v_id; end if;
  -- um grupo por vez: abrir em outra loja encerra o anterior
  update public.group_orders g set status = 'cancelado', updated_at = now()
   where g.host_id = me and g.status in ('aberto', 'fechado');
  insert into public.group_orders (city_id, store_id, host_id) values (st.city_id, st.id, me) returning id into v_id;
  return v_id;
end $$;

-- O que cada pessoa do grupo vê: a loja, quem abriu e os itens por pessoa, com o preço de agora.
create function public.group_order_view(grp uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  g public.group_orders;
  st public.stores;
  r record;
  priced jsonb;
  line jsonb;
  people jsonb := '{}';
  ord uuid[] := '{}';
  subtotal int := 0;
  v_status text;
begin
  if me is null then raise exception 'Entre na sua conta para ver o pedido em grupo'; end if;
  select * into g from public.group_orders x where x.id = grp;
  if g.id is null then raise exception 'Este pedido em grupo não existe mais'; end if;
  select * into st from public.stores s where s.id = g.store_id;
  v_status := case when g.status = 'aberto' and g.expires_at < now() then 'vencido' else g.status end;

  -- quem abriu aparece primeiro, mesmo sem itens
  people := jsonb_build_object(g.host_id::text, jsonb_build_object(
    'name', app.first_name(g.host_id), 'me', g.host_id = me, 'host', true, 'items', '[]'::jsonb, 'total_cents', 0));
  ord := array[g.host_id];
  for r in select i.* from public.group_order_items i where i.group_id = g.id order by i.id loop
    if not people ? r.profile_id::text then
      people := people || jsonb_build_object(r.profile_id::text, jsonb_build_object(
        'name', app.first_name(r.profile_id), 'me', r.profile_id = me, 'host', false, 'items', '[]'::jsonb, 'total_cents', 0));
      ord := ord || r.profile_id;
    end if;
    priced := null;
    if exists (select 1 from public.products p where p.id = (r.item ->> 'product_id')::uuid and p.store_id = g.store_id and p.active) then
      priced := app.price_items(g.store_id, jsonb_build_array(r.item));
    end if;
    if priced is not null and jsonb_array_length(priced -> 'errors') = 0 then
      line := priced #> '{items,0}';
      line := jsonb_build_object('id', r.id, 'product_id', line ->> 'product_id', 'name', line ->> 'name', 'photo_url', line -> 'photo_url',
        'quantity', (line ->> 'quantity')::int, 'unit_cents', (line ->> 'unit_price_cents')::int, 'total_cents', (line ->> 'total_cents')::int,
        'options_text', (select coalesce(string_agg(e ->> 'name', ' · '), '') from jsonb_array_elements(line -> 'options') e),
        'selection', coalesce(r.item -> 'selection', '{}'::jsonb), 'notes', r.item ->> 'notes', 'grams', r.item -> 'grams', 'available', true);
      subtotal := subtotal + (line ->> 'total_cents')::int;
    else
      line := jsonb_build_object('id', r.id, 'product_id', r.item ->> 'product_id',
        'name', coalesce((select p.name from public.products p where p.id = (r.item ->> 'product_id')::uuid), 'Produto'),
        'photo_url', null, 'quantity', (r.item ->> 'quantity')::int, 'unit_cents', 0, 'total_cents', 0, 'options_text', '',
        'selection', '{}'::jsonb, 'notes', null, 'grams', null, 'available', false);
    end if;
    people := jsonb_set(people, array[r.profile_id::text, 'items'], (people #> array[r.profile_id::text, 'items']) || line);
    people := jsonb_set(people, array[r.profile_id::text, 'total_cents'],
      to_jsonb((people #>> array[r.profile_id::text, 'total_cents'])::int + (line ->> 'total_cents')::int));
  end loop;

  return jsonb_build_object(
    'id', g.id, 'status', v_status, 'is_host', g.host_id = me, 'host_name', app.first_name(g.host_id),
    'store', jsonb_build_object('id', st.id, 'name', st.name, 'city_id', st.city_id, 'open', app.store_open_now(st.id),
                                'active', st.status = 'ativa', 'min_order_cents', st.min_order_cents),
    'people', (select coalesce(jsonb_agg(people -> u::text order by n), '[]') from unnest(ord) with ordinality as t (u, n)),
    'subtotal_cents', subtotal);
end $$;

-- Cada pessoa manda os próprios itens (os da sacola dela naquela loja).
create function public.group_order_add(grp uuid, items jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  g public.group_orders;
  v_items jsonb;
  priced jsonb;
  n int;
begin
  if me is null then raise exception 'Entre na sua conta para participar do pedido em grupo'; end if;
  select * into g from public.group_orders x where x.id = grp for update;
  if g.id is null then raise exception 'Este pedido em grupo não existe mais'; end if;
  if g.status <> 'aberto' or g.expires_at < now() then raise exception 'Este pedido em grupo já foi fechado'; end if;
  if not exists (select 1 from public.stores s where s.id = g.store_id and s.status = 'ativa') then
    raise exception 'Esta loja não está mais atendendo pelo app';
  end if;
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) not between 1 and 30 then
    raise exception 'Escolha de 1 a 30 itens';
  end if;
  if g.host_id <> me and not exists (select 1 from public.group_order_items i where i.group_id = g.id and i.profile_id = me)
     and (select count(distinct i.profile_id) from public.group_order_items i where i.group_id = g.id and i.profile_id <> g.host_id) >= 19 then
    raise exception 'Este grupo já está cheio (20 pessoas)';
  end if;
  if (select count(*) from public.group_order_items i where i.group_id = g.id and i.profile_id = me) + jsonb_array_length(items) > 30 then
    raise exception 'Cada pessoa pode mandar até 30 itens';
  end if;
  -- guarda só a escolha; nome e preço nunca vêm de fora
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'product_id', e ->> 'product_id', 'quantity', e -> 'quantity',
           'selection', coalesce(e -> 'selection', '{}'::jsonb),
           'notes', nullif(left(trim(coalesce(e ->> 'notes', '')), 100), ''),
           'grams', e -> 'grams')))
    into v_items from jsonb_array_elements(items) e
   where (e ->> 'product_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     and jsonb_typeof(e -> 'quantity') = 'number' and jsonb_typeof(coalesce(e -> 'selection', '{}'::jsonb)) = 'object'
     and exists (select 1 from public.products p where p.id = (e ->> 'product_id')::uuid and p.store_id = g.store_id and p.active);
  if v_items is null or jsonb_array_length(v_items) <> jsonb_array_length(items) then
    raise exception 'Algum item não está mais no cardápio desta loja';
  end if;
  priced := app.price_items(g.store_id, v_items);
  if jsonb_array_length(priced -> 'errors') > 0 then raise exception '%', priced #>> '{errors,0}'; end if;
  insert into public.group_order_items (group_id, profile_id, item) select g.id, me, e from jsonb_array_elements(v_items) e;
  get diagnostics n = row_count;
  update public.group_orders set updated_at = now() where id = g.id;
  return n;
end $$;

-- Tirar um item: cada um tira o seu; quem abriu tira qualquer um. Só com o grupo aberto.
create function public.group_order_remove(item_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  g public.group_orders;
  owner uuid;
begin
  select i.profile_id into owner from public.group_order_items i where i.id = item_id;
  select x.* into g from public.group_orders x
   where x.id = (select i.group_id from public.group_order_items i where i.id = item_id) for update;
  if g.id is null or me is null or (owner <> me and g.host_id <> me) then raise exception 'Item não encontrado'; end if;
  if g.status <> 'aberto' then raise exception 'Este pedido em grupo já foi fechado'; end if;
  delete from public.group_order_items i where i.id = item_id;
  update public.group_orders set updated_at = now() where id = g.id;
end $$;

-- Só quem abriu: fechar (ninguém mais mexe, hora de pagar), reabrir ou cancelar.
create function public.group_order_set(grp uuid, action text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  g public.group_orders;
  v_new text;
begin
  select * into g from public.group_orders x where x.id = grp and x.host_id = me for update;
  if g.id is null or me is null then raise exception 'Só quem abriu o grupo pode fazer isso'; end if;
  if g.status = 'cancelado' then raise exception 'Este pedido em grupo foi cancelado'; end if;
  v_new := case action when 'fechar' then 'fechado' when 'reabrir' then 'aberto' when 'cancelar' then 'cancelado' end;
  if v_new is null then raise exception 'Ação inválida'; end if;
  if v_new = 'fechado' and not exists (select 1 from public.group_order_items i where i.group_id = g.id) then
    raise exception 'Ainda não há itens no grupo';
  end if;
  update public.group_orders set status = v_new, updated_at = now(),
         expires_at = case when v_new = 'aberto' then greatest(expires_at, now() + interval '1 hour') else expires_at end
   where id = g.id;
  return v_new;
end $$;

revoke all on function public.group_order_create(uuid), public.group_order_view(uuid), public.group_order_add(uuid, jsonb),
  public.group_order_remove(bigint), public.group_order_set(uuid, text) from public, anon;
grant execute on function public.group_order_create(uuid), public.group_order_view(uuid), public.group_order_add(uuid, jsonb),
  public.group_order_remove(bigint), public.group_order_set(uuid, text) to authenticated;

select cron.schedule('pedido-em-grupo-limpeza', '37 6 * * *', $job$
  delete from public.group_orders where expires_at < now() - interval '7 days';
$job$);
