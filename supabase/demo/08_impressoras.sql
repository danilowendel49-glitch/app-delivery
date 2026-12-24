-- Demonstração: várias impressoras na Container (pizzaria) e na Rústica (lanches).
-- Container: Caixa com a comanda completa, Forno com as pizzas e doces (2 vias), Bar com as bebidas.
-- Rústica: Balcão com a comanda completa e Chapa com lanches e porções. Só para o banco de demonstração.
do $$
declare
  container uuid := '5a000000-0000-0000-0000-000000000006';
  rustica uuid := '5a000000-0000-0000-0000-000000000007';
begin
  insert into public.store_printers (city_id, store_id, name, mode, category_ids, copies, position, last_seen_at) values
    (app.store_city(container), container, 'Caixa', 'completa', '{}', 1, 1, now()),
    (app.store_city(container), container, 'Forno', 'producao',
      array(select id from public.menu_categories where store_id = container and name in ('Pizzas salgadas', 'Monte sua pizza', 'Doces')), 2, 2, now()),
    (app.store_city(container), container, 'Bar', 'producao',
      array(select id from public.menu_categories where store_id = container and name = 'Bebidas'), 1, 3, null),
    (app.store_city(rustica), rustica, 'Balcão', 'completa', '{}', 1, 1, now()),
    (app.store_city(rustica), rustica, 'Chapa', 'producao',
      array(select id from public.menu_categories where store_id = rustica and name in ('Lanches', 'Porções')), 1, 2, now());
end $$;
