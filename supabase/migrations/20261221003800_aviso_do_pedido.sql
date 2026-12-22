-- Aviso ao cliente em cada etapa do pedido (briefing: cliente acompanha sem precisar abrir o app).
-- Cada mudança importante de status põe um push na fila de mensagens (campaign_sends, sem campanha).
-- A função enviar-mensagens já manda pelo Expo; sem conta Expo/chaves fica "simulado".
-- Só entra na fila se o cliente tem um celular registrado para push (app instalado), para não
-- encher a fila de "sem contato" com quem usa a versão web.

create function app.order_customer_notice(o public.orders, old_status public.order_status, store_name text)
returns text language sql immutable set search_path = '' as $$
  select case
    when o.status = 'aceito' then format('%s aceitou seu pedido #%s. Já vai para o preparo.', store_name, o.number)
    when o.status = 'em_preparo' and old_status <> 'aceito' then format('Seu pedido #%s está sendo preparado na %s.', o.number, store_name)
    when o.status = 'pronto' and o.type = 'retirada' then format('Seu pedido #%s está pronto. Pode retirar na %s.', o.number, store_name)
    when o.status = 'coletado' and o.type = 'entrega' then format('Seu pedido #%s saiu para entrega. Tenha o código de entrega em mãos.', o.number)
    when o.status = 'entregue' and o.type = 'entrega' then format('Pedido #%s entregue. Bom apetite! Conta pra gente como foi.', o.number)
    when o.status = 'entregue' then format('Pedido #%s retirado. Bom apetite! Conta pra gente como foi.', o.number)
    when o.status in ('cancelado_loja', 'cancelado_sistema', 'recusado') then format('Seu pedido #%s foi cancelado. Abra o app para ver o motivo.', o.number)
  end;
$$;
revoke all on function app.order_customer_notice(public.orders, public.order_status, text) from public, anon, authenticated;

create function app.orders_customer_notice()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  msg text;
begin
  if new.status is not distinct from old.status then return new; end if;
  if not exists (select 1 from public.push_tokens t where t.profile_id = new.customer_id) then return new; end if;
  msg := app.order_customer_notice(new, old.status, (select s.name from public.stores s where s.id = new.store_id));
  if msg is null then return new; end if;
  insert into public.campaign_sends (campaign_id, city_id, profile_id, channel, message, ref)
  values (null, new.city_id, new.customer_id, 'push', msg, format('pedido:%s:%s', new.id, new.status))
  on conflict (profile_id, ref) where campaign_id is null do nothing;
  return new;
end $$;
revoke all on function app.orders_customer_notice() from public, anon, authenticated;

create trigger orders_customer_notice after update of status on public.orders
  for each row execute function app.orders_customer_notice();
