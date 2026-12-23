-- Lista da casa: só o dono guarda, vê e apaga; só pedido entregue; nada de outra cidade;
-- o lembrete respeita a preferência do cliente e não repete.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(19);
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
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set outro '''a0000000-0000-0000-0000-000000000007'''
\set ori '''c0000000-0000-0000-0000-00000000000a'''
\set leo '''c0000000-0000-0000-0000-00000000000b'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set ped '''0d000000-0000-0000-0000-000000000961'''
\set aberto '''0d000000-0000-0000-0000-000000000962'''

set local session_replication_role = replica;
insert into orders (id, city_id, store_id, customer_id, type, status, subtotal_cents, delivery_fee_cents, total_cents, payment_method, address_snapshot)
values (:ped, :ori, :burger, :cli, 'entrega', 'entregue', 2000, 500, 2500, 'dinheiro_entrega', '{"street":"Rua A 1","neighborhood":"Centro"}'),
       (:aberto, :ori, :burger, :cli, 'entrega', 'em_preparo', 2000, 500, 2500, 'dinheiro_entrega', '{"street":"Rua A 1","neighborhood":"Centro"}');
insert into order_items (order_id, quantity, unit_price_cents, total_cents, product_snapshot, options_snapshot)
values (:ped, 2, 1000, 2000, '{"name":"Galão de água 20 L"}', '[]');
set local session_replication_role = origin;
update profiles set notify_prefs = '{}' where id = :cli;
update stores set status = 'ativa' where id = :burger;

-- 1. Guardar
select pg_temp.login(:outro);
select throws_ok(format('select save_home_list(%L, %L)', :ped, 'Água'), 'Pedido não encontrado', 'não guarda pedido de outra pessoa');
select pg_temp.login(:cli);
select throws_ok(format('select save_home_list(%L, %L)', :aberto, 'Água'), 'Só dá para guardar um pedido que já foi entregue', 'só pedido entregue');
select throws_ok(format('select save_home_list(%L, %L)', :ped, '   '), 'Dê um nome de até 40 letras para a lista', 'precisa de nome');
select throws_ok(format('select save_home_list(%L, %L, 400)', :ped, 'Água'), 'O lembrete vai de 1 a 90 dias', 'lembrete tem limite');
select save_home_list(:ped, '  Água da casa ', 15) as lista \gset
select is((select name from home_lists where id = :'lista'), 'Água da casa', 'guarda o nome sem espaços sobrando');
select ok((select next_remind_at between now() + interval '14 days' and now() + interval '16 days' from home_lists where id = :'lista'), 'marca o próximo lembrete');
select is(save_home_list(:ped, 'Água', 0), :'lista'::uuid, 'guardar de novo o mesmo pedido muda a lista, não duplica');
select is((select next_remind_at from home_lists where id = :'lista'), null, 'e 0 desliga o lembrete');

-- 2. Ver
select is(jsonb_array_length(my_home_lists(:ori)), 1, 'o dono vê a lista na cidade dela');
select is(my_home_lists(:ori) #>> '{0,items,0,name}', 'Galão de água 20 L', 'com os itens do pedido');
select is(jsonb_array_length(my_home_lists(:leo)), 0, 'nada de uma cidade aparece em outra');
select throws_ok(format('insert into home_lists (profile_id, city_id, store_id, order_id, name) values (%L, %L, %L, %L, %L)', :cli, :ori, :burger, :aberto, 'x'),
  '42501', null, 'o app não grava direto na tabela');
select pg_temp.login(:outro);
select is(jsonb_array_length(my_home_lists(:ori)), 0, 'outra pessoa não vê');
select is((select count(*)::int from home_lists), 0, 'nem lendo a tabela');
select throws_ok(format('select set_home_list_reminder(%L, 7)', :'lista'), 'Lista não encontrada', 'nem muda o lembrete');
select delete_home_list(:'lista');
select pg_temp.logout();
select is((select count(*)::int from home_lists where id = :'lista'), 1, 'nem apaga');

-- 3. Lembrete
update home_lists set remind_every_days = 7, next_remind_at = now() - interval '1 hour' where id = :'lista';
select is(app.home_list_reminders(), 1, 'lembrete vencido vira aviso');
select ok((select message like '%Água%' and url = '/listas' and campaign_id is null from campaign_sends where profile_id = :cli and ref like 'lista:%'), 'o aviso cita a lista e abre as listas');
update profiles set notify_prefs = '{"lembretes":false}' where id = :cli;
update home_lists set next_remind_at = now() - interval '1 hour' where id = :'lista';
select app.home_list_reminders();
select ok((select count(*) = 1 from campaign_sends where profile_id = :cli and ref like 'lista:%')
  and (select next_remind_at > now() from home_lists where id = :'lista'), 'quem desligou lembretes não recebe, e a data anda');

select * from finish();
rollback;
