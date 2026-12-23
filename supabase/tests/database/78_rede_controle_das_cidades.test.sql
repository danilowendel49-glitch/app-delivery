-- Painel da rede: limites da cidade, ficha, cobrança dos royalties com trava da gestão e ranking.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(46);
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
\set franq_b '''a0000000-0000-0000-0000-000000000003'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set bulhoes '''c0000000-0000-0000-0000-00000000000b'''
\set pedido '''0d000000-0000-0000-0000-00000000000a'''

select is((select count(*)::int from city_controls), (select count(*)::int from cities), 'toda cidade tem a sua ficha de limites');

-- ---------------------------------------------------------------- Só a rede mexe
select pg_temp.login(:franq);
select throws_ok(format($$select network_save_city(%L, '{"can_coupons": false}')$$, :orizona), null, null, 'franqueado não mexe nos próprios limites');
select throws_ok(format($$select network_compare(current_date - 29, current_date)$$), null, null, 'nem abre o ranking da rede');
select is((select count(*)::int from city_controls), 0, 'nem lê a tabela de limites direto');
select is((city_network_status(:orizona) -> 'can' ->> 'cupons')::boolean, true, 'começa tudo liberado');

-- ---------------------------------------------------------------- A rede limita Orizona
select pg_temp.login(:rede);
select throws_ok(format($$select network_save_city(%L, '{"senha": 1}')$$, :orizona), 'Campo desconhecido: senha', 'campo estranho não entra');
select lives_ok(format($$select network_save_city(%L, %L)$$, :orizona, '{"can_add_stores": false, "coupon_max_bp": 2000, "commission_min_bp": 500,
  "commission_max_bp": 1500, "can_campaigns": false, "can_team": false, "population": 14000, "goal_month_cents": 5000000,
  "contract_start": "2026-12-01", "notes": "Piloto"}'), 'a rede salva limites e ficha');
select throws_ok(format($$select network_save_city(%L, '{"contract_start": "2027-01-10", "contract_end": "2027-01-01"}')$$, :orizona),
  'O fim do contrato vem antes do começo', 'contrato com datas trocadas não salva');
select is((network_city_profile(:orizona) -> 'controls' ->> 'population')::int, 14000, 'população gravada (e o contrato errado não ficou)');

select pg_temp.login(:franq);
select throws_ok(format($$select city_create_store(%L, 'Loja nova', null, 'Rua 1', '62 98888-1111')$$, :orizona),
  'A rede não liberou esta cidade para cadastrar loja nova.', 'franqueado sem permissão não cadastra loja');
select throws_ok(format($$insert into coupons (city_id, code, type, value) values (%L, 'METADE', 'percentual', 5000)$$, :orizona),
  'A rede liberou cupom de até 20% de desconto nesta cidade.', 'cupom acima do teto da rede não entra');
select lives_ok(format($$insert into coupons (city_id, code, type, value) values (%L, 'DEZ', 'percentual', 1000)$$, :orizona), 'cupom dentro do teto entra');
select throws_ok(format($$update stores set commission_bp = 2000 where id = %L$$, :burger),
  'A rede liberou comissão entre 5% e 15% nesta cidade.', 'comissão fora da faixa não salva');
select lives_ok(format($$update stores set commission_bp = 1200 where id = %L$$, :burger), 'comissão dentro da faixa salva');
select throws_ok(format($$insert into campaigns (city_id, trigger, channel, message) values (%L, 'manual', 'push', 'Oi')$$, :orizona),
  'A rede não liberou esta cidade para criar ou ligar campanha.', 'campanha ligada não entra');
select lives_ok(format($$insert into campaigns (city_id, trigger, channel, message, active) values (%L, 'manual', 'push', 'Rascunho', false)$$, :orizona),
  'rascunho desligado pode');
select throws_ok(format($$select city_add_operator(%L, '62 97777-0000')$$, :orizona), null, null, 'equipe nova travada pela rede');
select is((city_network_status(:orizona) -> 'can' ->> 'lojas')::boolean, false, 'o painel da cidade sabe o que está travado');

-- Outra cidade segue livre
select pg_temp.login(:franq_b);
select lives_ok(format($$insert into coupons (city_id, code, type, value) values (%L, 'METADE', 'percentual', 5000)$$, :bulhoes), 'limite de uma cidade não vale na outra');

-- A rede passa por cima
select pg_temp.login(:rede);
select lives_ok(format($$update stores set commission_bp = 2000 where id = %L$$, :burger), 'a rede pode dar comissão fora da faixa');
select pg_temp.login(:loja);
select lives_ok(format($$insert into coupons (city_id, store_id, code, type, value) values (%L, %L, 'LOJA50', 'percentual', 5000)$$, :orizona, :burger),
  'cupom da própria loja não segue o teto da operação');

-- ---------------------------------------------------------------- Royalties
select pg_temp.logout();
set local session_replication_role = replica;
update orders set status = 'entregue',
  created_at = date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo' - interval '5 days'
where id = :pedido;
set local session_replication_role = origin;
select pg_temp.login(:franq);
select throws_ok($$select network_close_royalties((date_trunc('month', current_date) - interval '1 month')::date)$$, null, null, 'franqueado não gera cobrança');
select pg_temp.login(:rede);
select throws_ok($$select network_close_royalties(date_trunc('month', current_date)::date)$$, 'Só dá para fechar mês que já acabou', 'mês aberto não fecha');
select network_save_city(:bulhoes, '{"support_fee_cents": 0}');
select is(network_close_royalties((date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '1 month')::date), 1, 'fecha o mês passado só para quem tem valor a pagar');
select is((select royalty_cents from city_royalties where city_id = :orizona), 40::bigint, '1% de R$ 39,90 = R$ 0,40 (arredondado)');
select is((select amount_cents from city_royalties where city_id = :orizona), 20040::bigint, 'mais R$ 200,00 de suporte no mesmo boleto');
select is(network_close_royalties((date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '1 month')::date), 0, 'fechar de novo não duplica');

-- Venceu ontem: o fechamento diário trava a gestão
select pg_temp.logout();
update city_royalties set due_date = app.sp_today() - 1 where city_id = :orizona;
update city_controls set can_coupons = true, coupon_max_bp = null where city_id = :orizona;
select app.run_city_royalties();
select is((select blocked_reason from city_controls where city_id = :orizona), 'royalties', 'venceu e passou o dia: gestão travada');
select pg_temp.login(:franq);
select throws_ok(format($$insert into coupons (city_id, code, type, value) values (%L, 'NATAL', 'valor', 500)$$, :orizona),
  'Gestão da cidade travada pela rede (royalties em atraso). Para criar ou ligar cupom da operação, fale com a rede.', 'travada não cria cupom');
select throws_ok(format($$update stores set commission_bp = 900 where id = %L$$, :burger), null, null, 'nem mexe em comissão');
select lives_ok(format($$update coupons set active = false where city_id = %L and code = 'DEZ'$$, :orizona), 'mas pode desligar cupom');
select is((city_network_status(:orizona) ->> 'blocked')::boolean, true, 'a faixa do painel mostra a trava');
select is(jsonb_array_length(city_network_status(:orizona) -> 'royalties'), 1, 'e o franqueado vê a cobrança em aberto');
select pg_temp.login(:operador);
select is(jsonb_array_length(city_network_status(:orizona) -> 'royalties'), 0, 'o operador não vê valor de royalties');

-- Pagou: destrava na hora
select pg_temp.login(:rede);
select id as cobranca from city_royalties where city_id = :orizona \gset
select throws_ok(format($$select network_mark_royalty(%L, 'perdoada')$$, :'cobranca'), 'Diga o motivo de perdoar', 'perdoar pede motivo');
select network_mark_royalty(:'cobranca', 'paga');
select is((network_city_profile(:orizona) -> 'controls' ->> 'blocked_at'), null, 'pagou, destravou');

-- Modo só avisar: não trava sozinho
select network_mark_royalty(:'cobranca', 'aberta');
select is((network_city_profile(:orizona) -> 'controls' ->> 'blocked_reason'), 'royalties', 'voltou para aberta, trava de novo');
select network_save_city(:orizona, '{"block_mode": "avisar"}');
select is((network_city_profile(:orizona) -> 'controls' ->> 'blocked_at'), null, 'em "só avisar" a trava automática sai');

-- Trava e libera na mão
select throws_ok(format($$select network_block_city(%L, true)$$, :orizona), 'Diga o motivo da trava (o franqueado vai ver)', 'travar pede motivo');
select network_block_city(:orizona, true, 'Contrato em revisão');
select is((network_city_profile(:orizona) -> 'controls' ->> 'blocked_reason'), 'manual', 'rede trava na mão');
select network_save_city(:orizona, '{"block_mode": "limitar"}');
select network_block_city(:orizona, false, null, 3);
select pg_temp.logout();
select app.run_city_royalties();
select is((select blocked_at from city_controls where city_id = :orizona), null, 'liberou com folga: o fechamento espera os 3 dias');

-- ---------------------------------------------------------------- Ficha e ranking
select pg_temp.login(:rede);
select is(jsonb_array_length(network_city_profile(:orizona) -> 'checklist'), 8, 'a ficha traz os 8 passos para abrir');
select ok(jsonb_array_length(network_city_profile(:orizona) -> 'history') > 0, 'e o histórico das mudanças');
select network_save_city(:orizona, '{"open_min_stores": 2, "open_min_partners": 1}');
select is((select e ->> 'label' from jsonb_array_elements(network_city_profile(:orizona) -> 'checklist') e where e ->> 'key' = 'lojas'),
  'Pelo menos 2 lojas ativas', 'o mínimo de lojas para abrir é editável');
select is((select (e ->> 'done')::boolean from jsonb_array_elements(network_city_profile(:orizona) -> 'checklist') e where e ->> 'key' = 'entregadores'),
  true, 'com mínimo de 1 entregador, o passo fica feito');
select is((select (c ->> 'sold_cents')::bigint from jsonb_array_elements(network_compare(
  (date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '1 month')::date,
  (date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '1 day')::date) -> 'cities') c where c ->> 'id' = :orizona), 3990::bigint,
  'o ranking soma as vendas do período');

select * from finish();
rollback;
