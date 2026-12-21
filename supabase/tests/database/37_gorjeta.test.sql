-- Gorjeta na avaliação: chave Pix de gorjeta do entregador, quem pode ver, aviso "já enviei" e avaliação do pedido.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(24);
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
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set ent '''a0000000-0000-0000-0000-000000000008'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set chave '''123e4567-e89b-12d3-a456-426614174000'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0 where id = :burger;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select 'ad000000-0000-0000-0000-000000000037', :cli, :orizona, n.id, 'Rua 7', '37' from neighborhoods n where n.city_id = :orizona and n.name = 'Centro';
select format('[{"product_id": "%s", "quantity": 1}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset
-- Outro cliente, para conferir que ninguém vê a chave pelo pedido dos outros
insert into auth.users (id, phone) values ('a0000000-0000-0000-0000-000000000137', '5562900000137');
insert into profiles (id, full_name, city_id) values ('a0000000-0000-0000-0000-000000000137', 'Outra Cliente', :orizona)
  on conflict (id) do update set full_name = excluded.full_name, city_id = excluded.city_id;

select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000037', :'itens', 'dinheiro_entrega') ->> 'order_id' as o1 \gset
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000037', :'itens', 'dinheiro_entrega') ->> 'order_id' as o2 \gset
select place_order(:burger, 'retirada', null, :'itens', 'dinheiro_entrega') ->> 'order_id' as o3 \gset
select pg_temp.logout();
update profiles set full_name = 'Carlos Entregador Teste' where id = :ent;
create or replace function pg_temp.walk(o uuid, upto text) returns void language plpgsql as $$
declare st text;
begin
  foreach st in array array['aceito', 'em_preparo', 'pronto', 'coletado', 'entregue'] loop
    continue when st = 'coletado' and (select type from public.orders where id = o) = 'retirada';
    update public.orders set status = st::public.order_status where id = o;
    exit when st = upto;
  end loop;
end $$;
update orders set partner_id = :ent where id in (:'o1', :'o2');
select pg_temp.walk(:'o1', 'entregue');
select pg_temp.walk(:'o2', 'coletado');
select pg_temp.walk(:'o3', 'entregue');

-- 1) A chave de gorjeta do entregador
select pg_temp.login(:ent);
select throws_ok($$ update partners set tip_pix_key = 'qualquer coisa' where id = 'a0000000-0000-0000-0000-000000000008' $$,
  '23514', null, 'chave fora do formato não entra');
select throws_ok($$ update partners set tip_pix_key = '6299999' where id = 'a0000000-0000-0000-0000-000000000008' $$,
  '23514', null, 'celular sem +55 não entra');
select pg_temp.login(:cli);
select is((order_tip_info(:'o1') ->> 'available')::boolean, false, 'sem chave cadastrada não há gorjeta pelo app');
select ok(not (order_tip_info(:'o1') ? 'pix_key'), 'e nada de chave na resposta');
select throws_ok(format($$ select order_tip_declare(%L, 500) $$, :'o1'), 'Este entregador não recebe gorjeta pelo app', 'sem chave não dá para avisar gorjeta');

select pg_temp.login(:ent);
select lives_ok(format($$ update partners set tip_pix_key = %L where id = 'a0000000-0000-0000-0000-000000000008' $$, :chave), 'o entregador cadastra a chave aleatória');

-- 2) Quem vê a chave
select pg_temp.login(:cli);
select is(order_tip_info(:'o1') ->> 'pix_key', :chave, 'o cliente do pedido entregue recebe a chave');
select is(order_tip_info(:'o1') ->> 'partner_name', 'Carlos', 'só o primeiro nome do entregador');
select is(order_tip_info(:'o1') ->> 'city', 'Orizona', 'e a cidade, para o código do Pix');
select is((order_tip_info(:'o2') ->> 'available')::boolean, false, 'pedido ainda a caminho não mostra a chave');
select is((order_tip_info(:'o3') ->> 'available')::boolean, false, 'retirada não tem entregador para gorjeta');
select is((select count(*) from partners where id = :ent), 0::bigint, 'o cliente não lê o cadastro do entregador direto');
select pg_temp.login('a0000000-0000-0000-0000-000000000137');
select throws_ok(format($$ select order_tip_info(%L) $$, :'o1'), 'Pedido não encontrado', 'outro cliente não vê a chave pelo pedido alheio');
select throws_ok(format($$ select order_tip_declare(%L, 500) $$, :'o1'), 'Pedido não encontrado', 'nem avisa gorjeta no pedido alheio');
select pg_temp.login(:loja);
select throws_ok(format($$ select order_tip_info(%L) $$, :'o1'), 'Pedido não encontrado', 'a loja também não vê a chave');

-- 3) "Já enviei"
select pg_temp.login(:cli);
select throws_ok(format($$ select order_tip_declare(%L, 50) $$, :'o1'), 'A gorjeta vai de R$ 1,00 a R$ 200,00', 'valor abaixo do mínimo é recusado');
select throws_ok(format($$ select order_tip_declare(%L, 500) $$, :'o2'), 'A gorjeta é só para pedido entregue por entregador', 'pedido a caminho não aceita aviso');
select throws_ok(format($$ insert into order_tips (order_id, city_id, partner_id, customer_id, amount_cents) values (%L, %L, %L, %L, 500) $$, :'o1', :orizona, :ent, :cli),
  '42501', null, 'ninguém grava gorjeta direto na tabela');
select lives_ok(format($$ select order_tip_declare(%L, 500) $$, :'o1'), 'o cliente avisa R$ 5,00');
select order_tip_declare(:'o1', 900);
select is((order_tip_info(:'o1') ->> 'tipped_cents')::int, 500, 'avisar de novo não muda nem soma');
select pg_temp.login(:ent);
select is((select amount_cents from order_tips where order_id = :'o1'), 500, 'o entregador vê a gorjeta avisada');
select pg_temp.logout();
select is((select partner_amount_cents from orders where id = :'o1'),
          (select partner_amount_cents from orders where id = :'o2'), 'a gorjeta não mexe no valor da corrida nem nas contas do app');

-- 4) Avaliação do pedido
select pg_temp.login(:cli);
select throws_ok(format($$ select review_order(%L, 5, 5, 'ok') $$, :'o2'), 'Você avalia depois que o pedido chega', 'só avalia pedido entregue');
select review_order(:'o1', 5, 4, '  Muito bom  ');
select review_order(:'o3', 4, 5, null);
select pg_temp.logout();
select is((select array_agg(coalesce(store_rating::text, '-') || '/' || coalesce(partner_rating::text, '-') || '/' || coalesce(comment, '-') order by store_rating desc)
           from reviews where order_id in (:'o1', :'o3')),
  array['5/4/Muito bom', '4/-/-'], 'a avaliação grava as notas; retirada fica sem nota de entregador');

select * from finish();
rollback;
