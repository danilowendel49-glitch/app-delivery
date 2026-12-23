-- Assistente do entregador: só entregador aprovado da cidade conversa; desligada por padrão; a IA só vê os
-- dados do próprio entregador, sem endereço nem dados do cliente; funções só para o servidor.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(18);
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

\set cli '''a0000000-0000-0000-0000-000000000006'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set outro '''a0000000-0000-0000-0000-000000000011'''
\set ent_leo '''a0000000-0000-0000-0000-000000000009'''
\set ori '''c0000000-0000-0000-0000-00000000000a'''
\set leo '''c0000000-0000-0000-0000-00000000000b'''
\set burger '''5a000000-0000-0000-0000-000000000001'''

delete from assistant_chats where profile_id in (:gabriel, :outro, :cli);
set local session_replication_role = replica;
insert into orders (id, city_id, store_id, customer_id, partner_id, type, status, subtotal_cents, delivery_fee_cents, total_cents, payment_method,
  address_snapshot, partner_accepted_at, partner_amount_cents, partner_km)
values ('0d000000-0000-0000-0000-000000000931', :ori, :burger, :cli, :gabriel, 'entrega', 'entregue', 2000, 500, 2500, 'dinheiro_entrega',
        '{"street":"Rua Secreta 123","neighborhood":"Centro"}', now(), 777, 2.5),
       ('0d000000-0000-0000-0000-000000000932', :ori, :burger, :cli, :outro, 'entrega', 'entregue', 2000, 500, 2500, 'pix_online',
        '{"street":"Rua Outra 9","neighborhood":"Vila"}', now(), 888, 1.0);
insert into wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, order_id, week)
values (:ori, 'parceiro', :gabriel, 'entrega', 777, '0d000000-0000-0000-0000-000000000931', app.week_of(now()));
insert into order_events (order_id, status, at) values ('0d000000-0000-0000-0000-000000000931', 'entregue', now());
set local session_replication_role = origin;
update cities set rules = rules - 'ai_partner_assistant_enabled' - 'ai_assistant_enabled' - 'ai_assistant_daily_limit';

-- 1. Desligada por padrão; liga por cidade, separada da do cliente
select pg_temp.login(:gabriel);
select is((partner_ai_info() ->> 'enabled')::boolean, false, 'nasce desligada');
select pg_temp.logout();
select is(assistant_receive(:gabriel, :ori, null, 'oi', 'parceiro') ->> 'code', 'desligada', 'cidade desligada não conversa');
update cities set rules = rules || '{"ai_partner_assistant_enabled":"1"}' where id = :ori;
select pg_temp.login(:gabriel);
select is((partner_ai_info() ->> 'enabled')::boolean, true, 'o app do entregador fica sabendo');
select is(partner_ai_info() ->> 'city_id', :ori, 'e recebe a cidade dele');
select pg_temp.login(:cli);
select is((partner_ai_info() ->> 'enabled')::boolean, false, 'quem não é entregador vê desligado');
select pg_temp.logout();
select is(assistant_receive(:cli, :ori, null, 'oi', 'cliente') ->> 'code', 'desligada', 'ligar a do entregador não liga a do cliente');

-- 2. Quem conversa
select is(assistant_receive(:cli, :ori, null, 'oi', 'parceiro') ->> 'code', 'desligada', 'cliente não usa a assistente do entregador');
select is(assistant_receive(:ent_leo, :ori, null, 'oi', 'parceiro') ->> 'code', 'desligada', 'entregador de outra cidade não usa');
select is(assistant_receive(:gabriel, :ori, null, 'oi', 'admin') ->> 'code', 'conversa', 'tipo de conversa inventado não entra');
select assistant_receive(:gabriel, :ori, null, 'quanto ganhei?', 'parceiro') as r \gset
select (:'r'::jsonb ->> 'chat_id')::uuid as chat \gset
select is((select audience from assistant_chats where id = :'chat'), 'parceiro', 'a conversa fica marcada como de entregador');
update cities set rules = rules || '{"ai_assistant_enabled":"1"}' where id = :ori;
select is(assistant_receive(:gabriel, :ori, :'chat', 'oi', 'cliente') ->> 'code', 'conversa', 'a conversa de entregador não vira de cliente');

-- 3. O que a IA vê
select is((assistant_partner_summary(:'chat') -> 'this_week' ->> 'entrega')::int >= 777, true, 'o resumo traz os ganhos dele');
select is((assistant_partner_summary(:'chat') ->> 'deliveries_today')::int,
  (select count(*)::int from orders o where o.partner_id = :gabriel and o.status = 'entregue'
     and exists (select 1 from order_events e where e.order_id = o.id and e.status = 'entregue' and app.sp_day(e.at) = app.sp_day(now()))),
  'entregas de hoje contam pela hora da entrega, não pela última alteração do pedido');
select is(jsonb_array_length(assistant_partner_deliveries(:'chat')) >= 1
  and not exists (select 1 from jsonb_array_elements(assistant_partner_deliveries(:'chat')) d where (d ->> 'amount_cents')::int = 888),
  true, 'as entregas são só as dele');
select ok((assistant_partner_deliveries(:'chat')::text || assistant_partner_summary(:'chat')::text) !~* 'secreta|pix_key|plate|document|customer',
  'sem endereço, chave Pix, placa, documento nem dado do cliente');

-- 4. Encaminhar para a central
select is(assistant_handoff(:'chat', 'problema', 'O valor da corrida veio menor do que o combinado.',
  (select number from orders where id = '0d000000-0000-0000-0000-000000000932')) ->> 'error',
  'Este entregador não tem entrega com esse número nesta cidade.', 'não liga o chamado à entrega de outro entregador');
select assistant_handoff(:'chat', 'problema', 'O valor da corrida veio menor do que o combinado.', null) as h \gset
select is((select subject from support_tickets where id = (:'h'::jsonb ->> 'ticket_id')::uuid), 'Entregador · ' || (select split_part(trim(full_name), ' ', 1) from profiles where id = :gabriel) || ': Conversa com a assistente virtual', 'o chamado chega na central como de entregador');

-- 5. Só o servidor chama
select pg_temp.login(:gabriel);
select throws_ok(format('select assistant_partner_summary(%L)', :'chat'), '42501', null, 'o app não chama as funções da IA direto');
select pg_temp.logout();

select * from finish();
rollback;
