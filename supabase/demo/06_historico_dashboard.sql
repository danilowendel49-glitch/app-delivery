-- Demonstração: 12 semanas de movimento em Orizona, para o dashboard da cidade e o da rede terem o que mostrar
-- (gráfico do período anterior, mapa de calor, ranking das lojas, clientes novos, mais vendidos, notas).
-- Só pedidos já encerrados e até ontem: o Caixa do dia e os pedidos de hoje ficam como em 02/03.
-- Clientes novos fictícios (sem CPF, sem telefone real). Só para o projeto de demonstração.

insert into auth.users (instance_id, id, aud, role, phone, phone_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change,
  phone_change, phone_change_token, email_change_token_current, reauthentication_token)
select '00000000-0000-0000-0000-000000000000', ('a0000000-0000-0000-0000-0000000001' || lpad(k::text, 2, '0'))::uuid,
       'authenticated', 'authenticated', '55629000001' || lpad(k::text, 2, '0'), now(),
       '{"provider": "phone", "providers": ["phone"]}',
       jsonb_build_object('full_name', (array['Bruna', 'Carlos', 'Daniela', 'Eduardo', 'Fernanda', 'Gustavo', 'Helena', 'Igor', 'Juliana', 'Kaique',
         'Larissa', 'Mateus', 'Natália', 'Otávio', 'Patrícia', 'Rafael', 'Sabrina', 'Thiago', 'Vanessa', 'Wesley', 'Yasmin', 'Diego', 'Camila', 'Renato'])[k]
         || ' ' || (array['Souza', 'Lima', 'Alves', 'Costa', 'Rocha', 'Dias', 'Melo', 'Pires'])[1 + k % 8]),
       now(), now(), '', '', '', '', '', '', '', ''
from generate_series(1, 24) k
on conflict (id) do nothing;

do $$
declare
  orizona constant uuid := 'c0000000-0000-0000-0000-00000000000a';
  tz constant text := 'America/Sao_Paulo';
  first_day date := app.week_of(now()) - 84;
  last_day date := app.sp_day(now()) - 1;
  stores uuid[];
  weights int[] := array[]::int[];
  partners uuid[];
  hoods text[] := array['Centro', 'Centro', 'Campo Formoso', 'Campo Formoso', 'Vila Nova', 'Centro', 'Vila Nova', 'Campo Formoso'];
  pays public.payment_method[] := array['pix_online', 'pix_online', 'dinheiro_entrega', 'cartao_entrega', 'cartao_entrega', 'cartao_online', 'pix_online', 'dinheiro_entrega'];
  reasons text[] := array['Acabou um ingrediente', 'A loja não aceitou a tempo', 'Cliente desistiu', 'Endereço fora da área'];
  day date;
  dow int;
  n int;
  j int;
  k int;
  st uuid;
  cust uuid;
  hr int;
  at timestamptz;
  oid uuid;
  sub int;
  fee int;
  qty int;
  pr record;
  final public.order_status;
  prep int;
  ride int;
  seed float;
  pid uuid;
begin
  if exists (select 1 from public.orders where notes = 'demo-historico') then return; end if;
  perform app.as_server();
  update public.profiles set city_id = orizona where id::text like 'a0000000-0000-0000-0000-0000000001%';

  -- Lojas com produto, as que mais vendem aparecem mais vezes
  select array_agg(s.id order by s.name) into stores from public.stores s
   where s.city_id = orizona and s.status = 'ativa' and exists (select 1 from public.products p where p.store_id = s.id and p.price_cents > 0);
  select array_agg(case s.name when 'Burger da Praça' then 9 when 'Container' then 8 when 'Rústica' then 7 when 'Açaí do Cerrado' then 5
                              when 'Pizzaria Bella Orizona' then 4 else 2 end order by s.name)
    into weights from public.stores s where s.id = any (stores);
  select array_agg(p.id order by p.id) into partners from public.partners p where p.city_id = orizona and p.status = 'aprovado';

  perform setseed(0.42);
  day := first_day;
  while day <= last_day loop
    dow := extract(isodow from day)::int;          -- 1 = segunda ... 7 = domingo
    -- Mais pedido no fim de semana e crescendo ao longo das semanas
    n := round((4 + (day - first_day) / 12.0) * case dow when 5 then 1.6 when 6 then 1.9 when 7 then 1.7 when 1 then 0.7 else 1 end
               * (0.8 + random() * 0.4))::int;
    for j in 1..n loop
      -- Loja sorteada pelo peso
      k := 1 + floor(random() * (select sum(w) from unnest(weights) w))::int;
      for i in 1..array_length(stores, 1) loop
        k := k - weights[i];
        if k <= 0 then st := stores[i]; exit; end if;
      end loop;
      -- Horário: almoço (11–14h) ou janta (18–23h), mais à noite
      seed := random();
      hr := case when seed < 0.22 then 11 + floor(random() * 3)::int when seed < 0.3 then 15 + floor(random() * 3)::int
                 else 18 + floor(power(random(), 1.3) * 5)::int end;
      at := (day + make_time(hr, floor(random() * 60)::int, 0)) at time zone tz;
      -- Clientes da casa voltam; os novos entram aos poucos (cliente k só aparece depois da sua semana)
      k := 1 + floor(random() * least(24, 2 + (day - first_day) / 3.8))::int;
      cust := ('a0000000-0000-0000-0000-0000000001' || lpad(k::text, 2, '0'))::uuid;

      fee := (array[500, 600, 700, 800])[1 + floor(random() * 4)::int];
      final := case when random() < 0.045 then 'cancelado_loja' when random() < 0.02 then 'cancelado_cliente' else 'entregue' end;
      insert into public.orders (city_id, store_id, customer_id, partner_id, address_snapshot, type, status,
                                 subtotal_cents, delivery_fee_cents, total_cents, payment_method, notes, created_at, updated_at, cancel_reason)
      values (orizona, st, cust, case when final = 'entregue' then partners[1 + floor(random() * array_length(partners, 1))::int] end,
              jsonb_build_object('neighborhood', hoods[1 + floor(random() * 8)::int], 'street', 'Rua ' || (1 + floor(random() * 30)::int), 'number', (10 + floor(random() * 400)::int)::text),
              'entrega', final, 0, fee, fee, pays[1 + floor(random() * 8)::int], 'demo-historico', at, at,
              case when final <> 'entregue' then reasons[1 + floor(random() * 4)::int] end)
      returning id into oid;

      -- 1 a 3 produtos da loja (copiados no pedido, como na compra de verdade)
      sub := 0;
      for pr in select p.id, p.name, p.price_cents from public.products p where p.store_id = st and p.price_cents > 0
                order by random() limit 1 + floor(random() * 3)::int loop
        qty := 1 + floor(power(random(), 2) * 3)::int;
        insert into public.order_items (order_id, product_id, product_snapshot, quantity, unit_price_cents, total_cents)
        values (oid, pr.id, jsonb_build_object('name', pr.name), qty, pr.price_cents, pr.price_cents * qty);
        sub := sub + pr.price_cents * qty;
      end loop;
      update public.orders set subtotal_cents = sub, total_cents = sub + fee,
        commission_cents = round(sub * (select s.commission_bp from public.stores s where s.id = st) / 10000.0)::int
       where id = oid;

      -- Linha do tempo do pedido (para os tempos de aceite e de entrega)
      prep := 12 + floor(random() * 14)::int;
      ride := 8 + floor(random() * 16)::int;
      delete from public.order_events where order_id = oid;
      insert into public.order_events (order_id, status, at) values
        (oid, 'enviado_loja', at), (oid, 'aceito', at + make_interval(secs => 50 + floor(random() * 200)::int));
      if final = 'entregue' then
        insert into public.order_events (order_id, status, at) values
          (oid, 'em_preparo', at + interval '4 minutes'), (oid, 'pronto', at + make_interval(mins => prep)),
          (oid, 'coletado', at + make_interval(mins => prep + 3)), (oid, 'entregue', at + make_interval(mins => prep + 3 + ride));
        -- O que o entregador ganhou, como na entrega de verdade (o gatilho da carteira não roda no insert direto):
        -- sem isto a Carteira do app mostrava essas entregas por R$ 0,00 e sem km
        update public.orders set partner_amount_cents = fee, partner_km = 0.4 + (abs(hashtext(oid::text)) % 30) / 10.0
         where id = oid returning partner_id into pid;
        insert into public.wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, order_id, week, ref, created_at)
        values (orizona, 'parceiro', pid, 'entrega', fee, oid, app.week_of(at + make_interval(mins => prep + 3 + ride)), 'entrega:' || oid,
                at + make_interval(mins => prep + 3 + ride));
        if (select o.payment_method from public.orders o where o.id = oid) = 'dinheiro_entrega' then
          insert into public.wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, order_id, week, ref, created_at)
          select orizona, 'parceiro', pid, 'dinheiro_recebido', -o.total_cents, oid, app.week_of(at + make_interval(mins => prep + 3 + ride)),
                 'dinheiro:' || oid, at + make_interval(mins => prep + 3 + ride)
            from public.orders o where o.id = oid;
        end if;
        -- Um terço avalia; a maioria com 4 ou 5
        if random() < 0.33 then
          insert into public.reviews (city_id, order_id, store_id, customer_id, store_rating, partner_rating, comment, created_at)
          values (orizona, oid, st, cust, (array[5, 5, 5, 4, 4, 4, 3, 5, 2, 5])[1 + floor(random() * 10)::int],
                  (array[5, 5, 4, 5, 4])[1 + floor(random() * 5)::int], null, at + make_interval(mins => prep + ride + 40));
        end if;
      else
        insert into public.order_events (order_id, status, at) values (oid, final, at + interval '12 minutes');
      end if;
    end loop;
    day := day + 1;
  end loop;
end $$;
