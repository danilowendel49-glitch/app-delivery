-- Atendente com inteligência artificial (primeiro atendimento do cliente, no "Precisa de ajuda?").
-- A conversa fica guardada para a pessoa reler e para a equipe da cidade conferir a qualidade.
-- Quem escreve nessas tabelas é só o servidor (função "assistente"): o app não grava conversa direto,
-- então ninguém consegue forjar uma resposta da atendente nem gastar a IA fora do limite.
-- A atendente não muda pedido nem dinheiro: ela lê os pedidos da própria pessoa e, quando precisa de
-- gente, abre um chamado no Suporte da cidade (support_tickets), que já existe.

create table public.assistant_chats (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  -- quem está falando: cliente agora; loja e entregador entram nos próximos lotes
  audience text not null default 'cliente' check (audience in ('cliente', 'loja', 'parceiro')),
  status text not null default 'aberta' check (status in ('aberta', 'encaminhada', 'encerrada')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index assistant_chats_profile on public.assistant_chats (profile_id, updated_at desc);
create index assistant_chats_city on public.assistant_chats (city_id, updated_at desc);

create table public.assistant_messages (
  id bigint generated always as identity primary key,
  chat_id uuid not null references public.assistant_chats (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  body text not null check (char_length(body) between 1 and 4000),
  -- só nas respostas da atendente: qual modelo respondeu e quanto consumiu (para acompanhar o custo)
  model text,
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  created_at timestamptz not null default now()
);
create index assistant_messages_chat on public.assistant_messages (chat_id, id);

alter table public.assistant_chats enable row level security;
alter table public.assistant_messages enable row level security;

-- Leitura: a própria pessoa e a equipe da cidade. Sem política de escrita: só o servidor grava.
create policy assistant_chats_select on public.assistant_chats for select to authenticated
  using (profile_id = (select auth.uid()) or app.is_city_staff(city_id));
create policy assistant_messages_select on public.assistant_messages for select to authenticated
  using (exists (select 1 from public.assistant_chats c where c.id = chat_id
    and (c.profile_id = (select auth.uid()) or app.is_city_staff(c.city_id))));
revoke insert, update, delete on public.assistant_chats, public.assistant_messages from authenticated, anon;
revoke select on public.assistant_chats, public.assistant_messages from anon;

-- O chamado aberto pela atendente aponta para a conversa, para a central ler o que já foi dito.
alter table public.support_tickets add column assistant_chat_id uuid references public.assistant_chats (id) on delete set null;
create index support_tickets_assistant_chat on public.support_tickets (assistant_chat_id) where assistant_chat_id is not null;

-- O app do cliente precisa saber se a cidade ligou a atendente (regra "ai_assistant_enabled" da cidade).
create or replace function public.city_app_info(city uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'holiday', (select jsonb_build_object('name', h.name, 'block', h.block) from public.holidays h
                where h.city_id = c.id and h.day = (now() at time zone c.time_zone)::date and h.block <> 'liberado'),
    'whatsapp_group_url', nullif(c.rules ->> 'whatsapp_group_url', ''),
    'store_order_mode', case when c.rules ->> 'store_order_mode' in ('misturada', 'perto', 'manual')
                             then c.rules ->> 'store_order_mode' else 'misturada' end,
    'ai_assistant', coalesce(c.rules ->> 'ai_assistant_enabled', '0') = '1')
  from public.cities c where c.id = city;
$$;

-- Só o servidor liga um chamado a uma conversa (o app não escolhe a conversa de outra pessoa).
create function app.support_assistant_link_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if not app.is_server() then new.assistant_chat_id := null; end if;
  elsif new.assistant_chat_id is distinct from old.assistant_chat_id and not app.is_server() then
    new.assistant_chat_id := old.assistant_chat_id;
  end if;
  return new;
end $$;
create trigger support_assistant_link_guard before insert or update on public.support_tickets
  for each row execute function app.support_assistant_link_guard();

-- ---------------------------------------------------------------------------
-- Funções que só o servidor chama (função "assistente", com a chave de serviço).
-- O que a IA pode ver e fazer está decidido aqui, no banco: só dados da própria pessoa, na cidade da
-- conversa, sem endereço, telefone, CPF, e-mail nem código de entrega.
-- ---------------------------------------------------------------------------

-- Quantas mensagens a pessoa pode mandar em 24 horas (regra "ai_assistant_daily_limit" da cidade; padrão 30).
create function app.assistant_daily_limit(city uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select least(200, greatest(1, coalesce(
    (select case when c.rules ->> 'ai_assistant_daily_limit' ~ '^\d{1,3}$' then (c.rules ->> 'ai_assistant_daily_limit')::int end
     from public.cities c where c.id = city), 30)));
$$;

-- Recebe a mensagem da pessoa: confere cidade ligada, dono da conversa e limite do dia, grava a mensagem
-- e devolve o que o servidor precisa para responder (conversa, primeiro nome, cidade, histórico recente).
create function public.assistant_receive(p_profile uuid, p_city uuid, p_chat uuid, p_body text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_city public.cities;
  v_chat public.assistant_chats;
  v_used integer;
  v_limit integer;
  v_body text := trim(coalesce(p_body, ''));
begin
  if char_length(v_body) < 1 or char_length(v_body) > 1000 then
    return jsonb_build_object('error', 'Escreva sua mensagem (até 1000 letras).', 'code', 'mensagem');
  end if;
  select * into v_city from public.cities where id = p_city and status = 'ativa';
  if not found or coalesce(v_city.rules ->> 'ai_assistant_enabled', '0') <> '1' then
    return jsonb_build_object('error', 'A assistente virtual não está disponível nesta cidade.', 'code', 'desligada');
  end if;
  if not exists (select 1 from public.profiles where id = p_profile) then
    return jsonb_build_object('error', 'Entre na sua conta para conversar.', 'code', 'login');
  end if;

  -- uma pessoa por vez: duas mensagens ao mesmo tempo não furam o limite
  perform pg_advisory_xact_lock(hashtextextended('assistant:' || p_profile::text, 0));
  v_limit := app.assistant_daily_limit(p_city);
  select count(*) into v_used from public.assistant_messages m
    join public.assistant_chats c on c.id = m.chat_id
    where c.profile_id = p_profile and m.role = 'user' and m.created_at > now() - interval '24 hours';
  if v_used >= v_limit then
    return jsonb_build_object('error', 'Você já conversou bastante com a assistente hoje. Para falar com a central, use "Mandar uma mensagem".', 'code', 'limite');
  end if;

  if p_chat is null then
    insert into public.assistant_chats (city_id, profile_id, audience) values (p_city, p_profile, 'cliente') returning * into v_chat;
  else
    select * into v_chat from public.assistant_chats where id = p_chat and profile_id = p_profile and city_id = p_city for update;
    if not found then
      return jsonb_build_object('error', 'Conversa não encontrada.', 'code', 'conversa');
    end if;
    update public.assistant_chats set updated_at = now() where id = v_chat.id;
  end if;
  insert into public.assistant_messages (chat_id, role, body) values (v_chat.id, 'user', v_body);

  return jsonb_build_object(
    'chat_id', v_chat.id,
    'status', v_chat.status,
    'city', v_city.name,
    'first_name', (select nullif(split_part(trim(p.full_name), ' ', 1), '') from public.profiles p where p.id = p_profile),
    'remaining_today', v_limit - v_used - 1,
    'history', (select coalesce(jsonb_agg(jsonb_build_object('role', h.role, 'body', h.body) order by h.id), '[]'::jsonb)
                from (select m.id, m.role, m.body from public.assistant_messages m
                      where m.chat_id = v_chat.id order by m.id desc limit 24) h));
end $$;

-- Grava a resposta da atendente.
create function public.assistant_answer(p_chat uuid, p_body text, p_model text, p_input_tokens integer, p_output_tokens integer)
returns bigint language sql security definer set search_path = '' as $$
  insert into public.assistant_messages (chat_id, role, body, model, input_tokens, output_tokens)
  values (p_chat, 'assistant', left(trim(p_body), 4000), left(p_model, 80), greatest(0, coalesce(p_input_tokens, 0)), greatest(0, coalesce(p_output_tokens, 0)))
  returning id;
$$;

-- Pedidos da pessoa na cidade da conversa. Sem número: os 5 mais recentes. Com número: aquele pedido em
-- detalhe (etapas, valores, devoluções). Nunca devolve endereço, código de entrega nem dados de outra pessoa.
create function public.assistant_orders(p_chat uuid, p_number bigint default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  with chat as (select profile_id, city_id from public.assistant_chats where id = p_chat),
  picked as (
    select o.* from public.orders o, chat
    where o.customer_id = chat.profile_id and o.city_id = chat.city_id
      -- na lista, pedido que nem chegou a ser enviado para a loja não conta
      and (case when p_number is null then o.status <> 'criado' else o.number = p_number end)
    order by o.created_at desc limit case when p_number is null then 5 else 1 end
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'number', o.number, 'status', o.status, 'type', o.type,
    'store', (select s.name from public.stores s where s.id = o.store_id),
    'created_at', o.created_at, 'scheduled_for', o.scheduled_for,
    'total_cents', o.total_cents, 'payment_method', o.payment_method,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('name', left(i.product_snapshot ->> 'name', 80), 'quantity', i.quantity)), '[]'::jsonb)
              from public.order_items i where i.order_id = o.id)
  ) || case when p_number is null then '{}'::jsonb else jsonb_build_object(
    'subtotal_cents', o.subtotal_cents, 'delivery_fee_cents', o.delivery_fee_cents,
    'discount_cents', o.discount_cents + o.cashback_used_cents, 'cashback_earn_cents', o.cashback_earn_cents,
    'cancel_reason', left(o.cancel_reason, 160),
    'store_prep_minutes', (select s.prep_minutes + case when s.busy_until > now() then s.busy_extra_minutes else 0 end
                           from public.stores s where s.id = o.store_id),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('status', e.status, 'at', e.at) order by e.id), '[]'::jsonb)
               from public.order_events e where e.order_id = o.id),
    'refunds', (select coalesce(jsonb_agg(jsonb_build_object('amount_cents', r.amount_cents, 'status', r.status) order by r.created_at), '[]'::jsonb)
                from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = o.id),
    'open_tickets', (select count(*) from public.support_tickets t where t.order_id = o.id and t.status = 'aberto')
  ) end order by o.created_at desc), '[]'::jsonb)
  from picked o;
$$;

-- Lojas ativas da cidade da conversa, com "aberta agora".
create function public.assistant_stores(p_chat uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'name', s.name, 'segment', (select g.name from public.segments g where g.id = s.segment_id),
    'open', app.store_open_now(s.id),
    'prep_minutes', s.prep_minutes + case when s.busy_until > now() then s.busy_extra_minutes else 0 end
  ) order by s.name), '[]'::jsonb)
  from (select st.* from public.stores st
        where st.city_id = (select city_id from public.assistant_chats where id = p_chat) and st.status = 'ativa'
        order by st.name limit 60) s;
$$;

-- Passa o caso para a central: abre um chamado no Suporte em nome da pessoa, ligado à conversa.
-- Uma conversa abre um chamado só; pedir de novo devolve o mesmo.
create function public.assistant_handoff(p_chat uuid, p_category text, p_summary text, p_order_number bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_chat public.assistant_chats;
  v_order public.orders;
  v_ticket uuid;
  v_summary text := trim(coalesce(p_summary, ''));
begin
  select * into v_chat from public.assistant_chats where id = p_chat for update;
  if not found then return jsonb_build_object('error', 'Conversa não encontrada.'); end if;
  select id into v_ticket from public.support_tickets where assistant_chat_id = p_chat order by created_at limit 1;
  if v_ticket is not null then
    return jsonb_build_object('ticket_id', v_ticket, 'already', true);
  end if;
  if p_category not in ('duvida', 'problema', 'sugestao') then return jsonb_build_object('error', 'Categoria inválida.'); end if;
  if char_length(v_summary) < 10 then return jsonb_build_object('error', 'Escreva um resumo do caso.'); end if;
  if p_order_number is not null then
    select * into v_order from public.orders
      where number = p_order_number and customer_id = v_chat.profile_id and city_id = v_chat.city_id;
    if not found then return jsonb_build_object('error', 'Este cliente não tem pedido com esse número nesta cidade.'); end if;
  end if;

  insert into public.support_tickets (city_id, order_id, author_id, category, subject, body, assistant_chat_id)
  values (v_chat.city_id, v_order.id, v_chat.profile_id, p_category,
          case when v_order.id is null then 'Cliente · Conversa com a assistente virtual'
               else 'Cliente · pedido #' || v_order.number || ': Conversa com a assistente virtual' end,
          left(v_summary, 1900), p_chat)
  returning id into v_ticket;
  update public.assistant_chats set status = 'encaminhada', updated_at = now() where id = p_chat;
  return jsonb_build_object('ticket_id', v_ticket, 'already', false);
end $$;

revoke all on function public.assistant_receive(uuid, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.assistant_answer(uuid, text, text, integer, integer) from public, anon, authenticated;
revoke all on function public.assistant_orders(uuid, bigint) from public, anon, authenticated;
revoke all on function public.assistant_stores(uuid) from public, anon, authenticated;
revoke all on function public.assistant_handoff(uuid, text, text, bigint) from public, anon, authenticated;
revoke all on function app.assistant_daily_limit(uuid) from public, anon, authenticated;
grant execute on function public.assistant_receive(uuid, uuid, uuid, text) to service_role;
grant execute on function public.assistant_answer(uuid, text, text, integer, integer) to service_role;
grant execute on function public.assistant_orders(uuid, bigint) to service_role;
grant execute on function public.assistant_stores(uuid) to service_role;
grant execute on function public.assistant_handoff(uuid, text, text, bigint) to service_role;
