-- Lote 5: cadastro de produto completo (briefing, seção 16).
-- Estoque e foto nas opções (variações), baixa de estoque no pedido, venda por peso, campos próprios,
-- aviso de estoque mínimo, validade e lote, horário por produto, subcategorias, categorias da plataforma,
-- combo com desconto sobre a soma, duplicar, editar em massa, importar planilha e descrição na comanda.

-- ---------------------------------------------------------------------------
-- 1) Colunas novas
-- ---------------------------------------------------------------------------
alter table public.products
  add column stock_min integer check (stock_min >= 0),
  add column weight_step_grams integer check (weight_step_grams between 10 and 1000),
  add column weight_min_grams integer check (weight_min_grams between 10 and 50000),
  add column expires_on date,
  add column batch text check (char_length(batch) <= 40),
  add column available_from time,
  add column available_to time,
  add column custom_fields jsonb not null default '[]'::jsonb
    check (jsonb_typeof(custom_fields) = 'array' and jsonb_array_length(custom_fields) <= 20 and pg_column_size(custom_fields) <= 8000),
  add column combo_discount_bp integer check (combo_discount_bp between 1 and 9000),
  add column print_description boolean not null default false,
  add constraint products_hours check ((available_from is null) = (available_to is null)),
  add constraint products_weight_unit check (weight_step_grams is null or unit = 'kg'),
  add constraint products_weight_min check (weight_min_grams is null or weight_step_grams is not null);
comment on column public.products.weight_step_grams is 'Venda por peso: de quantos em quantos gramas o cliente escolhe. Com isso o preço é por quilo e o estoque fica em gramas.';
comment on column public.products.combo_discount_bp is 'Combo com desconto sobre a soma dos produtos (em centésimos de %). Com isso o preço é calculado sozinho.';

alter table public.options
  add column stock integer check (stock >= 0),
  add column photo_url text;

-- Categorias da plataforma: uma lista por segmento, cuidada pela rede. A loja escolhe da lista ou cria a sua.
create table public.platform_categories (
  id uuid primary key default gen_random_uuid(),
  segment text not null check (char_length(segment) between 1 and 60),
  name text not null check (char_length(name) between 1 and 60),
  position integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (segment, name)
);
alter table public.platform_categories enable row level security;
alter table public.platform_categories force row level security;
create policy platform_categories_select on public.platform_categories for select to authenticated using (true);
create policy platform_categories_write on public.platform_categories for all to authenticated
  using (app.is_network_admin()) with check (app.is_network_admin());
revoke all on public.platform_categories from anon, public;
grant select, insert, update, delete on public.platform_categories to authenticated;
create trigger platform_categories_audit after insert or update or delete on public.platform_categories
  for each row execute function app.audit();

insert into public.platform_categories (segment, name, position)
select s.segment, c.name, c.ord::int
from (values
  ('Lanches', array['Hambúrgueres', 'Sanduíches', 'Porções', 'Combos', 'Bebidas', 'Sobremesas']),
  ('Pizza', array['Pizzas salgadas', 'Pizzas doces', 'Esfihas', 'Combos', 'Bebidas']),
  ('Açaí', array['Açaí no copo', 'Açaí na tigela', 'Sorvetes', 'Adicionais', 'Bebidas']),
  ('Mercado', array['Hortifruti', 'Açougue', 'Padaria', 'Bebidas', 'Limpeza', 'Higiene', 'Mercearia']),
  ('Farmácia', array['Medicamentos sem receita', 'Higiene', 'Beleza', 'Bebê', 'Vitaminas']),
  ('Gás e água', array['Gás de cozinha', 'Água mineral', 'Acessórios'])
) as s(segment, names)
cross join lateral unnest(s.names) with ordinality as c(name, ord);

-- Subcategoria (um nível só) e ligação com a lista da plataforma
alter table public.menu_categories
  add column parent_id uuid references public.menu_categories(id) on delete set null,
  add column platform_category_id uuid references public.platform_categories(id) on delete set null;
create index menu_categories_parent_idx on public.menu_categories (parent_id) where parent_id is not null;

create or replace function app.menu_categories_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  p public.menu_categories;
begin
  if new.parent_id is null then return new; end if;
  if new.parent_id = new.id then raise exception 'A categoria não pode ficar dentro dela mesma'; end if;
  select * into p from public.menu_categories where id = new.parent_id;
  if p.store_id is distinct from new.store_id then raise exception 'A categoria de cima precisa ser da mesma loja'; end if;
  if p.parent_id is not null then raise exception 'Subcategoria só tem um nível: escolha uma categoria principal'; end if;
  if exists (select 1 from public.menu_categories c where c.parent_id = new.id) then
    raise exception 'Esta categoria já tem subcategorias, então não pode virar subcategoria';
  end if;
  return new;
end $$;
create trigger menu_categories_guard before insert or update of parent_id, store_id on public.menu_categories
  for each row execute function app.menu_categories_guard();

-- ---------------------------------------------------------------------------
-- 2) Peso e horário do produto
-- ---------------------------------------------------------------------------
-- Preço de um peso: preço do quilo vezes os gramas, arredondado para o centavo mais perto.
create or replace function app.weight_price(price_per_kg integer, grams integer) returns integer
language sql immutable set search_path = '' as $$
  select ((price_per_kg::bigint * grams + 500) / 1000)::integer;
$$;

create or replace function app.hours_ok(t_from time, t_to time, t time) returns boolean
language sql immutable set search_path = '' as $$
  select t_from is null or t_to is null or case when t_from < t_to then t >= t_from and t < t_to else t >= t_from or t < t_to end;
$$;

-- ---------------------------------------------------------------------------
-- 3) Combo com desconto sobre a soma: o preço acompanha os produtos do combo
-- ---------------------------------------------------------------------------
create or replace function app.combo_price(p uuid, bp integer) returns integer
language sql stable security definer set search_path = '' as $$
  select ((sum(x.price_cents::bigint * c.quantity)::bigint * (10000 - bp) + 5000) / 10000)::integer
  from public.product_components c join public.products x on x.id = c.component_id
  where c.product_id = p;
$$;

create or replace function app.products_combo_price() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v integer;
begin
  if new.combo_discount_bp is not null then
    v := app.combo_price(new.id, new.combo_discount_bp);
    if v is not null then new.price_cents := v; end if;
  end if;
  return new;
end $$;
create trigger products_combo_price before insert or update on public.products
  for each row execute function app.products_combo_price();

-- Mudou o preço de um produto: os combos com desconto que têm esse produto são refeitos
create or replace function app.products_combo_refresh() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.products p set price_cents = app.combo_price(p.id, p.combo_discount_bp)
  from public.product_components c
  where c.product_id = p.id and c.component_id = new.id and p.combo_discount_bp is not null;
  return null;
end $$;
create trigger products_combo_refresh after update of price_cents on public.products
  for each row when (old.price_cents is distinct from new.price_cents) execute function app.products_combo_refresh();

create or replace function app.product_components_price() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  pid uuid := case when tg_op = 'DELETE' then old.product_id else new.product_id end;
begin
  update public.products p set price_cents = coalesce(app.combo_price(p.id, p.combo_discount_bp), p.price_cents)
  where p.id = pid and p.combo_discount_bp is not null;
  return null;
end $$;
create trigger product_components_price after insert or update or delete on public.product_components
  for each row execute function app.product_components_price();

-- ---------------------------------------------------------------------------
-- 4) Estoque: baixa quando o pedido entra, volta quando o pedido é cancelado antes da coleta
-- ---------------------------------------------------------------------------
create or replace function app.order_items_stock() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  src text;
  n integer;
  rec record;
  soft boolean;
begin
  if new.product_id is null then return new; end if;
  select o.source into src from public.orders o where o.id = new.order_id;
  -- Reenvio de item que faltou: a loja já decidiu mandar, então nunca trava por estoque
  soft := src = 'reenvio';
  n := new.quantity * coalesce(nullif(new.product_snapshot->>'grams', '')::integer, 1);

  for rec in
    select x.id, x.name, x.stock, n as need from public.products x where x.id = new.product_id and x.stock is not null
    union all
    select x.id, x.name, x.stock, c.quantity * new.quantity from public.product_components c
      join public.products x on x.id = c.component_id where c.product_id = new.product_id and x.stock is not null
    order by 1
  loop
    -- A conta é feita na própria linha do produto: dois pedidos ao mesmo tempo não vendem o mesmo item
    update public.products set stock = stock - rec.need where id = rec.id and stock >= rec.need;
    if not found then
      if not soft then
        raise exception 'Acabou o estoque de %. Tire da sacola ou diminua a quantidade.', rec.name;
      end if;
      update public.products set stock = 0 where id = rec.id and stock is not null;
    end if;
  end loop;

  for rec in
    select op.id, op.name, op.stock, count(*)::integer * new.quantity as need
    from jsonb_array_elements(new.options_snapshot) e
    join public.options op on op.id::text = e->>'id'
    where op.stock is not null group by op.id, op.name, op.stock order by op.id
  loop
    update public.options set stock = stock - rec.need where id = rec.id and stock >= rec.need;
    if not found then
      if not soft then
        raise exception 'Acabou o estoque de %. Escolha outra opção.', rec.name;
      end if;
      update public.options set stock = 0 where id = rec.id and stock is not null;
    end if;
  end loop;
  return new;
end $$;
create trigger order_items_stock after insert on public.order_items
  for each row execute function app.order_items_stock();

create or replace function app.orders_stock_back() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.products x set stock = x.stock + t.n
  from (
    select pid, sum(n)::integer as n from (
      select i.product_id as pid, i.quantity * coalesce(nullif(i.product_snapshot->>'grams', '')::integer, 1) as n
      from public.order_items i where i.order_id = new.id and i.product_id is not null
      union all
      select c.component_id, c.quantity * i.quantity
      from public.order_items i join public.product_components c on c.product_id = i.product_id where i.order_id = new.id
    ) a group by pid) t
  where x.id = t.pid and x.stock is not null;

  update public.options op set stock = op.stock + t.n
  from (
    select e->>'id' as oid, sum(i.quantity)::integer as n
    from public.order_items i, jsonb_array_elements(i.options_snapshot) e
    where i.order_id = new.id and e ? 'id' group by 1) t
  where op.id::text = t.oid and op.stock is not null;
  return null;
end $$;
create trigger orders_stock_back after update of status on public.orders
  for each row
  when (new.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado')
        and old.status in ('criado', 'aguardando_pagamento', 'agendado', 'enviado_loja', 'aceito', 'em_preparo', 'pronto'))
  execute function app.orders_stock_back();

-- ---------------------------------------------------------------------------
-- 5) Preço dos itens: peso, horário do produto, estoque do produto e das opções
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app.price_items(p_store uuid, p_items jsonb, at_time timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  it jsonb;
  prod public.products;
  cat public.menu_categories;
  g public.option_groups;
  qty int;
  grams int;
  need int;
  unit int;
  add_cents int;
  ids text[];
  chosen jsonb;
  n int;
  min_n int;
  opts jsonb;
  lines jsonb := '[]';
  errors text[] := '{}';
  subtotal int := 0;
  local_t time;
begin
  select (at_time at time zone c.time_zone)::time into local_t
  from public.stores s join public.cities c on c.id = s.city_id where s.id = p_store;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    return jsonb_build_object('subtotal_cents', 0, 'items', '[]'::jsonb, 'errors', jsonb_build_array('A sacola está vazia'));
  end if;
  if jsonb_array_length(p_items) > 50 then
    return jsonb_build_object('subtotal_cents', 0, 'items', '[]'::jsonb, 'errors', jsonb_build_array('Itens demais na sacola'));
  end if;

  for it in select value from jsonb_array_elements(p_items) loop
    prod := null;
    select p.* into prod from public.products p
    where p.id::text = (it->>'product_id') and p.store_id = p_store;
    if prod.id is null then
      errors := errors || 'Um produto da sacola não existe mais nesta loja';
      continue;
    end if;
    if not public.product_available(prod) then
      errors := errors || format('%s não está disponível agora', prod.name);
      continue;
    end if;
    if prod.category_id is not null then
      select c.* into cat from public.menu_categories c where c.id = prod.category_id;
      if not cat.active or (cat.available_from is not null and not (
           case when cat.available_from < cat.available_to
                then local_t >= cat.available_from and local_t < cat.available_to
                else local_t >= cat.available_from or local_t < cat.available_to end)) then
        errors := errors || format('%s não está disponível neste horário', prod.name);
        continue;
      end if;
    end if;

    if not app.hours_ok(prod.available_from, prod.available_to, local_t) then
      errors := errors || format('%s só é vendido das %s às %s', prod.name, to_char(prod.available_from, 'HH24:MI'), to_char(prod.available_to, 'HH24:MI'));
      continue;
    end if;

    qty := case when (it->>'quantity') ~ '^[0-9]{1,3}$' then (it->>'quantity')::int else 0 end;
    if qty < 1 or qty > 99 then
      errors := errors || format('Quantidade inválida em %s', prod.name);
      continue;
    end if;

    -- Venda por peso: o cliente escolhe os gramas e o preço sai do preço do quilo
    grams := null;
    unit := prod.price_cents;
    if prod.weight_step_grams is not null then
      grams := case when (it->>'grams') ~ '^[0-9]{1,5}$' then (it->>'grams')::int else 0 end;
      if grams < coalesce(prod.weight_min_grams, prod.weight_step_grams) or grams > 50000 or grams % prod.weight_step_grams <> 0 then
        errors := errors || format('Escolha o peso de %s', prod.name);
        continue;
      end if;
      unit := app.weight_price(prod.price_cents, grams);
    end if;
    need := qty * coalesce(grams, 1);
    if prod.stock is not null and prod.stock < need then
      errors := errors || case when grams is null then format('Só restam %s de %s', prod.stock, prod.name)
                               else format('Só restam %s g de %s', prod.stock, prod.name) end;
      continue;
    end if;
    opts := '[]';
    for g in select og.* from public.option_groups og where og.product_id = prod.id order by og.position, og.name loop
      ids := array(select jsonb_array_elements_text(coalesce(it->'selection'->(g.id::text), '[]'::jsonb)));
      select coalesce(jsonb_agg(jsonb_build_object('group', g.name, 'name', o.name, 'price_cents', o.price_cents, 'id', o.id) order by x.ord), '[]'::jsonb),
             count(o.id)
        into chosen, n
      from unnest(ids) with ordinality as x(id, ord)
      join public.options o on o.id::text = x.id and o.group_id = g.id and o.active and (o.stock is null or o.stock >= qty);
      if n < coalesce(array_length(ids, 1), 0) then
        errors := errors || format('Opção indisponível em "%s"', g.name);
      end if;
      min_n := greatest(g.min_choices, case when g.required then 1 else 0 end);
      if n < min_n then
        errors := errors || case when min_n = 1 then format('Escolha uma opção em "%s"', g.name)
                                 else format('Escolha pelo menos %s em "%s"', min_n, g.name) end;
      end if;
      if n > g.max_choices then
        errors := errors || format('Escolha no máximo %s em "%s"', g.max_choices, g.name);
      end if;
      if n > 0 then
        select case g.pricing
                 when 'maior' then max((e->>'price_cents')::int)
                 when 'media' then ceil(sum((e->>'price_cents')::int)::numeric / count(*))::int
                 else sum((e->>'price_cents')::int)::int end
          into add_cents
        from jsonb_array_elements(chosen) e;
        unit := unit + add_cents;
        opts := opts || chosen;
      end if;
    end loop;

    subtotal := subtotal + unit * qty;
    lines := lines || jsonb_build_object(
      'product_id', prod.id, 'name', prod.name, 'photo_url', prod.photo_url, 'quantity', qty,
      'unit_price_cents', unit, 'total_cents', unit * qty, 'options', opts,
      'notes', nullif(left(trim(coalesce(it->>'notes', '')), 140), ''),
      'adults_only', prod.adults_only,
      'extra', jsonb_strip_nulls(jsonb_build_object('grams', grams,
        'description', case when prod.print_description then nullif(left(trim(coalesce(prod.description, '')), 300), '') end)),
      'components', (select jsonb_agg(jsonb_build_object('name', x.name, 'quantity', c.quantity) order by c.position, x.name)
                     from public.product_components c join public.products x on x.id = c.component_id
                     where c.product_id = prod.id));
  end loop;

  return jsonb_build_object('subtotal_cents', subtotal, 'items', lines,
    'errors', to_jsonb(array(select distinct e from unnest(errors) e)));
end $function$;

-- O pedido guarda o peso escolhido e a descrição que a loja mandou imprimir
CREATE OR REPLACE FUNCTION public.place_order(store uuid, type order_type, address uuid, items jsonb, payment_method payment_method, coupon text DEFAULT NULL::text, change_for_cents integer DEFAULT NULL::integer, notes text DEFAULT NULL::text, client_key uuid DEFAULT NULL::uuid, full_name text DEFAULT NULL::text, cpf text DEFAULT NULL::text, use_cashback boolean DEFAULT false, scheduled_for timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := (select auth.uid());
  q jsonb;
  st public.stores;
  ad public.addresses;
  prof public.profiles;
  o public.orders;
  online boolean := payment_method in ('pix_online', 'cartao_online');
  existing uuid;
  digits text := regexp_replace(coalesce(cpf, ''), '\D', '', 'g');
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;

  -- Toque duplo no botão: devolve o mesmo pedido
  if client_key is not null then
    select id into existing from public.orders where customer_id = uid and orders.client_key = place_order.client_key;
    if existing is not null then
      select * into o from public.orders where id = existing;
      return jsonb_build_object('order_id', o.id, 'number', o.number, 'status', o.status, 'needs_payment', o.status = 'aguardando_pagamento');
    end if;
  end if;

  -- Uma pessoa por vez gasta o próprio saldo (dois pedidos ao mesmo tempo não usam o mesmo cashback)
  perform pg_advisory_xact_lock(hashtext('carteira:' || uid::text));

  q := app.build_quote(store, type, address, items, coupon, coalesce(use_cashback, false), scheduled_for);
  if jsonb_array_length(q->'errors') > 0 then
    raise exception '%', q->'errors'->>0;
  end if;
  if q->>'coupon_error' is not null then
    raise exception '%', q->>'coupon_error';
  end if;

  select * into st from public.stores s where s.id = store;
  select * into prof from public.profiles p where p.id = uid;

  if payment_method = 'dinheiro_entrega' and change_for_cents is not null and change_for_cents < (q->>'total_cents')::int then
    raise exception 'O troco precisa ser para um valor maior que o total';
  end if;
  if online then
    if length(digits) > 0 and length(digits) <> 11 then raise exception 'CPF inválido'; end if;
    if coalesce(nullif(digits, ''), prof.cpf) is null then raise exception 'Informe o CPF para pagar online'; end if;
    if coalesce(nullif(trim(full_name), ''), prof.full_name) is null then raise exception 'Informe seu nome para pagar online'; end if;
  end if;

  perform app.as_server();

  if nullif(digits, '') is not null or nullif(trim(full_name), '') is not null then
    update public.profiles p set cpf = coalesce(nullif(digits, ''), p.cpf),
      full_name = coalesce(nullif(trim(place_order.full_name), ''), p.full_name), updated_at = now()
    where p.id = uid;
  end if;

  if type = 'entrega' then
    select * into ad from public.addresses a where a.id = address and a.profile_id = uid;
    if ad.id is null then raise exception 'Escolha o endereço de entrega'; end if;
  end if;

  insert into public.orders (city_id, store_id, customer_id, address_snapshot, type, status,
    subtotal_cents, delivery_fee_cents, discount_cents, service_fee_cents, cashback_used_cents, cashback_earn_cents, total_cents,
    payment_method, change_for_cents, notes, coupon_id, client_key, scheduled_for, free_delivery_store_cents)
  values (st.city_id, st.id, uid,
    case when type = 'entrega' then jsonb_build_object(
      'street', ad.street, 'number', ad.number, 'complement', ad.complement, 'reference', ad.reference,
      'neighborhood', q->>'neighborhood', 'label', ad.label,
      'lat', extensions.st_y(ad.location::extensions.geometry), 'lng', extensions.st_x(ad.location::extensions.geometry)) end,
    type, 'criado',
    (q->>'subtotal_cents')::int, (q->>'delivery_fee_cents')::int, (q->>'discount_cents')::int,
    (q->>'service_fee_cents')::int, (q->>'cashback_used_cents')::int, (q->>'cashback_earn_cents')::int, (q->>'total_cents')::int,
    payment_method, case when payment_method = 'dinheiro_entrega' then change_for_cents end,
    nullif(left(trim(coalesce(notes, '')), 280), ''),
    (q->'coupon'->>'coupon_id')::uuid, client_key, place_order.scheduled_for,
    coalesce((q->>'free_delivery_store_cents')::int, 0))
  returning * into o;

  if o.cashback_used_cents > 0 then
    perform app.customer_credit(uid, st.city_id, 'cashback_usado', -o.cashback_used_cents, o.id, 'cashback_usado:' || o.id);
  end if;

  insert into public.order_items (order_id, product_id, product_snapshot, quantity, options_snapshot, unit_price_cents, total_cents)
  select o.id, (i->>'product_id')::uuid,
         jsonb_build_object('name', i->>'name', 'photo_url', i->>'photo_url', 'notes', i->>'notes')
           || case when (i->>'adults_only')::boolean then jsonb_build_object('adults_only', true) else '{}'::jsonb end
           || case when jsonb_typeof(i->'components') = 'array' then jsonb_build_object('components', i->'components') else '{}'::jsonb end
           || case when jsonb_typeof(i->'extra') = 'object' then i->'extra' else '{}'::jsonb end,
         (i->>'quantity')::int, i->'options', (i->>'unit_price_cents')::int, (i->>'total_cents')::int
  from jsonb_array_elements(q->'items') i;

  insert into public.payments (order_id, method, amount_cents, split, expires_at)
  values (o.id, payment_method, o.total_cents, app.order_split(o),
          case when online then now() + interval '10 minutes' end);

  update public.orders set status = (case when online then 'aguardando_pagamento' when o.scheduled_for is not null then 'agendado' else 'enviado_loja' end)::public.order_status
  where id = o.id returning * into o;

  delete from public.carts c where c.profile_id = uid and c.store_id = st.id;

  return jsonb_build_object('order_id', o.id, 'number', o.number, 'status', o.status, 'needs_payment', online, 'scheduled_for', o.scheduled_for);
end $function$;

-- Pedir de novo leva o peso junto
CREATE OR REPLACE FUNCTION public.reorder_items(order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    item := jsonb_build_object('product_id', it.product_id, 'quantity', it.quantity, 'selection', sel, 'notes', it.product_snapshot->>'notes')
      || case when it.product_snapshot ? 'grams' then jsonb_build_object('grams', (it.product_snapshot->>'grams')::int) else '{}'::jsonb end;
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
end $function$;

-- ---------------------------------------------------------------------------
-- 6) Duplicar produto, editar em massa e importar planilha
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
    available_from, available_to, custom_fields, print_description)
  values (new_id, src.store_id, src.category_id, left(src.name, 110) || ' (cópia)', src.description, src.price_cents, src.original_price_cents,
    src.photo_url, false, src.stock, src.position + 1, src.is_drink, src.unit, src.adults_only, src.stock_min, src.weight_step_grams,
    src.weight_min_grams, src.expires_on, src.batch, src.available_from, src.available_to, src.custom_fields, src.print_description);
  for g in select * from public.option_groups og where og.product_id = src.id loop
    gid := gen_random_uuid();
    insert into public.option_groups (id, product_id, name, min_choices, max_choices, required, position, pricing)
    values (gid, new_id, g.name, g.min_choices, g.max_choices, g.required, g.position, g.pricing);
    insert into public.options (group_id, name, price_cents, active, position, stock, photo_url)
    select gid, o.name, o.price_cents, o.active, o.position, o.stock, o.photo_url from public.options o where o.group_id = g.id;
  end loop;
  insert into public.product_components (product_id, component_id, quantity, position)
  select new_id, c.component_id, c.quantity, c.position from public.product_components c where c.product_id = src.id;
  if src.combo_discount_bp is not null then
    update public.products set combo_discount_bp = src.combo_discount_bp where id = new_id;
  end if;
  return new_id;
end $$;

-- Editar vários produtos de uma vez: preço (valor novo ou % para cima/baixo), estoque, mostrar no app e categoria.
create or replace function public.store_bulk_edit_products(store_id uuid, product_ids uuid[], changes jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  pct integer;
  price integer;
  stock_v integer;
  cat uuid;
  n integer;
begin
  if not app.can_edit_store(store_id, 'cardapio') then raise exception 'Você não pode mudar o cardápio desta loja'; end if;
  if product_ids is null or cardinality(product_ids) = 0 then raise exception 'Escolha pelo menos um produto'; end if;
  if cardinality(product_ids) > 500 then raise exception 'São no máximo 500 produtos por vez'; end if;
  if changes is null or jsonb_typeof(changes) <> 'object' or changes = '{}'::jsonb then raise exception 'Diga o que mudar'; end if;
  if changes - array['price_percent', 'price_cents', 'stock', 'active', 'category_id'] <> '{}'::jsonb then
    raise exception 'Mudança não aceita';
  end if;
  if changes ? 'price_percent' and changes ? 'price_cents' then raise exception 'Escolha preço novo ou porcentagem, não os dois'; end if;
  if changes ? 'price_percent' then
    if (changes->>'price_percent') !~ '^-?[0-9]{1,3}$' then raise exception 'Porcentagem inválida'; end if;
    pct := (changes->>'price_percent')::integer;
    if pct = 0 or pct < -90 or pct > 300 then raise exception 'A porcentagem vai de -90 a 300'; end if;
  end if;
  if changes ? 'price_cents' then
    if (changes->>'price_cents') !~ '^[0-9]{1,7}$' then raise exception 'Preço inválido'; end if;
    price := (changes->>'price_cents')::integer;
  end if;
  if changes ? 'stock' and jsonb_typeof(changes->'stock') <> 'null' then
    if (changes->>'stock') !~ '^[0-9]{1,7}$' then raise exception 'Estoque inválido'; end if;
    stock_v := (changes->>'stock')::integer;
  end if;
  if changes ? 'active' and jsonb_typeof(changes->'active') <> 'boolean' then raise exception 'Mudança não aceita'; end if;
  if changes ? 'category_id' and jsonb_typeof(changes->'category_id') <> 'null' then
    select c.id into cat from public.menu_categories c
    where c.id::text = changes->>'category_id' and c.store_id = store_bulk_edit_products.store_id;
    if cat is null then raise exception 'Categoria não encontrada nesta loja'; end if;
  end if;

  update public.products p set
    price_cents = case when price is not null then price
                       when pct is not null then least(5000000, ((p.price_cents::bigint * (100 + pct) + 50) / 100))::integer
                       else p.price_cents end,
    stock = case when changes ? 'stock' then stock_v else p.stock end,
    active = case when changes ? 'active' then (changes->>'active')::boolean else p.active end,
    category_id = case when changes ? 'category_id' then cat else p.category_id end
  where p.store_id = store_bulk_edit_products.store_id and p.id = any (product_ids);
  get diagnostics n = row_count;
  return n;
end $$;

-- Planilha: cada linha é um produto. Quem já existe (mesmo código de barras ou mesmo nome) é atualizado, o resto é criado.
create or replace function public.store_import_sheet(store_id uuid, "rows" jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
  line integer := 0;
  v_name text;
  v_price integer;
  v_unit text;
  v_stock integer;
  v_barcode text;
  v_cat text;
  cat_id uuid;
  pid uuid;
  created integer := 0;
  updated integer := 0;
  cats integer := 0;
begin
  if not app.can_edit_store(store_id, 'cardapio') then raise exception 'Você não pode mudar o cardápio desta loja'; end if;
  if "rows" is null or jsonb_typeof("rows") <> 'array' or jsonb_array_length("rows") = 0 then raise exception 'A planilha está vazia'; end if;
  if jsonb_array_length("rows") > 500 then raise exception 'São no máximo 500 linhas por vez'; end if;

  for r in select value from jsonb_array_elements("rows") loop
    line := line + 1;
    v_name := left(trim(regexp_replace(coalesce(r->>'name', ''), '\s+', ' ', 'g')), 120);
    if v_name = '' then raise exception 'Linha %: falta o nome do produto', line; end if;
    if coalesce(r->>'price_cents', '') !~ '^[0-9]{1,7}$' or (r->>'price_cents')::integer > 5000000 then
      raise exception 'Linha % (%): confira o preço', line, v_name;
    end if;
    v_price := (r->>'price_cents')::integer;
    v_unit := coalesce(nullif(r->>'unit', ''), 'unidade');
    if v_unit not in ('unidade', 'kg', 'litro', 'metro', 'porcao', 'caixa') then
      raise exception 'Linha % (%): a unidade precisa ser unidade, kg, litro, metro, porcao ou caixa', line, v_name;
    end if;
    v_stock := null;
    if coalesce(r->>'stock', '') <> '' then
      if (r->>'stock') !~ '^[0-9]{1,7}$' then raise exception 'Linha % (%): confira o estoque', line, v_name; end if;
      v_stock := (r->>'stock')::integer;
    end if;
    v_barcode := nullif(r->>'barcode', '');
    if v_barcode is not null and v_barcode !~ '^[0-9]{8,14}$' then
      raise exception 'Linha % (%): o código de barras tem de 8 a 14 números', line, v_name;
    end if;

    cat_id := null;
    v_cat := left(trim(regexp_replace(coalesce(r->>'category', ''), '\s+', ' ', 'g')), 60);
    if v_cat <> '' then
      select c.id into cat_id from public.menu_categories c
      where c.store_id = store_import_sheet.store_id and lower(c.name) = lower(v_cat) order by c.position limit 1;
      if cat_id is null then
        insert into public.menu_categories (store_id, name, position)
        values (store_import_sheet.store_id, v_cat,
                (select coalesce(max(c.position), -1) + 1 from public.menu_categories c where c.store_id = store_import_sheet.store_id))
        returning id into cat_id;
        cats := cats + 1;
      end if;
    end if;

    pid := null;
    if v_barcode is not null then
      select p.id into pid from public.products p
      where p.store_id = store_import_sheet.store_id and p.barcode = v_barcode order by p.position limit 1;
    end if;
    if pid is null then
      select p.id into pid from public.products p
      where p.store_id = store_import_sheet.store_id and lower(p.name) = lower(v_name) order by p.position limit 1;
    end if;

    if pid is not null then
      -- Coluna vazia na planilha não apaga o que a loja já tinha
      update public.products p set
        price_cents = v_price,
        description = coalesce(nullif(left(trim(coalesce(r->>'description', '')), 500), ''), p.description),
        category_id = coalesce(cat_id, p.category_id),
        stock = case when coalesce(r->>'stock', '') <> '' then v_stock else p.stock end,
        barcode = coalesce(v_barcode, p.barcode),
        unit = case when coalesce(r->>'unit', '') <> '' and p.weight_step_grams is null then v_unit else p.unit end
      where p.id = pid;
      updated := updated + 1;
    else
      insert into public.products (store_id, category_id, name, description, price_cents, stock, unit, barcode, active, position)
      values (store_import_sheet.store_id, cat_id, v_name, nullif(left(trim(coalesce(r->>'description', '')), 500), ''), v_price, v_stock, v_unit, v_barcode,
              coalesce((r->>'active')::boolean, true),
              (select coalesce(max(p.position), -1) + 1 from public.products p where p.store_id = store_import_sheet.store_id));
      created := created + 1;
    end if;
  end loop;
  return jsonb_build_object('created', created, 'updated', updated, 'categories_created', cats);
end $$;

revoke all on function public.store_duplicate_product(uuid), public.store_bulk_edit_products(uuid, uuid[], jsonb), public.store_import_sheet(uuid, jsonb) from public, anon;
grant execute on function public.store_duplicate_product(uuid), public.store_bulk_edit_products(uuid, uuid[], jsonb), public.store_import_sheet(uuid, jsonb) to authenticated;
revoke all on function app.weight_price(integer, integer), app.hours_ok(time, time, time), app.combo_price(uuid, integer),
  app.products_combo_price(), app.products_combo_refresh(), app.product_components_price(), app.order_items_stock(),
  app.orders_stock_back(), app.menu_categories_guard() from public, anon, authenticated;
