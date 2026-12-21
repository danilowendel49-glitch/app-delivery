-- App do entregador: extrato por semana, ocorrências fora do pedido e troca da chave Pix com aprovação da cidade.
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

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set oper '''a0000000-0000-0000-0000-000000000010'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set ent '''a0000000-0000-0000-0000-000000000008'''
\set leo_ent '''a0000000-0000-0000-0000-000000000009'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

-- Carteira limpa e conhecida: duas entregas e um bônus nesta semana, uma entrega na semana passada já paga
delete from wallet_entries where owner_type = 'parceiro' and owner_id = :ent;
delete from payouts where owner_type = 'parceiro' and owner_id = :ent;
update partners set status = 'aprovado', pix_key = 'antiga@teste.app.br' where id = :ent;
select app.week_of(now()) as wk \gset
insert into wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, week) values
  (:orizona, 'parceiro', :ent, 'entrega', 700, :'wk'),
  (:orizona, 'parceiro', :ent, 'entrega', 900, :'wk'),
  (:orizona, 'parceiro', :ent, 'bonus', 100, :'wk'),
  (:orizona, 'parceiro', :ent, 'entrega', 1200, (:'wk'::date - 7));
insert into payouts (city_id, owner_type, owner_id, week, period_end, amount_cents, status, paid_at)
values (:orizona, 'parceiro', :ent, (:'wk'::date - 7), (:'wk'::date - 1), 1200, 'pago', now() - interval '1 day');

-- Vale parcelado lançado pelo franqueado aparece no extrato com o motivo e a parcela
select pg_temp.login(:franq);
select city_add_adjustment(:orizona, :ent, 'vale', 3000, 3, null, 'Vale combustível') as adj \gset

-- ===== 1) Extrato =====
select pg_temp.login(:ent);
select partner_statement() as st \gset
select is((:'st'::jsonb ->> 'week')::date, :'wk'::date, 'sem semana escolhida, mostra a semana atual');
select is((:'st'::jsonb ->> 'payout_status'), 'aberta', 'semana atual ainda está aberta');
select is((:'st'::jsonb ->> 'total_cents')::int, 700 + 900 + 100 - 1000, 'total soma entregas e bônus e desconta a 1ª parcela do vale');
select is(jsonb_array_length(:'st'::jsonb -> 'lines'), 4, 'quatro lançamentos nesta semana');
select is((select l ->> 'note' from jsonb_array_elements(:'st'::jsonb -> 'lines') l where l ->> 'kind' = 'vale'), 'Vale combustível', 'o vale mostra o motivo');
select is((select l ->> 'installment' from jsonb_array_elements(:'st'::jsonb -> 'lines') l where l ->> 'kind' = 'vale'), '1 de 3', 'e a parcela');
select is(jsonb_array_length(:'st'::jsonb -> 'weeks'), 2, 'lista as semanas com movimento (parcelas futuras não entram)');

select partner_statement((:'wk'::date - 7)) as past \gset
select is((:'past'::jsonb ->> 'payout_status'), 'pago', 'semana passada mostra o Pix pago');
select is((:'past'::jsonb ->> 'total_cents')::int, 1200, 'com o total daquela semana');
select is((partner_statement((:'wk'::date - 5)) ->> 'week')::date, (:'wk'::date - 7), 'qualquer dia cai na segunda da sua semana');
select is((partner_statement((:'wk'::date + 14)) ->> 'week')::date, :'wk'::date, 'semana futura volta para a atual');

-- Outro entregador e cliente não veem este extrato
select pg_temp.login(:leo_ent);
select is((partner_statement() ->> 'total_cents')::int, 0, 'outro entregador vê só o próprio extrato');
select pg_temp.login(:cli);
select throws_ok($$ select partner_statement() $$, 'Você ainda não é parceiro', 'cliente não tem extrato de entregador');

-- ===== 2) Ocorrências =====
select pg_temp.logout();
delete from support_tickets where author_id = :ent;
select pg_temp.login(:ent);
select throws_ok($$ select partner_occurrence('qualquer') $$, 'Escolha o que aconteceu', 'tipo desconhecido é recusado');
select throws_ok($$ select partner_occurrence('outro') $$, 'Conte em poucas palavras o que aconteceu', '"Outro" pede o texto');
select partner_occurrence('veiculo', 'Pneu furou no centro') as t1 \gset
select is(partner_occurrence('veiculo'), :'t1'::uuid, 'tocar de novo no mesmo assunto não abre outro chamado');
select is((select subject from support_tickets where id = :'t1'), 'Entregador · Entregador: Problema no veículo', 'assunto diz quem e o quê');
select is((select category || '/' || status || '/' || city_id::text from support_tickets where id = :'t1'), 'problema/aberto/' || :orizona, 'vai para o Suporte da cidade do entregador, aberto');
select partner_occurrence('app') as t2 \gset
select partner_occurrence('acidente') as t3 \gset
select throws_ok($$ select partner_occurrence('roubo') $$, 'Você já tem 3 ocorrências abertas. A central vai responder.', 'no máximo 3 abertas');
select is((select count(*) from support_tickets where author_id = :ent and order_id is null), 3::bigint, 'o entregador lê as próprias ocorrências');
select pg_temp.login(:leo_ent);
select is((select count(*) from support_tickets where id = :'t1'), 0::bigint, 'outro entregador não lê a ocorrência');
select pg_temp.login(:oper);
select is((select count(*) from support_tickets where id in (:'t1', :'t2', :'t3')), 3::bigint, 'a central da cidade lê');

-- ===== 3) Chave Pix do repasse =====
select pg_temp.login(:ent);
select throws_ok($$ update partners set pix_key = 'golpe@teste.app.br' where id = 'a0000000-0000-0000-0000-000000000008' $$,
  'Para trocar a chave Pix do repasse, peça a troca pelo app. A central aprova.', 'entregador aprovado não troca a chave direto');
select throws_ok($$ select partner_request_pix('qualquer coisa') $$, 'Essa chave não parece certa. Use celular, CPF, e-mail ou chave aleatória.', 'chave fora do formato é recusada');
select partner_request_pix('+5562999990000') as r1 \gset
select partner_request_pix('nova@teste.app.br') as r2 \gset
select is((select string_agg(status, ',' order by created_at) from partner_pix_requests where partner_id = :ent), 'cancelada,pendente', 'pedido novo substitui o que estava esperando');
select is((select pix_key from partners where id = :ent), 'antiga@teste.app.br', 'enquanto espera, o repasse segue na chave antiga');

select pg_temp.login(:oper);
select throws_ok(format($$ select city_review_pix(%L, true) $$, :'r2'), 'Só o franqueado da cidade aprova a troca da chave', 'operador não aprova');
select pg_temp.login(:franq);
select throws_ok(format($$ select city_review_pix(%L, false) $$, :'r2'), 'Escreva o motivo da recusa (vai para o entregador)', 'recusar pede motivo');
select is(jsonb_array_length(city_pix_requests(:orizona)), 1, 'franqueado vê o pedido esperando');
select city_review_pix(:'r2', true);
select is((select pix_key from partners where id = :ent), 'nova@teste.app.br', 'aprovado, a chave nova passa a valer');
select is((select count(*) from audit_log where table_name = 'partner_pix_requests' and record_id = :'r2' and action = 'aprovar_troca_pix'), 1::bigint, 'a troca fica registrada');

select * from finish();
rollback;
