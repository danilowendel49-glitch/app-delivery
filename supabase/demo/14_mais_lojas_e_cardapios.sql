-- Demonstração: mais lojas e cardápios completos, para ver no celular como fica uma cidade cheia (pedido do Danilo, 30/12).
-- Só para o banco de demonstração. Tudo fictício: nomes, endereços, preços. Fotos de uso livre (Unsplash) em
-- apps/paineis/public/demo/fotos/; os logos são provisórios (nome da loja escrito), até cada loja mandar o seu.
--
-- Orizona: 11 lojas novas (japonês, marmitaria, espetinho, confeitaria, padaria, sorveteria, adega, frango frito,
-- pet shop, hortifrúti, saladas) e os cardápios das 5 lojas antigas completados (Burger, Bella, Açaí, Mercadinho, Farmácia).
-- Leopoldo de Bulhões: 3 lojas novas e as 5 antigas com foto, logo e cardápio completo.
--
-- As lojas novas e as de Leopoldo ficam abertas o dia todo, para dar para testar a qualquer hora; só a padaria
-- tem horário (6h às 20h30), para mostrar como aparece uma loja fechada.
-- Pode rodar de novo sem duplicar: se as lojas novas já existem, não faz nada. Não apaga nem muda pedido nenhum
-- (por isso pode ser posto na demonstração sem recarregar; os produtos antigos ficam com o mesmo nome e preço).

do $demo$
declare
  ori uuid := 'c0000000-0000-0000-0000-00000000000a';
  leo uuid := 'c0000000-0000-0000-0000-00000000000b';
  -- Orizona, lojas antigas
  burger uuid := '5a000000-0000-0000-0000-000000000001';
  bella uuid := '5a000000-0000-0000-0000-000000000002';
  acai uuid := '5a000000-0000-0000-0000-000000000003';
  mercado uuid := '5a000000-0000-0000-0000-000000000004';
  farmacia uuid := '5a000000-0000-0000-0000-000000000005';
  -- Orizona, lojas novas
  kenzo uuid := '5a000000-0000-0000-0000-000000000011';
  casa uuid := '5a000000-0000-0000-0000-000000000012';
  espeto uuid := '5a000000-0000-0000-0000-000000000013';
  doce uuid := '5a000000-0000-0000-0000-000000000014';
  padaria uuid := '5a000000-0000-0000-0000-000000000015';
  gelato uuid := '5a000000-0000-0000-0000-000000000016';
  adega uuid := '5a000000-0000-0000-0000-000000000017';
  frango uuid := '5a000000-0000-0000-0000-000000000018';
  pet uuid := '5a000000-0000-0000-0000-000000000019';
  roca uuid := '5a000000-0000-0000-0000-00000000001a';
  verde uuid := '5a000000-0000-0000-0000-00000000001b';
  -- Leopoldo, lojas antigas e novas
  l_lanche uuid := '5b000000-0000-0000-0000-000000000001';
  l_pizza uuid := '5b000000-0000-0000-0000-000000000002';
  l_acai uuid := '5b000000-0000-0000-0000-000000000003';
  l_super uuid := '5b000000-0000-0000-0000-000000000004';
  l_gas uuid := '5b000000-0000-0000-0000-000000000005';
  l_temaki uuid := '5b000000-0000-0000-0000-000000000011';
  l_vo uuid := '5b000000-0000-0000-0000-000000000012';
  l_sorvete uuid := '5b000000-0000-0000-0000-000000000013';
  c uuid; c2 uuid; c3 uuid; c4 uuid; p uuid; q uuid;
begin
  -- Ajudantes desta carga (funções temporárias: somem no fim da conexão).
  -- Tudo num bloco só porque a ferramenta da nuvem roda um comando por vez.
  execute $f$
    create function pg_temp.loja(p_id uuid, p_city uuid, p_seg text, p_name text, p_addr text, p_lng float8, p_lat float8,
      p_min int, p_prep int, p_cover text, p_logo text, p_rating numeric, p_opens time, p_closes time) returns void
    language plpgsql as $b$
    begin
      insert into public.stores (id, city_id, segment_id, name, address, location, min_order_cents, prep_minutes, commission_bp,
                                 status, is_open, cover_url, logo_url, rating)
      values (p_id, p_city, (select id from public.segments where city_id = p_city and name = p_seg), p_name, p_addr,
              extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography,
              p_min, p_prep, 800, 'ativa', true, '/demo/fotos/' || p_cover, '/demo/fotos/' || p_logo, p_rating);
      perform pg_temp.horario(p_id, p_opens, p_closes);
    end $b$
  $f$;
  execute $f$
    create function pg_temp.horario(p_store uuid, p_opens time, p_closes time) returns void language sql as $b$
      delete from public.store_hours where store_id = p_store;
      insert into public.store_hours (store_id, weekday, opens_at, closes_at)
      select p_store, d, p_opens, p_closes from generate_series(0, 6) d;
    $b$
  $f$;
  execute $f$
    create function pg_temp.cat(p_store uuid, p_name text, p_pos int) returns uuid language sql as $b$
      insert into public.menu_categories (store_id, name, position) values (p_store, p_name, p_pos) returning id;
    $b$;
    
  $f$;
  -- Produto. Foto sem extensão = arquivo .jpg da pasta da demonstração; null = sem foto.
  execute $f$
    create function pg_temp.prod(p_store uuid, p_cat uuid, p_name text, p_descr text, p_price int, p_photo text,
      p_pos int, p_orig int default null) returns uuid language sql as $b$
      insert into public.products (store_id, category_id, name, description, price_cents, original_price_cents, photo_url, position)
      values (p_store, p_cat, p_name, p_descr, p_price, p_orig, case when p_photo is null then null else '/demo/fotos/' || p_photo || '.jpg' end, p_pos)
      returning id;
    $b$;
    
  $f$;
  -- Bloco de escolha: opções no formato 'Nome:centavos|Nome:centavos' (preço 0 pode ficar sem o ":0")
  execute $f$
    create function pg_temp.grupo(p_prod uuid, p_name text, p_min int, p_max int, p_opts text, p_pos int default 1) returns void
    language plpgsql as $b$
    declare g uuid; o text; i int := 0;
    begin
      insert into public.option_groups (product_id, name, min_choices, max_choices, required, position)
      values (p_prod, p_name, p_min, p_max, p_min > 0, p_pos) returning id into g;
      foreach o in array string_to_array(p_opts, '|') loop
        i := i + 1;
        insert into public.options (group_id, name, price_cents, position)
        values (g, split_part(o, ':', 1), coalesce(nullif(split_part(o, ':', 2), '')::int, 0), i);
      end loop;
    end $b$;
    
  $f$;
  -- O mesmo bloco em vários produtos da categoria
  execute $f$
    create function pg_temp.grupo_cat(p_cat uuid, p_name text, p_min int, p_max int, p_opts text, p_pos int default 1) returns void
    language plpgsql as $b$
    declare p uuid;
    begin
      for p in select id from public.products where category_id = p_cat order by position loop
        perform pg_temp.grupo(p, p_name, p_min, p_max, p_opts, p_pos);
      end loop;
    end $b$;
    
  $f$;
  -- "Peça também" da categoria: os produtos de outra categoria da loja
  execute $f$
    create function pg_temp.sugere(p_cat uuid, p_from uuid) returns void language sql as $b$
      update public.menu_categories set suggested_ids = (select array_agg(id order by position) from public.products where category_id = p_from)
      where id = p_cat;
    $b$;
    
  $f$;
  -- Marcas do cadastro avançado num produto recém-criado
  execute $f$
    create function pg_temp.kg(p uuid) returns void language sql as $b$ update public.products set unit = 'kg' where id = p; $b$
  $f$;
  execute $f$
    create function pg_temp.adulto(p uuid) returns void language sql as $b$ update public.products set adults_only = true where id = p; $b$
  $f$;
  execute $f$
    create function pg_temp.barras(p uuid, code text) returns void language sql as $b$ update public.products set barcode = code where id = p; $b$
  $f$;

  if exists (select 1 from public.stores where id = kenzo) then
    raise notice 'Lojas novas já estão na demonstração; nada a fazer.';
    return;
  end if;
  perform app.as_server();

  -- ---------------------------------------------------------------------------
  -- Segmentos novos da tela inicial (as duas cidades), com foto redonda
  -- ---------------------------------------------------------------------------
  insert into public.segments (city_id, name, icon, position)
  select city, s.name, '/demo/fotos/' || s.photo, s.pos
  from unnest(array[ori, leo]) city
  cross join (values ('Japonesa', 'sushi-prato.jpg', 7), ('Marmitas', 'prato-feito.jpg', 8), ('Churrasco', 'espetinho-prato.jpg', 9),
                     ('Doces', 'bolo-chocolate.jpg', 10), ('Padaria', 'paes.jpg', 11), ('Sorvetes', 'sorvete-chocolate.jpg', 12),
                     ('Bebidas', 'cerveja-caneca.jpg', 13), ('Saudável', 'salada-bowl.jpg', 14), ('Pet', 'pet-cachorro.jpg', 15)) as s (name, photo, pos)
  on conflict (city_id, name) do nothing;
  update public.segments set icon = '/demo/fotos/farmacia.jpg' where name = 'Farmácia' and icon !~ '^/';
  update public.segments set icon = '/demo/fotos/acai-copo.jpg' where name = 'Açaí' and icon !~ '^/';
  update public.segments set icon = '/demo/fotos/burger-salada.jpg' where name = 'Lanches' and icon !~ '^/';
  update public.segments set icon = '/demo/fotos/pizza-marguerita.jpg' where name = 'Pizza' and icon !~ '^/';
  update public.segments set icon = '/demo/fotos/mercado.jpg' where name = 'Mercado' and icon !~ '^/';

  -- =====================================================================
  -- ORIZONA: lojas novas
  -- =====================================================================

  -- Sushi Kenzo (japonês) ------------------------------------------------
  perform pg_temp.loja(kenzo, ori, 'Japonesa', 'Sushi Kenzo', 'Rua 12, 340 · Centro', -48.2948, -17.0318, 4000, 45,
                       'sushi-barca.jpg', 'logo-kenzo.png', 4.9, '00:00', '23:59');
  c := pg_temp.cat(kenzo, 'Combinados', 1);
  p := pg_temp.prod(kenzo, c, 'Combinado 20 peças', '6 sashimis de salmão, 4 niguiris, 6 uramakis e 4 hossomakis. Serve 1 pessoa.', 6990, 'sushi-tabua', 1, 7990);
  perform pg_temp.grupo(p, 'Molho', 0, 2, 'Shoyu tradicional|Shoyu light|Tarê:200');
  p := pg_temp.prod(kenzo, c, 'Combinado 40 peças', 'Para dividir: salmão, atum, kani e skin. Serve 2 pessoas.', 12990, 'sushi-barca', 2);
  perform pg_temp.grupo(p, 'Molho', 0, 2, 'Shoyu tradicional|Shoyu light|Tarê:200');
  p := pg_temp.prod(kenzo, c, 'Barca Kenzo 60 peças', 'A barca da casa com hot roll, uramaki, niguiri e sashimi. Serve 3 a 4 pessoas.', 18990, 'sushi-rolls', 3, 21990);
  perform pg_temp.grupo(p, 'Hashi descartável', 1, 1, 'Sim, mandar hashi|Não precisa');
  c2 := pg_temp.cat(kenzo, 'Sushis e sashimis', 2);
  perform pg_temp.prod(kenzo, c2, 'Sashimi de salmão (10 fatias)', 'Salmão fresco fatiado na hora.', 4490, 'sushi-prato', 1);
  perform pg_temp.prod(kenzo, c2, 'Uramaki Filadélfia (8 un.)', 'Salmão, cream cheese e cebolinha, por fora gergelim.', 3290, 'sushi-rolls', 2);
  perform pg_temp.prod(kenzo, c2, 'Hot roll (10 un.)', 'Empanado e frito, com salmão e cream cheese. Vem com tarê.', 3490, 'sushi-tabua', 3);
  perform pg_temp.prod(kenzo, c2, 'Niguiri de salmão (4 un.)', 'Bolinho de arroz com fatia de salmão.', 2490, 'sushi-prato', 4);
  c3 := pg_temp.cat(kenzo, 'Pratos quentes', 3);
  p := pg_temp.prod(kenzo, c3, 'Yakisoba', 'Macarrão oriental com legumes no molho shoyu.', 3990, 'yakisoba', 1);
  perform pg_temp.grupo(p, 'Escolha a carne', 1, 1, 'Frango|Carne:400|Misto:600|Só legumes');
  perform pg_temp.grupo(p, 'Tamanho', 1, 1, 'Individual|Para dois:2490', 2);
  perform pg_temp.prod(kenzo, c3, 'Lámen tradicional', 'Caldo de porco, macarrão, ovo marinado e cebolinha.', 4490, 'lamen', 2);
  perform pg_temp.prod(kenzo, c3, 'Lámen de camarão', 'Caldo leve com camarão, ovo e legumes.', 4990, 'lamen-camarao', 3);
  perform pg_temp.prod(kenzo, c3, 'Guioza (6 un.)', 'Pastel japonês na chapa, recheio de porco e legumes.', 2690, 'gyoza', 4);
  perform pg_temp.prod(kenzo, c3, 'Poke de salmão', 'Arroz, salmão, manga, pepino, edamame e molho da casa.', 4290, 'poke', 5);
  c4 := pg_temp.cat(kenzo, 'Bebidas', 4);
  perform pg_temp.prod(kenzo, c4, 'Chá gelado de pêssego 500 ml', 'Feito na casa.', 990, 'drink-laranja', 1);
  perform pg_temp.prod(kenzo, c4, 'Refrigerante lata 350 ml', 'Escolha o sabor na observação.', 690, null, 2);
  perform pg_temp.prod(kenzo, c4, 'Água sem gás 500 ml', null, 450, null, 3);
  perform pg_temp.sugere(c, c4);
  perform pg_temp.sugere(c2, c4);

  -- Sabor de Casa Marmitaria ---------------------------------------------
  perform pg_temp.loja(casa, ori, 'Marmitas', 'Sabor de Casa Marmitaria', 'Rua 4, 88 · Vila Nova', -48.2905, -17.0280, 1500, 25,
                       'prato-feito.jpg', 'logo-sabor-de-casa.png', 4.7, '00:00', '23:59');
  c := pg_temp.cat(casa, 'Marmitas do dia', 1);
  p := pg_temp.prod(casa, c, 'Marmita de carne de panela', 'Arroz, feijão, carne de panela com batata, farofa e salada.', 2290, 'bife-fritas', 1);
  p := pg_temp.prod(casa, c, 'Marmita de frango grelhado', 'Arroz, feijão, filé de frango grelhado, legumes e salada.', 1990, 'prato-feito', 2);
  p := pg_temp.prod(casa, c, 'Arroz carreteiro', 'Arroz com carne seca, linguiça e cheiro-verde. Acompanha salada.', 2190, 'arroz-carreteiro', 3);
  p := pg_temp.prod(casa, c, 'Frango ao curry com arroz', 'Sobrecoxa no molho de curry suave, arroz branco.', 2390, 'frango-curry', 4);
  p := pg_temp.prod(casa, c, 'Marmita fit', 'Arroz integral, legumes salteados e frango grelhado. 450 g.', 2490, 'arroz-legumes', 5);
  perform pg_temp.grupo_cat(c, 'Tamanho', 1, 1, 'Média (500 g)|Grande (750 g):600');
  perform pg_temp.grupo_cat(c, 'Quer acrescentar?', 0, 3, 'Ovo frito:250|Batata frita:500|Farofa extra:200', 2);
  c2 := pg_temp.cat(casa, 'Massas', 2);
  perform pg_temp.prod(casa, c2, 'Penne ao sugo', 'Molho de tomate da casa e parmesão.', 2490, 'macarrao-penne', 1);
  perform pg_temp.prod(casa, c2, 'Espaguete com camarão', 'Camarão, tomate, alho e salsinha.', 3990, 'macarrao-camarao', 2);
  c3 := pg_temp.cat(casa, 'Saladas', 3);
  perform pg_temp.prod(casa, c3, 'Salada Caesar com frango', 'Alface, frango, croutons, parmesão e molho caesar.', 2690, 'salada-caesar', 1);
  c4 := pg_temp.cat(casa, 'Bebidas', 4);
  perform pg_temp.prod(casa, c4, 'Suco natural de laranja 500 ml', 'Feito na hora.', 890, 'suco-laranja-copo', 1);
  perform pg_temp.prod(casa, c4, 'Refrigerante 2 L', 'Escolha o sabor na observação.', 1290, null, 2);
  perform pg_temp.sugere(c, c4);

  -- Espetinho do Cerrado -------------------------------------------------
  perform pg_temp.loja(espeto, ori, 'Churrasco', 'Espetinho do Cerrado', 'Av. Brasil, 520 · Campo Formoso', -48.3070, -17.0430, 2000, 30,
                       'espetinho-brasa.jpg', 'logo-espetinho.png', 4.8, '00:00', '23:59');
  c := pg_temp.cat(espeto, 'Espetinhos', 1);
  perform pg_temp.prod(espeto, c, 'Espetinho de picanha', '150 g de picanha na brasa.', 1490, 'espetinho-prato', 1);
  perform pg_temp.prod(espeto, c, 'Espetinho de frango com bacon', 'Coxa de frango enrolada no bacon.', 990, 'espetinhos-mesa', 2);
  perform pg_temp.prod(espeto, c, 'Espetinho de linguiça', 'Linguiça toscana na brasa.', 890, 'espetinho-brasa', 3);
  perform pg_temp.prod(espeto, c, 'Espetinho de queijo coalho', 'Com melaço ou orégano.', 890, 'espetinhos-mesa', 4);
  perform pg_temp.grupo_cat(c, 'Acompanhamento', 0, 2, 'Farofa:300|Vinagrete:300|Mandioca cozida:600');
  c2 := pg_temp.cat(espeto, 'Pratos na brasa', 2);
  p := pg_temp.prod(espeto, c2, 'Picanha fatiada (400 g)', 'Com arroz, feijão tropeiro, vinagrete e farofa. Serve 2.', 7990, 'picanha-fatiada', 1, 8990);
  perform pg_temp.grupo(p, 'Ponto da carne', 1, 1, 'Mal passada|Ao ponto|Bem passada');
  perform pg_temp.prod(espeto, c2, 'Costela no bafo (500 g)', 'Costela bovina 12 horas no fogo, com mandioca.', 6990, 'costela', 2);
  p := pg_temp.prod(espeto, c2, 'Bife ancho na chapa', '300 g com batata rústica.', 5990, 'bife-chapa', 3);
  perform pg_temp.grupo(p, 'Ponto da carne', 1, 1, 'Mal passada|Ao ponto|Bem passada');
  c3 := pg_temp.cat(espeto, 'Bebidas', 3);
  perform pg_temp.adulto(pg_temp.prod(espeto, c3, 'Cerveja 600 ml', 'Bem gelada.', 1290, 'cerveja-copo', 1));
  perform pg_temp.prod(espeto, c3, 'Refrigerante 2 L', null, 1290, null, 2);
  perform pg_temp.sugere(c, c3);

  -- Doce Encanto Confeitaria ---------------------------------------------
  perform pg_temp.loja(doce, ori, 'Doces', 'Doce Encanto Confeitaria', 'Rua 7, 15 · Centro', -48.2957, -17.0342, 1500, 20,
                       'bolo-frutas.jpg', 'logo-doce-encanto.png', 4.9, '00:00', '23:59');
  c := pg_temp.cat(doce, 'Bolos', 1);
  p := pg_temp.prod(doce, c, 'Bolo de chocolate com brigadeiro', 'Massa fofinha, recheio e cobertura de brigadeiro.', 7990, 'bolo-chocolate', 1);
  perform pg_temp.grupo(p, 'Tamanho', 1, 1, 'Pequeno (10 fatias)|Médio (20 fatias):4000|Grande (30 fatias):7500');
  perform pg_temp.grupo(p, 'Escrever no bolo?', 0, 1, 'Sim, escrevo na observação:500', 2);
  p := pg_temp.prod(doce, c, 'Bolo de frutas vermelhas', 'Chantilly, amora e mirtilo.', 8990, 'bolo-frutas', 2);
  perform pg_temp.grupo(p, 'Tamanho', 1, 1, 'Pequeno (10 fatias)|Médio (20 fatias):4000|Grande (30 fatias):7500');
  perform pg_temp.prod(doce, c, 'Bolo de aniversário colorido', 'Massa colorida com granulado. Pedir com 1 dia de antecedência.', 11990, 'bolo-festa', 3);
  c2 := pg_temp.cat(doce, 'Fatias e docinhos', 2);
  perform pg_temp.prod(doce, c2, 'Fatia de torta de framboesa', 'Massa amanteigada, creme e framboesa.', 1490, 'fatia-torta', 1);
  perform pg_temp.prod(doce, c2, 'Brownie com nozes', 'Pedaço generoso, casquinha crocante.', 990, 'brownie', 2, 1290);
  perform pg_temp.prod(doce, c2, 'Cupcakes (4 un.)', 'Baunilha com cobertura de chantilly.', 2290, 'cupcakes', 3);
  perform pg_temp.prod(doce, c2, 'Donuts (3 un.)', 'Cobertura de chocolate e confeitos.', 1890, 'donuts', 4);
  perform pg_temp.prod(doce, c2, 'Cookies (6 un.)', 'Com gotas de chocolate.', 1690, 'cookies', 5);
  perform pg_temp.prod(doce, c2, 'Pote de morango com creme', 'Camadas de creme de leite ninho e morango.', 1590, 'pote-morango', 6);
  c3 := pg_temp.cat(doce, 'Cafés', 3);
  perform pg_temp.prod(doce, c3, 'Cappuccino', 'Feito na máquina, 300 ml.', 990, 'cafe-latte', 1);
  perform pg_temp.sugere(c2, c3);
  update public.stores set app_featured = true where id = doce;

  -- Padaria Pão Nosso (abre 6h, fecha 20h30: à noite aparece como fechada) --
  perform pg_temp.loja(padaria, ori, 'Padaria', 'Padaria Pão Nosso', 'Praça da Matriz, 32 · Centro', -48.2965, -17.0334, 1000, 15,
                       'padaria-vitrine.jpg', 'logo-pao-nosso.png', 4.6, '06:00', '20:30');
  update public.stores set extra_segment_ids = array[(select id from public.segments where city_id = ori and name = 'Doces')] where id = padaria;
  c := pg_temp.cat(padaria, 'Pães', 1);
  perform pg_temp.kg(pg_temp.prod(padaria, c, 'Pão francês', 'Saindo do forno a cada hora.', 1890, 'paes', 1));
  perform pg_temp.prod(padaria, c, 'Croissant de manteiga', 'Folhado e crocante.', 790, 'croissant', 2);
  perform pg_temp.prod(padaria, c, 'Pão de queijo (10 un.)', 'Receita mineira, assado na hora.', 1290, null, 3);
  c2 := pg_temp.cat(padaria, 'Café da manhã', 2);
  p := pg_temp.prod(padaria, c2, 'Misto quente na chapa', 'Pão de forma, presunto e queijo.', 1190, 'sanduiche-chapa', 1);
  perform pg_temp.grupo(p, 'Quer acrescentar?', 0, 2, 'Ovo:250|Tomate:150|Requeijão:200');
  perform pg_temp.prod(padaria, c2, 'Torrada com ovo', 'Pão de fermentação natural, ovo e ervas.', 1590, 'torrada-ovo', 2);
  perform pg_temp.prod(padaria, c2, 'Torrada com abacate', 'Abacate amassado, ovo cozido e limão.', 1790, 'torrada-abacate', 3);
  perform pg_temp.prod(padaria, c2, 'Sanduíche natural', 'Pão integral, frango, cenoura e alface.', 1390, 'sanduiche-natural', 4);
  perform pg_temp.prod(padaria, c2, 'Panquecas com mel (3 un.)', 'Com banana e mel.', 1890, 'panquecas', 5);
  c3 := pg_temp.cat(padaria, 'Cafés', 3);
  p := pg_temp.prod(padaria, c3, 'Café com leite', 'Coado na hora.', 690, 'cafes', 1);
  perform pg_temp.grupo(p, 'Tamanho', 1, 1, 'Pequeno (200 ml)|Grande (400 ml):300');
  perform pg_temp.prod(padaria, c3, 'Cappuccino', 'Com canela.', 990, 'cafe-latte', 2);
  perform pg_temp.sugere(c2, c3);

  -- Gelato Mineiro (sorveteria) ------------------------------------------
  perform pg_temp.loja(gelato, ori, 'Sorvetes', 'Gelato Mineiro', 'Av. 7 de Setembro, 210 · Centro', -48.2978, -17.0313, 1200, 10,
                       'sorvetes-variados.jpg', 'logo-gelato.png', 4.8, '00:00', '23:59');
  c := pg_temp.cat(gelato, 'Sorvetes', 1);
  p := pg_temp.prod(gelato, c, 'Casquinha', 'Uma bola na casquinha crocante.', 790, 'sorvete-casquinha', 1);
  perform pg_temp.grupo(p, 'Sabor', 1, 1, 'Morango|Chocolate|Creme|Doce de leite|Limão');
  p := pg_temp.prod(gelato, c, 'Copo 2 bolas', 'Escolha até 2 sabores e uma cobertura.', 1490, 'sorvete-bolas', 2);
  perform pg_temp.grupo(p, 'Sabores', 1, 2, 'Morango|Chocolate|Creme|Doce de leite|Limão|Pistache:300');
  perform pg_temp.grupo(p, 'Cobertura', 0, 1, 'Chocolate|Caramelo|Morango', 2);
  p := pg_temp.prod(gelato, c, 'Pote 1,5 L', 'Para a família. Até 3 sabores.', 3990, 'sorvete-chocolate', 3, 4590);
  perform pg_temp.grupo(p, 'Sabores', 1, 3, 'Morango|Chocolate|Creme|Doce de leite|Flocos|Napolitano');
  c2 := pg_temp.cat(gelato, 'Taças e milk-shakes', 2);
  perform pg_temp.prod(gelato, c2, 'Taça brownie', 'Sorvete de creme, brownie, calda quente e chantilly.', 2490, 'sundae', 1);
  p := pg_temp.prod(gelato, c2, 'Milk-shake 500 ml', 'Batido na hora.', 1790, 'milkshake', 2);
  perform pg_temp.grupo(p, 'Sabor', 1, 1, 'Chocolate|Morango|Ovomaltine:300|Biscoito:300');
  perform pg_temp.prod(gelato, c2, 'Vitamina de frutas 500 ml', 'Banana, morango e mamão com leite.', 1390, 'vitaminas', 3);

  -- Adega do Ponto (bebidas, com produtos +18) ---------------------------
  perform pg_temp.loja(adega, ori, 'Bebidas', 'Adega do Ponto', 'Rua 3, 410 · Vila Nova', -48.2985, -17.0365, 2000, 10,
                       'chope.jpg', 'logo-adega.png', 4.5, '00:00', '23:59');
  c := pg_temp.cat(adega, 'Cervejas', 1);
  perform pg_temp.prod(adega, c, 'Cerveja pilsen 600 ml', 'Garrafa retornável, bem gelada.', 1090, 'cerveja-copo', 1);
  perform pg_temp.prod(adega, c, 'Cerveja lata 350 ml (12 un.)', 'Caixa fechada, gelada.', 4990, 'cerveja-caneca', 2, 5690);
  perform pg_temp.prod(adega, c, 'Chope artesanal 1 L', 'Growler da cervejaria local.', 3290, 'chope', 3);
  c2 := pg_temp.cat(adega, 'Vinhos e drinks', 2);
  perform pg_temp.prod(adega, c2, 'Vinho tinto seco 750 ml', 'Cabernet sauvignon chileno.', 5990, 'vinho-tinto', 1);
  perform pg_temp.prod(adega, c2, 'Vinho rosé 750 ml', 'Leve e frutado.', 4990, 'vinho-taca', 2);
  perform pg_temp.prod(adega, c2, 'Kit drinks (3 un.)', 'Caipirinha, gin tônica e aperol prontos para servir.', 4490, 'drinks', 3);
  update public.products set adults_only = true where category_id in (c, c2);
  c3 := pg_temp.cat(adega, 'Sem álcool', 3);
  perform pg_temp.prod(adega, c3, 'Refrigerante 2 L', 'Escolha o sabor na observação.', 1190, null, 1);
  perform pg_temp.prod(adega, c3, 'Suco de laranja 1 L', 'Integral.', 1290, 'suco-laranja-copo', 2);
  perform pg_temp.prod(adega, c3, 'Gelo em cubos 5 kg', null, 1490, null, 3);
  perform pg_temp.prod(adega, c3, 'Água com gás 500 ml', null, 450, null, 4);
  perform pg_temp.sugere(c, c3);

  -- Frango Crocante (lanches) --------------------------------------------
  perform pg_temp.loja(frango, ori, 'Lanches', 'Frango Crocante', 'Rua 9, 140 · Centro', -48.2951, -17.0356, 2000, 25,
                       'frango-frito-balde.jpg', 'logo-frango.png', 4.6, '00:00', '23:59');
  c := pg_temp.cat(frango, 'Baldes e porções', 1);
  p := pg_temp.prod(frango, c, 'Balde 12 pedaços', 'Frango empanado crocante. Serve 3 a 4 pessoas.', 6490, 'frango-frito-balde', 1, 7490);
  perform pg_temp.grupo(p, 'Molhos (até 2)', 0, 2, 'Barbecue|Mostarda e mel|Alho|Picante:200');
  p := pg_temp.prod(frango, c, 'Coxinhas da asa (8 un.)', 'Douradas e temperadas.', 3290, 'frango-coxa', 2);
  perform pg_temp.grupo(p, 'Molhos (até 2)', 0, 2, 'Barbecue|Mostarda e mel|Alho|Picante:200');
  perform pg_temp.prod(frango, c, 'Tiras de frango (10 un.)', 'Filé de peito empanado com molho da casa.', 2990, 'frango-tiras', 3);
  c2 := pg_temp.cat(frango, 'Sanduíches', 2);
  p := pg_temp.prod(frango, c2, 'Burger de frango crocante', 'Filé empanado, salada de repolho e maionese.', 2490, 'burger-frango', 1);
  perform pg_temp.grupo(p, 'Quer acrescentar?', 0, 3, 'Bacon:500|Cheddar:400|Picles:200');
  perform pg_temp.prod(frango, c2, 'Cachorro-quente duplo', 'Duas salsichas, purê, batata palha e molhos.', 1690, 'cachorro-quente', 2);
  c3 := pg_temp.cat(frango, 'Bebidas', 3);
  perform pg_temp.prod(frango, c3, 'Refrigerante lata 350 ml', null, 690, null, 1);
  perform pg_temp.prod(frango, c3, 'Suco de laranja 500 ml', 'Natural.', 890, 'suco-laranja-copo', 2);
  perform pg_temp.sugere(c, c3);
  perform pg_temp.sugere(c2, c3);
  -- Combo com produtos da loja (cadastro avançado)
  p := pg_temp.prod(frango, c, 'Combo família', 'Balde 12 pedaços + 2 burgers de frango. Sai mais barato que separado.', 9990, 'frango-frito-balde', 0, 11470);
  insert into public.product_components (product_id, component_id, quantity, position)
  select p, id, case when name like 'Burger%' then 2 else 1 end, position from public.products
  where store_id = frango and name in ('Balde 12 pedaços', 'Burger de frango crocante');

  -- Pet Amigo ------------------------------------------------------------
  perform pg_temp.loja(pet, ori, 'Pet', 'Pet Amigo', 'Rua 5, 210 · Centro', -48.2945, -17.0340, 0, 20,
                       'pet-cachorros.jpg', 'logo-pet.png', 4.7, '00:00', '23:59');
  c := pg_temp.cat(pet, 'Rações', 1);
  p := pg_temp.prod(pet, c, 'Ração cães adultos 15 kg', 'Sabor carne e cereais. Para todos os portes.', 15990, 'pet-racao', 1, 17990);
  p := pg_temp.prod(pet, c, 'Ração gatos adultos 10 kg', 'Sabor peixe, com controle de bolas de pelo.', 13990, 'pet-gato', 2);
  perform pg_temp.prod(pet, c, 'Ração filhotes 3 kg', 'Para cães até 12 meses.', 5990, 'pet-buldogue', 3);
  perform pg_temp.prod(pet, c, 'Sachê para gatos (12 un.)', 'Sabores sortidos.', 3490, 'pet-gato-2', 4);
  c2 := pg_temp.cat(pet, 'Higiene e acessórios', 2);
  perform pg_temp.prod(pet, c2, 'Areia higiênica 4 kg', 'Grãos finos, controla o cheiro.', 2290, null, 1);
  perform pg_temp.prod(pet, c2, 'Tapete higiênico (30 un.)', '60 x 60 cm.', 4990, null, 2);
  p := pg_temp.prod(pet, c2, 'Coleira ajustável', 'Nylon resistente.', 2990, 'pet-cachorro', 3);
  perform pg_temp.grupo(p, 'Tamanho', 1, 1, 'P|M|G:500');
  perform pg_temp.grupo(p, 'Cor', 1, 1, 'Azul|Vermelha|Preta', 2);
  perform pg_temp.prod(pet, c2, 'Petisco para cães (500 g)', 'Bifinhos sabor carne.', 2490, null, 4);

  -- Hortifrúti da Roça (mercado, com código de barras e venda por kg) ---
  perform pg_temp.loja(roca, ori, 'Mercado', 'Hortifrúti da Roça', 'Rua 2, 77 · Vila Nova', -48.2895, -17.0290, 2000, 20,
                       'hortifruti.jpg', 'logo-roca.png', 4.6, '00:00', '23:59');
  update public.stores set free_delivery_above_cents = 8000 where id = roca;
  c := pg_temp.cat(roca, 'Frutas', 1);
  perform pg_temp.kg(pg_temp.prod(roca, c, 'Maçã gala', 'Selecionada.', 990, 'maca', 1));
  perform pg_temp.kg(pg_temp.prod(roca, c, 'Banana prata', 'Do produtor da região.', 590, 'frutas-cesta', 2));
  perform pg_temp.kg(pg_temp.prod(roca, c, 'Mamão formosa', 'Maduro para hoje ou amanhã (escreva na observação).', 690, 'frutas', 3));
  perform pg_temp.prod(roca, c, 'Cesta de frutas da estação', 'Cerca de 4 kg com 6 tipos de fruta.', 4990, 'frutas-cesta', 4, 5990);
  c2 := pg_temp.cat(roca, 'Verduras e legumes', 2);
  perform pg_temp.prod(roca, c2, 'Kit salada (alface, tomate e cebola)', 'Para 4 pessoas.', 1290, 'salada-verde', 1);
  perform pg_temp.prod(roca, c2, 'Cesta de legumes', 'Cenoura, abobrinha, chuchu, batata e beterraba.', 2990, 'hortifruti', 2);
  c3 := pg_temp.cat(roca, 'Mercearia', 3);
  perform pg_temp.barras(pg_temp.prod(roca, c3, 'Arroz tipo 1 5 kg', 'Grão longo fino.', 2790, 'arroz', 1), '7891234567895');
  perform pg_temp.barras(pg_temp.prod(roca, c3, 'Feijão carioca 1 kg', 'Novo.', 890, null, 2), '7891234567901');
  perform pg_temp.barras(pg_temp.prod(roca, c3, 'Suco de laranja integral 1 L', 'Sem açúcar.', 1190, 'suco-laranja', 3), '7891234567918');

  -- Verde Vida Saladas (saudável) ----------------------------------------
  perform pg_temp.loja(verde, ori, 'Saudável', 'Verde Vida Saladas', 'Av. Brasil, 88 · Centro', -48.2970, -17.0322, 1800, 20,
                       'salada-bowl.jpg', 'logo-verde-vida.png', 4.8, '00:00', '23:59');
  update public.stores set cashback_bp = 500 where id = verde;
  c := pg_temp.cat(verde, 'Monte sua salada', 1);
  p := pg_temp.prod(verde, c, 'Salada montada', 'Escolha a base, a proteína e até 4 complementos.', 2690, 'salada-bowl', 1);
  perform pg_temp.grupo(p, 'Base', 1, 1, 'Mix de folhas|Arroz integral|Quinoa:300', 1);
  perform pg_temp.grupo(p, 'Proteína', 1, 1, 'Frango grelhado|Ovo cozido|Salmão:900|Tofu', 2);
  perform pg_temp.grupo(p, 'Complementos (até 4)', 0, 4, 'Tomate cereja|Grão-de-bico|Abacate:300|Cenoura|Milho|Pepino', 3);
  perform pg_temp.grupo(p, 'Molho', 1, 1, 'Mostarda e mel|Iogurte|Azeite e limão', 4);
  c2 := pg_temp.cat(verde, 'Bowls prontos', 2);
  perform pg_temp.prod(verde, c2, 'Bowl de salmão', 'Salmão, arroz, ovo, milho e repolho roxo.', 3890, 'poke', 1);
  perform pg_temp.prod(verde, c2, 'Bowl proteico', 'Ovo, abacate, espinafre e quinoa.', 3290, 'bowl-ovos', 2);
  perform pg_temp.prod(verde, c2, 'Bowl de quinoa e legumes', 'Vegano. Quinoa, legumes assados e tomate.', 2990, 'bowl-quinoa', 3);
  perform pg_temp.prod(verde, c2, 'Salada Caesar', 'Alface, frango, parmesão e croutons.', 2790, 'salada-caesar', 4);
  c3 := pg_temp.cat(verde, 'Sucos', 3);
  perform pg_temp.prod(verde, c3, 'Suco verde 500 ml', 'Couve, limão, gengibre e maçã.', 1190, 'vitaminas', 1);
  perform pg_temp.prod(verde, c3, 'Suco de laranja 500 ml', 'Natural.', 990, 'suco-laranja-copo', 2);
  perform pg_temp.sugere(c, c3);

  -- =====================================================================
  -- ORIZONA: cardápios das lojas antigas completados (os 2 produtos antigos ficam como estão)
  -- =====================================================================
  -- Burger da Praça
  c := pg_temp.cat(burger, 'Hambúrgueres', 2);
  perform pg_temp.prod(burger, c, 'Cheddar bacon', 'Blend de 150 g, cheddar cremoso e bacon.', 2990, 'burger-cheddar', 1);
  perform pg_temp.prod(burger, c, 'Clássico salada', 'Blend de 150 g, queijo, alface, tomate e cebola roxa.', 2690, 'burger-classico', 2);
  perform pg_temp.prod(burger, c, 'Monstro triplo', 'Três carnes, três queijos e molho da casa.', 3990, 'burger-alto', 3, 4590);
  perform pg_temp.prod(burger, c, 'Gourmet da praça', 'Pão brioche, blend de costela, rúcula e queijo brie.', 3490, 'burger-gourmet', 4);
  perform pg_temp.grupo_cat(c, 'Ponto da carne', 1, 1, 'Ao ponto|Bem passada');
  perform pg_temp.grupo_cat(c, 'Turbine', 0, 4, 'Bacon:500|Cheddar:400|Ovo:250|Carne extra:900', 2);
  c2 := pg_temp.cat(burger, 'Combos', 3);
  p := pg_temp.prod(burger, c2, 'Combo burger + fritas + bebida', 'Qualquer burger da casa com fritas média e bebida.', 3990, 'burger-fritas', 1, 4590);
  perform pg_temp.grupo(p, 'Burger', 1, 1, 'Cheddar bacon|Clássico salada|Gourmet da praça:500');
  perform pg_temp.grupo(p, 'Bebida', 1, 1, 'Refrigerante lata|Suco natural:300', 2);
  perform pg_temp.prod(burger, c2, 'Combo casal', '2 burgers clássicos, fritas grande e refrigerante 1,5 L.', 6990, 'burger-batata', 2);
  c3 := pg_temp.cat(burger, 'Acompanhamentos', 4);
  p := pg_temp.prod(burger, c3, 'Batata frita', 'Crocante, com sal.', 1290, 'batata-frita', 1);
  perform pg_temp.grupo(p, 'Tamanho', 1, 1, 'Média|Grande:600');
  perform pg_temp.prod(burger, c3, 'Batata com cheddar e bacon', 'Porção grande.', 2290, 'fritas-e-carne', 2);
  c4 := pg_temp.cat(burger, 'Bebidas', 5);
  perform pg_temp.prod(burger, c4, 'Refrigerante lata 350 ml', null, 690, null, 1);
  perform pg_temp.prod(burger, c4, 'Suco de manga 500 ml', 'Natural.', 990, 'suco-manga', 2);
  perform pg_temp.prod(burger, c4, 'Milk-shake de chocolate', '400 ml.', 1590, 'milkshake', 3);
  perform pg_temp.sugere(c, c3);

  -- Pizzaria Bella Orizona
  c := pg_temp.cat(bella, 'Pizzas tradicionais', 2);
  perform pg_temp.prod(bella, c, 'Calabresa', 'Calabresa, cebola e azeitona.', 4490, 'pizza-calabresa', 1);
  perform pg_temp.prod(bella, c, 'Marguerita', 'Muçarela, tomate e manjericão.', 4290, 'pizza-napolitana', 2);
  perform pg_temp.prod(bella, c, 'Portuguesa', 'Presunto, ovo, cebola, ervilha e muçarela.', 4790, 'pizza-portuguesa', 3);
  perform pg_temp.prod(bella, c, 'Frango com catupiry', 'Frango desfiado e catupiry.', 4690, 'pizza-forno', 4, 5290);
  perform pg_temp.prod(bella, c, 'Quatro queijos', 'Muçarela, provolone, parmesão e catupiry.', 4990, 'pizza-quatro-queijos', 5);
  perform pg_temp.prod(bella, c, 'Pepperoni', 'Muçarela e pepperoni.', 5190, 'pizza-pepperoni', 6);
  perform pg_temp.grupo_cat(c, 'Tamanho', 1, 1, 'Média (6 fatias)|Grande (8 fatias):1000|Família (12 fatias):2200');
  perform pg_temp.grupo_cat(c, 'Borda recheada', 0, 1, 'Catupiry:800|Cheddar:800|Chocolate:900', 2);
  c2 := pg_temp.cat(bella, 'Pizzas doces', 3);
  perform pg_temp.prod(bella, c2, 'Chocolate com morango', 'Chocolate ao leite e morango fresco.', 4290, 'pizza-fatias', 1);
  c3 := pg_temp.cat(bella, 'Bebidas', 4);
  perform pg_temp.prod(bella, c3, 'Refrigerante 2 L', 'Escolha o sabor na observação.', 1290, null, 1);
  perform pg_temp.prod(bella, c3, 'Suco de laranja 1 L', 'Natural.', 1490, 'suco-laranja', 2);
  perform pg_temp.sugere(c, c3);

  -- Açaí do Cerrado
  c := pg_temp.cat(acai, 'Monte seu açaí', 2);
  p := pg_temp.prod(acai, c, 'Açaí no copo', 'Escolha o tamanho e até 5 complementos grátis.', 1490, 'acai-copo', 1);
  perform pg_temp.grupo(p, 'Tamanho', 1, 1, '300 ml|500 ml:600|700 ml:1100', 1);
  perform pg_temp.grupo(p, 'Complementos grátis (até 5)', 0, 5, 'Granola|Banana|Leite em pó|Paçoca|Morango|Leite condensado|Granulado', 2);
  perform pg_temp.grupo(p, 'Adicionais', 0, 3, 'Nutella:500|Kiwi:300|Bis picado:400', 3);
  c2 := pg_temp.cat(acai, 'Shakes e vitaminas', 3);
  perform pg_temp.prod(acai, c2, 'Shake de açaí 500 ml', 'Açaí batido com banana e leite.', 1690, 'acai-shake', 1);
  perform pg_temp.prod(acai, c2, 'Vitamina de frutas 500 ml', 'Banana, mamão e morango.', 1290, 'vitaminas', 2);
  perform pg_temp.prod(acai, c2, 'Milk-shake de Ovomaltine', '500 ml.', 1790, 'milkshake', 3);

  -- Mercadinho Bom Preço
  c := pg_temp.cat(mercado, 'Hortifrúti', 2);
  perform pg_temp.kg(pg_temp.prod(mercado, c, 'Maçã', 'Gala nacional.', 990, 'maca', 1));
  perform pg_temp.kg(pg_temp.prod(mercado, c, 'Frutas variadas', 'Laranja, limão e mamão (escolha na observação).', 690, 'frutas', 2));
  c2 := pg_temp.cat(mercado, 'Mercearia', 3);
  perform pg_temp.barras(pg_temp.prod(mercado, c2, 'Arroz tipo 1 5 kg', null, 2690, 'arroz', 1), '7890000000017');
  perform pg_temp.barras(pg_temp.prod(mercado, c2, 'Feijão carioca 1 kg', null, 850, null, 2), '7890000000024');
  perform pg_temp.prod(mercado, c2, 'Café torrado 500 g', null, 1890, 'cafes', 3);
  perform pg_temp.prod(mercado, c2, 'Pão de forma', 'Tradicional, 500 g.', 990, 'paes', 4);
  c3 := pg_temp.cat(mercado, 'Bebidas', 4);
  perform pg_temp.adulto(pg_temp.prod(mercado, c3, 'Cerveja lata 350 ml (6 un.)', null, 2690, 'cerveja-caneca', 1));
  perform pg_temp.prod(mercado, c3, 'Refrigerante 2 L', null, 1090, null, 2);

  -- Farmácia Saúde
  update public.stores set cover_url = '/demo/fotos/farmacia-caixas.jpg' where id = farmacia and cover_url is null;
  update public.products set photo_url = '/demo/fotos/remedios.jpg' where store_id = farmacia and photo_url is null and name like 'Kit%';
  c := pg_temp.cat(farmacia, 'Medicamentos sem receita', 2);
  perform pg_temp.prod(farmacia, c, 'Dipirona 500 mg (10 comp.)', 'Analgésico e antitérmico.', 690, 'cartela', 1);
  perform pg_temp.prod(farmacia, c, 'Paracetamol 750 mg (20 comp.)', 'Analgésico e antitérmico.', 1290, 'remedios', 2);
  perform pg_temp.prod(farmacia, c, 'Antiácido (6 envelopes)', 'Sabor limão.', 990, 'farmacia-caixas', 3);
  c2 := pg_temp.cat(farmacia, 'Higiene e beleza', 3);
  perform pg_temp.prod(farmacia, c2, 'Sabonete em barra (3 un.)', 'Hidratante.', 890, 'sabonete', 1);
  perform pg_temp.prod(farmacia, c2, 'Escova de dente macia', null, 790, null, 2);
  perform pg_temp.prod(farmacia, c2, 'Fralda infantil M (30 un.)', null, 4990, null, 3);

  -- =====================================================================
  -- LEOPOLDO DE BULHÕES: lojas antigas com foto, logo e cardápio completo
  -- =====================================================================
  update public.stores s set cover_url = '/demo/fotos/' || v.cover::text, logo_url = '/demo/fotos/' || v.logo, rating = v.rating
  from (values (l_lanche, 'burger-salada-2.jpg', 'logo-lanchonete-leopoldo.png', 4.6), (l_pizza, 'pizza-napolitana.jpg', 'logo-pizza-do-vale.png', 4.7),
               (l_acai, 'acai-copo.jpg', 'logo-acai-bulhoes.png', 4.8), (l_super, 'mercado.jpg', 'logo-super-leopoldo.png', 4.4),
               (l_gas, null, 'logo-gas-agua.png', 4.5)) as v (id, cover, logo, rating)
  where s.id = v.id and s.cover_url is null;
  perform pg_temp.horario(id, '00:00', '23:59') from public.stores where id in (l_lanche, l_pizza, l_acai, l_super, l_gas);
  -- Os 2 produtos de teste de cada loja ganham nome e foto de verdade (mesmo preço; o pedido guarda a cópia do nome)
  update public.products p set name = v.name, description = v.descr,
         photo_url = case when v.photo is null then null else '/demo/fotos/' || v.photo || '.jpg' end, original_price_cents = v.orig
  from (values
    (l_lanche, 'Combo clássico', 'Combo X-Burger + bebida', 'X-Burger com batata pequena e a bebida que você escolher.', 'burger-batata', 3990),
    (l_lanche, 'Item simples', 'X-Burger', 'Pão, carne de 120 g, queijo e molho da casa.', 'burger-classico', null),
    (l_pizza, 'Combo clássico', 'Pizza média + refrigerante', 'Pizza média de calabresa e refrigerante 1 L.', 'pizza-calabresa', 3990),
    (l_pizza, 'Item simples', 'Pizza brotinho de muçarela', 'Muçarela, tomate e orégano.', 'pizza-napolitana', null),
    (l_acai, 'Combo clássico', 'Açaí 500 ml + 3 complementos', 'Granola, banana e leite em pó.', 'acai-copo', 3990),
    (l_acai, 'Item simples', 'Açaí 300 ml puro', 'Monte do seu jeito.', 'acai-shake', null),
    (l_super, 'Combo clássico', 'Cesta básica pequena', 'Arroz, feijão, óleo, açúcar e café.', 'arroz', 3990),
    (l_super, 'Item simples', 'Suco de laranja 1 L', 'Integral.', 'suco-laranja', null),
    (l_gas, 'Combo clássico', 'Gás 13 kg + água 20 L', 'Os dois juntos, entrega só uma vez.', null, 3990),
    (l_gas, 'Item simples', 'Água mineral 10 L', 'Galão descartável.', null, null)
  ) as v (store, old, name, descr, photo, orig)
  where p.store_id = v.store and p.name = v.old;
  delete from public.option_groups g using public.products p
  where g.product_id = p.id and g.name = 'Escolha a bebida' and p.store_id in (l_acai, l_super, l_gas);

  c := pg_temp.cat(l_lanche, 'Lanches', 2);
  perform pg_temp.prod(l_lanche, c, 'X-Tudo', 'Carne, ovo, bacon, presunto, queijo, alface e tomate.', 2790, 'burger-salada-2', 1);
  perform pg_temp.prod(l_lanche, c, 'X-Bacon', 'Carne, bacon e queijo.', 2290, 'burger-cheddar', 2);
  perform pg_temp.prod(l_lanche, c, 'Cachorro-quente', 'Salsicha, purê, milho e batata palha.', 1390, 'cachorro-quente', 3);
  perform pg_temp.grupo_cat(c, 'Quer acrescentar?', 0, 3, 'Bacon:500|Cheddar:400|Ovo:250');
  c2 := pg_temp.cat(l_lanche, 'Porções e bebidas', 3);
  perform pg_temp.prod(l_lanche, c2, 'Batata frita', 'Porção média.', 1490, 'batata-frita', 1);
  perform pg_temp.prod(l_lanche, c2, 'Refrigerante lata', null, 600, null, 2);
  perform pg_temp.sugere(c, c2);

  c := pg_temp.cat(l_pizza, 'Pizzas', 2);
  perform pg_temp.prod(l_pizza, c, 'Calabresa', 'Calabresa, cebola e azeitona.', 4290, 'pizza-calabresa', 1);
  perform pg_temp.prod(l_pizza, c, 'Muçarela', 'Muçarela, tomate e orégano.', 3990, 'pizza-napolitana', 2);
  perform pg_temp.prod(l_pizza, c, 'Frango com catupiry', 'Frango desfiado e catupiry.', 4590, 'pizza-forno', 3);
  perform pg_temp.prod(l_pizza, c, 'Pepperoni', 'Muçarela e pepperoni.', 4990, 'pizza-pepperoni', 4);
  perform pg_temp.grupo_cat(c, 'Tamanho', 1, 1, 'Média|Grande:900|Família:2000');
  perform pg_temp.grupo_cat(c, 'Borda recheada', 0, 1, 'Catupiry:800|Cheddar:800', 2);

  c := pg_temp.cat(l_acai, 'Açaí', 2);
  p := pg_temp.prod(l_acai, c, 'Açaí no copo', 'Escolha o tamanho e os complementos.', 1390, 'acai-copo', 1);
  perform pg_temp.grupo(p, 'Tamanho', 1, 1, '300 ml|500 ml:600|700 ml:1000');
  perform pg_temp.grupo(p, 'Complementos (até 4)', 0, 4, 'Granola|Banana|Leite em pó|Leite condensado|Morango:200', 2);
  perform pg_temp.prod(l_acai, c, 'Shake de açaí', '500 ml.', 1590, 'acai-shake', 2);

  c := pg_temp.cat(l_super, 'Mercearia', 2);
  perform pg_temp.prod(l_super, c, 'Arroz tipo 1 5 kg', null, 2690, 'arroz', 1);
  perform pg_temp.prod(l_super, c, 'Café torrado 500 g', null, 1890, 'cafes', 2);
  perform pg_temp.prod(l_super, c, 'Pão de forma', null, 990, 'paes', 3);
  c2 := pg_temp.cat(l_super, 'Hortifrúti', 3);
  perform pg_temp.kg(pg_temp.prod(l_super, c2, 'Maçã', null, 990, 'maca', 1));
  perform pg_temp.prod(l_super, c2, 'Cesta de frutas', 'Cerca de 3 kg.', 3990, 'frutas-cesta', 2);

  c := pg_temp.cat(l_gas, 'Gás e água', 2);
  p := pg_temp.prod(l_gas, c, 'Gás de cozinha 13 kg', 'Entrega e instalação. Troca do botijão vazio.', 11500, null, 1);
  perform pg_temp.grupo(p, 'Tem botijão vazio para trocar?', 1, 1, 'Sim, tenho o vazio|Não, quero o botijão também:15000');
  perform pg_temp.prod(l_gas, c, 'Água mineral 20 L', 'Galão retornável.', 1400, null, 2);
  perform pg_temp.prod(l_gas, c, 'Água mineral 500 ml (12 un.)', 'Fardo.', 2290, null, 3);

  -- =====================================================================
  -- LEOPOLDO DE BULHÕES: lojas novas
  -- =====================================================================
  perform pg_temp.loja(l_temaki, leo, 'Japonesa', 'Temaki House', 'Rua 6, 45 · Centro', -48.7442, -16.6215, 3500, 40,
                       'sushi-rolls.jpg', 'logo-temaki.png', 4.8, '00:00', '23:59');
  c := pg_temp.cat(l_temaki, 'Temakis', 1);
  p := pg_temp.prod(l_temaki, c, 'Temaki de salmão', 'Salmão, cream cheese e cebolinha.', 2990, 'sushi-prato', 1);
  perform pg_temp.grupo(p, 'Versão', 1, 1, 'Cru|Grelhado|Hot (empanado):300');
  perform pg_temp.prod(l_temaki, c, 'Temaki de kani', 'Kani, pepino e maionese.', 2490, 'sushi-tabua', 2);
  c2 := pg_temp.cat(l_temaki, 'Combinados', 2);
  perform pg_temp.prod(l_temaki, c2, 'Combinado 24 peças', 'Hot roll, uramaki e hossomaki.', 7490, 'sushi-barca', 1, 8490);
  perform pg_temp.prod(l_temaki, c2, 'Yakisoba de frango', 'Individual.', 3490, 'yakisoba', 2);

  perform pg_temp.loja(l_vo, leo, 'Marmitas', 'Cozinha da Vó', 'Rua 10, 70 · Setor Sul', -48.7432, -16.6235, 1500, 25,
                       'arroz-carreteiro.jpg', 'logo-vo-lurdes.png', 4.9, '00:00', '23:59');
  c := pg_temp.cat(l_vo, 'Marmitas', 1);
  perform pg_temp.prod(l_vo, c, 'Marmita do dia', 'Arroz, feijão, carne do dia, farofa e salada.', 1890, 'prato-feito', 1);
  perform pg_temp.prod(l_vo, c, 'Arroz carreteiro', 'Com carne seca e linguiça.', 2090, 'arroz-carreteiro', 2);
  perform pg_temp.prod(l_vo, c, 'Frango ao curry', 'Com arroz branco.', 2190, 'frango-curry', 3);
  perform pg_temp.grupo_cat(c, 'Tamanho', 1, 1, 'Média|Grande:500');
  c2 := pg_temp.cat(l_vo, 'Bebidas', 2);
  perform pg_temp.prod(l_vo, c2, 'Suco natural 500 ml', 'Laranja ou maracujá (escreva na observação).', 800, 'suco-laranja-copo', 1);
  perform pg_temp.sugere(c, c2);

  perform pg_temp.loja(l_sorvete, leo, 'Sorvetes', 'Sorveteria Bulhões', 'Praça Central, 12 · Centro', -48.7436, -16.6208, 1000, 10,
                       'sorvete-casquinha.jpg', 'logo-sorveteria-bulhoes.png', 4.7, '00:00', '23:59');
  c := pg_temp.cat(l_sorvete, 'Sorvetes', 1);
  p := pg_temp.prod(l_sorvete, c, 'Copo 2 bolas', 'Escolha 2 sabores.', 1290, 'sorvete-bolas', 1);
  perform pg_temp.grupo(p, 'Sabores', 1, 2, 'Morango|Chocolate|Creme|Flocos|Coco');
  perform pg_temp.prod(l_sorvete, c, 'Pote 2 L', 'Napolitano.', 3490, 'sorvete-chocolate', 2);
  perform pg_temp.prod(l_sorvete, c, 'Milk-shake 400 ml', 'Chocolate.', 1490, 'milkshake', 3);
end $demo$;
