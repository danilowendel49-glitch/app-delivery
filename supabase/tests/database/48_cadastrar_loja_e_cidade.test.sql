-- Cadastrar loja + dono (cidade) e cidade + franqueado (rede), com convite para quem ainda não entrou no app.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(26);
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
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''

update network_settings set default_commission_bp = 1100, default_unattended_fee_cents = 75;
select id as seg_orizona from segments where city_id = :orizona and name = 'Pizza' \gset
select id as seg_leo from segments where city_id = :leopoldo and name = 'Pizza' \gset

-- ---------------------------------------------------------------- quem pode
select pg_temp.login(:operador);
select throws_ok(format($$select city_create_store(%L, 'Loja X', null, null, '62999990001')$$, :orizona),
  'Só o franqueado da cidade pode fazer isso', 'operador da cidade não cadastra loja');
select pg_temp.login(:franq_leo);
select throws_ok(format($$select city_create_store(%L, 'Loja X', null, null, '62999990001')$$, :orizona),
  'Só o franqueado da cidade pode fazer isso', 'franqueado de outra cidade não cadastra loja aqui');
select pg_temp.login(:dono);
select throws_ok($$select network_create_city('Silvânia', 'GO', '62999990002')$$,
  'Só a rede cadastra cidades', 'dono de loja não cadastra cidade');
select pg_temp.login(:franq);
select throws_ok($$select network_create_city('Silvânia', 'GO', '62999990002')$$,
  'Só a rede cadastra cidades', 'franqueado não cadastra cidade');
select throws_ok($$select network_set_city_status('c0000000-0000-0000-0000-00000000000a', 'pausada')$$,
  'Só a rede muda a situação da cidade', 'franqueado não pausa a cidade');

-- ---------------------------------------------------------------- validações
select throws_ok(format($$select city_create_store(%L, 'Loja X', %L, null, '62999990001')$$, :orizona, :'seg_leo'),
  'Segmento não é desta cidade', 'segmento de outra cidade é recusado');
select throws_ok(format($$select city_create_store(%L, 'Loja X', null, null, '1234')$$, :orizona),
  'Informe o telefone do dono com DDD', 'telefone curto é recusado');

-- ---------------------------------------------------------------- loja com dono que ainda não tem conta
select city_create_store(:orizona, 'Pizzaria Nova', :'seg_orizona'::uuid, 'Rua 1, Centro', '(62) 99999-0001', 'Ana Nova') ->> 'owner' as owner1 \gset
select is(:'owner1'::text, 'convite', 'dono sem conta fica como convite');
select pg_temp.logout();
select is((select status::text || '/' || is_open::text || '/' || commission_bp || '/' || unattended_fee_cents from stores where name = 'Pizzaria Nova'),
  'em_analise/false/1100/75', 'loja nasce em análise, fechada e com o padrão da rede');
select pg_temp.login(:franq);
select throws_ok(format($$select city_create_store(%L, 'pizzaria nova', null, null, '62999990009')$$, :orizona),
  'Já existe uma loja com esse nome nesta cidade', 'nome repetido na mesma cidade é recusado');
select is(jsonb_array_length(pending_invites(:orizona)), 1, 'franqueado vê o convite da loja');
select is(pending_invites(:orizona) -> 0 ->> 'phone_end', '0001', 'convite mostra só o fim do telefone');

select pg_temp.login(:franq_leo);
select throws_ok(format($$select pending_invites(%L)$$, :orizona), 'Só o franqueado da cidade pode fazer isso',
  'franqueado de outra cidade não vê os convites');
select pg_temp.login(:cli);
select is((select count(*) from role_invites)::int, 0, 'ninguém lê a tabela de convites direto');

-- a pessoa entra no app com o telefone: vira dona da loja
select pg_temp.logout();
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at, raw_user_meta_data)
values ('a0000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        '5562999990001', now(), '{}');
select ok(exists (select 1 from user_roles r join stores s on s.id = r.store_id
  where r.profile_id = 'a0000000-0000-0000-0000-0000000000a1' and r.role = 'loja_dono' and s.name = 'Pizzaria Nova'),
  'ao entrar no app, o convite vira acesso de dono');
select is((select full_name from profiles where id = 'a0000000-0000-0000-0000-0000000000a1'), 'Ana Nova',
  'o nome do convite vai para o perfil');
select ok((select accepted_at is not null from role_invites where phone_key = '62999990001'), 'convite marcado como aceito');

-- ---------------------------------------------------------------- dono que já tem conta (segunda loja)
select pg_temp.login(:franq);
select is(city_create_store(:orizona, 'Burger Dois', null, null, '62900000004') ->> 'owner', 'ligado',
  'dono que já tem conta ganha a loja na hora');
select pg_temp.logout();
select is((select count(*) from user_roles where profile_id = :dono and role = 'loja_dono')::int, 2,
  'o mesmo dono fica com as duas lojas');
select id as burger2 from stores where name = 'Burger Dois' \gset
select pg_temp.login(:franq);

-- cancelar convite
select city_add_store_owner(:'burger2', '62999990003', 'Sócio') as socio \gset
select is(:'socio'::text, 'convite', 'sócio sem conta vira convite');
select pg_temp.logout();
select id as inv_socio from role_invites where phone_key = '62999990003' \gset
select pg_temp.login(:franq);
select cancel_invite(:'inv_socio');
select pg_temp.logout();
select is((select count(*) from role_invites where phone_key = '62999990003')::int, 0, 'franqueado cancela o convite');

-- ---------------------------------------------------------------- rede cadastra cidade
select pg_temp.login(:rede);
select network_create_city('Silvânia', 'go', '62999990002', 'Bruno Franqueado') as nova \gset
select is((:'nova'::jsonb) ->> 'admin', 'convite', 'franqueado sem conta fica como convite');
select pg_temp.logout();
select is((select status::text || '/' || state from cities where name = 'Silvânia'), 'implantacao/GO',
  'cidade nasce em implantação');
select is((select count(*) from segments s join cities c on c.id = s.city_id where c.name = 'Silvânia')::int, 6,
  'cidade nasce com os segmentos de sempre');
select pg_temp.login(:rede);
select throws_ok(format($$select network_set_city_status(%L, 'ativa')$$, (:'nova'::jsonb) ->> 'city_id'),
  'A cidade precisa de um franqueado com acesso antes de abrir', 'não abre cidade sem franqueado com acesso');
select pg_temp.logout();
insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at, raw_user_meta_data)
values ('a0000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        '5562999990002', now(), '{}');
select pg_temp.login(:rede);
select lives_ok(format($$select network_set_city_status(%L, 'ativa')$$, (:'nova'::jsonb) ->> 'city_id'),
  'depois que o franqueado entra, a rede abre a cidade');

select * from finish();
rollback;
