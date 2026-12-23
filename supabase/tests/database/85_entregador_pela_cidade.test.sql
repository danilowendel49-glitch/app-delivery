-- A cidade cadastra o entregador; a pessoa só confere, acerta o Pix e aceita o contrato no app.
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

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

-- quem pode
select pg_temp.login(:franq_leo);
select throws_ok(format($$select city_create_partner(%L, 'João da Silva', '62900000006', '52998224725', 'moto', 'CG 160', 'ABC1D23', 'joao@pix')$$, :orizona),
  'Sem acesso a esta cidade', 'franqueado de outra cidade não cadastra aqui');
select pg_temp.login(:cli);
select throws_ok(format($$select city_create_partner(%L, 'João da Silva', '62900000006', '52998224725', 'moto', 'CG 160', 'ABC1D23', 'joao@pix')$$, :orizona),
  'Sem acesso a esta cidade', 'cliente não cadastra entregador');

-- validações
select pg_temp.login(:franq);
select throws_ok(format($$select city_create_partner(%L, 'João', '62900000006', '52998224725', 'moto', null, 'ABC1D23', 'x')$$, :orizona),
  'Informe o nome completo', 'nome completo');
select throws_ok(format($$select city_create_partner(%L, 'João da Silva', '62900000006', '11111111111', 'moto', null, 'ABC1D23', 'x')$$, :orizona),
  'CPF inválido', 'CPF com dígito errado');
select throws_ok(format($$select city_create_partner(%L, 'João da Silva', '62900000006', '52998224725', 'moto', null, '', 'x')$$, :orizona),
  'Informe a placa do veículo', 'moto precisa de placa');

-- franqueado cadastra
select city_create_partner(:orizona, 'João da Silva', '(62) 90000-0006', '529.982.247-25', 'moto', 'CG 160', 'abc1d23', 'joao@pix') as inv \gset
select throws_ok(format($$select city_create_partner(%L, 'Outro Nome', '62900000006', '52998224725', 'moto', null, 'XYZ', 'x')$$, :orizona),
  'Este celular já tem um cadastro esperando a pessoa entrar no app', 'um cadastro aberto por celular');
select is(city_partner_invites(:orizona) -> 0 ->> 'phone_end', '0006', 'a lista mostra só o fim do celular');
select is((city_partner_invites(:orizona) -> 0 ->> 'documents_ok')::boolean, false, 'ainda sem fotos');
select throws_ok(format($$select city_set_partner_documents(%L, '{"cnh": "outra/x.jpg", "selfie": "%s/s.jpg", "veiculo": "%s/v.jpg"}')$$, :'inv', :'inv', :'inv'),
  'Documentos inválidos', 'foto fora da pasta do cadastro é recusada');
select lives_ok(format($$select city_set_partner_documents(%L, '{"cnh": "%s/c.jpg", "selfie": "%s/s.jpg", "veiculo": "%s/v.jpg"}')$$, :'inv', :'inv', :'inv', :'inv'),
  'fotos guardadas');

-- a pessoa entra no app com o celular
select pg_temp.login(:cli);
select is(my_partner_invite() ->> 'full_name', 'João da Silva', 'o app acha o cadastro pelo celular');
select is((select count(*)::int from partner_invites), 0, 'ninguém lê a tabela de cadastros direto');
select throws_ok($$select partner_accept_invite('joao@pix', false)$$, 'É preciso aceitar o contrato de parceiro', 'o contrato é aceito pela própria pessoa');
select is(partner_accept_invite('novo@pix', true), 'aprovado', 'cadastro do franqueado entra aprovado');
select pg_temp.logout();
select is((select status::text || '/' || pix_key || '/' || plate from partners where id = :cli), 'aprovado/novo@pix/ABC1D23',
  'entregador criado com o Pix que ele conferiu');
select ok(exists (select 1 from user_roles where profile_id = :cli and role = 'parceiro'), 'e já com acesso de entregador');

-- operador: fica em análise para o franqueado
select pg_temp.login(:operador);
select city_create_partner(:orizona, 'Maria Souza', '62988887777', '11144477735', 'bicicleta', null, null, 'maria@pix') as inv2 \gset
select pg_temp.logout();
select is((select approved_by_admin from partner_invites where id = :'inv2'), false, 'cadastro do operador espera a aprovação do franqueado');

select * from finish();
rollback;
