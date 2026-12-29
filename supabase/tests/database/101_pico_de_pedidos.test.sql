-- Pico de pedidos (respostas do Danilo em 23/12): hora de chamar o entregador escolhida pela cidade,
-- cozinha cheia automática, tempo do cancelamento sem aceite, 2 entregas no normal e 3 no pico,
-- movimento alto somando minutos no prazo do cliente.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(54);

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
create or replace function pg_temp.offer(o uuid) returns public.dispatch_offers language sql as $$
  select * from public.dispatch_offers where order_id = o and responded_at is null limit 1;
$$;
-- Cliente pede e a loja aceita
create or replace function pg_temp.new_order(accept boolean default true) returns uuid language plpgsql as $$
declare
  oid uuid;
  itens jsonb;
begin
  perform pg_temp.logout();
  select jsonb_build_array(jsonb_build_object('product_id', id, 'quantity', 1)) into itens
  from public.products where store_id = '5a000000-0000-0000-0000-000000000001' and name = 'Item simples';
  perform pg_temp.login('a0000000-0000-0000-0000-000000000006');
  oid := (public.place_order('5a000000-0000-0000-0000-000000000001', 'entrega', 'ad000000-0000-0000-0000-000000000001', itens, 'dinheiro_entrega') ->> 'order_id')::uuid;
  if accept then
    perform pg_temp.login('a0000000-0000-0000-0000-000000000004');
    perform public.store_accept_order(oid);
  end if;
  perform pg_temp.logout();
  return oid;
end $$;
-- Volta o relógio do aceite do pedido (o preparo "começou" há tantos minutos)
create or replace function pg_temp.accepted_ago(o uuid, mins int) returns void language sql as $$
  update public.order_events set at = now() - make_interval(mins => mins) where order_id = o and status in ('aceito', 'em_preparo');
$$;

\set dono '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, paused_until = null, status = 'ativa', min_order_cents = 0, free_delivery_above_cents = null,
  prep_minutes = 30, busy_extra_minutes = 0, busy_until = null where id = :burger;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select 'ad000000-0000-0000-0000-000000000001', :cli, :orizona, n.id, 'Rua 5', '30' from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
delete from delivery_surcharges where city_id = :orizona;
delete from peak_windows where city_id = :orizona;
select pg_temp.login(:gabriel);
select partner_set_online(true, -17.0358, -48.2962);
select pg_temp.logout();

-- ---------------------------------------------------------------------------
-- 1. Hora de chamar o entregador
-- ---------------------------------------------------------------------------
select is(rules ->> 'dispatch_when', null, 'Orizona sem escolha: vale o padrão') from cities where id = :orizona;
select pg_temp.new_order() as p1 \gset
select is((select status::text from orders where id = :'p1'), 'em_preparo', 'loja aceitou e começou o preparo');
select is((pg_temp.offer(:'p1')).id, null, 'padrão "quando fica pronto": ninguém é chamado no aceite');
select is(app.run_dispatch(), 0, 'o despacho de 10 em 10 s também espera');
select pg_temp.login(:dono);
select is(store_advance_order(:'p1'), 'pronto', 'loja marca pronto');
select pg_temp.logout();
select is((pg_temp.offer(:'p1')).partner_id, :gabriel::uuid, 'no pronto, a oferta vai para o entregador');
select pg_temp.login(:gabriel);
select is(partner_accept_offer((pg_temp.offer(:'p1')).id), :'p1'::uuid, 'Gabriel aceita');
select pg_temp.logout();

-- "10 min antes": preparo de 30 min, chama aos 20
update cities set rules = rules || '{"dispatch_when": "antes", "dispatch_lead_minutes": 10}' where id = :orizona;
select pg_temp.new_order() as p2 \gset
select is((pg_temp.offer(:'p2')).id, null, '"antes": no aceite ainda não chama');
select pg_temp.accepted_ago(:'p2', 15);
select app.run_dispatch();
select is((pg_temp.offer(:'p2')).id, null, 'com 15 de 30 min de preparo, ainda não');
select pg_temp.accepted_ago(:'p2', 21);
select app.run_dispatch();
select is((pg_temp.offer(:'p2')).partner_id, :gabriel::uuid, 'faltando 10 min para o fim do preparo, chama');
select pg_temp.login(:gabriel);
select is(partner_accept_offer((pg_temp.offer(:'p2')).id), :'p2'::uuid, 'Gabriel fica com 2 entregas');
select pg_temp.logout();

-- "no aceite": como era antes
update cities set rules = rules || '{"dispatch_when": "aceite"}' where id = :orizona;
select pg_temp.new_order() as p3 \gset
select ok(app.dispatch_due((select o from orders o where o.id = :'p3')), '"aceite": pode chamar logo que a loja aceita');
update cities set rules = rules - 'dispatch_when' where id = :orizona;
select ok(not app.dispatch_due((select o from orders o where o.id = :'p3')), 'de volta ao padrão, espera o pronto');
update orders set rush_at = now() where id = :'p3';
select ok(app.dispatch_due((select o from orders o where o.id = :'p3')), 'pedir pressa chama na hora');
update orders set rush_at = null where id = :'p3';
select throws_ok($$update cities set rules = rules || '{"dispatch_when": "depois"}' where id = 'c0000000-0000-0000-0000-00000000000a'$$,
  '23514', null, 'só aceita pronto, antes ou aceite');

-- Despacho desligado: a central passa na mão, e o aviso "sem entregador" continua como antes
update cities set rules = rules - 'auto_dispatch' where id = :orizona;
select pg_temp.new_order() as p4 \gset
select ok((select dispatch_alert from orders where id = :'p4'), 'despacho desligado: a central é avisada no aceite');
update cities set rules = rules || '{"auto_dispatch": 1}' where id = :orizona;

-- ---------------------------------------------------------------------------
-- 4. Entregas ao mesmo tempo: 2 no normal, 3 no pico
-- ---------------------------------------------------------------------------
select is(app.partner_max_orders(:gabriel, :orizona), 2, 'fora do pico: 2 entregas');
select ok(not app.partner_can_take(:gabriel, :orizona, 1), 'Gabriel com 2 não recebe a terceira');
insert into peak_windows (city_id, weekday, start_time, end_time)
values (:orizona, extract(dow from now() at time zone 'America/Sao_Paulo')::int, '00:00', '23:59:59');
select is(app.partner_max_orders(:gabriel, :orizona), 3, 'no horário de pico: 3 entregas');
select ok(app.partner_can_take(:gabriel, :orizona, 1), 'no pico, Gabriel pode levar a terceira');
update cities set rules = rules || '{"partner_max_orders_peak": 4}' where id = :orizona;
select is(app.partner_max_orders(:gabriel, :orizona), 4, 'a cidade muda o número do pico');
update cities set rules = (rules - 'partner_max_orders_peak') || '{"partner_max_orders": 4}' where id = :orizona;
select is(app.partner_max_orders(:gabriel, :orizona), 4, 'pico nunca fica abaixo do normal da cidade');
update cities set rules = rules - 'partner_max_orders' where id = :orizona;
insert into partner_restrictions (partner_id, city_id, max_orders) values (:gabriel, :orizona, 1)
  on conflict (partner_id) do update set max_orders = 1;
select is(app.partner_max_orders(:gabriel, :orizona), 1, 'limite do próprio entregador vale mais');
delete from partner_restrictions where partner_id = :gabriel;
delete from peak_windows where city_id = :orizona;

-- ---------------------------------------------------------------------------
-- 3. Cancelamento sem aceite: tempo da cidade
-- ---------------------------------------------------------------------------
select is(app.auto_cancel_minutes(:orizona), 6, 'padrão: 6 minutos');
update cities set rules = rules || '{"auto_cancel_minutes": 10}' where id = :orizona;
select is(app.auto_cancel_minutes(:orizona), 10, 'a cidade escolhe 10');
update cities set rules = rules || '{"auto_cancel_minutes": 99}' where id = :orizona;
select is(app.auto_cancel_minutes(:orizona), 30, 'no máximo 30');
update cities set rules = rules || '{"auto_cancel_minutes": 1}' where id = :orizona;
select is(app.auto_cancel_minutes(:orizona), 3, 'no mínimo 3');
update cities set rules = rules || '{"auto_cancel_minutes": 10}' where id = :orizona;
select pg_temp.new_order(false) as p5 \gset
select app.run_order_timers(now() + interval '7 minutes');
select is((select status::text from orders where id = :'p5'), 'enviado_loja', 'com 10 min, aos 7 ainda espera a loja');
select app.run_order_timers(now() + interval '11 minutes');
select is((select status::text from orders where id = :'p5'), 'enviado_loja', 'aos 11 a loja ainda pode perguntar ao cliente (2 min, teste 140)');
select app.run_order_timers(now() + interval '13 minutes');
select is((select status::text from orders where id = :'p5'), 'cancelado_sistema', 'passou dos 10 min e da janela de perguntar, cancela');
select pg_temp.login(:dono);
select is((store_pace(:burger) ->> 'auto_cancel_minutes')::int, 10, 'a loja sabe quando cancela, para mostrar a contagem');
select pg_temp.login(:cli);
select throws_ok(format($$select store_pace(%L)$$, :burger), 'Sem acesso a esta loja', 'cliente não lê o ritmo da loja');
select pg_temp.logout();

-- ---------------------------------------------------------------------------
-- 2. Cozinha cheia automática
-- ---------------------------------------------------------------------------
update cities set rules = rules || '{"kitchen_full_orders": 2}' where id = :orizona;
select is(app.kitchen_load(:burger), 3, 'três na cozinha (p2, p3 e p4)');
select ok(app.kitchen_auto() >= 1, 'chegou no limite: a cidade liga sozinha');
select is((select prep_minutes from stores where id = :burger), 40, 'padrão "prazo maior": +10 min no prazo da loja');
select is((select kitchen_auto_kind from stores where id = :burger), 'prazo', 'marcado como automático');
select pg_temp.login(:dono);
select is(store_pace(:burger) ->> 'kitchen_auto_kind', 'prazo', 'a loja vê que foi automático');
select store_advance_order(:'p4');
select store_advance_order(:'p2');
select pg_temp.logout();
select app.kitchen_auto();
select is((select prep_minutes from stores where id = :burger), 30, 'cozinha caiu para a metade: volta ao prazo normal');
select is((select kitchen_auto_at from stores where id = :burger), null, 'automático desligado');

update cities set rules = rules || '{"kitchen_full_mode": "pausa", "kitchen_full_pause_minutes": 10}' where id = :orizona;
select pg_temp.new_order() as p6 \gset
select app.kitchen_auto();
select ok((select paused_until from stores where id = :burger) > now() + interval '9 minutes', '"pausa": a loja sai da vitrine por 10 min');
select ok(not app.store_open_now(:burger), 'pausada, não recebe pedidos');
select pg_temp.login(:dono);
select store_advance_order(:'p6');
select pg_temp.logout();
select app.kitchen_auto();
select ok(app.store_open_now(:burger), 'cozinha esvaziou: volta antes dos 10 min');

update cities set rules = rules || '{"kitchen_full_mode": "nada"}' where id = :orizona;
select pg_temp.new_order() as p7 \gset
select is(app.kitchen_auto(), 0, '"nada": a cidade não mexe na loja');
select throws_ok($$update cities set rules = rules || '{"kitchen_full_mode": "fechar"}' where id = 'c0000000-0000-0000-0000-00000000000a'$$,
  '23514', null, 'só aceita prazo, pausa ou nada');

-- ---------------------------------------------------------------------------
-- 5. Movimento alto
-- ---------------------------------------------------------------------------
-- p3, p4, p6 e p7 ficam prontos sem entregador; Gabriel está cheio
update cities set rules = rules || '{"busy_min_waiting": 2}' where id = :orizona;
select pg_temp.login(:dono);
select store_advance_order(:'p3');
select store_advance_order(:'p7');
select pg_temp.login(:franq);
select is((city_capacity(:orizona) ->> 'waiting')::int, 4, 'central vê 4 pedidos prontos esperando entregador');
select is((city_capacity(:orizona) ->> 'free_partners')::int, 0, 'e nenhum entregador livre');
select ok((city_capacity(:orizona) ->> 'active')::boolean, 'movimento alto liga sozinho');
select pg_temp.logout();
select set_config('role', 'anon', true);
select is(city_busy_now(:orizona), 10, 'o app do cliente soma 10 min no prazo');
select pg_temp.login(:franq);
select is((city_set_busy(:orizona, 'desligado') ->> 'active')::boolean, false, 'a central desliga');
select is(city_busy_now(:orizona), 0, 'desligado: prazo normal');
select is((city_set_busy(:orizona, 'ligado', 20) ->> 'extra_minutes')::int, 20, 'a central liga com 20 min');
select throws_ok(format($$select city_set_busy(%L, 'ligado', 99)$$, :orizona), 'Escolha de 5 a 60 minutos', 'no máximo 60 min');
select pg_temp.login(:cli);
select throws_ok(format($$select city_set_busy(%L, 'desligado')$$, :orizona), 'Sem acesso a esta cidade', 'cliente não mexe no movimento');
select pg_temp.logout();

-- IA: o prazo da loja já inclui a cozinha cheia; não soma de novo
select ok(pg_get_functiondef('public.assistant_stores'::regproc) !~ 'busy_extra', 'atendente de IA não soma a cozinha cheia duas vezes');

select * from finish();
rollback;
