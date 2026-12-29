-- Demonstração: vitrine com cara de app de verdade (fotos, logos, notas e cardápios).
-- Só para o banco de demonstração. As fotos são de uso livre (Unsplash) e ficam em
-- apps/paineis/public/demo/fotos/, servidas no mesmo endereço da demonstração.
-- Os logos são provisórios (só a inicial da loja), até cada loja mandar o seu.
do $$
declare
  burger uuid := '5a000000-0000-0000-0000-000000000001';
  bella uuid := '5a000000-0000-0000-0000-000000000002';
  acai uuid := '5a000000-0000-0000-0000-000000000003';
  mercado uuid := '5a000000-0000-0000-0000-000000000004';
  farmacia uuid := '5a000000-0000-0000-0000-000000000005';
  container uuid := '5a000000-0000-0000-0000-000000000006';
  rustica uuid := '5a000000-0000-0000-0000-000000000007';
  f text := '/demo/fotos/';
  cat uuid;
begin
  perform app.as_server();

  -- Categorias da vitrine com foto redonda (o app mostra a foto quando o ícone é um endereço)
  update public.segments set icon = f || case name
      when 'Lanches' then 'burger-salada.jpg' when 'Pizza' then 'pizza-marguerita.jpg' when 'Açaí' then 'acai-copo.jpg'
      when 'Mercado' then 'mercado.jpg' else icon end
  where name in ('Lanches', 'Pizza', 'Açaí', 'Mercado');

  -- Capa, logo e nota de cada loja de Orizona
  update public.stores s set cover_url = f || v.cover, logo_url = f || v.logo, rating = v.rating
  from (values (burger, 'burger-mesa.jpg', 'logo-burger.png', 4.7), (bella, 'pizza-rucula.jpg', 'logo-bella.png', 4.5),
               (acai, 'acai-shake.jpg', 'logo-acai.png', 4.8), (mercado, 'mercado.jpg', 'logo-mercado.png', 4.4),
               (farmacia, 'farmacia.jpg', 'logo-farmacia.png', 4.6), (container, 'pizza-calabresa.jpg', 'logo-container.png', 4.9),
               (rustica, 'burger-bacon.jpg', 'logo-rustica.png', 4.8)) as v (id, cover, logo, rating)
  where s.id = v.id;
  -- Na vitrine o nome aparece limpo, sem o "(teste)" do cadastro de base
  update public.stores set name = replace(name, ' (teste)', '') where name like '% (teste)';

  -- Container e Rústica (lojas do teste) abertas o dia todo na demonstração, para dar para testar a qualquer hora
  delete from public.store_hours where store_id in (container, rustica, bella, mercado, farmacia);
  insert into public.store_hours (store_id, weekday, opens_at, closes_at)
  select st, d, case when d = 0 then '10:00' else '08:00' end::time, '23:00' from unnest(array[container, rustica, bella, mercado, farmacia]) st cross join generate_series(0, 6) d;

  -- Produtos que já existiam: nome e foto de verdade, mesmo preço (os pedidos antigos continuam batendo)
  update public.products p set name = v.name, description = v.descr, photo_url = f || v.photo
  from (values
    (burger, 'Combo clássico', 'Combo Smash + bebida', 'Smash de 120 g, queijo cheddar, cebola caramelizada e a bebida que você escolher.', 'burger-duplo.jpg'),
    (burger, 'Item simples', 'Cheeseburger', 'Pão brioche, carne de 120 g, queijo prato e molho da casa.', 'burger-salada.jpg'),
    (acai, 'Combo clássico', 'Açaí 500 ml + suco', 'Açaí cremoso com granola, banana e leite em pó. Acompanha suco.', 'acai-copo.jpg'),
    (acai, 'Item simples', 'Açaí 300 ml', 'Açaí puro batido na hora. Monte do seu jeito.', 'acai-shake.jpg'),
    (bella, 'Combo clássico', 'Pizza média + bebida', 'Pizza média de calabresa com cebola e a bebida que você escolher.', 'pizza-calabresa.jpg'),
    (bella, 'Item simples', 'Pizza brotinho marguerita', 'Molho de tomate, muçarela, tomate e manjericão.', 'pizza-marguerita.jpg'),
    (mercado, 'Combo clássico', 'Cesta de hortifrúti', 'Seleção do dia com frutas, verduras e legumes.', 'mercado.jpg'),
    (mercado, 'Item simples', 'Suco de laranja 1 L', 'Suco natural, sem açúcar.', 'suco-laranja.jpg'),
    (container, 'Combo clássico', 'Combo Container: média + refri', 'Pizza média de calabresa com cebola roxa e azeitonas, com bebida.', 'pizza-calabresa.jpg'),
    (container, 'Item simples', 'Marguerita brotinho', 'Muçarela de búfala, tomate e manjericão fresco.', 'pizza-marguerita.jpg'),
    (rustica, 'Combo clássico', 'Combo Rústico: X-Bacon + bebida', 'Blend de 150 g, bacon crocante, cheddar e maionese da casa, com bebida.', 'burger-bacon.jpg'),
    (rustica, 'Item simples', 'X-Salada', 'Carne de 120 g, queijo, alface, tomate e maionese da casa.', 'burger-salada.jpg'),
    (farmacia, 'Combo clássico', 'Kit cuidados básicos', 'Itens de higiene e primeiros socorros.', null),
    (farmacia, 'Item simples', 'Protetor solar FPS 50', 'Para o dia a dia, 120 ml.', null)
  ) as v (store, old, name, descr, photo)
  where p.store_id = v.store and p.name = v.old;
  update public.products set photo_url = null where photo_url = f;
  -- "De/por" das ofertas: cada loja com o seu preço "de" (antes todas eram R$ 48,00 → R$ 34,90).
  -- Só muda o preço riscado da vitrine; o preço de venda e os pedidos antigos ficam iguais.
  update public.products p set original_price_cents = v.orig
  from (values (burger, 3990), (acai, 3990), (bella, null), (mercado, null), (container, 3990), (rustica, 4290), (farmacia, null)) as v (store, orig)
  where p.store_id = v.store and p.price_cents = 3490 and p.original_price_cents = 4800;

  update public.order_items oi set product_snapshot = jsonb_set(oi.product_snapshot, '{name}', to_jsonb(p.name))
  from public.products p where p.id = oi.product_id;

  -- Container (pizzaria): cardápio completo
  update public.menu_categories set name = 'Pizzas salgadas' where store_id = container;
  select id into cat from public.menu_categories where store_id = container limit 1;
  insert into public.products (store_id, category_id, name, description, price_cents, original_price_cents, photo_url, position) values
    (container, cat, 'Pepperoni', 'Muçarela, pepperoni fatiado fino e orégano. Grande, 8 fatias.', 5490, null, f || 'pizza-pepperoni.jpg', 3),
    (container, cat, 'Portuguesa', 'Presunto, ovo, cebola, azeitona, ervilha e muçarela. Grande, 8 fatias.', 5290, 5990, f || 'pizza-portuguesa.jpg', 4),
    (container, cat, 'Quatro queijos', 'Muçarela, provolone, parmesão e catupiry. Grande, 8 fatias.', 5690, null, f || 'pizza-quatro-queijos.jpg', 5),
    (container, cat, 'Vegetariana', 'Abobrinha, pimentão, tomate, cebola roxa e manjericão.', 4990, null, f || 'pizza-vegetariana.jpg', 6),
    (container, cat, 'Rúcula com tomate seco', 'Muçarela, rúcula fresca, tomate seco e parmesão.', 5490, null, f || 'pizza-rucula.jpg', 7);
  insert into public.menu_categories (id, store_id, name, position) values (gen_random_uuid(), container, 'Doces', 2) returning id into cat;
  insert into public.products (store_id, category_id, name, description, price_cents, photo_url, position) values
    (container, cat, 'Crepe de banana com chocolate', 'Massa fina, banana e calda de chocolate.', 2290, f || 'crepe.jpg', 1),
    (container, cat, 'Picolé de brownie (3 un.)', 'Brownie no palito com granulado.', 1890, f || 'doces.jpg', 2);
  insert into public.menu_categories (id, store_id, name, position) values (gen_random_uuid(), container, 'Bebidas', 3) returning id into cat;
  insert into public.products (store_id, category_id, name, description, price_cents, photo_url, position) values
    (container, cat, 'Suco de laranja 500 ml', 'Natural, feito na hora.', 990, f || 'suco-laranja.jpg', 1),
    (container, cat, 'Suco de manga 500 ml', 'Natural, feito na hora.', 1090, f || 'suco-manga.jpg', 2);

  -- Rústica (lanches): cardápio completo
  update public.menu_categories set name = 'Lanches' where store_id = rustica;
  select id into cat from public.menu_categories where store_id = rustica limit 1;
  insert into public.products (store_id, category_id, name, description, price_cents, original_price_cents, photo_url, position) values
    (rustica, cat, 'Duplo Rústico', 'Dois blends de 120 g, cheddar duplo, cebola crispy e molho especial.', 3690, 4290, f || 'burger-duplo.jpg', 3),
    (rustica, cat, 'Burger da casa', 'Blend de 150 g na brasa, queijo, alface e tomate no pão australiano.', 2990, null, f || 'burger-mesa.jpg', 4),
    (rustica, cat, 'Wrap de frango', 'Frango grelhado, alface, tomate e molho de iogurte.', 2490, null, f || 'wrap.jpg', 5),
    (rustica, cat, 'Misto quente na chapa', 'Pão de forma, presunto e queijo.', 1290, null, f || 'misto-quente.jpg', 6);
  insert into public.menu_categories (id, store_id, name, position) values (gen_random_uuid(), rustica, 'Porções', 2) returning id into cat;
  insert into public.products (store_id, category_id, name, description, price_cents, photo_url, position) values
    (rustica, cat, 'Batata frita grande', 'Batata crocante com sal e páprica. Serve 2 pessoas.', 2290, f || 'batata-frita.jpg', 1),
    (rustica, cat, 'Frango crocante', '10 pedaços empanados com molho barbecue.', 3290, f || 'frango-frito.jpg', 2),
    (rustica, cat, 'Picanha com fritas', '300 g de picanha fatiada com batata frita.', 6990, f || 'fritas-e-carne.jpg', 3);
  insert into public.menu_categories (id, store_id, name, position) values (gen_random_uuid(), rustica, 'Bebidas', 3) returning id into cat;
  insert into public.products (store_id, category_id, name, description, price_cents, photo_url, position) values
    (rustica, cat, 'Suco de laranja 500 ml', 'Natural, feito na hora.', 990, f || 'suco-laranja.jpg', 1),
    (rustica, cat, 'Shake de frutas vermelhas', 'Morango, amora e iogurte.', 1490, f || 'acai-shake.jpg', 2);

  -- Duas ofertas com dia para acabar (na hora marcada o preço volta sozinho); as outras ficam sem prazo
  update public.products set promo_ends_at = ((now() at time zone 'America/Sao_Paulo')::date + 1 + time '23:59') at time zone 'America/Sao_Paulo'
  where store_id = container and name = 'Portuguesa';
  update public.products set promo_ends_at = ((now() at time zone 'America/Sao_Paulo')::date + 6 + time '23:59') at time zone 'America/Sao_Paulo'
  where store_id = rustica and name = 'Duplo Rústico';

  -- Banners com foto
  update public.banners set image_url = f || 'burger-duplo.jpg' where store_id = burger and position = 1;
  update public.banners set image_url = f || 'burger-mesa.jpg' where store_id = burger and position = 2;
  insert into public.banners (city_id, title, subtitle, cta_label, store_id, image_url, position, active)
  select city_id, 'Chegou no app', 'Container: pizzas grandes a partir de R$ 49,90', 'Ver cardápio', container, f || 'pizza-pepperoni.jpg', 0, true
  from public.stores where id = container;
end $$;
