-- Chat do pedido (decisão do Danilo em 21/12): três conversas separadas, sem mostrar telefone a ninguém.
--   loja_cliente        a loja (tela Pedidos) e o cliente
--   entregador_cliente  o entregador do pedido e o cliente
--   loja_entregador     a loja e o entregador do pedido
-- A central da cidade lê todas (para resolver reclamação), mas não escreve por aqui.
-- Só dá para mandar mensagem enquanto o pedido está em andamento; depois a conversa fica só para leitura.

create table public.order_messages (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders (id) on delete cascade,
  city_id uuid not null references public.cities (id),
  channel text not null check (channel in ('loja_cliente', 'entregador_cliente', 'loja_entregador')),
  sender_role text not null check (sender_role in ('loja', 'cliente', 'entregador')),
  sender_id uuid not null references public.profiles (id),
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now(),
  -- quem manda nunca é a outra ponta da conversa
  check (position(sender_role in channel) > 0)
);
create index order_messages_order_idx on public.order_messages (order_id, channel, created_at);
create index order_messages_city_idx on public.order_messages (city_id, created_at desc);
comment on table public.order_messages is 'Chat do pedido. Escrita só por public.send_order_message; leitura conforme a conversa.';

alter table public.order_messages enable row level security;

-- Quem participa de qual conversa deste pedido (a central lê todas)
create function app.order_chat_role(p_order uuid, p_channel text)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when p_channel in ('loja_cliente', 'loja_entregador') and app.store_can(o.store_id, 'pedidos') then 'loja'
    when p_channel in ('loja_cliente', 'entregador_cliente') and o.customer_id = (select auth.uid()) then 'cliente'
    when p_channel in ('entregador_cliente', 'loja_entregador') and o.partner_id is not null and o.partner_id = (select auth.uid()) then 'entregador'
  end
  from public.orders o where o.id = p_order;
$$;
revoke all on function app.order_chat_role(uuid, text) from public;
grant execute on function app.order_chat_role(uuid, text) to authenticated;

create policy order_messages_select on public.order_messages for select to authenticated
  using (app.is_city_staff(city_id) or app.order_chat_role(order_id, channel) is not null);
-- sem policy de insert/update/delete: só a função abaixo escreve

grant select on public.order_messages to authenticated;

create function public.send_order_message(order_id uuid, channel text, body text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  o public.orders;
  me text;
  txt text := trim(coalesce(body, ''));
  recent int;
  m public.order_messages;
begin
  if (select auth.uid()) is null then raise exception 'Faça login primeiro'; end if;
  select * into o from public.orders x where x.id = send_order_message.order_id;
  if o.id is null then raise exception 'Pedido não encontrado'; end if;
  if channel not in ('loja_cliente', 'entregador_cliente', 'loja_entregador') then raise exception 'Conversa inválida'; end if;
  me := app.order_chat_role(o.id, channel);
  if me is null then
    if channel <> 'loja_cliente' and o.partner_id is null then raise exception 'O pedido ainda não tem entregador'; end if;
    raise exception 'Você não participa desta conversa';
  end if;
  if o.status not in ('enviado_loja', 'aceito', 'em_preparo', 'pronto', 'coletado') then
    raise exception 'O chat fecha quando o pedido termina';
  end if;
  if txt = '' then raise exception 'Escreva a mensagem'; end if;
  if char_length(txt) > 500 then raise exception 'Mensagem muito longa (até 500 letras)'; end if;
  -- freio contra mensagem em rajada
  select count(*) into recent from public.order_messages x
  where x.order_id = o.id and x.sender_id = (select auth.uid()) and x.created_at > now() - interval '1 minute';
  if recent >= 20 then raise exception 'Muitas mensagens seguidas. Espere um pouco.'; end if;

  insert into public.order_messages (order_id, city_id, channel, sender_role, sender_id, body)
  values (o.id, o.city_id, channel, me, (select auth.uid()), txt)
  returning * into m;
  return jsonb_build_object('id', m.id, 'created_at', m.created_at, 'sender_role', m.sender_role);
end $$;
revoke all on function public.send_order_message(uuid, text, text) from public, anon;
grant execute on function public.send_order_message(uuid, text, text) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.order_messages;
  end if;
end $$;
