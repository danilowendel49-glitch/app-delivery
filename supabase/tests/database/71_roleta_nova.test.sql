-- Roleta nova: chance em porcentagem (soma 100%), giros por pedido, limite por dia em cada prêmio
-- (quando acaba, a chance vai para "Não foi dessa vez") e as fatias salvas todas juntas.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(16);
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
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0 where id = :burger;
update profiles set city_id = :orizona where id = :cli;
select format('[{"product_id": "%s", "quantity": 1}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset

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

-- 1) As funções antigas de uma fatia por vez saíram
select ok(not exists (select 1 from pg_proc where proname in ('city_save_wheel_prize', 'city_remove_wheel_prize')), 'as fatias não são mais salvas uma por vez');

-- 2) Só o franqueado salva as fatias, e as chances precisam somar 100%
select pg_temp.login(:oper);
select throws_ok(format($$ select city_save_wheel_slices(%L, '[{"label": "Frete", "kind": "frete_gratis", "weight": 10000}, {"label": "Nada", "kind": "nada", "weight": 1, "active": false}]') $$, :orizona),
  'Só o franqueado da cidade pode fazer isso', 'o operador não mexe nas fatias');
select pg_temp.login(:franq);
select throws_ok(format($$ select city_save_wheel_slices(%L, '[{"label": "Frete", "kind": "frete_gratis", "weight": 3350}, {"label": "Nada", "kind": "nada", "weight": 6600}]') $$, :orizona),
  'As chances precisam somar 100% (agora somam 99,5%)', 'diz quanto as chances somam quando não dá 100%');
select throws_ok(format($$ select city_save_wheel(%L, '{"active": true, "spins_per_order": 6}') $$, :orizona), 'Cada pedido pode valer de 1 a 5 giros', 'cada pedido vale de 1 a 5 giros');

-- 3) Entrega grátis com limite de 1 por dia, sem fatia vazia
select city_save_wheel_slices(:orizona, '[{"label": "Entrega grátis", "kind": "frete_gratis", "weight": 10000, "daily_limit": 1}, {"label": "Não foi dessa vez", "kind": "nada", "weight": 1, "active": false}]');
select city_save_wheel(:orizona, '{"active": true, "min_order_cents": 0, "prize_valid_days": 7, "spins_per_order": 3}');
select p ->> 'id' as p_frete from jsonb_array_elements(city_prizes(:orizona) -> 'prizes') p where p ->> 'kind' = 'frete_gratis' \gset
select p ->> 'id' as p_nada from jsonb_array_elements(city_prizes(:orizona) -> 'prizes') p where p ->> 'kind' = 'nada' \gset
select is((city_prizes(:orizona) #>> '{wheel,spins_per_order}')::int, 3, 'o painel mostra quantos giros cada pedido vale');
select pg_temp.logout();

select pg_temp.pedido(:cli, :'itens') as o1 \gset
select is((select count(*) from wheel_spins where order_id = :'o1'), 3::bigint, 'um pedido entregue vale os 3 giros que a cidade escolheu');

select pg_temp.login(:cli);
select ok(my_prizes() #> '{wheel,slices,0}' ? 'value' and not my_prizes() #> '{wheel,slices,0}' ? 'weight', 'o cliente vê o valor de cada fatia, mas não a chance');
select is(wheel_spin() ->> 'kind', 'frete_gratis', 'o primeiro giro do dia leva a entrega grátis');
select throws_ok($$ select wheel_spin() $$, 'Os prêmios de hoje acabaram. Seu giro fica guardado para amanhã.', 'acabou o limite do dia e não sobra outra fatia: o giro não roda');
select is((my_prizes() #>> '{wheel,spins}')::int, 2, 'e os giros que sobraram ficam guardados');

-- 4) Com a fatia "Não foi dessa vez", a chance do prêmio que acabou passa para ela
select pg_temp.login(:franq);
select city_save_wheel_slices(:orizona, jsonb_build_array(
  jsonb_build_object('id', :'p_frete', 'label', 'Entrega grátis', 'kind', 'frete_gratis', 'weight', 9000, 'daily_limit', 1),
  jsonb_build_object('id', :'p_nada', 'label', 'Não foi dessa vez', 'kind', 'nada', 'weight', 1000)));
select is((select p ->> 'today' from jsonb_array_elements(city_prizes(:orizona) -> 'prizes') p where p ->> 'id' = :'p_frete')::int, 1,
  'o painel mostra quantas vezes o prêmio já saiu hoje');
select pg_temp.logout();
select is((select weight from app.wheel_live_weights(:orizona) where prize_id = :'p_nada'), 10000, 'a chance da entrega grátis passou toda para "Não foi dessa vez"');
select pg_temp.login(:cli);
select is(wheel_spin() ->> 'kind', 'nada', 'e o giro cai em "Não foi dessa vez"');

-- 5) A fatia que some da lista é apagada; o giro antigo guarda o nome do prêmio
select pg_temp.login(:franq);
select city_save_wheel_slices(:orizona, jsonb_build_array(
  jsonb_build_object('label', 'R$ 3 de desconto', 'kind', 'valor', 'value', 300, 'weight', 8000),
  jsonb_build_object('id', :'p_nada', 'label', 'Não foi dessa vez', 'kind', 'nada', 'weight', 2000)));
select is(jsonb_array_length(city_prizes(:orizona) -> 'prizes'), 2, 'a entrega grátis saiu da roleta');
select pg_temp.logout();
select is((select prize_label from wheel_spins where order_id = :'o1' and prize_kind = 'frete_gratis'), 'Entrega grátis', 'o giro antigo guarda o nome do prêmio');
select ok((select count(*) from audit_log where table_name = 'wheel_prizes' and action = 'fatias') >= 3, 'cada salvamento das fatias fica registrado');

select * from finish();
rollback;
