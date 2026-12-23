-- Pedido em grupo: só quem tem o link e está logado participa; cada um mexe no seu; só quem abriu
-- fecha, reabre e cancela; preço sempre do banco; o app não lê as tabelas direto.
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
\set host '''a0000000-0000-0000-0000-000000000006'''
\set guest '''a0000000-0000-0000-0000-000000000007'''
\set burger '''5a000000-0000-0000-0000-000000000001'''

update stores set status = 'ativa' where id = :burger;
update profiles set full_name = 'Ana Paula Souza' where id = :host;
update profiles set full_name = 'Bruno Lima' where id = :guest;
create temp table t (k text primary key, v text);
grant all on t to authenticated;
insert into t select 'item', id::text from products where store_id = :burger and name = 'Item simples';
insert into t select 'fora', id::text from products where store_id <> :burger limit 1;

select ok(not has_function_privilege('anon', 'public.group_order_view(uuid)', 'execute'), 'visitante sem login não vê grupo');
select ok(not has_function_privilege('anon', 'public.group_order_add(uuid, jsonb)', 'execute'), 'visitante sem login não manda itens');

-- 1. Abrir
select pg_temp.login(:host);
insert into t select 'g', group_order_create(:burger)::text;
select is(group_order_create(:burger)::text, (select v from t where k = 'g'), 'abrir de novo na mesma loja devolve o mesmo grupo');
select throws_ok(format('select group_order_set(%L, %L)', (select v from t where k = 'g'), 'fechar'), 'Ainda não há itens no grupo', 'não fecha grupo vazio');
select is((select count(*)::int from group_orders), 0, 'o app não lê a tabela de grupos');

-- 2. Convidado manda itens
select pg_temp.login(:guest);
select is(group_order_add((select v::uuid from t where k = 'g'),
  jsonb_build_array(jsonb_build_object('product_id', (select v from t where k = 'item'), 'quantity', 2, 'selection', '{}'::jsonb,
    'unit_price_cents', 1, 'name', 'de graça', 'notes', 'sem cebola'))), 1, 'convidado manda os itens dele');
select throws_ok(format('select group_order_add(%L, %L::jsonb)', (select v from t where k = 'g'),
  jsonb_build_array(jsonb_build_object('product_id', (select v from t where k = 'fora'), 'quantity', 1))),
  'Algum item não está mais no cardápio desta loja', 'produto de outra loja não entra');
select throws_ok(format('select group_order_add(%L, %L::jsonb)', (select v from t where k = 'g'), '[]'), 'Escolha de 1 a 30 itens', 'lista vazia não entra');
select throws_ok(format('select group_order_set(%L, %L)', (select v from t where k = 'g'), 'fechar'),
  'Só quem abriu o grupo pode fazer isso', 'convidado não fecha o grupo');
select throws_ok(format('select group_order_set(%L, %L)', (select v from t where k = 'g'), 'cancelar'),
  'Só quem abriu o grupo pode fazer isso', 'convidado não cancela o grupo');
select is((select count(*)::int from group_order_items), 0, 'o app não lê a tabela de itens');

-- 3. O que cada um vê
select is(group_order_view((select v::uuid from t where k = 'g')) ->> 'subtotal_cents', '2400', 'o preço é o do banco, não o que veio de fora');
select is(group_order_view((select v::uuid from t where k = 'g')) #>> '{people,0,name}', 'Ana', 'quem abriu aparece só com o primeiro nome');
select ok(not group_order_view((select v::uuid from t where k = 'g'))::text like '%Souza%' and
          not group_order_view((select v::uuid from t where k = 'g'))::text like '%55629%', 'sem sobrenome nem telefone de ninguém');
select is(group_order_view((select v::uuid from t where k = 'g')) ->> 'is_host', 'false', 'convidado não é dono');
select is(group_order_view((select v::uuid from t where k = 'g')) #>> '{people,1,items,0,notes}', 'sem cebola', 'a observação do item vai junto');

-- 4. Cada um tira o seu; quem abriu tira qualquer um
select pg_temp.login(:host);
select is(group_order_add((select v::uuid from t where k = 'g'),
  jsonb_build_array(jsonb_build_object('product_id', (select v from t where k = 'item'), 'quantity', 1))), 1, 'quem abriu também manda itens');
select pg_temp.logout();
insert into t select 'ih', id::text from group_order_items where profile_id = :host;
insert into t select 'ig', id::text from group_order_items where profile_id = :guest;
select pg_temp.login(:guest);
select throws_ok(format('select group_order_remove(%s)', (select v from t where k = 'ih')), 'Item não encontrado', 'convidado não tira item de outra pessoa');
select pg_temp.login(:host);
select lives_ok(format('select group_order_remove(%s)', (select v from t where k = 'ih')), 'quem abriu tira um item');

-- 5. Fechar: ninguém mais mexe
select is(group_order_set((select v::uuid from t where k = 'g'), 'fechar'), 'fechado', 'quem abriu fecha');
select pg_temp.login(:guest);
select throws_ok(format('select group_order_add(%L, %L::jsonb)', (select v from t where k = 'g'),
  jsonb_build_array(jsonb_build_object('product_id', (select v from t where k = 'item'), 'quantity', 1))),
  'Este pedido em grupo já foi fechado', 'depois de fechado ninguém manda item');
select throws_ok(format('select group_order_remove(%s)', (select v from t where k = 'ig')), 'Este pedido em grupo já foi fechado', 'nem tira');

-- 6. Vencido e cancelado
select pg_temp.login(:host);
select is(group_order_set((select v::uuid from t where k = 'g'), 'reabrir'), 'aberto', 'quem abriu reabre');
select pg_temp.logout();
update group_orders set expires_at = now() - interval '1 minute';
select pg_temp.login(:guest);
select is(group_order_view((select v::uuid from t where k = 'g')) ->> 'status', 'vencido', 'grupo antigo aparece como vencido');
select pg_temp.logout();

select * from finish();
rollback;
