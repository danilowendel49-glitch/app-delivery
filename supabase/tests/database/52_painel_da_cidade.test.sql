-- Lote 7 (painel da cidade): avisos com "Li e concordo", feriado com bloqueio, ordem das lojas,
-- kanban, ações em massa, copiar loja e extrato da fidelidade. Permissões de cada um.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(31);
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

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set dono '''a0000000-0000-0000-0000-000000000004'''
\set dono_leo '''a0000000-0000-0000-0000-000000000005'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set bella '''5a000000-0000-0000-0000-000000000002'''
\set acai '''5a000000-0000-0000-0000-000000000003'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0, own_delivery = false where id = :burger;
delete from holidays where city_id = :orizona and day = (now() at time zone 'America/Sao_Paulo')::date;
select format('[{"product_id": "%s", "quantity": 1}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset
select id as bairro from neighborhoods where city_id = :orizona limit 1 \gset
select pg_temp.login(:cli);
insert into addresses (profile_id, city_id, neighborhood_id, street, number) values (:cli, :orizona, :'bairro', 'Rua A', '1') returning id as endereco \gset

-- 1. Avisos
select pg_temp.login(:operador);
select city_save_notice(:orizona, 'Novo horário de coleta', 'A partir de segunda, a coleta começa às 18h.', true) as aviso \gset
select pg_temp.login(:dono);
select is(jsonb_array_length(store_pending_notices(:burger)), 1, 'loja da cidade vê o aviso novo');
select throws_ok(format($$ select store_pending_notices(%L) $$, :bella), 'P0001', 'Loja não encontrada', 'dono não vê avisos de loja que não é dele');
select throws_ok('select count(*) from store_notices', '42501', null, 'tabela de avisos não é lida direto pelo app');
select lives_ok(format($$ select store_accept_notice(%L, %L) $$, :'aviso', :burger), 'loja clica em "Li e concordo"');
select is(jsonb_array_length(store_pending_notices(:burger)), 0, 'depois de aceitar, o aviso some da loja');
select lives_ok(format($$ select store_accept_notice(%L, %L) $$, :'aviso', :burger), 'aceitar de novo não dá erro');
select pg_temp.login(:dono_leo);
select is(jsonb_array_length(store_pending_notices('5b000000-0000-0000-0000-000000000001')), 0, 'loja de outra cidade não recebe o aviso');
select throws_ok(format($$ select store_accept_notice(%L, '5b000000-0000-0000-0000-000000000001') $$, :'aviso'), 'P0001', 'Aviso não encontrado',
  'loja de outra cidade não aceita aviso que não é dela');
select throws_ok(format($$ select city_save_notice(%L, 'x', 'y') $$, :orizona), 'P0001', 'Só a central da cidade manda avisos para as lojas',
  'loja não manda aviso');
select pg_temp.login(:franq);
select is((select (n -> 'read' -> 0 ->> 'store_id') from jsonb_array_elements(city_notices(:orizona)) n where n ->> 'id' = :'aviso'), :burger,
  'central vê quem leu');
select ok((select jsonb_array_length(n -> 'missing') > 0 from jsonb_array_elements(city_notices(:orizona)) n where n ->> 'id' = :'aviso'),
  'central vê quem falta ler');
select pg_temp.login(:franq_leo);
select throws_ok(format($$ select city_notices(%L) $$, :orizona), 'P0001', 'Sem acesso a esta cidade', 'outra cidade não vê os avisos');

-- 2. Feriado
select pg_temp.logout();
insert into holidays (city_id, day, name, block) values (:orizona, (now() at time zone 'America/Sao_Paulo')::date, 'Feriado de teste', 'entregador_app');
select pg_temp.login(:cli);
select throws_ok(format($$ select place_order(%L, 'entrega', %L, %L, 'dinheiro_entrega') $$, :burger, :'endereco', :'itens'), 'P0001',
  'Feriado (Feriado de teste): hoje esta loja não faz entrega. Dá para pedir para retirar na loja.',
  'feriado sem entregador do app: entrega bloqueada');
select lives_ok(format($$ select place_order(%L, 'retirada', null, %L, 'dinheiro_entrega') $$, :burger, :'itens'), 'retirada continua valendo');
select is(city_app_info(:orizona) -> 'holiday' ->> 'block', 'entregador_app', 'app do cliente sabe do feriado de hoje');
select pg_temp.logout();
update stores set own_delivery = true where id = :burger;
select pg_temp.login(:cli);
select lives_ok(format($$ select place_order(%L, 'entrega', %L, %L, 'dinheiro_entrega') $$, :burger, :'endereco', :'itens'),
  'loja com motoboy próprio entrega no feriado sem entregador do app');
select pg_temp.logout();
update holidays set block = 'todos' where city_id = :orizona and name = 'Feriado de teste';
select pg_temp.login(:cli);
select throws_like(format($$ select place_order(%L, 'entrega', %L, %L, 'dinheiro_entrega') $$, :burger, :'endereco', :'itens'),
  '%hoje não tem entrega na cidade%', 'feriado "todos": nenhuma entrega');
select pg_temp.logout();
update holidays set block = 'liberado' where city_id = :orizona and name = 'Feriado de teste';
update stores set own_delivery = false where id = :burger;
select pg_temp.login(:cli);
select lives_ok(format($$ select place_order(%L, 'entrega', %L, %L, 'dinheiro_entrega') $$, :burger, :'endereco', :'itens'),
  'feriado liberado não bloqueia');
select is(city_app_info(:orizona) -> 'holiday', 'null'::jsonb, 'feriado liberado não aparece no app');

-- 3 e 4. Ordem e kanban
select pg_temp.login(:dono);
select throws_ok(format($$ update stores set app_position = 1 where id = %L $$, :burger), 'P0001',
  'A ordem da loja no app e as colunas do kanban só a cidade altera', 'loja não muda a própria posição no app');
select pg_temp.login(:operador);
select lives_ok(format($$ select city_set_store_order(%L, array[%L, %L]::uuid[]) $$, :orizona, :bella, :burger), 'central ordena as lojas');
select is((select app_position from stores where id = :bella), 1, 'primeira da lista fica com posição 1');
select throws_ok(format($$ select city_set_store_order(%L, array['5b000000-0000-0000-0000-000000000001']::uuid[]) $$, :orizona), 'P0001',
  'Loja de outra cidade na lista', 'não ordena loja de outra cidade');
select lives_ok(format($$ update stores set kanban_hidden = '{rota}' where id = %L $$, :burger), 'central esconde a coluna Em rota');

-- 5. Ações em massa
select is(city_bulk_stores(:orizona, array[:burger, :bella]::uuid[], 'fechar'), 2, 'central fecha várias lojas de uma vez');
select throws_ok(format($$ select city_bulk_stores(%L, array[%L]::uuid[], 'pausar') $$, :orizona, :burger), 'P0001',
  'Só o franqueado ativa ou pausa lojas', 'operador não pausa lojas');
select pg_temp.login(:franq_leo);
select is(city_bulk_stores(:leopoldo, array[:burger]::uuid[], 'abrir'), 0, 'franqueado de outra cidade não mexe nas lojas de Orizona');

-- 6. Copiar loja
select pg_temp.login(:franq);
select throws_ok(format($$ select city_copy_store(%L, %L) $$, :acai, :leopoldo), 'P0001',
  'Só o franqueado das duas cidades (ou a rede) copia a loja', 'franqueado não copia para cidade que não é dele');
select pg_temp.login(:rede);
select city_copy_store(:acai, :leopoldo, 'Açaí do Cerrado Leopoldo') as copia \gset
select is((select count(*) from products where store_id = :'copia')::int, (select count(*) from products where store_id = :acai)::int,
  'cópia leva o cardápio inteiro');
select pg_temp.logout();
select is((select status::text || '/' || is_open::text || '/' || coalesce(pix_key, '-') from stores where id = :'copia'), 'em_analise/false/-',
  'cópia nasce em análise, fechada e sem chave Pix');

-- 7. Extrato da fidelidade
select pg_temp.login(:franq_leo);
select throws_ok(format($$ select city_loyalty_ledger(%L, current_date - 30, current_date) $$, :orizona), 'P0001', 'Sem acesso a esta cidade',
  'outra cidade não vê o extrato');

select * from finish();
rollback;
