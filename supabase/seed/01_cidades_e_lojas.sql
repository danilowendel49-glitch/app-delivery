-- Dados de TESTE (fictícios). Só para o ambiente local e de homologação. Nunca rodar em produção.
-- Telefones 55 62 90000-00xx; o código de login de todos é 123456 (supabase/config.jsonc, test_otp).

-- ---------------------------------------------------------------------------
-- Franquia e cidades (área aproximada: um retângulo em volta de cada cidade)
-- ---------------------------------------------------------------------------
insert into public.franchises (id, name) values
  ('10000000-0000-0000-0000-000000000001', 'Franquia Orizona e Leopoldo (teste)');

insert into public.cities (id, franchise_id, name, state, status, area) values
  ('c0000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001', 'Orizona', 'GO', 'ativa',
   extensions.st_multi(extensions.st_makeenvelope(-48.38, -17.11, -48.21, -16.95, 4326))::extensions.geography),
  ('c0000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001', 'Leopoldo de Bulhões', 'GO', 'ativa',
   extensions.st_multi(extensions.st_makeenvelope(-48.82, -16.70, -48.66, -16.54, 4326))::extensions.geography);

-- Ambiente de testes: o despacho automático (mais perto primeiro, até 2 entregas) fica ligado só em Orizona.
-- Fora do teste a chave nasce desligada, até a revisão trabalhista.
update public.cities set rules = rules || '{"auto_dispatch": 1}' where id = 'c0000000-0000-0000-0000-00000000000a';

-- ---------------------------------------------------------------------------
-- Pessoas de teste. O gatilho cria o perfil e o papel "cliente" de cada uma.
-- ---------------------------------------------------------------------------
with people (id, phone, name) as (values
  ('a0000000-0000-0000-0000-000000000001'::uuid, '5562900000001', 'Dono da Rede (teste)'),
  ('a0000000-0000-0000-0000-000000000002'::uuid, '5562900000002', 'Franqueado Orizona (teste)'),
  ('a0000000-0000-0000-0000-000000000003'::uuid, '5562900000003', 'Franqueado Leopoldo (teste)'),
  ('a0000000-0000-0000-0000-000000000004'::uuid, '5562900000004', 'Dono Burger Orizona (teste)'),
  ('a0000000-0000-0000-0000-000000000005'::uuid, '5562900000005', 'Dono Burger Leopoldo (teste)'),
  ('a0000000-0000-0000-0000-000000000006'::uuid, '5562900000006', 'Cliente Orizona (teste)'),
  ('a0000000-0000-0000-0000-000000000007'::uuid, '5562900000007', 'Cliente Leopoldo (teste)'),
  ('a0000000-0000-0000-0000-000000000008'::uuid, '5562900000008', 'Entregador Orizona (teste)'),
  ('a0000000-0000-0000-0000-000000000009'::uuid, '5562900000009', 'Entregador Leopoldo (teste)'),
  ('a0000000-0000-0000-0000-000000000010'::uuid, '5562900000010', 'Operador Orizona (teste)'),
  ('a0000000-0000-0000-0000-000000000011'::uuid, '5562900000011', 'Reuber Paiva (teste)'),
  ('a0000000-0000-0000-0000-000000000012'::uuid, '5562900000012', 'Carlos Eduardo (teste)'),
  ('a0000000-0000-0000-0000-000000000013'::uuid, '5562900000013', 'Marcos Lima (teste)'),
  ('a0000000-0000-0000-0000-000000000014'::uuid, '5562900000014', 'Dono Container (teste)'),
  ('a0000000-0000-0000-0000-000000000015'::uuid, '5562900000015', 'Dono Rústica (teste)')
)
insert into auth.users (
  instance_id, id, aud, role, phone, phone_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change,
  phone_change, phone_change_token, email_change_token_current, reauthentication_token
)
select '00000000-0000-0000-0000-000000000000', id, 'authenticated', 'authenticated', phone, now(),
       '{"provider": "phone", "providers": ["phone"]}', jsonb_build_object('full_name', name),
       now(), now(), '', '', '', '', '', '', '', ''
from people;

insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text, 'phone', jsonb_build_object('sub', u.id::text, 'phone', u.phone), now(), now(), now()
from auth.users u where u.phone like '55629000000%';

-- Cidade atual de cada um
update public.profiles set city_id = 'c0000000-0000-0000-0000-00000000000a'
  where id in ('a0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000004',
               'a0000000-0000-0000-0000-000000000006', 'a0000000-0000-0000-0000-000000000008',
               'a0000000-0000-0000-0000-000000000010', 'a0000000-0000-0000-0000-000000000011',
               'a0000000-0000-0000-0000-000000000012', 'a0000000-0000-0000-0000-000000000013',
               'a0000000-0000-0000-0000-000000000014', 'a0000000-0000-0000-0000-000000000015');
update public.profiles set city_id = 'c0000000-0000-0000-0000-00000000000b'
  where id in ('a0000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000005',
               'a0000000-0000-0000-0000-000000000007', 'a0000000-0000-0000-0000-000000000009');

-- ---------------------------------------------------------------------------
-- Segmentos, bairros e taxas
-- ---------------------------------------------------------------------------
insert into public.segments (city_id, name, icon, position)
select c.id, s.name, s.icon, s.pos
from public.cities c
cross join (values ('Lanches', 'burger', 1), ('Pizza', 'pizza', 2), ('Açaí', 'acai', 3),
                   ('Mercado', 'cart', 4), ('Farmácia', 'pill', 5), ('Gás e água', 'flame', 6)) as s (name, icon, pos);

insert into public.neighborhoods (city_id, name, delivery_fee_cents) values
  ('c0000000-0000-0000-0000-00000000000a', 'Centro', 500),
  ('c0000000-0000-0000-0000-00000000000a', 'Campo Formoso', 700),
  ('c0000000-0000-0000-0000-00000000000a', 'Vila Nova', 600),
  ('c0000000-0000-0000-0000-00000000000b', 'Centro', 500),
  ('c0000000-0000-0000-0000-00000000000b', 'Setor Sul', 650);

-- Centro aproximado de cada bairro (distância da entrega quando o endereço não tem pino)
update public.neighborhoods n set center = extensions.st_setsrid(extensions.st_makepoint(v.lng, v.lat), 4326)::extensions.geography
from (values
  ('c0000000-0000-0000-0000-00000000000a'::uuid, 'Centro', -48.2962, -17.0331),
  ('c0000000-0000-0000-0000-00000000000a'::uuid, 'Campo Formoso', -48.3090, -17.0440),
  ('c0000000-0000-0000-0000-00000000000a'::uuid, 'Vila Nova', -48.2890, -17.0270),
  ('c0000000-0000-0000-0000-00000000000b'::uuid, 'Centro', -48.7439, -16.6211),
  ('c0000000-0000-0000-0000-00000000000b'::uuid, 'Setor Sul', -48.7445, -16.6310)
) v (city, name, lng, lat)
where n.city_id = v.city and n.name = v.name;

insert into public.delivery_fee_rules (city_id, type) values
  ('c0000000-0000-0000-0000-00000000000a', 'bairro'),
  ('c0000000-0000-0000-0000-00000000000b', 'bairro');

-- ---------------------------------------------------------------------------
-- 5 lojas fictícias em cada cidade, mais as duas lojas do teste em Orizona (Container e Rústica).
-- Das lojas do teste só o nome é real: endereço, cardápio, preços e pessoas são fictícios.
-- ---------------------------------------------------------------------------
insert into public.stores (id, city_id, segment_id, name, address, location, min_order_cents, prep_minutes, commission_bp, status, is_open)
select s.id::uuid, s.city::uuid,
       (select id from public.segments g where g.city_id = s.city::uuid and g.name = s.segment),
       s.name, s.address,
       extensions.st_setsrid(extensions.st_makepoint(s.lng, s.lat), 4326)::extensions.geography,
       s.min_cents, s.prep, 800, 'ativa', true
from (values
  ('5a000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-00000000000a', 'Lanches', 'Burger da Praça (teste)', 'Praça da Matriz, 10 · Centro', -48.2962, -17.0331, 2000, 25),
  ('5a000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0000-00000000000a', 'Pizza', 'Pizzaria Bella Orizona (teste)', 'Rua 7, 120 · Centro', -48.2950, -17.0345, 3000, 40),
  ('5a000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-00000000000a', 'Açaí', 'Açaí do Cerrado (teste)', 'Av. 7 de Setembro, 46 · Centro', -48.2975, -17.0320, 1500, 15),
  ('5a000000-0000-0000-0000-000000000004', 'c0000000-0000-0000-0000-00000000000a', 'Mercado', 'Mercadinho Bom Preço (teste)', 'Rua 3, 300 · Vila Nova', -48.2990, -17.0360, 0, 20),
  ('5a000000-0000-0000-0000-000000000005', 'c0000000-0000-0000-0000-00000000000a', 'Farmácia', 'Farmácia Saúde (teste)', 'Rua 5, 55 · Centro', -48.2958, -17.0338, 0, 15),
  ('5a000000-0000-0000-0000-000000000006', 'c0000000-0000-0000-0000-00000000000a', 'Pizza', 'Container (teste)', 'Av. Brasil, 200 · Centro', -48.2968, -17.0326, 3000, 40),
  ('5a000000-0000-0000-0000-000000000007', 'c0000000-0000-0000-0000-00000000000a', 'Lanches', 'Rústica (teste)', 'Rua 9, 75 · Centro', -48.2955, -17.0352, 2000, 30),
  ('5b000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-00000000000b', 'Lanches', 'Lanchonete Leopoldo (teste)', 'Praça Central, 1 · Centro', -48.7439, -16.6211, 2000, 25),
  ('5b000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0000-00000000000b', 'Pizza', 'Pizza do Vale (teste)', 'Rua 2, 80 · Centro', -48.7445, -16.6220, 3000, 40),
  ('5b000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-00000000000b', 'Açaí', 'Açaí Bulhões (teste)', 'Rua 10, 15 · Setor Sul', -48.7430, -16.6230, 1500, 15),
  ('5b000000-0000-0000-0000-000000000004', 'c0000000-0000-0000-0000-00000000000b', 'Mercado', 'Supermercado Leopoldo (teste)', 'Av. Goiás, 400 · Centro', -48.7420, -16.6205, 0, 20),
  ('5b000000-0000-0000-0000-000000000005', 'c0000000-0000-0000-0000-00000000000b', 'Gás e água', 'Gás e Água Rápido (teste)', 'Rua 4, 9 · Setor Sul', -48.7450, -16.6240, 0, 15)
) as s (id, city, segment, name, address, lng, lat, min_cents, prep);

insert into public.store_hours (store_id, weekday, opens_at, closes_at)
select s.id, d, '18:00', '23:30' from public.stores s cross join generate_series(0, 6) as d;

-- Cardápio simples em cada loja: uma categoria, dois produtos, um grupo de complementos
insert into public.menu_categories (id, store_id, name, position)
select gen_random_uuid(), s.id, 'Mais pedidos', 1 from public.stores s;

insert into public.products (store_id, category_id, name, description, price_cents, position)
select s.id, mc.id, p.name, p.descr, p.price, p.pos
from public.stores s
join public.menu_categories mc on mc.store_id = s.id
cross join (values ('Combo clássico', 'Item de teste com complementos', 3490, 1),
                   ('Item simples', 'Item de teste sem complementos', 1200, 2)) as p (name, descr, price, pos);

insert into public.option_groups (id, product_id, name, min_choices, max_choices, required)
select gen_random_uuid(), p.id, 'Escolha a bebida', 1, 1, true from public.products p where p.name = 'Combo clássico';

insert into public.options (group_id, name, price_cents, position)
select g.id, o.name, o.price, o.pos from public.option_groups g
cross join (values ('Refrigerante lata', 0, 1), ('Suco natural', 300, 2)) as o (name, price, pos);

-- ---------------------------------------------------------------------------
-- Papéis
-- ---------------------------------------------------------------------------
insert into public.user_roles (profile_id, role, city_id, store_id, permissions) values
  ('a0000000-0000-0000-0000-000000000001', 'rede_admin', null, null, '{}'),
  ('a0000000-0000-0000-0000-000000000002', 'cidade_admin', 'c0000000-0000-0000-0000-00000000000a', null, '{}'),
  ('a0000000-0000-0000-0000-000000000003', 'cidade_admin', 'c0000000-0000-0000-0000-00000000000b', null, '{}'),
  ('a0000000-0000-0000-0000-000000000010', 'cidade_operador', 'c0000000-0000-0000-0000-00000000000a', null, '{pedidos}'),
  ('a0000000-0000-0000-0000-000000000004', 'loja_dono', 'c0000000-0000-0000-0000-00000000000a', '5a000000-0000-0000-0000-000000000001', '{}'),
  ('a0000000-0000-0000-0000-000000000005', 'loja_dono', 'c0000000-0000-0000-0000-00000000000b', '5b000000-0000-0000-0000-000000000001', '{}'),
  ('a0000000-0000-0000-0000-000000000014', 'loja_dono', 'c0000000-0000-0000-0000-00000000000a', '5a000000-0000-0000-0000-000000000006', '{}'),
  ('a0000000-0000-0000-0000-000000000015', 'loja_dono', 'c0000000-0000-0000-0000-00000000000a', '5a000000-0000-0000-0000-000000000007', '{}'),
  ('a0000000-0000-0000-0000-000000000008', 'parceiro', 'c0000000-0000-0000-0000-00000000000a', null, '{}'),
  ('a0000000-0000-0000-0000-000000000009', 'parceiro', 'c0000000-0000-0000-0000-00000000000b', null, '{}'),
  ('a0000000-0000-0000-0000-000000000011', 'parceiro', 'c0000000-0000-0000-0000-00000000000a', null, '{}'),
  ('a0000000-0000-0000-0000-000000000012', 'parceiro', 'c0000000-0000-0000-0000-00000000000a', null, '{}'),
  ('a0000000-0000-0000-0000-000000000013', 'parceiro', 'c0000000-0000-0000-0000-00000000000a', null, '{}');

insert into public.partners (id, city_id, vehicle, vehicle_model, plate, status, contract_accepted_at) values
  ('a0000000-0000-0000-0000-000000000008', 'c0000000-0000-0000-0000-00000000000a', 'moto', 'Honda CG', 'TST1A11', 'aprovado', now()),
  ('a0000000-0000-0000-0000-000000000009', 'c0000000-0000-0000-0000-00000000000b', 'moto', 'Honda Biz', 'TST2B22', 'aprovado', now()),
  ('a0000000-0000-0000-0000-000000000011', 'c0000000-0000-0000-0000-00000000000a', 'moto', 'Yamaha Factor', 'TST3C33', 'aprovado', now()),
  ('a0000000-0000-0000-0000-000000000012', 'c0000000-0000-0000-0000-00000000000a', 'moto', 'Honda Pop', 'TST4D44', 'aprovado', now()),
  ('a0000000-0000-0000-0000-000000000013', 'c0000000-0000-0000-0000-00000000000a', 'bicicleta', null, null, 'aprovado', now());

-- Metas dos entregadores de Orizona
insert into public.partner_goals (city_id, title, period, target, bonus_cents, until_time) values
  ('c0000000-0000-0000-0000-00000000000a', 'Meta de hoje', 'dia', 10, 2000, '23:00'),
  ('c0000000-0000-0000-0000-00000000000a', '50 entregas na semana', 'semana', 50, 5000, null);

-- ---------------------------------------------------------------------------
-- Um pedido em cada cidade (para os testes de isolamento)
-- ---------------------------------------------------------------------------
insert into public.orders (id, city_id, store_id, customer_id, type, status, subtotal_cents, delivery_fee_cents, total_cents, payment_method, address_snapshot)
values
  ('0d000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000000a', '5a000000-0000-0000-0000-000000000001',
   'a0000000-0000-0000-0000-000000000006', 'entrega', 'criado', 3490, 500, 3990, 'dinheiro_entrega',
   '{"street": "Av. 7 de Setembro", "number": "46", "neighborhood": "Centro"}'),
  ('0d000000-0000-0000-0000-00000000000b', 'c0000000-0000-0000-0000-00000000000b', '5b000000-0000-0000-0000-000000000001',
   'a0000000-0000-0000-0000-000000000007', 'entrega', 'criado', 3490, 500, 3990, 'dinheiro_entrega',
   '{"street": "Praça Central", "number": "1", "neighborhood": "Centro"}');

insert into public.order_items (order_id, product_snapshot, quantity, options_snapshot, unit_price_cents, total_cents)
select o.id, '{"name": "Combo clássico"}', 1, '[{"group": "Escolha a bebida", "name": "Refrigerante lata", "price_cents": 0}]', 3490, 3490
from public.orders o;

insert into public.coupons (city_id, code, type, value) values
  ('c0000000-0000-0000-0000-00000000000a', 'BEMVINDO', 'valor', 500),
  ('c0000000-0000-0000-0000-00000000000b', 'BEMVINDO', 'valor', 500);

-- Cupom e destaque de preço para a vitrine
update public.products set original_price_cents = 4800 where name = 'Combo clássico';
