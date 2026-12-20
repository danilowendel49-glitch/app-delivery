-- Royalties por cidade: 1% do valor vendido por padrão, vencimento no dia 10, só a rede altera e só a rede vê.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(12);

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
create or replace function pg_temp.row_of(city uuid) returns jsonb language sql as $$
  select r from jsonb_array_elements(public.network_royalties()) r where r->>'city_id' = city::text;
$$;

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''

-- Vendas conhecidas: dois pedidos lançados em Orizona, um neste mês (R$ 100,50) e um no mês passado (R$ 200,00).
update orders set created_at = now() - interval '3 months';
select pg_temp.login(:franq);
select launch_order(:burger, '62 99999-1111', 'Ana Lima', 'retirada', subtotal_cents => 10050, confirmed => true) ->> 'order_id' as o1 \gset
select launch_order(:burger, '62 99999-2222', 'Beto Dias', 'retirada', subtotal_cents => 20000, confirmed => true) ->> 'order_id' as o2 \gset
select pg_temp.logout();
update orders set created_at = (date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '10 days') at time zone 'America/Sao_Paulo'
where id = :'o2';

select pg_temp.login(:cli);
select throws_ok('select public.network_royalties()', 'Só a conta da rede acessa o painel da rede', 'cliente não vê os royalties');
select pg_temp.login(:franq);
select throws_ok('select public.network_royalties()', 'Só a conta da rede acessa o painel da rede', 'franqueado não vê os royalties da rede');
select throws_ok(format('update cities set rules = rules || ''{"royalty_bp": 0}'' where id = %L', :orizona),
  'Só a rede altera os royalties da cidade', 'franqueado não altera o percentual');
select throws_ok(format('update cities set rules = rules || ''{"royalty_due_day": 25}'' where id = %L', :orizona),
  'Só a rede altera os royalties da cidade', 'franqueado não altera o vencimento');

select pg_temp.login(:rede);
select is((pg_temp.row_of(:orizona)->>'royalty_bp')::int, 100, 'padrão é 1%');
select is((pg_temp.row_of(:orizona)->>'royalty_cents')::int, 101, '1% de R$ 100,50 no mês atual = R$ 1,01 (arredonda o centavo)');
select is((pg_temp.row_of(:orizona)->>'prev_royalty_cents')::int, 200, '1% de R$ 200,00 no mês passado = R$ 2,00');
select is((pg_temp.row_of(:orizona)->>'prev_due_date')::date,
  date_trunc('month', now() at time zone 'America/Sao_Paulo')::date + 9, 'mês passado vence no dia 10 deste mês');
select is((pg_temp.row_of(:leopoldo)->>'royalty_cents')::int, 0, 'venda de uma cidade não entra nos royalties de outra');

update cities set rules = rules || '{"royalty_bp": 250, "royalty_due_day": 5}' where id = :orizona;
select is((pg_temp.row_of(:orizona)->>'prev_royalty_cents')::int, 500, 'a rede muda para 2,5% e a conta acompanha');
select is((pg_temp.row_of(:orizona)->>'due_date')::date,
  (date_trunc('month', now() at time zone 'America/Sao_Paulo') + interval '1 month')::date + 4, 'e o vencimento passa para o dia 5 do mês seguinte');
select throws_ok(format('update cities set rules = rules || ''{"royalty_due_day": 31}'' where id = %L', :orizona),
  'Dia de vencimento dos royalties deve ficar entre 1 e 28', 'dia 31 não existe em todo mês');

select * from finish();
rollback;
