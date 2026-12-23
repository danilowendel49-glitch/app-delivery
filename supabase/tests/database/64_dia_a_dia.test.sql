-- Lote D: limite de dinheiro na mão, cozinha cheia, motoboy não chegou, entregador parado e SOS.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(32);
-- Estes testes olham o despacho mais perto; chamam o entregador logo no aceite (regra "aceite" da cidade).
-- A hora de chamar (pronto, antes, aceite) é testada no 101.
update public.cities set rules = rules || '{"dispatch_when": "aceite"}' where id = 'c0000000-0000-0000-0000-00000000000a';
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
-- Cliente faz o pedido e a loja aceita; devolve o id
create or replace function pg_temp.new_order(pay public.payment_method, addr uuid) returns uuid language plpgsql as $$
declare
  oid uuid;
  itens jsonb;
begin
  perform pg_temp.logout();
  select jsonb_build_array(jsonb_build_object('product_id', id, 'quantity', 2)) into itens
  from public.products where store_id = '5a000000-0000-0000-0000-000000000001' and name = 'Item simples';
  perform pg_temp.login('a0000000-0000-0000-0000-000000000006');
  oid := (public.place_order('5a000000-0000-0000-0000-000000000001', 'entrega', addr, itens, pay) ->> 'order_id')::uuid;
  perform pg_temp.login('a0000000-0000-0000-0000-000000000004');
  perform public.store_accept_order(oid);
  perform pg_temp.logout();
  return oid;
end $$;

\set dono '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set ad1 '''ad000000-0000-0000-0000-000000000001'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0, free_delivery_above_cents = null where id = :burger;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select :ad1, :cli, :orizona, n.id, 'Rua 5', '30' from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
update profiles set full_name = 'Karoline Souza', cpf = '12345678909' where id = :cli;
delete from delivery_surcharges where city_id = :orizona;
select pg_temp.login(:gabriel);
select partner_set_online(true, -17.0358, -48.2962);
select pg_temp.logout();

-- ---------------------------------------------------------------- limite de dinheiro na mão
select is(app.cash_limit_cents(:orizona), 30000, 'sem regra na cidade, o limite é R$ 300,00');
select pg_temp.login(:gabriel);
select ok(not (partner_cash_status()->>'blocked')::boolean, 'entregador sem dinheiro na mão não está travado');
select pg_temp.logout();

insert into wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, week, ref)
values (:orizona, 'parceiro', :gabriel, 'dinheiro_recebido', -30000, app.week_of(now()), 'teste:limite');
select is(app.partner_cash_in_hand(:gabriel), 30000, 'soma o dinheiro recebido na semana');
select pg_temp.login(:gabriel);
select ok((partner_cash_status()->>'blocked')::boolean, 'com R$ 300,00 na mão, o app avisa que travou');
select pg_temp.logout();

select pg_temp.new_order('dinheiro_entrega', :ad1) as d1 \gset
select is(app.partner_block_reason(:gabriel, (select o from orders o where id = :'d1')), 'atingiu o limite de dinheiro na mão', 'pedido em dinheiro é barrado para ele');
select is((select count(*)::int from dispatch_offers where order_id = :'d1' and partner_id = :gabriel), 0, 'e a oferta do pedido em dinheiro não chega');
select pg_temp.new_order('cartao_entrega', :ad1) as c1 \gset
select is((pg_temp.offer(:'c1')).partner_id, :gabriel::uuid, 'pedido na maquininha continua chegando');

-- entregou parte do dinheiro: volta a receber
insert into wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, week, ref)
values (:orizona, 'parceiro', :gabriel, 'dinheiro_entregue', 20000, app.week_of(now()), 'teste:acerto');
select is(app.partner_block_reason(:gabriel, (select o from orders o where id = :'d1')), null, 'depois de acertar com a central, pedido em dinheiro volta a valer');
delete from wallet_entries where ref = 'teste:acerto';

-- o franqueado muda o limite; 0 desliga
update cities set rules = rules || '{"cash_limit_cents": 50000}' where id = :orizona;
select is(app.partner_block_reason(:gabriel, (select o from orders o where id = :'d1')), null, 'limite maior definido pela cidade libera');
update cities set rules = rules || '{"cash_limit_cents": 0}' where id = :orizona;
select is(app.partner_block_reason(:gabriel, (select o from orders o where id = :'d1')), null, 'limite 0 desliga a trava');
update cities set rules = rules - 'cash_limit_cents' where id = :orizona;
delete from wallet_entries where ref = 'teste:limite';
select pg_temp.login(:operador);
select city_cancel_order(:'d1', 'Teste');
select city_cancel_order(:'c1', 'Teste');
select pg_temp.logout();

-- ---------------------------------------------------------------- cozinha cheia
select prep_minutes as base from stores where id = :burger \gset
select pg_temp.login(:cli);
select throws_ok(format('select store_set_busy(%L, 20)', :burger), null, 'Sem acesso a esta loja', 'cliente não mexe no prazo da loja');
select pg_temp.login(:dono);
select throws_ok(format('select store_set_busy(%L, 45)', :burger), null, 'Escolha 10, 20 ou 30 minutos', 'só 10, 20 ou 30 minutos');
select is((store_set_busy(:burger, 20)->>'prep_minutes')::int, :base + 20, 'cozinha cheia soma 20 minutos ao prazo');
select is((store_set_busy(:burger, 10)->>'prep_minutes')::int, :base + 10, 'trocar para 10 não acumula');
select ok((select is_open from stores where id = :burger), 'a loja continua aberta');
select is((store_set_busy(:burger, 0)->>'prep_minutes')::int, :base, 'desligar volta ao prazo normal');
select store_set_busy(:burger, 30, 1);
select pg_temp.logout();
update stores set busy_until = now() - interval '1 minute' where id = :burger;
select app.busy_expire();
select is((select prep_minutes from stores where id = :burger), :base, 'passou a hora: o prazo volta sozinho');
select is((select busy_extra_minutes from stores where id = :burger), 0, 'e a cozinha cheia desliga');

-- ---------------------------------------------------------------- motoboy não chegou
select pg_temp.login(:gabriel);
select partner_set_online(false, -17.0358, -48.2962);
select pg_temp.logout();
select pg_temp.new_order('cartao_entrega', :ad1) as m1 \gset
select pg_temp.login(:dono);
select throws_ok(format('select store_courier_late(%L)', :'m1'), null, 'Use este aviso quando o pedido estiver pronto esperando o entregador', 'antes de ficar pronto não avisa');
select store_advance_order(:'m1');
select is((select status::text from orders where id = :'m1'), 'pronto', 'pedido pronto');
select throws_ok(format('select store_courier_late(%L)', :'m1'), null, 'Espere 20 minutos com o pedido pronto antes de avisar a central', 'pronto há pouco: ainda não avisa');
select pg_temp.logout();
update order_events set at = now() - interval '25 minutes' where order_id = :'m1' and status = 'pronto';
select pg_temp.login(:cli);
select throws_ok(format('select store_courier_late(%L)', :'m1'), null, 'Pedido não encontrado', 'quem não é da loja não avisa');
select pg_temp.login(:dono);
select ok((store_courier_late(:'m1')->>'reported')::boolean, 'pronto há 25 minutos: a loja avisa a central');
select pg_temp.logout();
select ok((select dispatch_alert and courier_late_at is not null from orders where id = :'m1'), 'o pedido fica marcado com prioridade para a central');
select pg_temp.login(:franq);
select is(jsonb_array_length(city_health(:orizona)->'courier_late'), 1, 'a saúde da operação mostra o aviso da loja');
select pg_temp.login(:dono);
select lives_ok(format('select store_cancel_order(%L, %L)', :'m1', 'Motoboy não chegou'), 'a loja pode cancelar');
select pg_temp.logout();
select is((select unattended_fee_cents from orders where id = :'m1'), 0, 'e não paga a taxa Não atendido');

-- ---------------------------------------------------------------- entregador parado
select pg_temp.login(:gabriel);
select partner_set_online(true, -17.0358, -48.2962);
select pg_temp.logout();
select pg_temp.new_order('cartao_entrega', :ad1) as s1 \gset
select pg_temp.login(:gabriel);
select partner_accept_offer((select id from dispatch_offers where order_id = :'s1' and responded_at is null));
select pg_temp.logout();
select app.as_server();
update orders set partner_accepted_at = now() - interval '30 minutes' where id = :'s1';
select pg_temp.login(:franq);
select is(city_health(:orizona)->'stalled'->0->>'stage', 'coleta', 'aceitou há 30 minutos e não chegou na loja: aparece como parado');
select pg_temp.login(:franq_leo);
select throws_ok(format('select city_health(%L)', :orizona), null, null, 'franqueado de outra cidade não vê');

-- ---------------------------------------------------------------- SOS
select pg_temp.login(:gabriel);
select partner_occurrence('sos') as sos \gset
select pg_temp.logout();
select ok((select category = 'sos' and body like '%google.com/maps?q=-17.0358%' from support_tickets where id = :'sos'), 'o SOS leva a última localização');
select ok((select dispatch_alert from orders where id = :'s1'), 'e acende o aviso da entrega em andamento');
select pg_temp.login(:franq);
select is(jsonb_array_length(city_health(:orizona)->'sos'), 1, 'a central vê o SOS na saúde da operação');
select pg_temp.logout();

select * from finish();
rollback;
