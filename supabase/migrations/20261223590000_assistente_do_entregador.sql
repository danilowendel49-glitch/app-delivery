-- Assistente virtual do entregador: tira dúvidas com os dados do próprio entregador (ganhos, entregas,
-- dinheiro na mão) e abre chamado na central. Não mexe em dinheiro, não aceita nem recusa corrida e
-- não muda cadastro. Usa as mesmas tabelas da atendente do cliente (assistant_chats com audience 'parceiro').
-- Liga por cidade (regra "ai_partner_assistant_enabled") e usa o mesmo limite de mensagens por dia.

-- O app do entregador precisa saber se a cidade ligou, e qual é a cidade dele.
create function public.partner_ai_info()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_build_object('enabled', coalesce(c.rules ->> 'ai_partner_assistant_enabled', '0') = '1', 'city_id', c.id, 'city', c.name)
    from public.partners p join public.cities c on c.id = p.city_id
    where p.id = (select auth.uid()) and p.status = 'aprovado'), jsonb_build_object('enabled', false));
$$;
revoke all on function public.partner_ai_info() from public, anon;
grant execute on function public.partner_ai_info() to authenticated;

-- Recebe a mensagem (cliente ou entregador). Para o entregador, confere que ele é aprovado nesta cidade.
drop function public.assistant_receive(uuid, uuid, uuid, text);
create function public.assistant_receive(p_profile uuid, p_city uuid, p_chat uuid, p_body text, p_audience text default 'cliente')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_city public.cities;
  v_chat public.assistant_chats;
  v_used integer;
  v_limit integer;
  v_body text := trim(coalesce(p_body, ''));
  v_rule text := case when p_audience = 'parceiro' then 'ai_partner_assistant_enabled' else 'ai_assistant_enabled' end;
begin
  if p_audience not in ('cliente', 'parceiro') then
    return jsonb_build_object('error', 'Conversa inválida.', 'code', 'conversa');
  end if;
  if char_length(v_body) < 1 or char_length(v_body) > 1000 then
    return jsonb_build_object('error', 'Escreva sua mensagem (até 1000 letras).', 'code', 'mensagem');
  end if;
  select * into v_city from public.cities where id = p_city and status = 'ativa';
  if not found or coalesce(v_city.rules ->> v_rule, '0') <> '1' then
    return jsonb_build_object('error', 'A assistente virtual não está disponível nesta cidade.', 'code', 'desligada');
  end if;
  if not exists (select 1 from public.profiles where id = p_profile) then
    return jsonb_build_object('error', 'Entre na sua conta para conversar.', 'code', 'login');
  end if;
  if p_audience = 'parceiro' and not exists (
    select 1 from public.partners p where p.id = p_profile and p.city_id = p_city and p.status = 'aprovado') then
    return jsonb_build_object('error', 'A assistente é para entregadores aprovados nesta cidade.', 'code', 'desligada');
  end if;

  -- uma pessoa por vez: duas mensagens ao mesmo tempo não furam o limite
  perform pg_advisory_xact_lock(hashtextextended('assistant:' || p_profile::text, 0));
  v_limit := app.assistant_daily_limit(p_city);
  select count(*) into v_used from public.assistant_messages m
    join public.assistant_chats c on c.id = m.chat_id
    where c.profile_id = p_profile and m.role = 'user' and m.created_at > now() - interval '24 hours';
  if v_used >= v_limit then
    return jsonb_build_object('error', 'Você já conversou bastante com a assistente hoje. Para falar com a central, use "Mandar uma mensagem" ou as Ocorrências.', 'code', 'limite');
  end if;

  if p_chat is null then
    insert into public.assistant_chats (city_id, profile_id, audience) values (p_city, p_profile, p_audience) returning * into v_chat;
  else
    select * into v_chat from public.assistant_chats
      where id = p_chat and profile_id = p_profile and city_id = p_city and audience = p_audience for update;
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

-- Resumo do entregador da conversa: situação, nível, ganhos por tipo (hoje, esta semana, semana passada),
-- entregas e dinheiro na mão. Só os dados dele; sem chave Pix, documento, placa nem endereço.
create function public.assistant_partner_summary(p_chat uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with me as (
    select p.* from public.partners p
    join public.assistant_chats c on c.profile_id = p.id and c.city_id = p.city_id
    where c.id = p_chat and c.audience = 'parceiro'
  ), w as (
    select e.kind, e.amount_cents, e.week, e.created_at from public.wallet_entries e, me
    where e.owner_type = 'parceiro' and e.owner_id = me.id and e.week >= app.week_of(now()) - 7
  )
  select jsonb_build_object(
    'status', me.status, 'online', me.online, 'level', app.partner_level(me), 'rating', me.rating, 'accept_rate', me.accept_rate,
    'today', (select coalesce(jsonb_object_agg(kind, total), '{}'::jsonb) from (
        select kind, sum(amount_cents) as total from w where app.sp_day(created_at) = app.sp_day(now()) group by kind) t),
    'this_week', (select coalesce(jsonb_object_agg(kind, total), '{}'::jsonb) from (
        select kind, sum(amount_cents) as total from w where week = app.week_of(now()) group by kind) t),
    'last_week', (select coalesce(jsonb_object_agg(kind, total), '{}'::jsonb) from (
        select kind, sum(amount_cents) as total from w where week = app.week_of(now()) - 7 group by kind) t),
    'deliveries_today', (select count(*) from public.orders o where o.partner_id = me.id and o.status = 'entregue'
      and exists (select 1 from public.order_events e where e.order_id = o.id and e.status = 'entregue' and app.sp_day(e.at) = app.sp_day(now()))),
    'deliveries_this_week', (select count(*) from public.orders o where o.partner_id = me.id and o.status = 'entregue'
      and exists (select 1 from public.order_events e where e.order_id = o.id and e.status = 'entregue' and app.week_of(e.at) = app.week_of(now()))),
    'cash_in_hand_cents', app.partner_cash_in_hand(me.id),
    'cash_limit_cents', app.cash_limit_cents(me.city_id),
    'waiting_orders', (select count(*) from public.orders o
      where o.city_id = me.city_id and o.type = 'entrega' and o.partner_id is null and not o.own_delivery
        and o.status in ('aceito', 'em_preparo', 'pronto')))
  from me;
$$;

-- Últimas entregas do entregador da conversa. Sem endereço, nome nem telefone do cliente: só loja e bairro.
create function public.assistant_partner_deliveries(p_chat uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'number', o.number, 'status', o.status, 'store', (select s.name from public.stores s where s.id = o.store_id),
    'neighborhood', left(o.address_snapshot ->> 'neighborhood', 60),
    'accepted_at', o.partner_accepted_at, 'amount_cents', o.partner_amount_cents, 'bonus_cents', o.partner_bonus_cents,
    'km', o.partner_km, 'payment_method', o.payment_method) order by o.partner_accepted_at desc nulls last), '[]'::jsonb)
  from (select x.* from public.orders x
        join public.assistant_chats c on c.id = p_chat and c.audience = 'parceiro' and x.partner_id = c.profile_id and x.city_id = c.city_id
        order by x.partner_accepted_at desc nulls last limit 8) o;
$$;

-- Passa o caso para a central (cliente ou entregador). Uma conversa abre um chamado só.
create or replace function public.assistant_handoff(p_chat uuid, p_category text, p_summary text, p_order_number bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_chat public.assistant_chats;
  v_order public.orders;
  v_ticket uuid;
  v_summary text := trim(coalesce(p_summary, ''));
  v_who text;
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
      where number = p_order_number and city_id = v_chat.city_id
        and case when v_chat.audience = 'parceiro' then partner_id = v_chat.profile_id else customer_id = v_chat.profile_id end;
    if not found then return jsonb_build_object('error', case when v_chat.audience = 'parceiro'
      then 'Este entregador não tem entrega com esse número nesta cidade.' else 'Este cliente não tem pedido com esse número nesta cidade.' end); end if;
  end if;
  v_who := case when v_chat.audience = 'parceiro'
    then 'Entregador · ' || coalesce((select nullif(split_part(trim(p.full_name), ' ', 1), '') from public.profiles p where p.id = v_chat.profile_id), 'Entregador')
    else 'Cliente' end;

  insert into public.support_tickets (city_id, order_id, author_id, category, subject, body, assistant_chat_id)
  values (v_chat.city_id, v_order.id, v_chat.profile_id, p_category,
          case when v_chat.audience = 'parceiro' then v_who || ': Conversa com a assistente virtual' || coalesce(' (pedido #' || v_order.number || ')', '')
               when v_order.id is null then 'Cliente · Conversa com a assistente virtual'
               else 'Cliente · pedido #' || v_order.number || ': Conversa com a assistente virtual' end,
          left(v_summary, 1900), p_chat)
  returning id into v_ticket;
  update public.assistant_chats set status = 'encaminhada', updated_at = now() where id = p_chat;
  return jsonb_build_object('ticket_id', v_ticket, 'already', false);
end $$;

revoke all on function public.assistant_receive(uuid, uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.assistant_partner_summary(uuid) from public, anon, authenticated;
revoke all on function public.assistant_partner_deliveries(uuid) from public, anon, authenticated;
grant execute on function public.assistant_receive(uuid, uuid, uuid, text, text) to service_role;
grant execute on function public.assistant_partner_summary(uuid) to service_role;
grant execute on function public.assistant_partner_deliveries(uuid) to service_role;
