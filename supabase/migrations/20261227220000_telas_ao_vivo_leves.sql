-- Telas ao vivo mais leves no pico (27/12). Nenhuma regra de negócio muda.
--
-- 1) Aviso "mudou" em vez de "postgres_changes". Antes, cada tela aberta (Central, pedidos da loja, cliente
--    acompanhando o pedido, entregador esperando oferta) pedia ao Realtime para ler cada linha alterada de
--    orders/order_events/dispatch_offers e conferir a permissão daquela linha para cada tela aberta. No pico isso
--    foi o que mais pesou no banco da demonstração. Agora o próprio banco manda um aviso curto (só ids e situação,
--    nenhum dado pessoal) para o canal certo, uma vez por comando, e a tela recarrega pelas consultas de sempre,
--    que continuam passando pelo RLS. A permissão do canal é conferida uma vez, quando a tela entra nele.
--    Canais (todos privados):
--      pedidos:cidade:<city_id>        equipe da cidade (app.is_city_staff, com segundo fator)
--      pedidos:loja:<store_id>         equipe da loja (app.is_store_staff)
--      pedidos:pedido:<order_id>       quem pode ver o pedido (app.can_view_order)
--      pedidos:cliente:<profile_id>    o próprio cliente
--      ofertas:entregador:<partner_id> o próprio entregador
-- 2) Sinal "estou aqui" do entregador (partner_ping) mais barato: uma escrita só, sem a busca extra do cadastro,
--    e a linha do entregador passa a ser atualizada no mesmo lugar (HOT), sem reescrever índices.

-- ---------- quem pode entrar em cada canal ----------
create or replace function app.live_topic_ok(topic text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(coalesce(topic, ''), ':');
  id uuid;
begin
  if array_length(parts, 1) <> 3
     or parts[3] !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    return false;
  end if;
  id := parts[3]::uuid;
  return case parts[1] || ':' || parts[2]
    when 'pedidos:cidade' then app.is_city_staff(id)
    when 'pedidos:loja' then app.is_store_staff(id)
    when 'pedidos:pedido' then app.can_view_order(id)
    when 'pedidos:cliente' then id = (select auth.uid())
    when 'ofertas:entregador' then id = (select auth.uid())
    else false
  end;
end $$;
revoke execute on function app.live_topic_ok(text) from public, anon;
grant execute on function app.live_topic_ok(text) to authenticated;

drop policy if exists "telas ao vivo: ouvir o próprio canal" on realtime.messages;
create policy "telas ao vivo: ouvir o próprio canal" on realtime.messages
  for select to authenticated
  using (realtime.messages.extension = 'broadcast' and app.live_topic_ok((select realtime.topic())));

-- ---------- avisos ----------
create or replace function app.live_send(topic text, payload jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send(payload, 'mudou', topic, true);
exception when others then
  -- O aviso nunca pode desfazer a mudança do pedido: no pior caso a tela pega na conferência periódica
  raise warning 'aviso ao vivo não enviado (%): %', topic, sqlerrm;
end $$;
revoke execute on function app.live_send(text, jsonb) from public, anon, authenticated;

-- Pedidos: um aviso por cidade e por loja por comando (o despacho mexe em vários pedidos de uma vez),
-- e um por pedido e por cliente.
create or replace function app.orders_live_notice()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  changed jsonb;
  r record;
begin
  if tg_op = 'INSERT' then
    select jsonb_agg(jsonb_build_object('id', n.id, 'status', n.status, 'city_id', n.city_id, 'store_id', n.store_id, 'customer_id', n.customer_id))
      into changed from new_rows n;
  else
    -- Só o que mudou de verdade (um update que regrava os mesmos valores não acorda as telas)
    select jsonb_agg(jsonb_build_object('id', n.id, 'status', n.status, 'city_id', n.city_id, 'store_id', n.store_id, 'customer_id', n.customer_id))
      into changed
    from new_rows n join old_rows o on o.id = n.id
    where (to_jsonb(n) - 'updated_at') is distinct from (to_jsonb(o) - 'updated_at');
  end if;
  if changed is null then return null; end if;
  for r in select x.city_id, jsonb_agg(x.id) ids
           from jsonb_to_recordset(changed) x(id uuid, city_id uuid) group by x.city_id loop
    perform app.live_send('pedidos:cidade:' || r.city_id, jsonb_build_object('ids', r.ids));
  end loop;
  for r in select x.store_id, jsonb_agg(x.id) ids
           from jsonb_to_recordset(changed) x(id uuid, store_id uuid) group by x.store_id loop
    perform app.live_send('pedidos:loja:' || r.store_id, jsonb_build_object('ids', r.ids));
  end loop;
  for r in select * from jsonb_to_recordset(changed) x(id uuid, status text, customer_id uuid) loop
    perform app.live_send('pedidos:pedido:' || r.id, jsonb_build_object('id', r.id, 'status', r.status));
    if r.customer_id is not null then
      perform app.live_send('pedidos:cliente:' || r.customer_id, jsonb_build_object('id', r.id, 'status', r.status));
    end if;
  end loop;
  return null;
end $$;

drop trigger if exists orders_live_insert on public.orders;
drop trigger if exists orders_live_update on public.orders;
create trigger orders_live_insert after insert on public.orders
  referencing new table as new_rows for each statement execute function app.orders_live_notice();
create trigger orders_live_update after update on public.orders
  referencing old table as old_rows new table as new_rows for each statement execute function app.orders_live_notice();

-- Linha do tempo do pedido (o cliente acompanha por ela também)
create or replace function app.order_events_live_notice()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r record;
begin
  for r in select distinct order_id from new_rows loop
    perform app.live_send('pedidos:pedido:' || r.order_id, jsonb_build_object('id', r.order_id, 'event', true));
  end loop;
  return null;
end $$;
drop trigger if exists order_events_live on public.order_events;
create trigger order_events_live after insert on public.order_events
  referencing new table as new_rows for each statement execute function app.order_events_live_notice();

-- Ofertas do despacho: o entregador recebe o aviso na hora, como antes
create or replace function app.dispatch_offers_live_notice()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r record;
begin
  for r in select partner_id, jsonb_agg(id) ids from new_rows where partner_id is not null group by partner_id loop
    perform app.live_send('ofertas:entregador:' || r.partner_id, jsonb_build_object('ids', r.ids));
  end loop;
  return null;
end $$;
drop trigger if exists dispatch_offers_live_insert on public.dispatch_offers;
drop trigger if exists dispatch_offers_live_update on public.dispatch_offers;
create trigger dispatch_offers_live_insert after insert on public.dispatch_offers
  referencing new table as new_rows for each statement execute function app.dispatch_offers_live_notice();
create trigger dispatch_offers_live_update after update on public.dispatch_offers
  referencing new table as new_rows for each statement execute function app.dispatch_offers_live_notice();

revoke execute on function app.orders_live_notice() from public, anon, authenticated;
revoke execute on function app.order_events_live_notice() from public, anon, authenticated;
revoke execute on function app.dispatch_offers_live_notice() from public, anon, authenticated;

-- Nenhuma tela ouve mais estas tabelas pelo postgres_changes: o Realtime para de ler e conferir cada linha delas.
-- (payments, refunds e store_printers nunca tiveram tela ouvindo.) Chat e impressora continuam como estão.
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['orders', 'order_events', 'dispatch_offers', 'payments', 'refunds', 'store_printers'] loop
      if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime drop table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

-- ---------- sinal "estou aqui" do entregador ----------
-- O índice de mapa (GiST) da posição não é usado: toda busca de entregador já começa pela cidade e por quem está
-- online (partners_city_id_idx). Sem ele, e com espaço livre na página, cada sinal regrava só a linha (HOT).
drop index if exists public.partners_position_idx;
alter table public.partners set (fillfactor = 80);

-- O aviso "o entregador está chegando" só roda quando a posição mudou de fato
drop trigger if exists partners_near_notice on public.partners;
create trigger partners_near_notice after update of position on public.partners
  for each row when (new.position is distinct from old.position) execute function app.partner_near_notice();

-- Mesmo comportamento da versão de 20261227100000_sem_sinal_5_minutos (inclusive a volta ao ar pelo sinal de
-- quem caiu sozinho), mas o caso de todo sinal (entregador online) vira uma escrita só, sem ler o cadastro antes.
create or replace function public.partner_ping(lat float8, lng float8)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.partners;
begin
  perform app.as_server();
  update public.partners set position = app.point(lat, lng), position_updated_at = now()
  where id = (select auth.uid())
    and (online or offline_auto_at is null or offline_auto_at <= now() - interval '8 hours' or lat is null or lng is null);
  if found then return; end if;

  -- Caminho raro: não é parceiro, ou saiu do ar sozinho (sem sinal) há menos de 8 h e o sinal voltou
  select * into p from public.partners where id = (select auth.uid());
  if p.id is null then raise exception 'Você ainda não é parceiro'; end if;
  begin
    perform public.partner_set_online(true, lat, lng);
    return;
  exception when others then
    update public.partners set offline_auto_at = null where id = p.id;
  end;
  update public.partners set position = app.point(lat, lng), position_updated_at = now() where id = p.id;
end $$;
revoke execute on function public.partner_ping(float8, float8) from public, anon;
grant execute on function public.partner_ping(float8, float8) to authenticated;
