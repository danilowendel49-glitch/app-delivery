-- Atenção da central: horários de cada etapa dos pedidos em andamento e o "Estou cuidando".
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(16);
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

select pg_temp.login(:gabriel);
select partner_set_online(true, -17.0358, -48.2962);
select pg_temp.logout();

select pg_temp.new_order('cartao_entrega', :ad1) as w1 \gset

-- ---------------------------------------------------------------- quem vê
select pg_temp.login(:cli);
select throws_ok(format('select city_watch(%L)', :orizona), null, 'Sem acesso a esta cidade', 'cliente não vê a atenção da central');
select pg_temp.login(:dono);
select throws_ok(format('select city_watch(%L)', :orizona), null, 'Sem acesso a esta cidade', 'loja não vê a atenção da central');
select pg_temp.login(:franq_leo);
select throws_ok(format('select city_watch(%L)', :orizona), null, 'Sem acesso a esta cidade', 'franqueado de outra cidade não vê');

-- ---------------------------------------------------------------- horários de cada etapa
select pg_temp.login(:operador);
select city_watch(:orizona) as w \gset
select is((select count(*)::int from jsonb_array_elements(:'w'::jsonb->'orders') x where x->>'id' = :'w1'), 1, 'operador vê o pedido em andamento');
select ok((select x->>'sent_at' is not null and x->>'accepted_at' is not null and x->>'ready_at' is null
           from jsonb_array_elements(:'w'::jsonb->'orders') x where x->>'id' = :'w1'), 'traz quando chegou à loja e quando foi aceito');
select is((select (x->>'prep_minutes')::int from jsonb_array_elements(:'w'::jsonb->'orders') x where x->>'id' = :'w1'),
          (select prep_minutes from stores where id = :burger), 'traz o prazo de preparo da loja');
select ok(not (:'w'::jsonb->'rules' ? 'watch_route_late'), 'prazo que a cidade não definiu vem vazio (o painel usa o padrão)');
select pg_temp.logout();
update cities set rules = rules || '{"watch_route_late": 50, "cash_limit_cents": 30000}' where id = :orizona;
select pg_temp.login(:operador);
select ok(city_watch(:orizona)->'rules' @> '{"watch_route_late": 50}' and not (city_watch(:orizona)->'rules' ? 'cash_limit_cents'), 'devolve só os prazos, não as outras regras da cidade');
select pg_temp.logout();
update cities set rules = rules - 'watch_route_late' - 'cash_limit_cents' where id = :orizona;

-- Entregador aceita: aparece o nome, sem telefone, e o horário do GPS
select pg_temp.login(:gabriel);
select partner_accept_offer((select id from dispatch_offers where order_id = :'w1' and responded_at is null));
select pg_temp.login(:operador);
select city_watch(:orizona) as w \gset
select ok((select x->>'partner_name' is not null and x->>'partner_accepted_at' is not null and x->>'gps_at' is not null and not (x ? 'partner_phone')
           from jsonb_array_elements(:'w'::jsonb->'orders') x where x->>'id' = :'w1'), 'mostra o primeiro nome do entregador, quando aceitou e o GPS');

-- ---------------------------------------------------------------- estou cuidando
select pg_temp.login(:cli);
select throws_ok(format('select city_watch_claim(%L)', :'w1'), null, 'Pedido não encontrado', 'cliente não marca');
select pg_temp.login(:operador);
select ok((city_watch_claim(:'w1')->>'claimed')::boolean, 'operador marca "Estou cuidando"');
select city_watch(:orizona) as w \gset
select ok((select (x->>'claimed_by_me')::boolean and x->>'claimed_by' is not null from jsonb_array_elements(:'w'::jsonb->'orders') x where x->>'id' = :'w1'),
          'o pedido mostra quem está cuidando');
select pg_temp.login(:franq);
select ok((select not (x->>'claimed_by_me')::boolean from jsonb_array_elements(city_watch(:orizona)->'orders') x where x->>'id' = :'w1'),
          'o franqueado vê que é outra pessoa cuidando');
select pg_temp.login(:operador);
select city_watch_claim(:'w1', false);
select ok((select x->>'claimed_at' is null from jsonb_array_elements(city_watch(:orizona)->'orders') x where x->>'id' = :'w1'), 'desmarcar tira o aviso');
select pg_temp.logout();
select is((select count(*)::int from order_watch_claims), 0, 'nada fica guardado depois de desmarcar');

-- ---------------------------------------------------------------- lojas atrasando hoje
select pg_temp.login(:dono);
select store_advance_order(:'w1');
select pg_temp.logout();
update order_events set at = now() - interval '2 hours' where order_id = :'w1' and status = 'aceito';
select pg_temp.login(:operador);
select is((select (x->>'late')::int from jsonb_array_elements(city_watch(:orizona)->'stores_today') x where x->>'store_id' = :burger), 1,
          'pedido que ficou pronto depois do prazo conta como atraso da loja hoje');

select * from finish();
rollback;
