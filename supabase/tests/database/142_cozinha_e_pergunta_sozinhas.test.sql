-- Cozinha cheia e pergunta ao cliente sozinhas (29/12, decisões do Danilo por voz): só com o automático ligado e a
-- ferramenta em "Sozinho"; cozinha cheia com 2 ou mais pedidos passando do preparo (+ 20 min por 30 min, com
-- Desfazer); pergunta ao cliente quando a janela da loja fecha sem pergunta, em vez de cancelar.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(16);
create or replace function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
end $$;
create or replace function pg_temp.logout() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set p1 '''0d000000-0000-0000-0000-000000000421'''
\set p2 '''0d000000-0000-0000-0000-000000000422'''
\set t1 '''0d000000-0000-0000-0000-000000000423'''
\set t2 '''0d000000-0000-0000-0000-000000000424'''

update stores set busy_extra_minutes = 0, busy_until = null where id = :burger;
select prep_minutes as prep0 from stores where id = :burger \gset

-- ================================================================ 1. cozinha cheia
insert into orders (id, city_id, store_id, customer_id, status, type, payment_method, subtotal_cents, delivery_fee_cents, total_cents)
values (:p1, :orizona, :burger, :cli, 'em_preparo', 'retirada', 'dinheiro_entrega', 3300, 0, 3300),
       (:p2, :orizona, :burger, :cli, 'em_preparo', 'retirada', 'dinheiro_entrega', 3300, 0, 3300);
insert into order_events (order_id, status, at) values (:p1, 'aceito', now() - interval '2 hours'), (:p2, 'aceito', now() - interval '2 hours');

select ok(exists (select 1 from jsonb_array_elements(app.late_kitchens(:orizona)) k where k->>'store_id' = :burger::text), 'a loja com 2 pedidos passando do preparo aparece');
select is(app.autopilot_more_run(:orizona), 0, 'com o automático desligado, a cozinha não muda sozinha');
select pg_temp.login(:operador);
select throws_ok(format('select city_autopilot_save(%L, %L)', :orizona, '{"enabled": true, "tools": ["cozinha"]}'),
  null, 'Só o franqueado muda o que o sistema faz sozinho', 'o operador não liga');
select pg_temp.login(:franq);
select lives_ok(format('select city_autopilot_save(%L, %L)', :orizona, '{"enabled": true, "tools": ["cozinha"]}'), 'o franqueado liga a cozinha cheia sozinha');
select pg_temp.logout();
select ok(app.autopilot_more_run(:orizona) >= 1, 'o sistema marca a cozinha cheia');
select is((select busy_extra_minutes from stores where id = :burger), 20, '+ 20 min no prazo da loja');
select ok((select busy_until between now() + interval '29 minutes' and now() + interval '31 minutes' from stores where id = :burger), 'por 30 min');
select is((select prep_minutes from stores where id = :burger), :prep0 + 20, 'o tempo de preparo sobe 20');
select is((select source from monitor_actions where cause_key = 'ajuste:cozinha' order by created_at desc limit 1), 'automatico', 'fica no registro com a marca automático');
select is(jsonb_array_length(app.late_kitchens(:orizona)), 0, 'loja já com cozinha cheia não entra de novo');
select pg_temp.login(:operador);
select lives_ok(format('select city_monitor_undo(%L)', (select id from monitor_actions where cause_key = 'ajuste:cozinha' order by created_at desc limit 1)),
  'a central desfaz');
select pg_temp.logout();
select is((select busy_extra_minutes from stores where id = :burger), 0, 'e o prazo da loja volta');

-- ================================================================ 2. pergunta ao cliente
insert into orders (id, city_id, store_id, customer_id, status, type, payment_method, subtotal_cents, delivery_fee_cents, total_cents)
values (:t1, :orizona, :burger, :cli, 'enviado_loja', 'retirada', 'dinheiro_entrega', 3300, 0, 3300);
update order_events set at = now() - interval '30 minutes' where order_id = :t1;
insert into order_events (order_id, status, at) select :t1, 'enviado_loja', now() - interval '30 minutes' where not exists (select 1 from order_events where order_id = :t1);
select pg_temp.login(:franq);
select city_autopilot_save(:orizona, '{"enabled": true, "tools": []}');
select pg_temp.logout();
select app.run_order_timers();
select is((select status::text from orders where id = :t1), 'cancelado_sistema', 'sem a ferramenta, cancela como antes');

insert into orders (id, city_id, store_id, customer_id, status, type, payment_method, subtotal_cents, delivery_fee_cents, total_cents)
values (:t2, :orizona, :burger, :cli, 'enviado_loja', 'retirada', 'dinheiro_entrega', 3300, 0, 3300);
update order_events set at = now() - interval '30 minutes' where order_id = :t2;
insert into order_events (order_id, status, at) select :t2, 'enviado_loja', now() - interval '30 minutes' where not exists (select 1 from order_events where order_id = :t2);
select pg_temp.login(:franq);
select city_autopilot_save(:orizona, '{"enabled": true, "tools": ["perguntar"]}');
select pg_temp.logout();
select app.run_order_timers();
select is((select status::text from orders where id = :t2), 'enviado_loja', 'com a ferramenta, o pedido espera a resposta do cliente');
select ok(exists (select 1 from order_reconfirms where order_id = :t2 and asked_by is null)
  and exists (select 1 from campaign_sends where ref = 'pedido:' || :t2::text || ':pergunta'), 'o sistema perguntou ao cliente');
select pg_temp.login(:cli);
select customer_answer_reconfirm(:t2, true);
select pg_temp.logout();
select is((select status::text from orders where id = :t2), 'em_preparo', 'o Sim do cliente leva o pedido para o preparo');

select * from finish();
rollback;
