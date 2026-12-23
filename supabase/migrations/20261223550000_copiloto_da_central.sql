-- Copiloto da central: no Suporte da cidade, a equipe pede à inteligência artificial um resumo do
-- chamado e um rascunho de resposta. A IA NÃO responde sozinha: a pessoa da central lê, ajusta e envia.
-- O que vai para a IA é montado aqui no banco (primeiro nome, pedido sem endereço nem código de entrega,
-- conversa com a assistente). Liga por cidade (regra "ai_copilot_enabled") e tem limite por dia.

-- Registro de uso da IA (para acompanhar custo e limite). Serve aos próximos usos também.
create table public.ai_usage (
  id bigint generated always as identity primary key,
  city_id uuid not null references public.cities (id),
  profile_id uuid references public.profiles (id) on delete set null,
  kind text not null check (kind in ('copiloto')),
  model text,
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  created_at timestamptz not null default now()
);
create index ai_usage_city on public.ai_usage (city_id, kind, created_at desc);
alter table public.ai_usage enable row level security;
create policy ai_usage_select on public.ai_usage for select to authenticated using (app.is_city_staff(city_id));
revoke insert, update, delete on public.ai_usage from authenticated, anon;
revoke select on public.ai_usage from anon;

-- O app precisa saber se a cidade ligou (o botão só aparece ligado). Quem lê é a equipe da cidade.
create function public.support_ai_context(p_ticket uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  t public.support_tickets;
  c public.cities;
  o public.orders;
  v_limit integer;
begin
  select * into t from public.support_tickets where id = p_ticket;
  if not found or not app.is_city_staff(t.city_id) then
    raise exception 'Chamado não encontrado' using errcode = '42501';
  end if;
  select * into c from public.cities where id = t.city_id;
  if coalesce(c.rules ->> 'ai_copilot_enabled', '0') <> '1' then
    return jsonb_build_object('error', 'O copiloto da central está desligado nesta cidade.', 'code', 'desligado');
  end if;
  v_limit := least(2000, greatest(1, coalesce(
    case when c.rules ->> 'ai_copilot_daily_limit' ~ '^\d{1,4}$' then (c.rules ->> 'ai_copilot_daily_limit')::int end, 300)));
  if (select count(*) from public.ai_usage u where u.city_id = t.city_id and u.kind = 'copiloto' and u.created_at > now() - interval '24 hours') >= v_limit then
    return jsonb_build_object('error', 'A central já usou o copiloto muitas vezes hoje. Responda este chamado à mão.', 'code', 'limite');
  end if;
  if t.order_id is not null then select * into o from public.orders where id = t.order_id; end if;

  return jsonb_build_object(
    'city_id', t.city_id, 'city', c.name,
    'ticket', jsonb_build_object(
      'category', t.category, 'subject', t.subject, 'body', t.body, 'created_at', t.created_at,
      'reply', t.reply,
      'author_first_name', (select nullif(split_part(trim(p.full_name), ' ', 1), '') from public.profiles p where p.id = t.author_id),
      'store', (select s.name from public.stores s where s.id = t.store_id)),
    'order', case when o.id is null then null else jsonb_build_object(
      'number', o.number, 'status', o.status, 'type', o.type,
      'store', (select s.name from public.stores s where s.id = o.store_id),
      'created_at', o.created_at, 'scheduled_for', o.scheduled_for,
      'total_cents', o.total_cents, 'payment_method', o.payment_method,
      'subtotal_cents', o.subtotal_cents, 'delivery_fee_cents', o.delivery_fee_cents,
      'discount_cents', o.discount_cents + o.cashback_used_cents, 'cashback_earn_cents', o.cashback_earn_cents,
      'cancel_reason', left(o.cancel_reason, 160),
      'store_prep_minutes', (select s.prep_minutes from public.stores s where s.id = o.store_id),
      'items', (select coalesce(jsonb_agg(jsonb_build_object('name', left(i.product_snapshot ->> 'name', 80), 'quantity', i.quantity)), '[]'::jsonb)
                from public.order_items i where i.order_id = o.id),
      'events', (select coalesce(jsonb_agg(jsonb_build_object('status', e.status, 'at', e.at) order by e.id), '[]'::jsonb)
                 from public.order_events e where e.order_id = o.id),
      'refunds', (select coalesce(jsonb_agg(jsonb_build_object('amount_cents', r.amount_cents, 'status', r.status) order by r.created_at), '[]'::jsonb)
                  from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = o.id),
      'open_tickets', (select count(*) from public.support_tickets x where x.order_id = o.id and x.status = 'aberto')) end,
    'chat', case when t.assistant_chat_id is null then '[]'::jsonb else
      (select coalesce(jsonb_agg(jsonb_build_object('role', h.role, 'body', h.body) order by h.id), '[]'::jsonb)
       from (select m.id, m.role, m.body from public.assistant_messages m where m.chat_id = t.assistant_chat_id order by m.id desc limit 20) h) end);
end $$;
revoke all on function public.support_ai_context(uuid) from public, anon;
grant execute on function public.support_ai_context(uuid) to authenticated;

-- Só o servidor registra o uso.
create function public.ai_usage_log(p_city uuid, p_profile uuid, p_kind text, p_model text, p_input_tokens integer, p_output_tokens integer)
returns void language sql security definer set search_path = '' as $$
  insert into public.ai_usage (city_id, profile_id, kind, model, input_tokens, output_tokens)
  values (p_city, p_profile, p_kind, left(p_model, 80), greatest(0, coalesce(p_input_tokens, 0)), greatest(0, coalesce(p_output_tokens, 0)));
$$;
revoke all on function public.ai_usage_log(uuid, uuid, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.ai_usage_log(uuid, uuid, text, text, integer, integer) to service_role;
