-- Gamificação: giros extras (boas-vindas, volta, indicação), cartela de selos, missão da semana e níveis.
-- Tudo nasce desligado, só o franqueado liga, e os prêmios são cupons só do cliente, pagos pela operação.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(30);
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

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set oper '''a0000000-0000-0000-0000-000000000010'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set cli2 '''a0000000-0000-0000-0000-000000000011'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0 where id = :burger;
update profiles set city_id = :orizona where id in (:cli, :cli2);
select format('[{"product_id": "%s", "quantity": 1}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset

-- Pedido de retirada de R$ 12,00 levado até entregue
create or replace function pg_temp.pedido(who uuid, itens jsonb) returns uuid language plpgsql as $$
declare o uuid; st text;
begin
  perform pg_temp.login(who);
  o := (public.place_order('5a000000-0000-0000-0000-000000000001', 'retirada', null, itens, 'dinheiro_entrega') ->> 'order_id')::uuid;
  perform pg_temp.logout();
  foreach st in array array['aceito', 'em_preparo', 'pronto', 'entregue'] loop
    update public.orders set status = st::public.order_status where id = o;
  end loop;
  return o;
end $$;

-- 1) Nasce desligado e o app não lê as tabelas
select pg_temp.pedido(:cli, :'itens') as o0 \gset
select is((select count(*) from customer_stamps) + (select count(*) from gamification_rewards), 0::bigint, 'desligado, pedido entregue não dá selo nem prêmio');
select pg_temp.login(:cli);
select throws_ok($$ select * from city_gamification $$, '42501', null, 'o app não lê a configuração');
select throws_ok($$ select * from customer_stamps $$, '42501', null, 'nem os selos');
select throws_ok($$ select * from gamification_rewards $$, '42501', null, 'nem os prêmios');
select is(my_loyalty() -> 'missions', '[]'::jsonb, 'o cliente não vê missão nenhuma');

-- 2) Só o franqueado liga
select pg_temp.login(:oper);
select throws_ok(format($$ select city_save_gamification(%L, '{"stamps_active": true}') $$, :orizona), 'Só o franqueado da cidade pode fazer isso', 'o operador não liga');
select pg_temp.login(:franq);
select throws_ok(format($$ select city_save_gamification(%L, '{"stamps_active": true, "stamps_needed": 2, "stamps_reward_kind": "valor", "stamps_reward_value": 500}') $$, :orizona),
  'A cartela precisa ter de 3 a 30 selos', 'a cartela tem de 3 a 30 selos');
select throws_ok(format($$ select city_save_gamification(%L, '{"levels_active": true, "stamps_reward_kind": "valor", "stamps_reward_value": 500}') $$, :orizona),
  'Cadastre pelo menos um nível antes de ligar os níveis', 'sem nível, os níveis não ligam');
select throws_ok(format($$ select city_save_missions(%L, '[{"title": "Peça 1 vez", "target_orders": 1, "reward_kind": "frete_gratis"}]') $$, :orizona),
  'A missão "Peça 1 vez" precisa pedir de 2 a 20 pedidos', 'missão pede de 2 a 20 pedidos');
select throws_ok(format($$ select city_save_levels(%L, '[{"name": "Prata", "min_spend_cents": 2000, "reward_kind": "valor", "reward_value": 300}, {"name": "Ouro", "min_spend_cents": 2000, "reward_kind": "valor", "reward_value": 500}]') $$, :orizona),
  'Cada nível precisa de um valor mínimo diferente', 'cada nível tem um valor diferente');

select city_save_missions(:orizona, '[{"title": "Peça 2 vezes na semana", "target_orders": 2, "reward_kind": "frete_gratis"}]');
select city_save_levels(:orizona, '[{"name": "Prata", "min_spend_cents": 2000, "reward_kind": "valor", "reward_value": 300}, {"name": "Ouro", "min_spend_cents": 100000, "reward_kind": "percentual", "reward_value": 1000, "reward_max_cents": 2000}]');
select city_save_gamification(:orizona, '{"stamps_active": true, "stamps_needed": 3, "stamps_reward_kind": "valor", "stamps_reward_value": 500, "levels_active": true, "reward_valid_days": 10}');
select is(jsonb_array_length(city_gamification(:orizona) -> 'levels'), 2, 'o painel mostra os 2 níveis');
select pg_temp.logout();

-- 3) Cartela de selos, missão e nível
select pg_temp.pedido(:cli, :'itens') as o1 \gset
select pg_temp.login(:cli);
select is((my_loyalty() #>> '{stamps,have}')::int, 1, 'o primeiro pedido depois de ligar dá 1 selo');
select is((my_loyalty() #>> '{missions,0,done}')::int, 2, 'a missão conta os 2 pedidos da semana');
select ok((my_loyalty() #>> '{missions,0,completed}')::boolean, 'e a missão foi cumprida');
select ok((my_loyalty() #>> '{levels,list,0,reached}')::boolean and not (my_loyalty() #>> '{levels,list,1,reached}')::boolean,
  'com R$ 24,00 no mês o cliente chegou na Prata e não no Ouro');
select pg_temp.logout();
select ok((select c.profile_id = :cli and c.type = 'frete_gratis' and c.usage_limit = 1 and c.store_share_bp = 0 and c.code like 'MISSAO%'
             and c.valid_to between now() + interval '9 days 23 hours' and now() + interval '10 days 1 hour'
           from gamification_rewards r join coupons c on c.id = r.coupon_id where r.kind = 'missao'),
  'o prêmio da missão é cupom só do cliente, pago pela operação, com a validade da cidade');
select ok((select c.type = 'valor' and c.value = 300 and c.code like 'NIVEL%' from gamification_rewards r join coupons c on c.id = r.coupon_id where r.kind = 'nivel'),
  'o nível Prata dá o cupom de R$ 3,00');
select is((select count(*) from gamification_rewards where kind = 'selos'), 0::bigint, 'com 1 selo, a cartela ainda não fechou');

select pg_temp.pedido(:cli, :'itens') as o2 \gset
select pg_temp.pedido(:cli, :'itens') as o3 \gset
select is((select count(*) from gamification_rewards where kind = 'missao'), 1::bigint, 'a missão dá o prêmio uma vez só na semana');
select is((select count(*) from gamification_rewards where kind = 'nivel'), 1::bigint, 'e o nível uma vez só no mês');
select ok((select c.type = 'valor' and c.value = 500 and c.code like 'SELOS%' from gamification_rewards r join coupons c on c.id = r.coupon_id where r.kind = 'selos'),
  'no 3º selo, a cartela fecha e dá o cupom de R$ 5,00');
select pg_temp.login(:cli);
select is((my_loyalty() #>> '{stamps,have}')::int, 0, 'e a cartela recomeça do zero');
select ok(my_wallet() -> 'coupons' @> '[{"personal": true}]'::jsonb, 'os cupons ganhos aparecem na carteira');

-- 4) Giros extras: só com a roleta aberta
select pg_temp.login(:franq);
select city_save_gamification(:orizona, '{"welcome_spin": true, "comeback_days": 7, "referral_spin": true, "stamps_reward_kind": "valor", "stamps_reward_value": 500}');
select pg_temp.login(:cli2);
select is(wheel_check_in(), 0, 'com a roleta fechada, ninguém ganha giro de boas-vindas');
select pg_temp.login(:franq);
select city_save_wheel_slices(:orizona, '[{"label": "Entrega grátis", "kind": "frete_gratis", "weight": 10000}, {"label": "Nada", "kind": "nada", "weight": 1, "active": false}]');
select city_save_wheel(:orizona, '{"active": true, "min_order_cents": 0, "prize_valid_days": 7}');
select pg_temp.login(:cli2);
select is(wheel_check_in(), 1, 'conta sem pedido entregue ganha o giro de boas-vindas');
select is(wheel_check_in(), 1, 'uma vez só');
select is(my_prizes() #>> '{wheel,next_reason}', 'boas_vindas', 'e a janela sabe que é o giro de boas-vindas');

-- indicação: o primeiro pedido entregue do amigo dá um giro a quem indicou
select pg_temp.logout();
select app.as_server();
update profiles set referred_by = :cli where id = :cli2;
select set_config('app.server', '', true);
select pg_temp.pedido(:cli2, :'itens') as o4 \gset
select is((select count(*) from wheel_spins where customer_id = :cli and reason = 'indicacao'), 1::bigint, 'quem indicou ganha 1 giro no primeiro pedido do amigo');

-- volta: cliente sem pedir há mais de 7 dias
update orders set created_at = now() - interval '10 days' where customer_id = :cli;
select is((select count(*) from wheel_spins s where s.customer_id = :cli and s.reason = 'volta'), 0::bigint, 'antes de abrir o app, sem giro de volta');
select pg_temp.login(:cli);
select wheel_check_in();
select wheel_check_in();
select pg_temp.logout();
select is((select count(*) from wheel_spins where customer_id = :cli and reason = 'volta'), 1::bigint, 'quem sumiu ganha 1 giro de volta ao abrir o app, uma vez só');

select * from finish();
rollback;
