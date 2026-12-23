-- A loja escolhe se aceita pedido agendado. Desligado: o servidor não aceita dia e hora marcados.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(10);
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

\set loja '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set burger '''5a000000-0000-0000-0000-000000000001'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '10:00', '22:00' from generate_series(0, 6) d;
update stores set prep_minutes = 25 where id = :burger;
update profiles set full_name = 'Karoline Souza', cpf = '12345678909' where id = :cli;
select id as simples from products where store_id = :burger and name = 'Item simples' \gset
select format('[{"product_id": "%s", "quantity": 2}]', :'simples') as itens \gset
select ((date_trunc('day', now() at time zone 'America/Sao_Paulo') + interval '1 day 12 hours') at time zone 'America/Sao_Paulo') as meio_dia \gset

select is((select accepts_scheduled from stores where id = :burger), true, 'loja nova aceita agendado, como antes');

-- Pedido agendado feito enquanto a loja aceitava
select pg_temp.login(:cli);
select place_order(:burger, 'retirada', null, :'itens', 'dinheiro_entrega', null, null, null, null, null, null, false, :'meio_dia') ->> 'order_id' as antes \gset

-- O cliente vê a escolha da loja, mas não muda
select is((select accepts_scheduled from stores where id = :burger), true, 'o app do cliente lê se a loja aceita agendado');
update stores set accepts_scheduled = false where id = :burger;
select pg_temp.logout();
select is((select accepts_scheduled from stores where id = :burger), true, 'o cliente não muda a escolha da loja');

-- A própria loja desliga
select pg_temp.login(:loja);
update stores set accepts_scheduled = false where id = :burger;
select pg_temp.logout();
select is((select accepts_scheduled from stores where id = :burger), false, 'a loja desliga o pedido agendado');

select pg_temp.login(:cli);
select is(quote_order(:burger, 'retirada', null, :'itens', null, false, :'meio_dia') -> 'errors' ->> 0, 'Esta loja não aceita pedido agendado', 'a conta avisa que a loja não agenda');
select throws_ok(format($$select place_order(%L, 'retirada', null, %L, 'dinheiro_entrega', null, null, null, null, null, null, false, %L)$$, :burger, :'itens', :'meio_dia'),
  'Esta loja não aceita pedido agendado', 'e o pedido agendado não é criado');
select ok(not (quote_order(:burger, 'retirada', null, :'itens') -> 'errors' ? 'Esta loja não aceita pedido agendado'), 'pedido para agora não muda');
select pg_temp.logout();
select is((select status::text from orders where id = :'antes'), 'agendado', 'o agendado que já existia continua valendo');

-- Liga de novo
select pg_temp.login(:loja);
update stores set accepts_scheduled = true where id = :burger;
select pg_temp.login(:cli);
select is(jsonb_array_length(quote_order(:burger, 'retirada', null, :'itens', null, false, :'meio_dia') -> 'errors'), 0, 'religado, volta a agendar');
select pg_temp.logout();
select ok(not exists (select 1 from information_schema.column_privileges where table_schema = 'public' and table_name = 'stores'
  and column_name = 'commission_bp' and grantee = 'authenticated' and privilege_type = 'SELECT'), 'colunas reservadas seguem escondidas');

select * from finish();
rollback;
