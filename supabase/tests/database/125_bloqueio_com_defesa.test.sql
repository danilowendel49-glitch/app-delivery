-- Bloqueio de entregador com direito de defesa (26/12): operador abre, entregador se defende em 3 dias
-- e continua trabalhando, caso grave para na hora, só o franqueado decide, suspensão volta sozinha.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(41);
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
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set leo '''a0000000-0000-0000-0000-000000000009'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

update partners set status = 'aprovado' where id in (:gabriel, :leo);
update cities set rules = rules - 'defense_days' where id = :orizona;

-- ---------------------------------------------------------------- abrir o caso
select pg_temp.login(:cli);
select throws_ok(format($$select city_open_partner_case(%L, 'atrasos', 'Atrasou muitos pedidos')$$, :gabriel), 'Entregador não encontrado', 'cliente não abre caso');
select pg_temp.login(:franq_leo);
select throws_ok(format($$select city_open_partner_case(%L, 'atrasos', 'Atrasou muitos pedidos')$$, :gabriel), 'Entregador não encontrado', 'outra cidade não abre caso');
select pg_temp.login(:operador);
select throws_ok(format($$select city_open_partner_case(%L, 'nada', 'Atrasou muitos pedidos')$$, :gabriel), 'Escolha o motivo', 'motivo fora da lista');
select throws_ok(format($$select city_open_partner_case(%L, 'atrasos', 'curto')$$, :gabriel), 'Conte o que aconteceu (pelo menos 10 letras)', 'precisa contar o que aconteceu');
select city_open_partner_case(:gabriel, 'atrasos', 'Atrasou 5 pedidos nesta semana sem avisar') as atraso \gset
select ok(:'atraso' is not null, 'operador abre o caso');
select throws_ok(format($$select city_open_partner_case(%L, 'atrasos', 'De novo o mesmo motivo')$$, :gabriel), 'Já existe um caso aberto com esse motivo para este entregador', 'não abre dois iguais');
select pg_temp.logout();
select ok((select defense_due between now() + interval '3 days' - interval '1 minute' and now() + interval '3 days' + interval '1 minute' from partner_cases where id = :'atraso'), 'prazo da defesa: 3 dias');
select is((select status::text from partners where id = :gabriel), 'aprovado', 'continua trabalhando durante a defesa');
select is((select count(*)::int from push_outbox where profile_id = :gabriel and kind = 'caso'), (select count(*)::int from push_tokens where profile_id = :gabriel and target = 'parceiro'), 'aviso no celular (se tiver celular registrado)');
select is((select count(*)::int from audit_log where table_name = 'partner_cases' and record_id = :'atraso' and action = 'caso_aberto'), 1, 'abertura registrada');

-- ninguém lê a tabela direto
select pg_temp.login(:franq);
select throws_ok($$select * from partner_cases$$, '42501', null, 'a central não lê a tabela direto');
select is(jsonb_array_length(city_partner_cases(:orizona)), 1, 'a central vê pela função');
select is(city_partner_cases(:orizona) -> 0 ->> 'status', 'aguardando_defesa', 'aguardando a defesa');

-- ---------------------------------------------------------------- decisão espera a defesa
select throws_ok(format($$select city_decide_partner_case(%L, 'advertencia', 'Advertência por atrasos repetidos')$$, :'atraso'),
  'P0001', null, 'franqueado não decide antes da defesa ou do prazo');
select throws_ok(format($$select city_hold_partner(%L, 'Precisa parar agora mesmo')$$, :'atraso'),
  'Só caso grave (fraude, roubo, agressão) para o entregador antes da decisão', 'caso leve não para na hora');

-- ---------------------------------------------------------------- defesa do entregador
select pg_temp.login(:leo);
select throws_ok(format($$select partner_case_defense(%L, 'Não fui eu, foi o trânsito')$$, :'atraso'), 'Caso não encontrado', 'outro entregador não se defende no caso');
select is(jsonb_array_length(partner_my_cases()), 0, 'e não vê o caso');
select pg_temp.login(:gabriel);
select is(jsonb_array_length(partner_my_cases()), 1, 'o entregador vê o caso');
select ok(partner_my_cases() -> 0 ->> 'opened_by_name' is null, 'sem o nome de quem abriu');
select is((partner_my_cases() -> 0 ->> 'defense_open')::boolean, true, 'defesa aberta');
select throws_ok(format($$select partner_case_defense(%L, 'curta')$$, :'atraso'), 'Escreva sua defesa (pelo menos 10 letras)', 'defesa precisa de texto');
select lives_ok(format($$insert into storage.objects (bucket_id, name) values ('partner-cases', '%s/defesa-ab12.jpg')$$, :'atraso'), 'manda foto da defesa');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('partner-cases', '%s/prova-ab12.jpg')$$, :'atraso'), '42501', null, 'mas não foto de prova');
select lives_ok(format($$select case_add_photo(%L, %L)$$, :'atraso', :'atraso' || '/defesa-ab12.jpg'), 'junta a foto à defesa');
select lives_ok(format($$select partner_case_defense(%L, 'A loja demorou a entregar os pedidos, tenho os prints')$$, :'atraso'), 'manda a defesa');

-- ---------------------------------------------------------------- operador não decide; franqueado decide
select pg_temp.login(:operador);
select throws_ok(format($$select city_decide_partner_case(%L, 'advertencia', 'Advertência por atrasos repetidos')$$, :'atraso'),
  'Só o franqueado da cidade pode fazer isso', 'operador não decide');
select pg_temp.login(:franq);
select is(city_partner_cases(:orizona) -> 0 ->> 'status', 'para_decidir', 'com a defesa, fica para decidir');
select throws_ok(format($$select city_decide_partner_case(%L, 'suspensao', 'Suspensão pelos atrasos', 40)$$, :'atraso'), 'A suspensão vai de 1 a 30 dias', 'suspensão de 1 a 30 dias');
select throws_ok(format($$select city_decide_partner_case(%L, 'advertencia', 'curto')$$, :'atraso'), 'Escreva o motivo da decisão (o entregador vai ler)', 'decisão pede motivo');
select lives_ok(format($$select city_decide_partner_case(%L, 'suspensao', 'Os atrasos continuaram depois do aviso', 2)$$, :'atraso'), 'franqueado suspende por 2 dias');
select pg_temp.logout();
select is((select status::text from partners where id = :gabriel), 'suspenso', 'suspenso');
select pg_temp.login(:gabriel);
select is(partner_my_cases() -> 0 ->> 'decision_note', 'Os atrasos continuaram depois do aviso', 'o entregador lê o motivo');

-- suspensão volta sozinha
select pg_temp.logout();
update partner_cases set suspend_until = now() - interval '1 minute' where id = :'atraso';
select is(app.restore_suspended_partners(), 1, 'a suspensão acabou');
select is((select status::text from partners where id = :gabriel), 'aprovado', 'voltou a trabalhar sozinho');

-- ---------------------------------------------------------------- caso grave: para na hora
select pg_temp.login(:operador);
select city_open_partner_case(:gabriel, 'roubo', 'Cliente diz que pagou em dinheiro e o valor não foi acertado') as grave \gset
select throws_ok(format($$select city_hold_partner(%L, 'Valor alto sem acerto')$$, :'grave'), 'Só o franqueado da cidade pode fazer isso', 'operador não para na hora');
select pg_temp.login(:franq);
select lives_ok(format($$select city_hold_partner(%L, 'Valor alto sem acerto, até explicar')$$, :'grave'), 'franqueado para na hora');
select pg_temp.logout();
select is((select status::text from partners where id = :gabriel), 'suspenso', 'parado até a decisão');
select pg_temp.login(:gabriel);
select lives_ok(format($$select partner_case_defense(%L, 'Acertei com a central no sábado, tenho o comprovante')$$, :'grave'), 'parado, ainda se defende');
select pg_temp.login(:franq);
select lives_ok(format($$select city_decide_partner_case(%L, 'arquivado', 'Comprovante conferido, o acerto foi feito')$$, :'grave'), 'arquivado');
select pg_temp.logout();
select is((select status::text from partners where id = :gabriel), 'aprovado', 'arquivado, volta a trabalhar');

-- ---------------------------------------------------------------- suspender direto acabou
select pg_temp.login(:franq);
select throws_ok(format($$select city_set_partner_status(%L, 'suspenso')$$, :gabriel), 'Para bloquear, abra um caso: o entregador tem direito de defesa', 'sem suspensão direta');

select * from finish();
rollback;
