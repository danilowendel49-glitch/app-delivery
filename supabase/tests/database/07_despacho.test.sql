-- Despacho automático com vários entregadores: ordem por distância, recusa, tempo esgotado,
-- rodadas com bônus, pedido duplo, privacidade antes do aceite, rota, carteira e metas.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(70);
-- Estes testes olham o despacho mais perto; chamam o entregador logo no aceite (regra "aceite" da cidade).
-- A hora de chamar (pronto, antes, aceite) é testada no 101.
-- A espera de quem recusou (5 min) fica desligada aqui para as rodadas correrem em seguida; ela é testada no 134.
update public.cities set rules = rules || '{"dispatch_when": "aceite", "decline_cooldown_min": 0}' where id = 'c0000000-0000-0000-0000-00000000000a';

-- O código de entrega só o cliente enxerga; o teste lê como dono do banco
create or replace function pg_temp.code(o uuid) returns text language sql security definer as $$
  select delivery_code::text from public.orders where id = o;
$$;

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
-- Oferta aberta de um pedido (lida como administrador)
create or replace function pg_temp.offer(o uuid) returns public.dispatch_offers language sql as $$
  select * from public.dispatch_offers where order_id = o and responded_at is null limit 1;
$$;
-- Cada entregador que recebe a oferta recusa, até o pedido chegar na rodada pedida
create or replace function pg_temp.decline_until(o uuid, target int) returns int language plpgsql as $$
declare
  d public.dispatch_offers;
  n int := 0;
begin
  loop
    perform pg_temp.logout();
    select * into d from public.dispatch_offers where order_id = o and responded_at is null;
    exit when d.id is null or d.round >= target or n > 20;
    perform pg_temp.login(d.partner_id);
    perform public.partner_decline_offer(d.id);
    n := n + 1;
  end loop;
  perform pg_temp.logout();
  return n;
end $$;

\set cli '''a0000000-0000-0000-0000-000000000006'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set leo '''a0000000-0000-0000-0000-000000000009'''
\set reuber '''a0000000-0000-0000-0000-000000000011'''
\set carlos '''a0000000-0000-0000-0000-000000000012'''
\set marcos '''a0000000-0000-0000-0000-000000000013'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

-- Preparação: Burger aberto o dia todo (Praça da Matriz: -17.0331, -48.2962) e endereço no Campo Formoso
delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select 'ad000000-0000-0000-0000-000000000001', :cli, :orizona, n.id, 'Rua 5, Qd. 12', '30'
from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
update profiles set full_name = 'Karoline Souza', cpf = '12345678909' where id = :cli;
update partner_goals set target = 1, until_time = null where city_id = :orizona and period = 'dia';
select format('[{"product_id": "%s", "quantity": 2}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset

-- ---------------------------------------------------------------------------
-- Ficar online
-- ---------------------------------------------------------------------------
select pg_temp.login(:cli);
select throws_ok($$select partner_set_online(true, -17.03, -48.29)$$, 'Você ainda não é parceiro', 'cliente não fica online');
select pg_temp.login(:gabriel);
select throws_ok($$select partner_set_online(true)$$, 'Ligue a localização do celular para receber pedidos', 'online exige localização');
select lives_ok($$select partner_set_online(true, -17.0358, -48.2962)$$, 'Gabriel online a 300 m da loja');
select throws_ok($$update partners set accept_rate = 100 where id = auth.uid()$$,
  'Cidade, situação e nota do parceiro só a cidade altera', 'entregador não mexe na própria taxa de aceite');
select pg_temp.login(:reuber);
select partner_set_online(true, -17.0439, -48.2962);   -- 1,2 km
select pg_temp.login(:carlos);
select partner_set_online(true, -17.0601, -48.2962);   -- 3 km: fora da área inicial de 2 km
select pg_temp.login(:marcos);
select partner_set_online(true, -17.1050, -48.2962);   -- 8 km: fora do raio de 5 km
select pg_temp.login(:leo);
select partner_set_online(true, -17.0331, -48.2962);   -- em cima da loja, mas é de Leopoldo
select pg_temp.logout();
select is((select count(*)::int from partners where online), 5, 'cinco entregadores online');
select is((select count(*)::int from partner_sessions where ended_at is null), 5, 'tempo online começa a contar');

-- Início do app avisa quem está longe das lojas (senão o pedido nunca chega e ninguém sabe por quê)
select pg_temp.login(:gabriel);
select ok((partner_home() ->> 'nearest_store_km')::numeric < 1, 'Gabriel está perto de uma loja');
select is((partner_home() ->> 'radius_km')::numeric, 5::numeric, 'início mostra o raio do despacho');
select ok((partner_home() -> 'city_center' ->> 'lat')::float8 between -17.1 and -17.0, 'centro da cidade fica em Orizona');
select pg_temp.login(:marcos);
select ok((partner_home() ->> 'nearest_store_km')::numeric > 5, 'Marcos, a 8 km, aparece como longe das lojas');
select pg_temp.login(:leo);
select ok((partner_home() -> 'city_center' ->> 'lat')::float8 between -16.7 and -16.6, 'centro de Leopoldo é o de Leopoldo');
select is((partner_home() ->> 'waiting_orders')::int, 0, 'nenhum pedido esperando ainda');

-- ---------------------------------------------------------------------------
-- Pedido A: aceito pela loja, vai para o mais perto
-- ---------------------------------------------------------------------------
select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'dinheiro_entrega') ->> 'order_id' as pa \gset
select pg_temp.login(:loja);
select store_accept_order(:'pa');
select pg_temp.logout();

select is((pg_temp.offer(:'pa')).partner_id, :gabriel::uuid, 'oferta vai para o entregador mais perto');
select is((pg_temp.offer(:'pa')).round, 1, 'primeira rodada');
select is((pg_temp.offer(:'pa')).amount_cents, 500, 'valor: R$ 5,00 até 3 km');
select is((pg_temp.offer(:'pa')).expires_at, now() + interval '30 seconds', '30 segundos para aceitar');
select is((pg_temp.offer(:'pa')).details ->> 'neighborhood', 'Campo Formoso', 'oferta mostra o bairro');
select ok(not ((pg_temp.offer(:'pa')).details::text ~* 'karoline|rua 5|9000'), 'oferta não mostra nome, rua nem telefone do cliente');
select ok(((pg_temp.offer(:'pa')).details ->> 'delivery_km')::numeric between 1.5 and 2.5, 'distância da loja ao bairro');
select is(app.partner_pay(:orizona, 4.2), 700, 'R$ 1,00 por km acima de 3 km');

select (pg_temp.offer(:'pa')).id as oa \gset
select pg_temp.login(:gabriel);
select is_empty(format($$select id from orders where id = '%s'$$, :'pa'), 'antes de aceitar, o entregador não vê o pedido');
select throws_ok(format($$select order_customer('%s')$$, :'pa'), 'Pedido não encontrado', 'nem os dados do cliente');
select pg_temp.login(:reuber);
select is_empty('select id from dispatch_offers where partner_id <> auth.uid()', 'cada um só vê as próprias ofertas');
select throws_ok(format($$select partner_accept_offer('%s')$$, :'oa'), 'Oferta não encontrada', 'não aceita oferta de outro');
select pg_temp.login(:gabriel);
update dispatch_offers set response = 'aceitou', responded_at = now() where id = :'oa';
select pg_temp.logout();
select is((pg_temp.offer(:'pa')).id, :'oa'::uuid, 'oferta não se responde mexendo na tabela');

-- Gabriel recusa: vai para o Reuber
select pg_temp.login(:gabriel);
select partner_decline_offer(:'oa');
select pg_temp.logout();
select is((pg_temp.offer(:'pa')).partner_id, :reuber::uuid, 'recusou: vai para o próximo mais perto');
select is((select accept_rate from partners where id = :gabriel), null, 'taxa de aceite só conta a partir de 10 ofertas');
insert into dispatch_offers (city_id, order_id, partner_id, amount_cents, sent_at, responded_at, response)
select :orizona, :'pa', :gabriel, 500, now() - interval '1 day', now() - interval '1 day', 'recusou' from generate_series(1, 9);
select app.refresh_accept_rate(:gabriel);
select is((select accept_rate from partners where id = :gabriel), 0.00, 'dez recusas: taxa de aceite zero');
select is((select app.partner_level(p) from partners p where id = :gabriel), 'Bronze', 'e perde o nível Ouro');
delete from dispatch_offers where sent_at < now() - interval '12 hours';
select app.refresh_accept_rate(:gabriel);

-- Reuber deixa o tempo passar
update dispatch_offers set expires_at = now() - interval '1 second' where order_id = :'pa' and responded_at is null;
select app.run_dispatch();
select is((select response from dispatch_offers where order_id = :'pa' and partner_id = :reuber), 'expirou', 'tempo esgotado: oferta vence');
select ok((pg_temp.offer(:'pa')).id is null, 'Carlos, a 3 km, ainda está fora da área inicial de 2 km');
select is(app.dispatch_radius_m(o), 2000::numeric, 'área começa com 2 km') from orders o where id = :'pa';
-- 1 minuto depois a área já cresceu para 4 km
update orders set dispatch_started_at = now() - interval '61 seconds' where id = :'pa';
select is(app.dispatch_radius_m(o), 4000::numeric, 'a cada 30 s a área cresce 1 km') from orders o where id = :'pa';
select app.run_dispatch();
select is((pg_temp.offer(:'pa')).partner_id, :carlos::uuid, 'área cresceu: vai para o terceiro');
update orders set dispatch_started_at = now() - interval '10 minutes', dispatch_alert = false where id = :'pa';
select is(app.dispatch_radius_m(o), 5000::numeric, 'área para no máximo da cidade (5 km)') from orders o where id = :'pa';

-- Ninguém aceita por 3 rodadas: sobe o valor e alerta a cidade
select is(pg_temp.decline_until(:'pa', 4), 7, 'três rodadas recusadas');
select is((select dispatch_round from orders where id = :'pa'), 4, 'quarta rodada');
select is((select dispatch_bonus_cents from orders where id = :'pa'), 200, 'bônus de R$ 2,00');
select ok((select dispatch_alert from orders where id = :'pa'), 'cidade é alertada ("precisa de você")');
select is((pg_temp.offer(:'pa')).amount_cents, 500, 'quem já recusou este pedido recebe a oferta sem o bônus');
-- O bônus é para quem ainda não recusou: o Gabriel entra aqui como entregador novo neste pedido
select app.as_server();
update dispatch_offers set responded_at = now(), response = 'cancelado' where order_id = :'pa' and responded_at is null;
delete from dispatch_offers where order_id = :'pa' and partner_id = :gabriel;
select app.dispatch_order(:'pa');
select is((pg_temp.offer(:'pa')).partner_id, :gabriel::uuid, 'o pedido vai para quem ainda não recusou');
select is((pg_temp.offer(:'pa')).amount_cents, 700, 'e para ele a oferta já vem com o bônus');
select is((select count(*)::int from dispatch_offers where partner_id in (:marcos, :leo)), 0, 'fora do raio e de outra cidade nunca recebem');

-- Gabriel aceita
select (pg_temp.offer(:'pa')).id as oa \gset
select pg_temp.login(:gabriel);
select is(partner_accept_offer(:'oa'), :'pa'::uuid, 'Gabriel aceita');
select throws_ok(format($$select partner_accept_offer('%s')$$, :'oa'), 'Esta oferta já foi respondida', 'não aceita duas vezes');
select is((select order_customer(:'pa')), '{"name": "Karoline S.", "phone": "(62) 9****-0006", "orders_here": null}'::jsonb,
  'depois do aceite: nome curto e telefone mascarado');
select pg_temp.logout();
select ok((select partner_id = :gabriel and not dispatch_alert and partner_amount_cents = 700 and partner_bonus_cents = 200
           from orders where id = :'pa'), 'pedido fica com o Gabriel, valor e bônus guardados');

-- ---------------------------------------------------------------------------
-- Pedido B: Gabriel tem 1 entrega e ainda pode pegar outra (até 2)
-- ---------------------------------------------------------------------------
select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'pix_online') ->> 'order_id' as pb \gset
select pg_temp.logout();
update payments set gateway_id = 'pay_desp' where order_id = :'pb';
set local role service_role;
select payment_event('pay_desp', 'PAYMENT_RECEIVED', (select amount_cents from payments where order_id = :'pb'));
reset role;
select pg_temp.login(:loja);
select store_accept_order(:'pb');
select pg_temp.logout();
select is((pg_temp.offer(:'pb')).partner_id, :gabriel::uuid, 'com 1 entrega, o mais perto ainda recebe');
select ok(((pg_temp.offer(:'pb')).details ->> 'paid_online')::boolean, 'oferta avisa que foi pago pelo app');
select (pg_temp.offer(:'pb')).id as ob \gset
select pg_temp.login(:gabriel);
select is(partner_accept_offer(:'ob'), :'pb'::uuid, 'Gabriel fica com 2 entregas');

-- Pedido B2: Gabriel já tem 2, passa para o próximo mais perto
select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'dinheiro_entrega') ->> 'order_id' as pb2 \gset
select pg_temp.login(:loja);
select store_accept_order(:'pb2');
select pg_temp.logout();
select is((pg_temp.offer(:'pb2')).partner_id, :reuber::uuid, 'com 2 entregas, a oferta vai para o próximo mais perto');
-- Mesmo com uma oferta antiga aberta, quem tem 2 entregas não consegue aceitar a terceira
insert into dispatch_offers (id, city_id, order_id, partner_id, amount_cents, expires_at)
values ('0f000000-0000-0000-0000-000000000001', :orizona, :'pb2', :gabriel, 500, now() + interval '30 seconds');
select pg_temp.login(:gabriel);
select throws_ok($$select partner_accept_offer('0f000000-0000-0000-0000-000000000001')$$,
  'Você já está com o máximo de entregas. Termine uma para pegar outra.', 'limite de 2 entregas ao aceitar');
select pg_temp.logout();
delete from dispatch_offers where id = '0f000000-0000-0000-0000-000000000001';
select pg_temp.login(:reuber);
select partner_accept_offer((pg_temp.offer(:'pb2')).id);
select partner_set_online(false);

-- ---------------------------------------------------------------------------
-- Pedidos C e D, mesma loja e mesmo bairro: oferta dupla
-- ---------------------------------------------------------------------------
select pg_temp.login(:carlos);
select partner_set_online(false);
select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'cartao_entrega') ->> 'order_id' as pc \gset
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'cartao_entrega') ->> 'order_id' as pd \gset
select pg_temp.login(:loja);
select store_accept_order(:'pc');
select store_accept_order(:'pd');
select pg_temp.logout();
select is((select count(*)::int from dispatch_offers where order_id in (:'pc', :'pd')), 0, 'sem ninguém com vaga, os pedidos esperam');
select pg_temp.login(:carlos);
select partner_set_online(true, -17.0500, -48.2962);   -- 1,9 km
select pg_temp.logout();
select ok((select count(*) = 2 and count(distinct group_id) = 1 and bool_and(partner_id = :carlos)
           from dispatch_offers where order_id in (:'pc', :'pd') and responded_at is null), 'os dois vão juntos para o Carlos');
select pg_temp.login(:carlos);
select partner_accept_offer((pg_temp.offer(:'pc')).id);
select pg_temp.logout();
select is((select count(*)::int from orders where id in (:'pc', :'pd') and partner_id = :carlos), 2, 'aceitou os dois de uma vez');

-- ---------------------------------------------------------------------------
-- Cancelamento com oferta aberta
-- ---------------------------------------------------------------------------
select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'dinheiro_entrega') ->> 'order_id' as pe \gset
select pg_temp.login(:marcos);
select partner_ping(-17.0340, -48.2962);
select pg_temp.login(:loja);
select store_accept_order(:'pe');
select pg_temp.logout();
select is((pg_temp.offer(:'pe')).partner_id, :marcos::uuid, 'Marcos chegou perto e recebe');
select (pg_temp.offer(:'pe')).id as oe \gset
select pg_temp.login(:loja);
select store_cancel_order(:'pe', 'Acabou o produto');
select pg_temp.logout();
select is((select response from dispatch_offers where id = :'oe'), 'cancelado', 'pedido cancelado fecha a oferta');

-- GPS parado há 15 minutos: fica offline sozinho
update partners set position_updated_at = now() - interval '20 minutes' where id = :marcos;
select app.run_dispatch();
select ok(not (select online from partners where id = :marcos), 'sem sinal do GPS, sai do ar');

-- ---------------------------------------------------------------------------
-- Rota do Gabriel até a entrega
-- ---------------------------------------------------------------------------
select pg_temp.login(:gabriel);
select throws_ok(format($$select partner_arrived('%s', 'cliente')$$, :'pa'), 'Pegue o pedido na loja primeiro', 'não chega no cliente sem coletar');
select throws_ok(format($$select partner_pickup_order('%s')$$, :'pc'), 'Pedido não encontrado', 'não coleta pedido de outro');
select partner_arrived(:'pa', 'loja');
select partner_pickup_order(:'pa');
select is((select status::text from orders where id = :'pa'), 'coletado', 'peguei o pedido (a loja tinha esquecido o "pronto")');
select partner_arrived(:'pa', 'cliente');
select is(complete_order(:'pa', '0000'), false, 'código errado');
select complete_order(:'pa', pg_temp.code(:'pa'));
select pg_temp.logout();
select is((select status::text from orders where id = :'pa'), 'entregue', 'entregue com o código');

-- Carteira e metas
select is((select jsonb_object_agg(kind, amount_cents) from wallet_entries where owner_id = :gabriel),
  jsonb_build_object('entrega', 500, 'bonus', 200, 'meta', 2000, 'dinheiro_recebido', -(select total_cents from orders where id = :'pa')),
  'carteira: entrega, bônus, meta do dia e o dinheiro que ele recebeu');
select pg_temp.login(:gabriel);
select is((partner_wallet('semana') ->> 'balance_cents')::int, 2700 - (select total_cents from orders where id = :'pa'),
  'saldo da semana desconta o dinheiro recebido do cliente');
select is((partner_home() ->> 'deliveries_today')::int, 1, 'início mostra entregas de hoje');
select ok((select (g ->> 'paid')::boolean and (g ->> 'done')::int = 1 from jsonb_array_elements(partner_goals_progress() -> 'goals') g
           where g ->> 'period' = 'dia'), 'meta do dia aparece como batida');
select is((partner_wallet('semana') ->> 'deliveries')::int, 1, 'carteira conta a entrega da semana');
select pg_temp.logout();

-- A carteira conta pela hora da entrega: mexer no pedido depois não traz entrega antiga para a semana
update order_events set at = now() - interval '40 days' where order_id = :'pa' and status = 'entregue';
update orders set updated_at = now() where id = :'pa';
select pg_temp.login(:gabriel);
select is((partner_wallet('semana') ->> 'deliveries')::int, 0, 'entrega antiga alterada hoje não entra na semana');
select is(jsonb_array_length(partner_wallet('semana') -> 'recent'), 0, 'nem na lista de entregas da semana');
select pg_temp.logout();

select * from finish();
rollback;
