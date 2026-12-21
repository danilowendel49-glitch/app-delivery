-- Link de acompanhamento do pedido: abre sem login, mostra só o andamento e vence sozinho.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(13);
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
create or replace function pg_temp.anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set outra_loja '''a0000000-0000-0000-0000-000000000005'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0 where id = :burger;
update profiles set full_name = 'Karoline Souza Lima' where id = :cli;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select 'ad000000-0000-0000-0000-000000000036', :cli, :orizona, n.id, 'Rua Secreta', '30' from neighborhoods n where n.city_id = :orizona and n.name = 'Centro';
select format('[{"product_id": "%s", "quantity": 2}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset

select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000036', :'itens', 'dinheiro_entrega') ->> 'order_id' as o1 \gset
select order_track_link(:'o1') as tk \gset
select is(order_track_link(:'o1'), :'tk', 'o link do pedido é sempre o mesmo');
select ok(:'tk' ~ '^[0-9a-f]{64}$', 'o link é um código longo, impossível de adivinhar');
select throws_ok($$select count(*) from order_track_links$$, '42501', null, 'ninguém lê a tabela de links direto');
select pg_temp.login(:outra_loja);
select throws_ok(format($$select order_track_link(%L)$$, :'o1'), 'Pedido não encontrado', 'loja de outra cidade não pega o link');
select pg_temp.login(:loja);
select is(order_track_link(:'o1'), :'tk', 'a loja do pedido pega o mesmo link');

-- A página pública (sem login)
select pg_temp.anon();
select track_order(:'tk') as t \gset
select is((:'t'::jsonb ->> 'status') || '/' || (:'t'::jsonb ->> 'store') || '/' || (:'t'::jsonb ->> 'customer') || '/' || (:'t'::jsonb ->> 'neighborhood'),
  'enviado_loja/Burger da Praça (teste)/Karoline/Centro', 'mostra o andamento, a loja, o primeiro nome e o bairro');
select ok(:'t' not like '%Rua Secreta%' and :'t' not like '%Souza%' and :'t' not like '%delivery_code%' and :'t' not like '%total%' and :'t' not like '%phone%',
  'não mostra rua, sobrenome, código de entrega, valores nem telefone');
select is(track_order('nao-existe'), null, 'link errado não devolve nada');
select is(track_order(repeat('a', 64)), null, 'nem um código bem formado que não existe');
select throws_ok(format($$select order_track_link(%L)$$, :'o1'), '42501', null, 'sem login não dá para gerar link');

-- Vence 12 horas depois de terminar
select pg_temp.logout();
select set_config('app.server', '1', true);
update orders set status = 'cancelado_cliente', cancel_reason = 'Teste' where id = :'o1';
update order_events set at = now() - interval '13 hours' where order_id = :'o1' and status = 'cancelado_cliente';
select pg_temp.anon();
select is(track_order(:'tk'), '{"expired": true}'::jsonb, 'depois de 12 horas do fim, o link vence');

-- Pronto para ligar (painel da rede)
select pg_temp.login(:franq);
select throws_ok($$select network_readiness()$$, 'Só a conta da rede acessa o painel da rede', 'o franqueado não vê a conferência da rede');
select pg_temp.login('a0000000-0000-0000-0000-000000000001');
select ok((select (c ->> 'test_stores')::int > 0 and (c ->> 'stores_active')::int > 0 and (c ->> 'neighborhoods')::int > 0
           from jsonb_array_elements(network_readiness()) c where c ->> 'id' = :orizona),
  'a rede vê Orizona com lojas ativas, bairros e o aviso de lojas de teste');

select * from finish();
rollback;
