-- Suporte: a loja abre o chamado, a cidade responde, cada um só vê o que é seu e a rede vê os números.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(17);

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
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set lanchonete '''5b000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''

-- A loja abre um chamado (tentando já nascer respondido: não adianta)
select pg_temp.login(:loja);
select lives_ok(format($$insert into support_tickets (id, city_id, store_id, author_id, category, subject, body, status, reply)
  values ('7e000000-0000-0000-0000-000000000001', %L, %L, %L, 'problema', 'Impressora não imprime', 'Parou hoje cedo.', 'fechado', 'ok')$$,
  :orizona, :burger, :loja), 'a loja abre o chamado');
select is((select status || '/' || coalesce(reply, '-') from support_tickets where id = '7e000000-0000-0000-0000-000000000001'),
  'aberto/-', 'o chamado nasce aberto e sem resposta');
select throws_ok(format($$insert into support_tickets (city_id, store_id, author_id, subject) values (%L, %L, %L, 'Outra loja')$$,
  :leopoldo, :lanchonete, :loja), null, null, 'a loja não abre chamado em nome de outra loja');
select throws_ok(format($$insert into support_tickets (city_id, store_id, author_id, subject) values (%L, %L, %L, 'Cidade errada')$$,
  :leopoldo, :burger, :loja), null, null, 'nem com a cidade trocada');
select throws_ok(format($$insert into support_tickets (city_id, store_id, author_id, category, subject) values (%L, %L, %L, 'elogio', 'Tipo que não existe')$$,
  :orizona, :burger, :loja), '23514', null, 'tipo de chamado fora da lista é recusado');
update support_tickets set reply = 'Eu mesmo respondo', status = 'fechado' where id = '7e000000-0000-0000-0000-000000000001';
select is((select status from support_tickets where id = '7e000000-0000-0000-0000-000000000001'), 'aberto', 'a loja não responde nem encerra o próprio chamado');

-- Quem vê
select pg_temp.login(:cli);
select is((select count(*)::int from support_tickets), 0, 'cliente não vê chamado de loja');
select pg_temp.login(:franq_leo);
select is((select count(*)::int from support_tickets), 0, 'a central de outra cidade não vê');
update support_tickets set reply = 'Resposta de fora' where id = '7e000000-0000-0000-0000-000000000001';
select pg_temp.logout();
select is((select reply from support_tickets where id = '7e000000-0000-0000-0000-000000000001'), null, 'nem responde');

-- A central da cidade responde
select pg_temp.login(:franq);
select is((select count(*)::int from support_tickets where city_id = :orizona), 1, 'a central da cidade vê o chamado');
select throws_ok($$update support_tickets set subject = 'Outro assunto' where id = '7e000000-0000-0000-0000-000000000001'$$,
  'O chamado não pode ser alterado depois de aberto', 'o texto do chamado não muda depois de aberto');
update support_tickets set reply = '  Vamos passar aí hoje à tarde.  ' where id = '7e000000-0000-0000-0000-000000000001';
select is((select status || '/' || reply || '/' || (replied_by = :franq)::text || '/' || (replied_at is not null)::text
  from support_tickets where id = '7e000000-0000-0000-0000-000000000001'),
  'respondido/Vamos passar aí hoje à tarde./true/true', 'a resposta marca o chamado como respondido, com quem e quando');
select pg_temp.login(:loja);
select is((select reply from support_tickets where store_id = :burger), 'Vamos passar aí hoje à tarde.', 'a loja lê a resposta');
select pg_temp.login(:franq);
update support_tickets set status = 'fechado' where id = '7e000000-0000-0000-0000-000000000001';
select ok((select closed_at is not null from support_tickets where id = '7e000000-0000-0000-0000-000000000001'), 'encerrar guarda a hora');

-- A rede acompanha os números
select throws_ok('select network_support()', 'Só a conta da rede acessa o painel da rede', 'o franqueado não vê o suporte da rede');
select pg_temp.login(:rede);
select is((select (r->>'created_30d')::int * 100 + (r->>'problema')::int * 10 + (r->>'closed_30d')::int
  from jsonb_array_elements(network_support()) r where r->>'city_id' = :orizona), 111, 'a rede vê 1 chamado, 1 problema, 1 encerrado em Orizona');
select is((select (r->>'created_30d')::int from jsonb_array_elements(network_support()) r where r->>'city_id' = :leopoldo), 0,
  'e nada em Leopoldo de Bulhões');

select * from finish();
rollback;
