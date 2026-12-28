-- Pedido no caminho (28/12): o pedido pronto que já espera vai para o entregador que o encaixa com menos volta na
-- rota, e não para quem está mais perto da loja indo para o outro lado. Só com a ferramenta ligada pelo franqueado;
-- o limite de entregas, o livre na porta da loja e o aceite do entregador continuam como eram.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(44);
update public.cities set rules = rules || '{"dispatch_when": "aceite", "auto_dispatch": 1, "dispatch_start_radius_km": 5, "dispatch_radius_km": 5, "partner_max_orders": 2}' where id = 'c0000000-0000-0000-0000-00000000000a';
create or replace function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
end $$;
create or replace function pg_temp.logout() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
create or replace function pg_temp.offer(o uuid) returns public.dispatch_offers language sql as $$
  select * from public.dispatch_offers where order_id = o and responded_at is null limit 1;
$$;
-- Pedido de entrega aceito pela loja. `ready_min`: marcado pronto há tantos minutos (nulo = ainda em preparo).
-- Nasce com o despacho automático desligado, para o teste chamar o despacho na hora certa.
create or replace function pg_temp.new_order(addr uuid, ready_min int default null) returns uuid language plpgsql as $$
declare
  oid uuid;
  itens jsonb;
begin
  perform pg_temp.logout();
  update public.cities set rules = rules || '{"auto_dispatch": 0}' where id = 'c0000000-0000-0000-0000-00000000000a';
  select jsonb_build_array(jsonb_build_object('product_id', id, 'quantity', 1)) into itens
  from public.products where store_id = '5a000000-0000-0000-0000-000000000001' and name = 'Item simples';
  perform pg_temp.login('a0000000-0000-0000-0000-000000000006');
  oid := (public.place_order('5a000000-0000-0000-0000-000000000001', 'entrega', addr, itens, 'dinheiro_entrega') ->> 'order_id')::uuid;
  perform pg_temp.login('a0000000-0000-0000-0000-000000000004');
  perform public.store_accept_order(oid);
  if ready_min is not null then
    while (select status from public.orders where id = oid) <> 'pronto' loop
      perform public.store_advance_order(oid);
    end loop;
  end if;
  perform pg_temp.logout();
  if ready_min is not null then
    update public.order_events set at = now() - make_interval(mins => ready_min) where order_id = oid and status = 'pronto';
  end if;
  update public.cities set rules = rules || '{"auto_dispatch": 1}' where id = 'c0000000-0000-0000-0000-00000000000a';
  update public.orders set dispatch_alert = false, dispatch_round = 0 where id = oid;
  return oid;
end $$;
-- Tira a oferta aberta do pedido (como se o tempo tivesse acabado) para o próximo teste começar limpo.
create or replace function pg_temp.clear_offer(o uuid) returns void language plpgsql as $$
begin
  perform app.as_server();
  update public.dispatch_offers set responded_at = now(), response = 'cancelado' where order_id = o and responded_at is null;
  update public.orders set status = 'cancelado_sistema' where id = o and partner_id is null;
end $$;

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set dono '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set reuber '''a0000000-0000-0000-0000-000000000011'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set ad_norte '''ad000000-0000-0000-0000-0000000000a1'''
\set ad_vizinho '''ad000000-0000-0000-0000-0000000000a2'''
\set ad_sul '''ad000000-0000-0000-0000-0000000000a3'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0 where id = :burger;
update profiles set full_name = 'Karoline Souza', cpf = '12345678909' where id = :cli;
select st_y(location::geometry) as slat, st_x(location::geometry) as slng from stores where id = :burger \gset
-- Três casas na mesma rua que sobe e desce da loja: uma 1,5 km ao norte, a vizinha dela 110 m adiante e uma 2 km ao sul.
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location)
select v.id, :cli, :orizona, n.id, 'Rua 5', v.num, st_setsrid(st_makepoint(:slng, :slat + v.dlat), 4326)::geography
from neighborhoods n,
     (values (:ad_norte::uuid, '30', 0.0135), (:ad_vizinho::uuid, '42', 0.0145), (:ad_sul::uuid, '900', -0.0180)) v(id, num, dlat)
where n.city_id = :orizona and n.name = 'Campo Formoso';
delete from city_autopilot where city_id = :orizona;

-- ---------------------------------------------------------------- 1. a conta da rota
select is(round(app.route_length_m(
    st_setsrid(st_makepoint(:slng, :slat), 4326)::geography,
    array[st_setsrid(st_makepoint(:slng, :slat + 0.009), 4326)::geography],
    array[st_setsrid(st_makepoint(:slng, :slat + 0.018), 4326)::geography]) / 100)::int,
  round(st_distance(st_setsrid(st_makepoint(:slng, :slat), 4326)::geography, st_setsrid(st_makepoint(:slng, :slat + 0.018), 4326)::geography) / 100)::int,
  'uma coleta e uma entrega na mesma reta: o caminho é a soma dos dois trechos');
select is(round(app.route_length_m(
    st_setsrid(st_makepoint(:slng, :slat), 4326)::geography, '{}',
    array[st_setsrid(st_makepoint(:slng, :slat + 0.018), 4326)::geography, st_setsrid(st_makepoint(:slng, :slat + 0.009), 4326)::geography]) / 100)::int,
  round(st_distance(st_setsrid(st_makepoint(:slng, :slat), 4326)::geography, st_setsrid(st_makepoint(:slng, :slat + 0.018), 4326)::geography) / 100)::int,
  'as entregas entram da mais perto para a mais longe, não na ordem em que chegaram');
select is(app.route_length_m(st_setsrid(st_makepoint(:slng, :slat), 4326)::geography, '{}', '{}'), 0::numeric, 'sem parada o caminho é zero');
select is(app.route_length_m(null, '{}', '{}'), null, 'sem ponto de partida não há conta');

-- ---------------------------------------------------------------- 2. dois entregadores ocupados
-- Gabriel aceita um pedido para o norte; Reuber, um para o sul. Cada um fica com 1 de 2 vagas.
select pg_temp.login(:gabriel);
select partner_set_online(true, :slat, :slng);
select pg_temp.new_order(:ad_norte) as p1 \gset
select app.dispatch_order(:'p1');
select is((pg_temp.offer(:'p1')).partner_id, :gabriel::uuid, 'sozinho, Gabriel recebe o pedido do norte');
select ok(not ((pg_temp.offer(:'p1')).details ? 'on_route'), 'entregador livre recebe oferta comum, sem o aviso de caminho');
select pg_temp.login(:gabriel);
select partner_accept_offer((pg_temp.offer(:'p1')).id);
select partner_set_online(false, :slat, :slng);
select pg_temp.login(:reuber);
select partner_set_online(true, :slat, :slng);
select pg_temp.new_order(:ad_sul) as p2 \gset
select app.dispatch_order(:'p2');
select is((pg_temp.offer(:'p2')).partner_id, :reuber::uuid, 'Reuber recebe o pedido do sul');
select pg_temp.login(:reuber);
select partner_accept_offer((pg_temp.offer(:'p2')).id);
-- Agora: Reuber a 300 m da loja (lado sul); Gabriel a 700 m (lado norte). Os dois ainda vão buscar na loja.
select partner_set_online(true, :slat - 0.0027, :slng);
select pg_temp.login(:gabriel);
select partner_set_online(true, :slat + 0.0063, :slng);
select pg_temp.logout();

select pg_temp.new_order(:ad_vizinho, 10) as probe \gset
select ok((select app.on_route_detour_m(:gabriel, p.position, o) between 60 and 200
           from partners p, orders o where p.id = :gabriel and o.id = :'probe'),
  'para o Gabriel o pedido do vizinho aumenta a rota em pouco mais de 100 m');
select is((select app.on_route_detour_m(:reuber, p.position, o) from partners p, orders o where p.id = :reuber and o.id = :'probe'),
  null, 'para o Reuber seria ir ao norte e voltar: passa do desvio da cidade e não conta como caminho');
update cities set rules = rules || '{"on_route_detour_m": 50}' where id = :orizona;
select is((select app.on_route_detour_m(:gabriel, p.position, o) from partners p, orders o where p.id = :gabriel and o.id = :'probe'),
  null, 'o desvio máximo é regra da cidade: com 50 m o do Gabriel já não cabe');
update cities set rules = rules || '{"on_route_detour_m": 900000}' where id = :orizona;
select is(app.on_route_max_m(:orizona), 3000, 'e nunca passa de 3 km, mesmo que a regra da cidade peça mais');
update cities set rules = rules - 'on_route_detour_m' where id = :orizona;
select is((select app.on_route_detour_m(:dono, p.position, o) from partners p, orders o where p.id = :gabriel and o.id = :'probe'),
  null, 'quem não tem entrega andando não tem rota');

-- ---------------------------------------------------------------- 3. quando a regra vale
select ok(not (select app.on_route_for(o) from orders o where o.id = :'probe'), 'sem o franqueado ligar, não vale para nenhum pedido');
select pg_temp.login(:operador);
select throws_ok(format('select city_autopilot_save(%L, %L)', :orizona, '{"enabled": true, "tools": ["limite", "chamar", "caminho"]}'),
  'Só o franqueado muda o que o sistema faz sozinho', 'o operador não liga o pedido no caminho');
select pg_temp.login(:franq);
select throws_ok(format('select city_autopilot_save(%L, %L)', :orizona, '{"tools": ["caminho", "atalho"]}'),
  'Ferramenta desconhecida', 'ferramenta que não existe continua recusada');
select is(city_autopilot_save(:orizona, '{"tools": ["limite", "chamar", "caminho"]}') -> 'tools', '["caminho", "chamar", "limite"]'::jsonb,
  'o franqueado marca o pedido no caminho');
select pg_temp.logout();
select ok(not (select app.on_route_for(o) from orders o where o.id = :'probe'), 'marcado mas com o automático desligado: ainda não vale');
select pg_temp.login(:franq);
select city_autopilot_save(:orizona, '{"enabled": true}');
select pg_temp.logout();
select ok((select app.on_route_for(o) from orders o where o.id = :'probe'), 'automático ligado e pedido pronto há 10 min: vale');
select ok(not (select app.on_route_for(o) from orders o where o.id = :'p1'), 'pedido que já tem entregador não entra');
select pg_temp.new_order(:ad_vizinho, 1) as novo \gset
select ok(not (select app.on_route_for(o) from orders o where o.id = :'novo'), 'pedido que ficou pronto há 1 min (menos que a espera de 3) segue a regra de sempre');
select pg_temp.new_order(:ad_vizinho) as preparo \gset
select ok(not (select app.on_route_for(o) from orders o where o.id = :'preparo'), 'pedido ainda em preparo não entra');

-- ---------------------------------------------------------------- 4. o despacho
-- Pedido novo (pronto há 1 min): vai para o mais perto da loja, como sempre.
select app.dispatch_order(:'novo');
select is((pg_temp.offer(:'novo')).partner_id, :reuber::uuid, 'pedido sem atraso: Reuber, o mais perto da loja, recebe');
select ok(not ((pg_temp.offer(:'novo')).details ? 'on_route'), 'e a oferta não leva o aviso de caminho');
select pg_temp.clear_offer(:'novo');
select pg_temp.clear_offer(:'preparo');

-- Pedido atrasado com a ferramenta ligada: vai para o Gabriel, que entrega na casa ao lado.
select app.dispatch_order(:'probe');
select is((pg_temp.offer(:'probe')).partner_id, :gabriel::uuid, 'pedido pronto há 10 min: Gabriel, que passa perto, recebe antes do Reuber');
select ok(((pg_temp.offer(:'probe')).details #>> '{on_route,detour_m}')::int between 60 and 200, 'a oferta diz o desvio (pouco mais de 100 m)');
select is(((pg_temp.offer(:'probe')).details #>> '{on_route,waiting_min}')::int, 10, 'e há quanto tempo o pedido espera');
select is((pg_temp.offer(:'probe')).amount_cents,
  (select app.partner_pay(o.city_id, app.km(s.location, app.order_destination(o))) + app.offer_bonus_for(o, :gabriel) + o.delivery_surcharge_cents
   from orders o join stores s on s.id = o.store_id where o.id = :'probe'),
  'o valor da oferta é o mesmo de qualquer entrega');

-- A página das Ferramentas
select pg_temp.login(:operador);
select is((city_peak_tools(:orizona) #>> '{on_route,today_offered}')::int, 1, 'a página conta a oferta no caminho de hoje');
select is((city_peak_tools(:orizona) #>> '{on_route,today_accepted}')::int, 0, 'ainda não aceita');
select is((city_peak_tools(:orizona) #>> '{on_route,auto_dispatch}')::boolean, true, 'e diz que a cidade tem despacho automático');
select is((city_peak_tools(:orizona) #>> '{on_route,max_detour_m}')::int, 800, 'desvio padrão de 800 m');

-- O entregador aceita como qualquer oferta
select pg_temp.login(:gabriel);
select partner_accept_offer((pg_temp.offer(:'probe')).id);
select pg_temp.logout();
select is((select partner_id from orders where id = :'probe'), :gabriel::uuid, 'Gabriel aceita e o pedido é dele');
select pg_temp.login(:operador);
select is((city_peak_tools(:orizona) #>> '{on_route,today_accepted}')::int, 1, 'a página conta o aceite');
select pg_temp.logout();

-- O limite continua valendo: Gabriel está com 2 de 2 e não recebe o próximo, mesmo sendo o caminho dele.
select pg_temp.new_order(:ad_vizinho, 10) as cheio \gset
select app.dispatch_order(:'cheio');
select is((pg_temp.offer(:'cheio')).partner_id, :reuber::uuid, 'com o Gabriel cheio, o pedido vai para quem tem vaga');
select ok(not ((pg_temp.offer(:'cheio')).details ? 'on_route'), 'e para o Reuber é oferta comum');
select pg_temp.login(:operador);
select is((city_peak_tools(:orizona) #>> '{on_route,fit}')::int, 0, 'a página avisa: nenhum pedido esperando tem entregador com vaga passando perto');
select pg_temp.logout();
select pg_temp.clear_offer(:'cheio');

-- Com o automático desligado tudo volta à regra de sempre
select pg_temp.login(:franq);
select city_autopilot_save(:orizona, '{"enabled": false}');
select pg_temp.logout();
update cities set rules = rules || '{"partner_max_orders": 3}' where id = :orizona;
select pg_temp.new_order(:ad_vizinho, 10) as desligado \gset
select app.dispatch_order(:'desligado');
select is((pg_temp.offer(:'desligado')).partner_id, :reuber::uuid, 'automático desligado: o mais perto da loja recebe, mesmo com o Gabriel no caminho');
select pg_temp.clear_offer(:'desligado');

-- Livre na porta da loja continua na frente de quem passa perto
select pg_temp.login(:franq);
select city_autopilot_save(:orizona, '{"enabled": true}');
select pg_temp.login(:reuber);
select partner_set_online(false, :slat, :slng);
select pg_temp.logout();
update partners set online = true, position = st_setsrid(st_makepoint(:slng, :slat + 0.001), 4326)::geography, position_updated_at = now(),
  status = 'aprovado', work_mode = 'entregas'
where id = (select p.id from partners p where p.city_id = :orizona and p.id not in (:gabriel, :reuber) and p.status = 'aprovado' and not p.moto_only
            and app.partner_active_orders(p.id) = 0 order by p.id limit 1)
returning id as livre \gset
select pg_temp.new_order(:ad_vizinho, 10) as porta \gset
select app.dispatch_order(:'porta');
select is((pg_temp.offer(:'porta')).partner_id, :'livre'::uuid, 'entregador livre a 100 m da loja recebe antes de quem passa perto com entrega');

-- ---------------------------------------------------------------- 5. permissões
select pg_temp.login(:operador);
select throws_ok(format('select app.on_route_now(%L)', :orizona), '42501', null, 'a conta da página é interna');
select throws_ok($$ select app.route_length_m(null, '{}', '{}') $$, '42501', null, 'a conta da rota é interna');
select throws_ok(format('select app.on_route_detour_m(%L, null, null)', :gabriel), '42501', null, 'o desvio de um entregador é interno');
select throws_ok($$ select app.on_route_for(null) $$, '42501', null, 'a regra é interna');
select throws_ok(format('select app.on_route_max_m(%L)', :orizona), '42501', null, 'o desvio máximo é interno');
select pg_temp.login(:cli);
select throws_ok(format('select city_peak_tools(%L)', :orizona), null, null, 'cliente não lê as ferramentas da cidade');
select pg_temp.logout();

select * from finish();
rollback;
