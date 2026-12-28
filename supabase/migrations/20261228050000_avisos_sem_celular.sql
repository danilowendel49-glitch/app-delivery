-- Central de avisos também para quem usa o app pelo navegador ou não ligou as notificações.
-- Antes, o aviso do pedido só era guardado quando o cliente tinha um celular registrado para receber
-- notificação; quem pedia pelo site (ou recusou a notificação) abria "Avisos" e via "Nenhum aviso ainda",
-- mesmo com pedido entregue. Agora o aviso é sempre guardado: quem tem celular recebe a notificação como
-- antes; quem não tem, o envio fica marcado "sem contato" e o aviso aparece na central do app.
-- Nada muda no texto dos avisos nem em quem recebe propaganda (isso continua pelo aceite do cliente).

create or replace function app.orders_customer_notice()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  msg text;
  store_name text := (select s.name from public.stores s where s.id = new.store_id);
begin
  if new.status is not distinct from old.status then return new; end if;
  msg := app.order_customer_notice(new, old.status, store_name);
  if msg is null then return new; end if;
  insert into public.campaign_sends (campaign_id, city_id, profile_id, channel, message, ref, title, url)
  values (null, new.city_id, new.customer_id, 'push', msg, format('pedido:%s:%s', new.id, new.status), store_name, '/pedido/' || new.id)
  on conflict (profile_id, ref) where campaign_id is null do nothing;
  return new;
end $$;
revoke all on function app.orders_customer_notice() from public, anon, authenticated;

create or replace function app.partner_near_notice()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.position is null or new.position is not distinct from old.position then return new; end if;
  insert into public.campaign_sends (campaign_id, city_id, profile_id, channel, message, ref, title, url)
  select null, o.city_id, o.customer_id, 'push',
         format('O entregador está chegando com seu pedido #%s. Tenha o código de entrega em mãos.', o.number),
         format('pedido:%s:chegando', o.id), s.name, '/pedido/' || o.id
  from public.orders o join public.stores s on s.id = o.store_id
  where o.partner_id = new.id and o.status = 'coletado' and o.type = 'entrega'
    and o.address_snapshot->>'lat' is not null
    and extensions.st_dwithin(new.position,
          extensions.st_setsrid(extensions.st_makepoint((o.address_snapshot->>'lng')::float8, (o.address_snapshot->>'lat')::float8), 4326)::extensions.geography,
          300)
  on conflict (profile_id, ref) where campaign_id is null do nothing;
  return new;
end $$;
revoke all on function app.partner_near_notice() from public, anon, authenticated;
