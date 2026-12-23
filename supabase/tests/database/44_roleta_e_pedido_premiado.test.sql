-- Roleta e pedido premiado: nasce desligado, a cidade configura, cada pedido do app entregue vale 1 giro e 1 número,
-- o prêmio da roleta é cupom só do cliente com validade, e o sorteio guarda registro e passa adiante quem não resgata.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(47);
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
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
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

-- Faz um pedido de retirada (R$ 12,00) e leva até o fim
create or replace function pg_temp.pedido(who uuid, itens jsonb, upto text default 'entregue') returns uuid language plpgsql as $$
declare o uuid; st text;
begin
  perform pg_temp.login(who);
  o := (public.place_order('5a000000-0000-0000-0000-000000000001', 'retirada', null, itens, 'dinheiro_entrega') ->> 'order_id')::uuid;
  perform pg_temp.logout();
  foreach st in array array['aceito', 'em_preparo', 'pronto', 'entregue'] loop
    update public.orders set status = st::public.order_status where id = o;
    exit when st = upto;
  end loop;
  return o;
end $$;

-- 1) Nasce desligado
select pg_temp.pedido(:cli, :'itens') as o0 \gset
select is((select count(*) from wheel_spins), 0::bigint, 'com a roleta desligada, pedido entregue não dá giro');
select is((select count(*) from raffle_tickets), 0::bigint, 'e sem sorteio ativo não dá número');
select pg_temp.login(:cli);
select ok(not (my_prizes() #>> '{wheel,open}')::boolean, 'o cliente vê a roleta fechada');
select throws_ok($$ select wheel_spin() $$, 'A roleta está fechada no momento', 'e não consegue girar');
select throws_ok($$ select * from wheel_spins $$, '42501', null, 'o app não lê os giros direto');
select throws_ok($$ select * from wheel_prizes $$, '42501', null, 'nem os prêmios e as chances');
select throws_ok($$ select * from raffle_tickets $$, '42501', null, 'nem os números do sorteio');
select throws_ok($$ select * from raffle_draws $$, '42501', null, 'nem os sorteados');

-- 2) A cidade configura a roleta
select pg_temp.login(:oper);
select throws_ok(format($$ select city_save_wheel(%L, '{"active": true}') $$, :orizona), 'Só o franqueado da cidade pode fazer isso', 'o operador não mexe na roleta');
select pg_temp.login(:franq_leo);
select throws_ok(format($$ select city_prizes(%L) $$, :orizona), 'Sem acesso a esta cidade', 'o franqueado de outra cidade não vê');
select pg_temp.login(:franq);
select throws_ok(format($$ select city_save_wheel(%L, '{"active": true}') $$, :orizona), 'Cadastre pelo menos um prêmio antes de ligar a roleta', 'sem prêmio a roleta não liga');
select throws_ok(format($$ select city_save_wheel_slices(%L, '[{"label": "Não foi dessa vez", "kind": "nada", "weight": 5000}, {"label": "Tente de novo", "kind": "nada", "weight": 5000}]') $$, :orizona), 'Cadastre pelo menos um prêmio de verdade', 'só com fatia vazia a roleta não salva');
select throws_ok(format($$ select city_save_wheel_slices(%L, '[{"label": "Errado", "kind": "valor", "value": 0, "weight": 5000}, {"label": "Nada", "kind": "nada", "weight": 5000}]') $$, :orizona), 'Informe o valor do desconto de "Errado"', 'prêmio em valor precisa de valor');
select throws_ok(format($$ select city_save_wheel_slices(%L, '[{"label": "Errado", "kind": "frete_gratis", "weight": 0}, {"label": "Nada", "kind": "nada", "weight": 10000}]') $$, :orizona), 'A chance de "Errado" precisa ser de 0,01% a 100%', 'e toda fatia precisa de chance');
select throws_ok(format($$ select city_save_wheel_slices(%L, '[{"label": "Frete", "kind": "frete_gratis", "weight": 4000}, {"label": "Nada", "kind": "nada", "weight": 5000}]') $$, :orizona), 'As chances precisam somar 100% (agora somam 90%)', 'as chances precisam somar 100%');
select city_save_wheel_slices(:orizona, '[{"label": "R$ 5 de desconto", "kind": "valor", "value": 500, "weight": 10000, "min_order_cents": 1000}, {"label": "Não foi dessa vez", "kind": "nada", "weight": 1, "active": false}]');
select p ->> 'id' as p_valor from jsonb_array_elements(city_prizes(:orizona) -> 'prizes') p where p ->> 'kind' = 'valor' \gset
select lives_ok(format($$ select city_save_wheel(%L, '{"active": true, "min_order_cents": 2000, "prize_valid_days": 7}') $$, :orizona), 'com prêmio, o franqueado liga a roleta');
select ok((city_prizes(:orizona) #>> '{wheel,open}')::boolean, 'e o painel mostra a roleta aberta');
select pg_temp.logout();

-- 3) Quem ganha giro
select pg_temp.pedido(:cli, :'itens') as o1 \gset
select is((select count(*) from wheel_spins), 0::bigint, 'pedido abaixo do valor mínimo não dá giro');
select pg_temp.login(:franq);
select city_save_wheel(:orizona, '{"active": true, "min_order_cents": 1000, "prize_valid_days": 7}');
select pg_temp.logout();
select pg_temp.pedido(:cli, :'itens', 'pronto') as o2 \gset
select is((select count(*) from wheel_spins), 0::bigint, 'pedido que ainda não foi entregue não dá giro');
update orders set status = 'cancelado_loja', cancel_reason = 'teste' where id = :'o2';
select is((select count(*) from wheel_spins), 0::bigint, 'pedido cancelado não dá giro');
select pg_temp.pedido(:cli, :'itens') as o3 \gset
select is((select count(*) from wheel_spins where customer_id = :cli and order_id = :'o3'), 1::bigint, 'pedido entregue acima do mínimo dá 1 giro');

-- 4) Girar
select pg_temp.login(:cli);
select is((my_prizes() #>> '{wheel,spins}')::int, 1, 'o cliente vê que tem 1 giro');
select ok(my_prizes() #> '{wheel,slices,0}' ? 'label' and not my_prizes() #> '{wheel,slices,0}' ? 'weight', 'vê as fatias, mas não a chance de cada uma');
select wheel_spin() ->> 'coupon_code' as cupom \gset
select throws_ok($$ select wheel_spin() $$, 'Você não tem giro agora. Cada pedido entregue vale um giro.', 'cada giro vale uma vez só');
select pg_temp.logout();
select ok((select c.profile_id = :cli and c.type = 'valor' and c.value = 500 and c.usage_limit = 1 and c.store_share_bp = 0
             and c.valid_to between now() + interval '6 days 23 hours' and now() + interval '7 days 1 hour'
           from coupons c where c.code = :'cupom'),
  'o prêmio vira cupom só do cliente, pago pela operação, com a validade que a cidade escolheu');
select is((app.apply_coupon(:'cupom', :burger, :cli, 1200, 0) ->> 'discount_cents')::int, 500, 'o ganhador usa o cupom');
select is(app.apply_coupon(:'cupom', :burger, :cli2, 1200, 0) ->> 'error', 'Cupom não encontrado', 'outro cliente não usa');
select pg_temp.login(:cli);
select ok(my_wallet() -> 'coupons' @> format('[{"code": "%s"}]', :'cupom')::jsonb, 'o cupom aparece na carteira do cliente');

-- 5) A roleta não fica sempre: fora do período, fecha
select pg_temp.login(:franq);
select city_save_wheel(:orizona, jsonb_build_object('active', true, 'min_order_cents', 1000, 'prize_valid_days', 7,
  'starts_at', now() + interval '1 day', 'ends_at', now() + interval '2 days'));
select pg_temp.logout();
select pg_temp.pedido(:cli, :'itens') as o4 \gset
select is((select count(*) from wheel_spins), 1::bigint, 'fora do período escolhido pela cidade, pedido não dá giro');
select pg_temp.login(:franq);
select city_save_wheel(:orizona, '{"active": true, "min_order_cents": 1000, "prize_valid_days": 7}');
select throws_ok(format($$ select city_save_wheel_slices(%L, jsonb_build_array(jsonb_build_object('id', %L, 'label', 'R$ 5 de desconto', 'kind', 'valor', 'value', 500, 'weight', 10000, 'active', false), jsonb_build_object('label', 'Não foi dessa vez', 'kind', 'nada', 'weight', 10000))) $$, :orizona, :'p_valor'), 'Cadastre pelo menos um prêmio de verdade', 'a roleta não fica sem nenhum prêmio de verdade');

-- 6) Pedido premiado: criar, editar, ativar
select throws_ok(format($$ select city_save_raffle(%L, '{"title": "Pedido premiado", "prize": "Uma pizza"}') $$, :orizona), 'Informe o início e o fim do período', 'sorteio precisa de período');
select city_save_raffle(:orizona, jsonb_build_object('title', 'Pedido premiado de hoje', 'prize', 'Uma pizza grande',
  'starts_at', now() - interval '1 hour', 'ends_at', now() + interval '1 hour', 'claim_days', 3)) as sorteio \gset
select pg_temp.logout();
select pg_temp.pedido(:cli, :'itens') as o5 \gset
select is((select count(*) from raffle_tickets), 0::bigint, 'sorteio em rascunho não dá número');
select pg_temp.login(:oper);
select throws_ok(format($$ select city_raffle_action(%L, 'ativar') $$, :'sorteio'), 'Só o franqueado da cidade pode fazer isso', 'o operador não ativa sorteio');
select pg_temp.login(:franq);
select city_raffle_action(:'sorteio', 'ativar');
select city_save_raffle(:orizona, jsonb_build_object('id', :'sorteio', 'title', 'Pedido premiado de hoje', 'prize', 'Um açaí de 500 ml',
  'starts_at', now() - interval '1 hour', 'ends_at', now() + interval '1 hour', 'claim_days', 3));
select throws_ok(format($$ select city_raffle_action(%L, 'sortear') $$, :'sorteio'), 'O sorteio só pode ser feito depois do fim do período', 'não dá para sortear antes do fim');
select pg_temp.logout();
select is((select prize from raffles where id = :'sorteio'), 'Um açaí de 500 ml', 'o sorteio é editável enquanto não foi sorteado');

-- 7) Os números
select pg_temp.pedido(:cli, :'itens') as o6 \gset
select pg_temp.pedido(:cli2, :'itens') as o7 \gset
select pg_temp.pedido(:cli, :'itens') as o8 \gset
select is((select string_agg(number::text || ':' || right(customer_id::text, 2), ',' order by number) from raffle_tickets where raffle_id = :'sorteio'),
  '1:06,2:11,3:06', 'cada pedido entregue no período ganha um número, em ordem');
select pg_temp.login(:cli);
select is(my_prizes() #> '{raffles,0,my_numbers}', '[1, 3]'::jsonb, 'o cliente vê os números dele');
select pg_temp.logout();

-- 8) O sorteio (o período acabou)
update raffles set starts_at = now() - interval '3 hours', ends_at = now() - interval '1 minute', draw_at = now() where id = :'sorteio';
select app.run_raffles();
select is((select status::text || ':' || (select count(*) from raffle_draws d where d.raffle_id = f.id) from raffles f where id = :'sorteio'),
  'sorteado:1', 'na hora marcada o sistema sorteia um ganhador');
select app.run_raffles();
select ok((select count(*) = 1 from raffle_draws where raffle_id = :'sorteio')
  and (select tickets_count = 3 from raffle_draws where raffle_id = :'sorteio')
  and exists (select 1 from audit_log where table_name = 'raffles' and record_id = :'sorteio' and action = 'sorteio'),
  'só um ganhador por vez, com o registro de quantos números concorreram');
select customer_id as g1 from raffle_draws where raffle_id = :'sorteio' and position = 1 \gset

-- 9) Não resgatou no prazo: sai outro
update raffle_draws set claim_until = now() - interval '1 minute' where raffle_id = :'sorteio';
select app.run_raffles();
select ok((select status = 'expirado' from raffle_draws where raffle_id = :'sorteio' and position = 1)
  and (select customer_id <> :'g1' and status = 'aguardando' from raffle_draws where raffle_id = :'sorteio' and position = 2),
  'quem não resgata no prazo perde a vez e o sistema sorteia outro cliente');
select customer_id as g2, id as d2 from raffle_draws where raffle_id = :'sorteio' and position = 2 \gset
select pg_temp.login(:'g1');
select throws_ok(format($$ select raffle_claim(%L) $$, :'d2'), 'Prêmio não encontrado', 'ninguém resgata o prêmio de outro');
select pg_temp.login(:'g2');
select lives_ok(format($$ select raffle_claim(%L) $$, :'d2'), 'o ganhador resgata dentro do prazo');
select is(my_prizes() #>> '{wins,0,status}', 'resgatado', 'e vê o prêmio como resgatado');
select pg_temp.logout();
update raffle_draws set claim_until = now() - interval '1 minute' where id = :'d2';
select app.run_raffles();
select is((select status::text from raffle_draws where id = :'d2'), 'resgatado', 'prêmio resgatado não expira');

-- 10) Entrega do prêmio e fim
select pg_temp.login(:franq);
select city_raffle_action(:'sorteio', 'entregue');
select pg_temp.logout();
select is((select f.status::text || ':' || d.status::text from raffles f join raffle_draws d on d.raffle_id = f.id and d.position = 2 where f.id = :'sorteio'),
  'encerrado:entregue', 'a cidade marca o prêmio como entregue e o sorteio encerra');
select pg_temp.login(:franq);
select throws_ok(format($$ select city_save_raffle(%L, %L) $$, :orizona, jsonb_build_object('id', :'sorteio', 'title', 'Outro nome', 'prize', 'Outro',
  'starts_at', now(), 'ends_at', now() + interval '1 hour')::text),
  'Este sorteio já foi encerrado e não pode mais ser alterado', 'sorteio encerrado não muda mais');

-- 11) Sem ninguém concorrendo, encerra sem ganhador
select city_save_raffle(:orizona, jsonb_build_object('title', 'Sorteio vazio', 'prize', 'Um sanduíche',
  'starts_at', now() - interval '1 hour', 'ends_at', now() + interval '1 hour')) as vazio \gset
select city_raffle_action(:'vazio', 'ativar');
select pg_temp.logout();
update raffles set starts_at = now() - interval '3 hours', ends_at = now() - interval '1 minute', draw_at = now() where id = :'vazio';
select app.run_raffles();
select is((select status::text from raffles where id = :'vazio'), 'encerrado', 'sorteio sem participantes encerra sem ganhador');

select * from finish();
rollback;
