-- Lote 3: regras de cupom (segmento, pagamento, entrega/retirada, horário), Bandeira 2, formas de pagamento por loja e CPF.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(38);
create or replace function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
end $$;
create or replace function pg_temp.logout() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

\set cli '''a0000000-0000-0000-0000-000000000006'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set dono '''a0000000-0000-0000-0000-000000000004'''
\set outro_dono '''a0000000-0000-0000-0000-000000000005'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set pizza '''5a000000-0000-0000-0000-000000000002'''
\set ad '''ad000000-0000-0000-0000-000000000001'''

delete from store_hours where store_id in (:burger, :pizza);
insert into store_hours (store_id, weekday, opens_at, closes_at) select s, d, '00:00', '00:00' from generate_series(0, 6) d, unnest(array[:burger, :pizza]::uuid[]) s;
update stores set is_open = true, status = 'ativa', min_order_cents = 0, free_delivery_above_cents = null where id in (:burger, :pizza);
update delivery_fee_rules set rain_extra_on = false where city_id = :orizona;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select :ad, :cli, :orizona, n.id, 'Rua 1', '10' from neighborhoods n where n.city_id = :orizona and n.name = 'Centro';
update profiles set full_name = 'Cliente Teste', cpf = null where id = :cli;
select format('[{"product_id": "%s", "quantity": 1}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset
select delivery_fee_cents as taxa from neighborhoods where city_id = :orizona and name = 'Centro' \gset

-- ---------------------------------------------------------------- formas de pagamento e tipo por loja
select is((select payment_methods::text[] from stores where id = :burger),
  array['pix_online', 'cartao_online', 'dinheiro_entrega', 'cartao_entrega'], 'loja nasce aceitando as quatro formas do app');
select throws_ok(format($$ update stores set payment_methods = '{}' where id = %L $$, :burger), '23514', null, 'loja precisa aceitar pelo menos uma forma');
select throws_ok(format($$ update stores set accepts_delivery = false, accepts_pickup = false where id = %L $$, :burger), '23514', null,
  'loja precisa aceitar entrega ou retirada');

select pg_temp.login(:outro_dono);
update stores set payment_methods = '{pix_online}' where id = :burger;
select pg_temp.login(:dono);
select is((select cardinality(payment_methods) from stores where id = :burger), 4, 'dono de outra loja não muda as formas de pagamento');
update stores set payment_methods = '{pix_online,dinheiro_entrega}', accepts_pickup = false where id = :burger;
select is((select cardinality(payment_methods) from stores where id = :burger), 2, 'o dono escolhe as formas de pagamento da loja');

select pg_temp.login(:cli);
select throws_ok(format($$ select place_order(%L, 'entrega', %L, %L, 'cartao_entrega') $$, :burger, :ad, :'itens'), 'P0001',
  'Esta loja não aceita esta forma de pagamento', 'pedido com forma que a loja não aceita é barrado');
select throws_ok(format($$ select place_order(%L, 'retirada', null, %L, 'dinheiro_entrega') $$, :burger, :'itens'), 'P0001',
  'Esta loja não aceita retirada no balcão, só entrega', 'retirada barrada quando a loja só entrega');
select lives_ok(format($$ select place_order(%L, 'entrega', %L, %L, 'dinheiro_entrega') $$, :burger, :ad, :'itens'), 'forma e tipo aceitos passam');

-- pedido lançado pela central não depende das formas do app
select pg_temp.login(:operador);
select lives_ok(format($$ select launch_order(%L, '62 99999-1111', 'Ana', 'retirada', subtotal_cents => 3000, payment_method => 'pix_loja') $$, :burger),
  'pedido lançado continua aceitando Pix direto à loja e retirada');

-- ---------------------------------------------------------------- CPF só quando a loja exige
select pg_temp.login(:dono);
update stores set require_cpf = true, accepts_pickup = true where id = :burger;
select pg_temp.login(:cli);
select throws_ok(format($$ select place_order(%L, 'entrega', %L, %L, 'dinheiro_entrega') $$, :burger, :ad, :'itens'), 'P0001',
  'Esta loja pede o CPF para fazer o pedido', 'sem CPF o pedido não passa quando a loja exige');
select lives_ok(format($$ select place_order(%L, 'entrega', %L, %L, 'dinheiro_entrega', cpf => '123.456.789-09') $$, :burger, :ad, :'itens'),
  'com CPF o pedido passa');
select pg_temp.logout();
select is((select cpf from profiles where id = :cli), '12345678909', 'o CPF informado fica guardado no cadastro');
update profiles set cpf = null where id = :cli;
select pg_temp.login(:cli);
select format('[{"product_id": "%s", "quantity": 1}]', id) as itens_pizza from products where store_id = :pizza limit 1 \gset
select pg_temp.logout();
update products set stock = null where store_id = :pizza;
delete from option_groups where product_id in (select id from products where store_id = :pizza);
select pg_temp.login(:cli);
select lives_ok(format($$ select place_order(%L, 'retirada', null, %L, 'dinheiro_entrega') $$, :pizza, :'itens_pizza'),
  'loja que não exige continua sem pedir CPF');

-- ---------------------------------------------------------------- Bandeira 2
select pg_temp.login(:dono);
select throws_ok(format($$ insert into delivery_surcharges (city_id, weekday, starts_at, ends_at, extra_cents) values (%L, 1, '18:00', '23:00', 200) $$, :orizona),
  '42501', null, 'a loja não cria acréscimo de entrega');
select pg_temp.login(:franq_leo);
select throws_ok(format($$ insert into delivery_surcharges (city_id, weekday, starts_at, ends_at, extra_cents) values (%L, 1, '18:00', '23:00', 200) $$, :orizona),
  '42501', null, 'franqueado de outra cidade não cria');
select pg_temp.login(:franq);
insert into delivery_surcharges (city_id, weekday, starts_at, ends_at, extra_cents) values
  (:orizona, 1, '18:00', '23:00', 200), (:orizona, 1, '11:00', '14:00', 100), (:orizona, 5, '22:00', '02:00', 300);
select is(app.delivery_surcharge(:orizona, '2026-12-21 19:30-03'), 200, 'segunda às 19h30: acréscimo da noite');
select is(app.delivery_surcharge(:orizona, '2026-12-21 12:00-03'), 100, 'segunda ao meio-dia: acréscimo do almoço');
select is(app.delivery_surcharge(:orizona, '2026-12-21 15:00-03'), 0, 'fora das faixas não tem acréscimo');
select is(app.delivery_surcharge(:orizona, '2026-12-22 19:30-03'), 0, 'terça não tem faixa');
select is(app.delivery_surcharge(:orizona, '2026-12-26 01:00-03'), 300, 'faixa de sexta que passa da meia-noite vale no sábado de madrugada');
select is(app.delivery_surcharge(:orizona, '2026-12-26 03:00-03'), 0, 'e acaba na hora marcada');
insert into delivery_surcharges (city_id, weekday, starts_at, ends_at, extra_cents) values (:orizona, 1, '06:00', '08:00', 100);
select throws_ok(format($$ insert into delivery_surcharges (city_id, weekday, starts_at, ends_at, extra_cents) values (%L, 1, '08:00', '09:00', 100) $$, :orizona),
  'P0001', 'Cada dia aceita até 3 faixas de acréscimo', 'até 3 faixas por dia');
update delivery_surcharges set active = false where city_id = :orizona and weekday = 1 and starts_at = '18:00';
select is(app.delivery_surcharge(:orizona, '2026-12-21 19:30-03'), 0, 'faixa desligada não cobra');

-- vale na conta do pedido: uma faixa que cobre o dia inteiro, todos os dias
delete from delivery_surcharges where city_id = :orizona;
insert into delivery_surcharges (city_id, weekday, starts_at, ends_at, extra_cents) select :orizona, d, '00:00', '23:59:59.999', 250 from generate_series(0, 6) d;
select pg_temp.login(:cli);
select is((quote_order(:pizza, 'entrega', :ad, :'itens_pizza') ->> 'delivery_fee_cents')::int, :taxa + 250, 'a taxa de entrega do pedido inclui o acréscimo');
select is(delivery_surcharge_now(:orizona), 250, 'o app consegue avisar o cliente do acréscimo');
select pg_temp.login(:franq);
delete from delivery_surcharges where city_id = :orizona;

-- ---------------------------------------------------------------- regras de cupom
select pg_temp.login(:franq);
select city_save_coupon(:orizona, '{"code": "SOPIX", "type": "valor", "value": 300, "rules": {"payment_methods": ["pix_online"], "per_customer_limit": 9}}');
select city_save_coupon(:orizona, '{"code": "SOBALCAO", "type": "valor", "value": 300, "rules": {"order_types": ["retirada"], "per_customer_limit": 9}}');
select city_save_coupon(:orizona, format('{"code": "SOPIZZA", "type": "valor", "value": 300, "rules": {"segment_ids": ["%s"], "per_customer_limit": 9}}',
  (select segment_id from stores where id = :pizza))::jsonb);
select throws_ok(format($$ select city_save_coupon(%L, '{"code": "ERRADO", "type": "valor", "value": 300, "rules": {"payment_methods": ["boleto"]}}') $$, :orizona),
  'P0001', 'Forma de pagamento do cupom inválida', 'forma de pagamento desconhecida não salva');
select throws_ok(format($$ select city_save_coupon(%L, '{"code": "ERRADO", "type": "valor", "value": 300, "rules": {"from_time": "18:00"}}') $$, :orizona),
  'P0001', 'Informe o início e o fim do horário do cupom', 'horário pela metade não salva');
select pg_temp.login(:dono);
select throws_ok(format($$ insert into coupons (city_id, store_id, code, type, value, rules) values (%L, %L, 'LOJASEG', 'valor', 100, '{"segment_ids": ["x"]}') $$, :orizona, :burger),
  'P0001', 'Cupom da loja não tem regra de segmento', 'cupom da loja não usa segmento');
update stores set require_cpf = false where id = :burger;

select pg_temp.login(:cli);
select throws_ok(format($$ select place_order(%L, 'entrega', %L, %L, 'dinheiro_entrega', 'SOPIX') $$, :burger, :ad, :'itens'), 'P0001',
  'Este cupom não vale para esta forma de pagamento', 'cupom só de Pix não vale no dinheiro');
select throws_ok(format($$ select place_order(%L, 'entrega', %L, %L, 'dinheiro_entrega', 'SOBALCAO') $$, :burger, :ad, :'itens'), 'P0001',
  'Este cupom vale só para retirada no balcão', 'cupom só de retirada não vale na entrega');
select lives_ok(format($$ select place_order(%L, 'retirada', null, %L, 'dinheiro_entrega', 'SOBALCAO') $$, :burger, :'itens'),
  'cupom de retirada vale na retirada');
select is(quote_order(:burger, 'retirada', null, :'itens', 'SOPIZZA') ->> 'coupon_error', 'Este cupom não vale para esta loja', 'cupom de pizzaria não vale na lanchonete');
select is((quote_order(:pizza, 'retirada', null, :'itens_pizza', 'SOPIZZA') ->> 'discount_cents')::int > 0, true, 'e vale na pizzaria');

-- dias e horários
select pg_temp.logout();
select ok(app.coupon_time_ok('{}', :orizona, now()), 'cupom sem horário vale sempre');
select ok(app.coupon_time_ok('{"weekdays": [1], "from_time": "18:00", "to_time": "23:00"}', :orizona, '2026-12-21 19:00-03'), 'segunda à noite vale');
select ok(not app.coupon_time_ok('{"weekdays": [1], "from_time": "18:00", "to_time": "23:00"}', :orizona, '2026-12-21 12:00-03'), 'segunda ao meio-dia não vale');
select ok(not app.coupon_time_ok('{"weekdays": [1]}', :orizona, '2026-12-22 19:00-03'), 'terça não vale');
select ok(app.coupon_time_ok('{"weekdays": [5], "from_time": "22:00", "to_time": "02:00"}', :orizona, '2026-12-26 01:00-03'),
  'faixa de sexta que passa da meia-noite vale no sábado de madrugada');

select * from finish();
rollback;
