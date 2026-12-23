-- Conserto: quando um produto da sacola saiu do cardápio (ou é de outra loja), a função de preço quebrava
-- com um erro técnico ("malformed array literal") em vez de devolver a frase para o cliente.
-- A causa era um texto sem tipo somado à lista de erros. A função é a mesma de antes, com essa linha corrigida;
-- nenhuma conta de preço muda.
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
      errors := errors || 'Um produto da sacola não existe mais nesta loja'::text;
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
