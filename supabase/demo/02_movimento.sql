-- Demonstração: movimento de duas semanas em Orizona (pedidos entregues, alguns cancelados,
-- dois pedidos acontecendo agora), lojas abertas de dia e as promoções da etapa 9 ligadas.
-- Só para o projeto de demonstração (nunca no projeto de verdade).

-- Mais clientes fictícios em Orizona
with people (id, phone, name) as (values
  ('a0000000-0000-0000-0000-000000000020'::uuid, '5562900000020', 'Mariana Alves (teste)'),
  ('a0000000-0000-0000-0000-000000000021'::uuid, '5562900000021', 'João Pedro Lima (teste)'),
  ('a0000000-0000-0000-0000-000000000022'::uuid, '5562900000022', 'Ana Clara Rocha (teste)'),
  ('a0000000-0000-0000-0000-000000000023'::uuid, '5562900000023', 'Lucas Ferreira (teste)')
)
insert into auth.users (instance_id, id, aud, role, phone, phone_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change,
  phone_change, phone_change_token, email_change_token_current, reauthentication_token)
select '00000000-0000-0000-0000-000000000000', id, 'authenticated', 'authenticated', phone, now(),
       '{"provider": "phone", "providers": ["phone"]}', jsonb_build_object('full_name', name),
       now(), now(), '', '', '', '', '', '', '', ''
from people
on conflict (id) do nothing;

do $$
declare
  orizona constant uuid := 'c0000000-0000-0000-0000-00000000000a';
  burger constant uuid := '5a000000-0000-0000-0000-000000000001';
  acai constant uuid := '5a000000-0000-0000-0000-000000000003';
  owner constant uuid := 'a0000000-0000-0000-0000-000000000004';
  franq constant uuid := 'a0000000-0000-0000-0000-000000000002';
  customers uuid[] := array['a0000000-0000-0000-0000-000000000006', 'a0000000-0000-0000-0000-000000000020',
    'a0000000-0000-0000-0000-000000000021', 'a0000000-0000-0000-0000-000000000022', 'a0000000-0000-0000-0000-000000000023']::uuid[];
  partners uuid[] := array['a0000000-0000-0000-0000-000000000008', 'a0000000-0000-0000-0000-000000000011',
    'a0000000-0000-0000-0000-000000000012']::uuid[];
  hoods text[] := array['Centro', 'Campo Formoso', 'Vila Nova', 'Centro', 'Campo Formoso'];
  pays text[] := array['dinheiro_entrega', 'cartao_entrega', 'pix_online', 'cartao_entrega', 'pix_online', 'dinheiro_entrega'];
  i int;
  cust uuid;
  st uuid;
  pay text;
  items jsonb;
  o uuid;
  dcode text;
  days int;
  shift interval;
begin
  if exists (select 1 from public.orders where notes = 'demo') then return; end if;

  -- Nomes, consentimento e endereço de cada cliente
  perform app.as_server();
  update public.profiles set full_name = 'Karoline Souza', cpf = '52998224725' where id = customers[1];
  update public.profiles set full_name = replace(full_name, ' (teste)', ''), cpf = '52998224725'
    where id = any (customers[2:5]);
  update public.profiles set city_id = orizona, marketing_consent = true where id = any (customers);
  update public.profiles set referral_code = 'KAROL10' where id = customers[1];
  update public.profiles set full_name = 'Gabriel Rocha' where id = partners[1];
  update public.partners set pix_key = 'pix-' || right(id::text, 2) where city_id = orizona;
  -- cada endereço com ponto no mapa, perto do centro do bairro (o cliente vê o pino no pagamento)
  insert into public.addresses (profile_id, city_id, neighborhood_id, street, number, reference, location, pin_source)
  select c, orizona, n.id, 'Rua ' || (k * 3 + 2), (k * 17 + 10)::text, 'casa ' || (k + 1),
    extensions.st_setsrid(extensions.st_makepoint(app.lng(n.center) + k * 0.0007, app.lat(n.center) - k * 0.0005), 4326)::extensions.geography, 'mapa'
  from unnest(customers) with ordinality as t (c, k)
  join public.neighborhoods n on n.city_id = orizona and n.name = coalesce(hoods[k], 'Centro')
  where not exists (select 1 from public.addresses a where a.profile_id = c);

  -- A loja de teste também cuida do Açaí (o painel da loja troca entre as duas)
  insert into public.user_roles (profile_id, role, city_id, store_id, permissions)
  select owner, 'loja_dono', orizona, acai, '{}'
  where not exists (select 1 from public.user_roles where profile_id = owner and store_id = acai);

  -- Para fazer os pedidos, as lojas ficam abertas o dia todo; no fim, horário de demonstração
  delete from public.store_hours where store_id in (select id from public.stores where city_id = orizona);
  insert into public.store_hours (store_id, weekday, opens_at, closes_at)
  select s.id, d, '00:00', '00:00' from public.stores s cross join generate_series(0, 6) d where s.city_id = orizona;
  update public.stores set cashback_bp = 500 where id = burger;

  for i in 1..22 loop
    cust := customers[1 + (i % 5)];
    st := case when i % 3 = 0 then acai else burger end;
    pay := pays[1 + (i % 6)];
    items := case when i % 2 = 0
      then (select jsonb_build_array(jsonb_build_object('product_id', p.id, 'quantity', 2 + (i % 3)))
            from public.products p where p.store_id = st and p.name = 'Item simples')
      else (select jsonb_build_array(jsonb_build_object('product_id', p.id, 'quantity', 1,
              'selection', jsonb_build_object(g.id::text, jsonb_build_array(op.id::text))))
            from public.products p join public.option_groups g on g.product_id = p.id
            join public.options op on op.group_id = g.id and op.name = case when i % 4 = 1 then 'Suco natural' else 'Refrigerante lata' end
            where p.store_id = st and p.name = 'Combo clássico') end;

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', cust, 'role', 'authenticated')::text, true);
    o := (public.place_order(st, 'entrega', (select a.id from public.addresses a where a.profile_id = cust limit 1),
            items, pay::public.payment_method, null, null, 'demo') ->> 'order_id')::uuid;
    -- o código de entrega só o cliente enxerga: ele mesmo lê, como no app
    dcode := public.my_order_code(o);
    perform set_config('role', 'postgres', true);

    if pay = 'pix_online' then
      update public.payments set gateway_id = 'sim_demo_' || i where order_id = o;
      perform public.payment_event('sim_demo_' || i, 'PAYMENT_RECEIVED', (select amount_cents from public.payments where order_id = o));
    end if;

    -- Os dois últimos ficam acontecendo agora (um esperando a loja, outro em preparo)
    if i = 22 then continue; end if;
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
    perform public.store_accept_order(o);
    if i = 21 then perform set_config('role', 'postgres', true); continue; end if;

    if i in (7, 15) then
      perform public.store_cancel_order(o, 'Acabou um ingrediente');
    else
      perform set_config('request.jwt.claims', json_build_object('sub', franq, 'role', 'authenticated')::text, true);
      perform public.city_assign_partner(o, partners[1 + (i % 3)]);
      perform set_config('request.jwt.claims', json_build_object('sub', partners[1 + (i % 3)], 'role', 'authenticated')::text, true);
      perform public.partner_pickup_order(o);
      perform public.complete_order(o, dcode);
    end if;
    perform set_config('role', 'postgres', true);

    -- Espalha pelos últimos 13 dias, à noite, com tempos de entrega reais
    days := greatest(1, 13 - (i * 13 / 20));
    shift := now() - ((((now() at time zone 'America/Sao_Paulo')::date - days) + time '18:30'
      + make_interval(mins => (i * 37) % 240)) at time zone 'America/Sao_Paulo');
    update public.order_events e set at = e.at - shift - make_interval(mins => case e.status
        when 'entregue' then 0 when 'coletado' then 14 when 'pronto' then 16 when 'em_preparo' then 26 when 'aceito' then 27
        when 'cancelado_loja' then 20 else 30 end)
      where e.order_id = o;
    update public.orders set created_at = created_at - shift - interval '30 minutes', updated_at = updated_at - shift,
      partner_accepted_at = partner_accepted_at - shift - interval '27 minutes' where id = o;
    update public.payments set created_at = created_at - shift - interval '30 minutes' where order_id = o;
    update public.wallet_entries set created_at = created_at - shift, week = app.week_of(created_at - shift) where order_id = o;
  end loop;

  -- Lojas abertas das 8h às 23h (domingo das 10h), dentro do horário do app (para dar para pedir durante o dia)
  delete from public.store_hours where store_id in (select id from public.stores where city_id = orizona);
  insert into public.store_hours (store_id, weekday, opens_at, closes_at)
  select s.id, d, case when d = 0 then '10:00' else '08:00' end::time, '23:00' from public.stores s cross join generate_series(0, 6) d where s.city_id = orizona;

  -- Promoções da etapa 9
  insert into public.coupons (city_id, code, title, type, value, rules, valid_to)
  values (orizona, 'SEXTA10', '10% de desconto', 'percentual', 1000,
          '{"min_order_cents": 3000, "max_discount_cents": 1500, "show_in_app": true, "per_customer_limit": 3}', now() + interval '30 days');
  update public.coupons set title = 'R$ 5,00 no primeiro pedido', rules = rules || '{"first_order_only": true, "show_in_app": true}'
    where city_id = orizona and code = 'BEMVINDO';
  insert into public.banners (city_id, title, subtitle, cta_label, store_id, coupon_code, position)
  values (orizona, 'Só nesta semana', '10% de desconto em pedidos acima de R$ 30', 'Ver o Burger', burger, 'SEXTA10', 1),
         (orizona, 'Novidade', '5% de cashback no Burger da Praça', 'Pedir agora', burger, null, 2);
  insert into public.campaigns (city_id, title, trigger, channel, message, coupon_id, schedule)
  values (orizona, 'Sacola esquecida', 'carrinho', 'push', '{nome}, sua sacola da {loja} está te esperando! Use {cupom} e ganhe 10%.',
          (select id from public.coupons where code = 'SEXTA10' and city_id = orizona), '{"minutes": 20}'),
         (orizona, 'Saudade', 'sumido', 'whatsapp', 'Oi, {nome}! Faz tempo que você não pede. Hoje tem cupom {cupom} para você.',
          (select id from public.coupons where code = 'SEXTA10' and city_id = orizona), '{"days": 15}'),
         (orizona, 'Aviso geral', 'manual', 'push', 'Novidade em Orizona: agora tem cashback no app!', null, '{}');
  -- Inventário (fase 1): avaliações, cupom da loja, comissão do lançado e semana passada fechada
  insert into public.reviews (city_id, order_id, store_id, customer_id, store_rating, partner_rating, comment, store_reply, created_at)
  select o.city_id, o.id, o.store_id, o.customer_id,
         (array[5, 5, 4, 5, 3, 5, 4, 2])[1 + (row_number() over (order by o.created_at))::int % 8],
         (array[5, 4, 5, 5])[1 + (row_number() over (order by o.created_at))::int % 4],
         (array['Chegou quentinho e rápido!', 'Muito bom, recomendo.', null, 'Lanche caprichado.', 'Demorou um pouco, mas estava bom.',
                'O melhor da cidade.', 'Veio certinho.', 'Faltou o molho que pedi.'])[1 + (row_number() over (order by o.created_at))::int % 8],
         case when (row_number() over (order by o.created_at)) % 4 = 0 then 'Obrigado pelo carinho! Volte sempre.' end,
         o.created_at + interval '1 hour'
  from (select * from public.orders where city_id = orizona and status = 'entregue' order by created_at desc limit 24) o;
  insert into public.coupons (city_id, store_id, code, title, type, value, rules, valid_to)
  values (orizona, burger, 'BURGER5', 'R$ 5,00 no Burger', 'valor', 500, '{"min_order_cents": 4000, "per_customer_limit": 1}', now() + interval '20 days');
  update public.stores set launched_commission_bp = 500 where id = burger;
  insert into public.holidays (city_id, day, name) values (orizona, '2026-12-25', 'Natal'), (orizona, '2027-01-01', 'Ano Novo')
  on conflict do nothing;
  perform app.close_week(orizona, (app.week_of(now()) - 7)::date);
end $$;
