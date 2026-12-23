-- Demonstração do cadastro manual fácil (complementos prontos, assistente de pizzas e "peça também")
-- nas lojas do teste: Rústica (lanches) e Container (pizzaria). Só para o banco de demonstração.
do $$
declare
  container uuid := '5a000000-0000-0000-0000-000000000006';
  rustica uuid := '5a000000-0000-0000-0000-000000000007';
  lanches uuid;
  bebidas uuid;
  pizzas uuid;
  adic uuid;
  molhos uuid;
  ids uuid[];
begin
  -- O login "Loja" da demonstração também abre a Container e a Rústica (seletor de loja no topo do painel)
  insert into public.user_roles (profile_id, role, city_id, store_id, permissions)
  select 'a0000000-0000-0000-0000-000000000004', 'loja_dono', s.city_id, s.id, '{}' from public.stores s where s.id in (container, rustica)
  on conflict do nothing;
  -- As funções conferem quem está mexendo: aqui é o dono de cada loja
  perform set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-0000-0000-000000000015', 'role', 'authenticated')::text, true);
  select id into lanches from public.menu_categories where store_id = rustica and name = 'Lanches';
  adic := public.store_save_option_set(jsonb_build_object('store_id', rustica, 'name', 'Turbine seu lanche', 'min_choices', 0, 'max_choices', 5, 'pricing', 'soma',
    'items', jsonb_build_array(
      jsonb_build_object('name', 'Bacon crocante', 'price_cents', 500),
      jsonb_build_object('name', 'Cheddar cremoso', 'price_cents', 400),
      jsonb_build_object('name', 'Ovo', 'price_cents', 250),
      jsonb_build_object('name', 'Hambúrguer extra', 'description', 'Blend de 120 g', 'price_cents', 900))));
  molhos := public.store_save_option_set(jsonb_build_object('store_id', rustica, 'name', 'Quer tirar algum ingrediente?', 'min_choices', 0, 'max_choices', 4, 'pricing', 'soma',
    'items', jsonb_build_array(jsonb_build_object('name', 'Sem cebola'), jsonb_build_object('name', 'Sem tomate'), jsonb_build_object('name', 'Sem maionese'))));
  select array_agg(id) into ids from public.products where category_id = lanches and name not like 'Combo%';
  perform public.store_apply_option_set(adic, ids);
  perform public.store_apply_option_set(molhos, ids);
  -- Peça também: nos lanches, a batata e o suco
  update public.menu_categories set suggested_ids = (
    select array_agg(id order by name) from public.products where store_id = rustica and name in ('Batata frita grande', 'Suco de laranja 500 ml'))
  where id = lanches;

  perform set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-0000-0000-000000000014', 'role', 'authenticated')::text, true);
  insert into public.menu_categories (store_id, name, position) values (container, 'Monte sua pizza', 0) returning id into pizzas;
  update public.menu_categories set position = position + 1 where store_id = container and id <> pizzas;
  perform public.store_save_pizza_menu(pizzas, '{
    "pricing": "maior",
    "sizes": [
      {"key": "broto", "name": "Broto", "slices": 4, "max_flavors": 1},
      {"key": "media", "name": "Média", "slices": 6, "max_flavors": 2},
      {"key": "grande", "name": "Grande", "slices": 8, "max_flavors": 2},
      {"key": "familia", "name": "Família", "slices": 12, "max_flavors": 3}],
    "flavors": [
      {"key": "mussarela", "name": "Mussarela", "description": "Molho de tomate, mussarela e orégano", "prices": {"broto": 2490, "media": 3690, "grande": 4490, "familia": 5990}},
      {"key": "calabresa", "name": "Calabresa", "description": "Calabresa, cebola roxa e azeitona", "prices": {"broto": 2690, "media": 3890, "grande": 4990, "familia": 6490}},
      {"key": "portuguesa", "name": "Portuguesa", "description": "Presunto, ovo, cebola, ervilha e mussarela", "prices": {"media": 4190, "grande": 5290, "familia": 6790}},
      {"key": "pepperoni", "name": "Pepperoni", "description": "Mussarela e pepperoni fatiado fino", "prices": {"media": 4390, "grande": 5490, "familia": 6990}},
      {"key": "frango-catupiry", "name": "Frango com catupiry", "description": "Frango desfiado e catupiry", "prices": {"broto": 2790, "media": 3990, "grande": 5190, "familia": 6690}},
      {"key": "quatro-queijos", "name": "Quatro queijos", "description": "Mussarela, provolone, parmesão e catupiry", "prices": {"media": 4490, "grande": 5690, "familia": 7190}},
      {"key": "chocolate", "name": "Chocolate com morango", "description": "Pizza doce", "prices": {"broto": 2990, "media": 3990, "grande": 4990}}],
    "crusts": [
      {"key": "catupiry", "name": "Borda de catupiry", "prices": {"broto": 500, "media": 700, "grande": 900, "familia": 1100}},
      {"key": "cheddar", "name": "Borda de cheddar", "prices": {"broto": 500, "media": 700, "grande": 900, "familia": 1100}},
      {"key": "chocolate", "name": "Borda de chocolate", "prices": {"media": 800, "grande": 1000}}],
    "doughs": [
      {"key": "tradicional", "name": "Tradicional", "price_cents": 0},
      {"key": "fina", "name": "Fina e crocante", "price_cents": 0},
      {"key": "integral", "name": "Integral", "price_cents": 300}]
  }'::jsonb);
  update public.products set photo_url = '/demo/fotos/pizza-calabresa.jpg' where category_id = pizzas;
  select id into bebidas from public.menu_categories where store_id = container and name = 'Bebidas';
  update public.menu_categories set suggested_ids = (select array_agg(id order by position) from public.products where category_id = bebidas)
  where id = pizzas;
  perform set_config('request.jwt.claims', '', true);
end $$;
