-- Mototáxi, etapa 5: cadastro do mototaxista com as regras da lei, aprovação só do franqueado, modo ao ficar online.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(26);

-- Seguro de acidentes do mototáxi (decisão 8 de 26/12) marcado pela rede: teste próprio no 121
insert into city_insurance (city_id, kind, policy_number, valid_until) select id, 'acidentes_pessoais', 'AP-TESTE', '2030-12-31' from cities;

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
-- Cadastro com tudo certo; cada teste muda uma coisa
create or replace function pg_temp.sign(uid uuid, birth date default '1990-05-01', cat text default 'A', first date default '2015-01-01',
  ear boolean default true, docs boolean default true, name text default 'Pedro Moto Teste', cpf text default '529.982.247-25')
returns void language plpgsql as $$
begin
  perform moto_pilot_sign_up('c0000000-0000-0000-0000-00000000000a', name, cpf, birth, cat, first, ear, true, 'CG 160', 2022,
    'MOT1A23', 'pedro@pix', true, false,
    case when docs then (select jsonb_object_agg(k, uid::text || '/' || k || '.jpg') from unnest(array['cnh', 'selfie', 'crlv', 'curso', 'antecedentes', 'capacete']) k)
         else jsonb_build_object('cnh', uid::text || '/cnh.jpg') end, true);
end $$;

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set pedro '''a0000000-0000-0000-0000-000000000160'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

insert into auth.users (id, phone) values (:pedro, '5562900000160');
insert into profiles (id, full_name, city_id, phone) values (:pedro, 'Pedro', :orizona, '5562900000160')
  on conflict (id) do update set phone = excluded.phone;

-- Regras da lei
select pg_temp.login(:pedro);
select throws_ok(format($$select pg_temp.sign(%L, birth => (current_date - interval '20 years')::date)$$, :pedro), 'Para ser mototaxista é preciso ter 21 anos ou mais', 'menos de 21 anos não');
select throws_ok(format($$select pg_temp.sign(%L, cat => 'B')$$, :pedro), 'A CNH precisa ter a categoria A', 'sem categoria A não');
select throws_ok(format($$select pg_temp.sign(%L, first => (current_date - interval '1 year')::date)$$, :pedro), 'É preciso ter a CNH categoria A há pelo menos 2 anos', 'CNH nova não');
select throws_ok(format($$select pg_temp.sign(%L, ear => false)$$, :pedro), 'A CNH precisa ter a observação EAR (exerce atividade remunerada)', 'sem EAR não');
select throws_ok(format($$select pg_temp.sign(%L, docs => false)$$, :pedro), 'Envie as fotos dos documentos', 'pede todos os documentos');
select throws_ok(format($$select pg_temp.sign(%L, cpf => '111.111.111-11')$$, :pedro), 'CPF inválido', 'CPF conferido para quem é novo');
select lives_ok(format($$select pg_temp.sign(%L)$$, :pedro), 'cadastro completo entra');
select results_eq($$select moto_only, work_mode, status::text from partners where id = 'a0000000-0000-0000-0000-000000000160'$$,
  $$values (true, 'moto', 'em_analise')$$, 'quem só faz mototáxi já cai no modo passageiros, em análise');
select is((select status from moto_pilots where partner_id = :pedro), 'em_analise', 'mototaxista em análise');
select is((partner_modes() ->> 'moto_status'), 'em_analise', 'o app sabe que está em análise');

-- Aprovação
select pg_temp.login(:franq);
select throws_ok(format($$select city_review_partner(%L, true)$$, :pedro), 'Este cadastro é de mototaxista: aprove em Encomendas e mototáxi > Mototaxistas', 'não aprova pela tela de entregadores');
select ok((city_moto_pilots(:orizona) -> 0 ->> 'phone') not like '%900000160', 'telefone sai mascarado na lista');
select pg_temp.login(:franq_leo);
select throws_ok(format($$select city_moto_pilots(%L)$$, :orizona), 'Sem acesso a esta cidade', 'outra cidade não vê');
select throws_ok(format($$select city_review_moto_pilot(%L, 'aprovado')$$, :pedro), 'Só o franqueado da cidade aprova mototaxista', 'outra cidade não aprova');
select pg_temp.login(:franq);
select throws_ok(format($$select city_review_moto_pilot(%L, 'recusado')$$, :pedro), 'Informe o motivo', 'recusa pede motivo');
select lives_ok(format($$select city_review_moto_pilot(%L, 'aprovado')$$, :pedro), 'franqueado aprova');
select pg_temp.logout();
select results_eq($$select p.status::text, m.status from partners p join moto_pilots m on m.partner_id = p.id where p.id = 'a0000000-0000-0000-0000-000000000160'$$,
  $$values ('aprovado', 'aprovado')$$, 'aprovado nos dois');

-- Mototáxi desligado na cidade: ninguém fica online como mototaxista
select pg_temp.login(:pedro);
select throws_ok($$select partner_set_online(true, -17.03, -48.29)$$, 'O mototáxi ainda não está ligado na sua cidade', 'desligado na cidade não deixa ficar online');
select throws_ok($$select partner_set_mode('entregas')$$, 'Seu cadastro é só de mototaxista. Para fazer entregas, faça o cadastro de entregador.', 'só mototaxista não vira entregador');

-- Gabriel (entregador) também tira o cadastro de mototaxista
select pg_temp.login(:gabriel);
select lives_ok(format($$select pg_temp.sign(%L, name => null, cpf => null)$$, :gabriel), 'entregador aprovado faz o cadastro de mototaxista sem repetir nome e CPF');
select pg_temp.login(:franq);
select city_review_moto_pilot(:gabriel, 'aprovado');
select pg_temp.login(:gabriel);
select throws_ok($$select partner_set_mode('moto')$$, 'O mototáxi ainda não está ligado na sua cidade', 'não troca de modo com o mototáxi desligado');
select pg_temp.login(:rede);
select ride_settings_save(:orizona, 'moto', '{"enabled": true}');
select pg_temp.login(:gabriel);
select partner_set_mode('moto');
select pg_temp.logout();
select ok(not app.partner_can_take(:gabriel, :orizona, 1) and app.partner_can_take(:gabriel, :orizona, 99),
  'no modo passageiros não recebe entrega, só corrida');
select pg_temp.login(:gabriel);
select is((partner_modes() ->> 'can_switch')::boolean, true, 'quem tem os dois cadastros pode trocar');

-- Suspensão tira do modo passageiros
select pg_temp.login(:franq);
select city_review_moto_pilot(:gabriel, 'suspenso', 'Reclamação de passageiro');
select pg_temp.logout();
select results_eq($$select work_mode, status::text from partners where id = 'a0000000-0000-0000-0000-000000000008'$$,
  $$values ('entregas', 'aprovado')$$, 'suspenso como mototaxista volta para entregas e segue entregador');
select is((select count(*)::int from audit_log where table_name = 'moto_pilots' and record_id = :gabriel::text), 2, 'decisões ficam registradas');

-- Ninguém lê o cadastro dos outros
select pg_temp.login(:pedro);
select is((select count(*)::int from moto_pilots), 1, 'cada um vê só o próprio cadastro');

select * from finish();
rollback;
