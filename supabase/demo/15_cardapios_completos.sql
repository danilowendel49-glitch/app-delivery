-- Demonstração: cardápios completos para testar tudo (pedido do Danilo, 30/12): fotos sem marca nos produtos que
-- estavam sem foto, adicionais e escolhas em todo produto em que faz sentido, sobremesas para vender junto e
-- "peça também" em todas as categorias e nos produtos principais. Só lojas da demonstração (5a... e 5b...).
-- Não apaga nada e não muda preço; pode rodar de novo sem duplicar (se já rodou, não faz nada).
-- Um bloco só, porque a ferramenta da nuvem roda um comando por vez.
do $demo$
declare
  r record;
  seg text;
  g uuid;
  sobremesa uuid;
begin
  if exists (select 1 from public.option_groups where name = 'Precisa de talheres?') then
    raise notice 'Cardápios completos já estão na demonstração; nada a fazer.';
    return;
  end if;
  perform app.as_server();

  execute $f$
    create function pg_temp.grupo(p_prod uuid, p_name text, p_min int, p_max int, p_opts text, p_pos int) returns void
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
    end $b$
  $f$;

  -- ---------------------------------------------------------------------------
  -- 1. Fotos sem marca para o que estava sem foto (e a capa do Gás e Água Rápido)
  -- ---------------------------------------------------------------------------
  update public.products p set photo_url = '/demo/fotos/' || v.photo || '.jpg'
  from (values ('Refrigerante lata%', 'refrigerante-gelo'), ('Refrigerante 2 L%', 'refrigerante-copo'), ('Refrigerante%', 'refrigerante-gelo'),
               ('Água com gás%', 'agua-com-gas'), ('Água sem gás%', 'agua-garrafa'), ('Água mineral 500%', 'agua-garrafa'),
               ('Água mineral 10 L%', 'agua-galao'), ('Água mineral 20 L%', 'agua-galao'), ('Gás 13 kg + água%', 'gas-e-agua'),
               ('Gás de cozinha%', 'gas-botijao'), ('Gelo%', 'gelo-copo'), ('Escova%', 'escovas'), ('Fralda%', 'bebe'),
               ('Protetor solar%', 'farmacia-caixas'), ('Feijão%', 'graos'), ('Pão de queijo%', 'pao-caseiro'),
               ('Areia%', 'pet-gato-arranhador'), ('Tapete%', 'pet-filhote'), ('Petisco%', 'pet-petisco')) as v (pattern, photo)
  where p.photo_url is null and p.name like v.pattern and p.store_id::text ~ '^5[ab]000000-';
  update public.stores set cover_url = '/demo/fotos/gas-e-agua.jpg' where id = '5b000000-0000-0000-0000-000000000005' and cover_url is null;

  -- ---------------------------------------------------------------------------
  -- 2. Sobremesas nas lojas de comida que não tinham doce (para o "peça também")
  -- ---------------------------------------------------------------------------
  for r in select s.id, s.name from public.stores s
           where s.id in ('5a000000-0000-0000-0000-000000000001', '5a000000-0000-0000-0000-000000000007', '5a000000-0000-0000-0000-000000000011',
                          '5a000000-0000-0000-0000-000000000012', '5a000000-0000-0000-0000-000000000013', '5a000000-0000-0000-0000-000000000018',
                          '5b000000-0000-0000-0000-000000000001', '5b000000-0000-0000-0000-000000000002', '5b000000-0000-0000-0000-000000000011',
                          '5b000000-0000-0000-0000-000000000012')
  loop
    insert into public.menu_categories (store_id, name, position)
    values (r.id, 'Sobremesas', (select coalesce(max(position), 0) + 1 from public.menu_categories where store_id = r.id))
    returning id into sobremesa;
    insert into public.products (store_id, category_id, name, description, price_cents, photo_url, position) values
      (r.id, sobremesa, 'Brownie de chocolate', 'Pedaço generoso, casquinha crocante.', 990, '/demo/fotos/brownie.jpg', 1),
      (r.id, sobremesa, 'Pote de morango com creme', 'Creme de leite ninho e morango, 250 ml.', 1290, '/demo/fotos/pote-morango.jpg', 2),
      (r.id, sobremesa, 'Taça de sorvete', 'Duas bolas com calda.', 1190, '/demo/fotos/sundae.jpg', 3);
    perform pg_temp.grupo(p.id, 'Calda', 1, 1, 'Chocolate|Caramelo|Morango', 1)
    from public.products p where p.category_id = sobremesa and p.name = 'Taça de sorvete';
  end loop;

  -- ---------------------------------------------------------------------------
  -- 3. Adicionais e escolhas em todo produto que ainda não tem nenhum (pelo tipo do produto e o ramo da loja)
  -- ---------------------------------------------------------------------------
  for r in
    select p.id, p.name, p.store_id, s.segment_id, mc.name as cat, g.name as seg
    from public.products p
    join public.stores s on s.id = p.store_id
    left join public.segments g on g.id = s.segment_id
    left join public.menu_categories mc on mc.id = p.category_id
    where p.store_id::text ~ '^5[ab]000000-'
      and p.pizza_size is null
      and not exists (select 1 from public.option_groups og where og.product_id = p.id)
      and not exists (select 1 from public.product_components pc where pc.product_id = p.id)
  loop
    seg := coalesce(r.seg, '');
    if r.name like 'Refrigerante%' then
      perform pg_temp.grupo(r.id, 'Sabor', 1, 1, 'Cola|Cola sem açúcar|Guaraná|Laranja|Limão', 1);
    elsif r.name ~* '^(suco|vitamina|shake|milk-shake|chá)' then
      perform pg_temp.grupo(r.id, 'Açúcar', 1, 1, 'Sem açúcar|Com açúcar|Com adoçante', 1);
      perform pg_temp.grupo(r.id, 'Gelo', 0, 1, 'Com gelo|Sem gelo', 2);
    elsif r.name ~* '^(café|cappuccino)' then
      perform pg_temp.grupo(r.id, 'Açúcar', 1, 1, 'Sem açúcar|Com açúcar|Com adoçante', 1);
      perform pg_temp.grupo(r.id, 'Quer acrescentar?', 0, 2, 'Chantilly:300|Canela|Leite vegetal:200', 2);
    elsif r.name ~* '^(água|gelo)' or r.cat in ('Sem álcool') then
      null; -- água e gelo vão sem escolha
    elsif r.name ~* '(cerveja|chope)' then
      perform pg_temp.grupo(r.id, 'Temperatura', 1, 1, 'Bem gelada|Natural', 1);
    elsif r.name ~* 'vinho|drinks' then
      perform pg_temp.grupo(r.id, 'Quer acrescentar?', 0, 2, 'Gelo em cubos 2 kg:600|Copos descartáveis (10 un.):400|Taças de plástico (4 un.):800', 1);
    elsif r.cat = 'Sobremesas' or seg = 'Doces' then
      perform pg_temp.grupo(r.id, 'Para presente?', 0, 2, 'Embalagem de presente:400|Cartão com mensagem (escreva na observação):300|Vela de aniversário:250', 1);
    elsif seg = 'Lanches' then
      perform pg_temp.grupo(r.id, 'Quer acrescentar?', 0, 4, 'Bacon:500|Cheddar:400|Ovo:250|Hambúrguer extra:900|Batata palha:200', 1);
      perform pg_temp.grupo(r.id, 'Tirar algum ingrediente?', 0, 3, 'Sem cebola|Sem tomate|Sem maionese|Sem alface', 2);
    elsif seg = 'Pizza' then
      perform pg_temp.grupo(r.id, 'Borda recheada', 0, 1, 'Catupiry:800|Cheddar:800|Chocolate:900', 1);
      perform pg_temp.grupo(r.id, 'Cortar em', 1, 1, '8 fatias|12 fatias (mais finas)|Não cortar', 2);
    elsif seg = 'Japonesa' then
      perform pg_temp.grupo(r.id, 'Molho', 0, 2, 'Shoyu tradicional|Shoyu light|Tarê:200|Molho agridoce:200', 1);
      perform pg_temp.grupo(r.id, 'Quer acrescentar?', 0, 3, 'Cream cheese extra:400|Gengibre|Wasabi|Gergelim', 2);
      perform pg_temp.grupo(r.id, 'Precisa de talheres?', 1, 1, 'Hashi|Garfo e faca|Não precisa', 3);
    elsif seg = 'Marmitas' then
      perform pg_temp.grupo(r.id, 'Quer acrescentar?', 0, 3, 'Ovo frito:250|Batata frita:500|Farofa extra:200|Salada extra:300', 1);
      perform pg_temp.grupo(r.id, 'Precisa de talheres?', 1, 1, 'Sim, mandar talheres|Não precisa', 2);
    elsif seg = 'Churrasco' then
      perform pg_temp.grupo(r.id, 'Acompanhamento', 0, 3, 'Farofa:300|Vinagrete:300|Mandioca cozida:600|Arroz:500', 1);
      perform pg_temp.grupo(r.id, 'Precisa de talheres?', 1, 1, 'Sim, mandar talheres|Não precisa', 2);
    elsif seg = 'Padaria' then
      perform pg_temp.grupo(r.id, 'Quer acrescentar?', 0, 3, 'Manteiga extra:150|Requeijão:200|Queijo:300|Presunto:300', 1);
    elsif seg = 'Sorvetes' then
      perform pg_temp.grupo(r.id, 'Cobertura', 0, 2, 'Chocolate|Caramelo|Morango|Leite condensado:200', 1);
      perform pg_temp.grupo(r.id, 'Quer acrescentar?', 0, 3, 'Granulado|Paçoca:200|Castanha:300|Chantilly:200', 2);
    elsif seg = 'Açaí' then
      perform pg_temp.grupo(r.id, 'Complementos grátis (até 3)', 0, 3, 'Granola|Banana|Leite em pó|Paçoca|Leite condensado', 1);
      perform pg_temp.grupo(r.id, 'Adicionais', 0, 3, 'Nutella:500|Morango:300|Kiwi:300', 2);
    elsif seg = 'Saudável' then
      perform pg_temp.grupo(r.id, 'Molho', 1, 1, 'Mostarda e mel|Iogurte|Azeite e limão|Sem molho', 1);
      perform pg_temp.grupo(r.id, 'Quer acrescentar?', 0, 3, 'Abacate:300|Ovo cozido:250|Castanhas:300|Grão-de-bico:200', 2);
    elsif seg = 'Mercado' and r.name ~* '(maçã|banana|mamão|frutas)' then
      perform pg_temp.grupo(r.id, 'Como prefere?', 1, 1, 'Maduras para hoje|Para amadurecer em casa', 1);
    elsif seg = 'Pet' and r.name ~* 'ração' then
      perform pg_temp.grupo(r.id, 'Quer acrescentar?', 0, 2, 'Pote de ração:1500|Petisco 100 g:800', 1);
    elsif seg = 'Gás e água' and r.name ~* 'gás' then
      perform pg_temp.grupo(r.id, 'Tem botijão vazio para trocar?', 1, 1, 'Sim, tenho o vazio|Não, quero o botijão também:15000', 1);
    end if;
  end loop;

  -- ---------------------------------------------------------------------------
  -- 4. "Peça também": toda categoria sem sugestão ganha até 4 produtos de outras categorias da loja
  --    (bebidas, acompanhamentos e sobremesas primeiro), e o 1º produto de cada categoria ganha 3 sugestões próprias.
  -- ---------------------------------------------------------------------------
  update public.menu_categories c set suggested_ids = s.ids
  from (
    select c2.id, (array_agg(p.id order by
              case when oc.name ~* '(bebida|suco|sem álcool|café)' then 0 when oc.name ~* '(acompanhamento|porç)' then 1
                   when oc.name ~* '(sobremesa|doce)' then 2 else 3 end, oc.position, p.position))[1:4] as ids
    from public.menu_categories c2
    join public.menu_categories oc on oc.store_id = c2.store_id and oc.id <> c2.id
    join public.products p on p.category_id = oc.id and p.active and p.pizza_size is null
    where c2.store_id::text ~ '^5[ab]000000-' and cardinality(c2.suggested_ids) = 0
    group by c2.id
  ) s
  where c.id = s.id;

  update public.products p set suggested_ids = s.ids
  from (
    select first.id, (array_agg(o.id order by
              case when oc.name ~* '(sobremesa|doce)' then 0 when oc.name ~* '(acompanhamento|porç)' then 1
                   when oc.name ~* '(bebida|suco|sem álcool|café)' then 2 else 3 end, o.position))[1:3] as ids
    from (select distinct on (category_id) id, category_id, store_id from public.products
          where store_id::text ~ '^5[ab]000000-' and pizza_size is null and category_id is not null
          order by category_id, position) first
    join public.products o on o.store_id = first.store_id and o.category_id <> first.category_id and o.active and o.pizza_size is null
    join public.menu_categories oc on oc.id = o.category_id
    group by first.id
  ) s
  where p.id = s.id and cardinality(p.suggested_ids) = 0;
end $demo$;
