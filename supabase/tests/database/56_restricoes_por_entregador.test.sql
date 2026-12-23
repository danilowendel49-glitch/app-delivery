-- Lote 4: restrições por entregador (lojas, formas de pagamento, bairros, máximo próprio) no despacho e na central.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(27);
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

\set cli '''a0000000-0000-0000-0000-000000000006'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set reuber '''a0000000-0000-0000-0000-000000000011'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set pizza '''5a000000-0000-0000-0000-000000000002'''
\set lanchonete '''5b000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set ad1 '''ad000000-0000-0000-0000-000000000001'''
\set ad2 '''ad000000-0000-0000-0000-000000000002'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0 where id = :burger;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select :ad1, :cli, :orizona, n.id, 'Rua 5', '30' from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select :ad2, :cli, :orizona, n.id, 'Rua 1', '10' from neighborhoods n where n.city_id = :orizona and n.name = 'Centro';
update profiles set full_name = 'Karoline Souza', cpf = '12345678909' where id = :cli;
select id as centro from neighborhoods where city_id = :orizona and name = 'Centro' \gset

-- Gabriel a 300 m da loja, Reuber a 1,2 km
select pg_temp.login(:gabriel);
select partner_set_online(true, -17.0358, -48.2962);
select pg_temp.login(:reuber);
select partner_set_online(true, -17.0439, -48.2962);

-- ---------------------------------------------------------------- quem altera
select pg_temp.login(:gabriel);
select throws_ok(format($$ select city_save_partner(%L, '{"max_orders": 5}') $$, :gabriel), 'P0001', 'Só o franqueado da cidade pode fazer isso',
  'o entregador não muda as próprias restrições');
select throws_ok(format($$ insert into partner_restrictions (partner_id, city_id, max_orders) values (%L, %L, 5) $$, :gabriel, :orizona), '42501', null,
  'nem direto na tabela');
select pg_temp.login(:operador);
select throws_ok(format($$ select city_save_partner(%L, '{"max_orders": 1}') $$, :gabriel), 'P0001', 'Só o franqueado da cidade pode fazer isso',
  'operador da central não altera');
select pg_temp.login(:franq_leo);
select throws_ok(format($$ select city_save_partner(%L, '{"max_orders": 1}') $$, :gabriel), 'P0001', 'Só o franqueado da cidade pode fazer isso',
  'franqueado de outra cidade não altera');
select throws_ok(format($$ select city_partner_details(%L) $$, :gabriel), 'P0001', 'Sem acesso a esta cidade', 'nem vê a ficha');

select pg_temp.login(:franq);
select throws_ok(format($$ select city_save_partner(%L, '{"max_orders": 9}') $$, :gabriel), 'P0001', 'O máximo de entregas ao mesmo tempo vai de 1 a 5', 'máximo fora do limite não salva');
select throws_ok(format($$ select city_save_partner(%L, '{"only_store_ids": ["%s"]}') $$, :gabriel, :lanchonete), 'P0001', 'Loja não encontrada nesta cidade',
  'loja de outra cidade não entra na restrição');
select throws_ok(format($$ select city_save_partner(%L, '{"only_store_ids": ["%s"], "blocked_store_ids": ["%s"]}') $$, :gabriel, :burger, :burger), 'P0001',
  'A mesma loja não pode estar nas duas listas', 'a mesma loja não fica nas duas listas');

-- ---------------------------------------------------------------- sem restrição: o mais perto recebe
select pg_temp.new_order('dinheiro_entrega', :ad1) as p0 \gset
select is((pg_temp.offer(:'p0')).partner_id, :gabriel::uuid, 'sem restrição, a oferta vai para o mais perto');
select pg_temp.login(:gabriel);
select partner_decline_offer((select id from dispatch_offers where order_id = :'p0' and responded_at is null));
select pg_temp.login(:reuber);
select partner_decline_offer((select id from dispatch_offers where order_id = :'p0' and responded_at is null));
select pg_temp.login(:operador);
select city_cancel_order(:'p0', 'Teste');

-- ---------------------------------------------------------------- forma de pagamento
select pg_temp.login(:franq);
select city_save_partner(:gabriel, '{"blocked_payment_methods": ["dinheiro_entrega"], "address": "Rua 9, 100", "vehicle_color": "Preta", "vehicle_year": "2021", "vehicle_model": "CG 160", "plate": "abc-1d23"}');
select is(city_partner_details(:gabriel) -> 'restrictions' -> 'blocked_payment_methods' ->> 0, 'dinheiro_entrega', 'a ficha mostra a restrição');
select is(city_partner_details(:gabriel) ->> 'plate', 'ABC1D23', 'dados da moto e endereço ficam na ficha');
select is((select count(*)::int from audit_log where table_name = 'partner_restrictions' and actor_id = :franq), 1, 'a mudança fica registrada');
select pg_temp.new_order('dinheiro_entrega', :ad1) as p1 \gset
select is((pg_temp.offer(:'p1')).partner_id, :reuber::uuid, 'pedido em dinheiro pula quem não aceita dinheiro');
select pg_temp.login(:operador);
select throws_ok(format($$ select city_assign_partner(%L, %L) $$, :'p1', :gabriel), 'P0001',
  'Este entregador tem uma restrição que não deixa pegar este pedido (não aceita esta forma de pagamento). Mude a restrição ou escolha outro.',
  'a central também não passa na mão');
select city_cancel_order(:'p1', 'Teste');
select pg_temp.new_order('cartao_entrega', :ad1) as p2 \gset
select is((pg_temp.offer(:'p2')).partner_id, :gabriel::uuid, 'pedido na maquininha continua indo para ele');
select pg_temp.login(:operador);
select city_cancel_order(:'p2', 'Teste');

-- ---------------------------------------------------------------- lojas
select pg_temp.login(:franq);
select city_save_partner(:gabriel, format('{"blocked_store_ids": ["%s"]}', :burger)::jsonb);
select is(city_partner_details(:gabriel) ->> 'address', null, 'salvar de novo sem o endereço limpa o campo');
select pg_temp.new_order('cartao_entrega', :ad1) as p3 \gset
select is((pg_temp.offer(:'p3')).partner_id, :reuber::uuid, 'loja bloqueada: a oferta pula o entregador');
select pg_temp.login(:operador);
select city_cancel_order(:'p3', 'Teste');
select pg_temp.login(:franq);
select city_save_partner(:gabriel, format('{"only_store_ids": ["%s"]}', :pizza)::jsonb);
select pg_temp.new_order('cartao_entrega', :ad1) as p4 \gset
select is((pg_temp.offer(:'p4')).partner_id, :reuber::uuid, 'quem só entrega para outra loja não recebe');
select pg_temp.login(:operador);
select city_cancel_order(:'p4', 'Teste');
select pg_temp.login(:franq);
select city_save_partner(:gabriel, format('{"only_store_ids": ["%s"]}', :burger)::jsonb);
select pg_temp.new_order('cartao_entrega', :ad1) as p5 \gset
select is((pg_temp.offer(:'p5')).partner_id, :gabriel::uuid, 'quem só entrega para esta loja recebe');
select pg_temp.login(:operador);
select city_cancel_order(:'p5', 'Teste');

-- ---------------------------------------------------------------- bairros
select pg_temp.login(:franq);
select city_save_partner(:gabriel, format('{"only_neighborhood_ids": ["%s"]}', :'centro')::jsonb);
select pg_temp.new_order('cartao_entrega', :ad1) as p6 \gset
select is((pg_temp.offer(:'p6')).partner_id, :reuber::uuid, 'entrega para bairro fora da lista pula o entregador');
select pg_temp.login(:operador);
select city_cancel_order(:'p6', 'Teste');
select pg_temp.new_order('cartao_entrega', :ad2) as p7 \gset
select is((pg_temp.offer(:'p7')).partner_id, :gabriel::uuid, 'entrega para bairro da lista vai para ele');
select pg_temp.login(:operador);
select city_cancel_order(:'p7', 'Teste');

-- ---------------------------------------------------------------- máximo próprio
select pg_temp.login(:franq);
select city_save_partner(:gabriel, '{"max_orders": 1}');
select pg_temp.logout();
select is(app.partner_max_orders(:gabriel, :orizona), 1, 'máximo próprio vale no lugar do da cidade');
select is(app.partner_max_orders(:reuber, :orizona), 2, 'quem não tem máximo próprio segue o da cidade');
select pg_temp.new_order('cartao_entrega', :ad1) as p8 \gset
select pg_temp.login(:gabriel);
select partner_accept_offer((select id from dispatch_offers where order_id = :'p8' and responded_at is null));
select pg_temp.new_order('cartao_entrega', :ad1) as p9 \gset
select is((pg_temp.offer(:'p9')).partner_id, :reuber::uuid, 'com 1 entrega e máximo 1, o próximo pedido vai para outro');

-- ---------------------------------------------------------------- tirar as restrições
select pg_temp.login(:franq);
select city_save_partner(:gabriel, '{}');
select is((select count(*)::int from partner_restrictions where partner_id = :gabriel), 0, 'salvar sem nada tira as restrições');
select pg_temp.login(:gabriel);
select is((select count(*)::int from partner_restrictions), 0, 'entregador só leria a própria linha');
select pg_temp.login(:cli);
select throws_ok(format($$ select city_partner_details(%L) $$, :gabriel), 'P0001', 'Sem acesso a esta cidade', 'cliente não vê a ficha do entregador');

select * from finish();
rollback;
