-- Pedido por WhatsApp com IA: o cliente escreve "quero 2 x-tudo e uma coca", a IA acha os produtos
-- da cidade dele, monta um rascunho de sacola e manda um link. O cliente abre o link no app,
-- confere o endereço e paga lá, como em qualquer pedido. A IA não fecha pedido nem toca em dinheiro.
--
-- Cuidados:
-- - só atende telefone que já tem cadastro no app com os termos aceitos; de quem não tem, nada é guardado;
-- - liga por cidade (regra "ai_whatsapp_enabled"), desligada por padrão, com o mesmo limite diário da assistente;
-- - a função do servidor nunca manda o telefone para a IA; a conversa fica nas mesmas tabelas da assistente
--   (só o servidor grava e lê);
-- - o rascunho guarda só produto e quantidade. Preço é sempre calculado na hora, pelo banco.

alter table public.assistant_chats drop constraint assistant_chats_audience_check;
alter table public.assistant_chats add constraint assistant_chats_audience_check
  check (audience in ('cliente', 'loja', 'parceiro', 'whatsapp'));

-- A Meta reenvia a mesma mensagem quando não recebe resposta a tempo: cada uma só entra uma vez.
create table public.wa_inbound (
  wa_id text primary key check (char_length(wa_id) between 1 and 200),
  created_at timestamptz not null default now()
);
alter table public.wa_inbound enable row level security;

create table public.cart_drafts (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  store_id uuid not null references public.stores (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  chat_id uuid references public.assistant_chats (id) on delete set null,
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours'
);
create index on public.cart_drafts (profile_id);
create index on public.cart_drafts (store_id);
create index on public.cart_drafts (city_id);
create index on public.cart_drafts (chat_id);
create index on public.cart_drafts (expires_at);
alter table public.cart_drafts enable row level security;
-- sem policy nas duas: só as funções abaixo mexem

-- Quem é o dono deste telefone? O WhatsApp às vezes manda o celular sem o 9 depois do DDD.
create function app.profile_by_whatsapp(p_phone text)
returns uuid language sql stable security definer set search_path = '' as $$
  with d as (select regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') as n),
  v as (
    select n from d
    union select substr(n, 1, 4) || '9' || substr(n, 5) from d where n like '55%' and char_length(n) = 12
    union select substr(n, 1, 4) || substr(n, 6) from d where n like '55%' and char_length(n) = 13 and substr(n, 5, 1) = '9'
  )
  select p.id from public.profiles p join v on v.n = regexp_replace(p.phone, '\D', '', 'g')
  where char_length(v.n) >= 12 order by p.created_at limit 1;
$$;
revoke all on function app.profile_by_whatsapp(text) from public, anon, authenticated;

-- Chegou uma mensagem. Devolve a conversa e o histórico, ou o motivo de não atender.
create function public.wa_receive(p_phone text, p_body text, p_wa_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_profile public.profiles;
  v_city public.cities;
  v_chat public.assistant_chats;
  v_used integer;
  v_limit integer;
  v_body text := left(trim(coalesce(p_body, '')), 1000);
  v_new integer;
begin
  if coalesce(p_wa_id, '') = '' or char_length(p_wa_id) > 200 then return jsonb_build_object('code', 'mensagem'); end if;
  select * into v_profile from public.profiles where id = app.profile_by_whatsapp(p_phone);
  if v_profile.id is null or v_profile.terms_accepted_at is null or v_profile.city_id is null then
    -- número de quem não é cliente: só responde com o convite se alguma cidade usa o atendimento
    return jsonb_build_object('code', case when exists (select 1 from public.cities c
      where c.status = 'ativa' and c.rules ->> 'ai_whatsapp_enabled' = '1') then 'sem_cadastro' else 'desligada' end);
  end if;
  select * into v_city from public.cities where id = v_profile.city_id and status = 'ativa';
  if not found or coalesce(v_city.rules ->> 'ai_whatsapp_enabled', '0') <> '1' then
    return jsonb_build_object('code', 'desligada');
  end if;
  insert into public.wa_inbound (wa_id) values (p_wa_id) on conflict do nothing;
  get diagnostics v_new = row_count;
  if v_new = 0 then return jsonb_build_object('code', 'repetida'); end if;
  if v_body = '' then return jsonb_build_object('code', 'mensagem'); end if;

  perform pg_advisory_xact_lock(hashtextextended('assistant:' || v_profile.id::text, 0));
  v_limit := app.assistant_daily_limit(v_city.id);
  select count(*) into v_used from public.assistant_messages m
    join public.assistant_chats c on c.id = m.chat_id
    where c.profile_id = v_profile.id and m.role = 'user' and m.created_at > now() - interval '24 hours';
  if v_used >= v_limit then return jsonb_build_object('code', 'limite'); end if;

  -- a mesma conversa vale por 6 horas; depois disso começa outra, sem o histórico antigo
  select * into v_chat from public.assistant_chats
    where profile_id = v_profile.id and city_id = v_city.id and audience = 'whatsapp' and updated_at > now() - interval '6 hours'
    order by updated_at desc limit 1 for update;
  if v_chat.id is null then
    insert into public.assistant_chats (city_id, profile_id, audience) values (v_city.id, v_profile.id, 'whatsapp') returning * into v_chat;
  else
    update public.assistant_chats set updated_at = now() where id = v_chat.id;
  end if;
  insert into public.assistant_messages (chat_id, role, body) values (v_chat.id, 'user', v_body);

  return jsonb_build_object(
    'chat_id', v_chat.id, 'city', v_city.name,
    'first_name', nullif(split_part(trim(v_profile.full_name), ' ', 1), ''),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('role', h.role, 'body', h.body) order by h.id), '[]'::jsonb)
                from (select m.id, m.role, m.body from public.assistant_messages m
                      where m.chat_id = v_chat.id order by m.id desc limit 16) h));
end $$;

-- Busca de produtos para a conversa: só lojas ativas da cidade do cliente.
create function public.wa_search(p_chat uuid, p_words text[])
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'product_id', x.id, 'name', x.name, 'price_cents', x.price_cents, 'store_id', x.store_id, 'store', x.store_name,
      'open', app.store_open_now(x.store_id),
      'needs_choice', exists (select 1 from public.option_groups g where g.product_id = x.id and (g.required or g.min_choices > 0)))), '[]')
  from public.assistant_chats c,
       lateral (select * from public.search_products(c.city_id,
                  (select coalesce(array_agg(lower(extensions.unaccent(w))), '{}') from unnest(p_words) w where char_length(w) between 2 and 30),
                  '{}') limit 12) x
  where c.id = p_chat and c.audience = 'whatsapp' and coalesce(cardinality(p_words), 0) between 1 and 6;
$$;

-- Guarda o rascunho da sacola e devolve o resumo com o preço de agora.
create function public.wa_make_draft(p_chat uuid, p_store uuid, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_chat public.assistant_chats;
  v_store public.stores;
  v_items jsonb;
  v_priced jsonb;
  v_id uuid;
begin
  select * into v_chat from public.assistant_chats where id = p_chat and audience = 'whatsapp';
  if v_chat.id is null then return jsonb_build_object('error', 'Conversa não encontrada.'); end if;
  select * into v_store from public.stores where id = p_store and city_id = v_chat.city_id and status = 'ativa';
  if v_store.id is null then return jsonb_build_object('error', 'Loja não encontrada nesta cidade. Use buscar_produtos para ver as lojas certas.'); end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 20 then
    return jsonb_build_object('error', 'Mande de 1 a 20 itens.');
  end if;
  -- só produto e quantidade entram; preço, nome e opções nunca vêm de fora
  select jsonb_agg(jsonb_build_object('product_id', e ->> 'product_id',
           'quantity', least(greatest(coalesce((e ->> 'quantity')::int, 1), 1), 20), 'selection', '{}'::jsonb))
    into v_items from jsonb_array_elements(p_items) e
   where (e ->> 'product_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and (e ->> 'quantity') ~ '^\d{1,2}$';
  if v_items is null or jsonb_array_length(v_items) <> jsonb_array_length(p_items) then
    return jsonb_build_object('error', 'Algum item veio sem produto ou sem quantidade.');
  end if;
  if exists (select 1 from jsonb_array_elements(v_items) e
             where not exists (select 1 from public.products p
                               where p.id = (e ->> 'product_id')::uuid and p.store_id = v_store.id and p.active)) then
    return jsonb_build_object('error', 'Algum produto não é desta loja ou não está mais à venda. Busque de novo com buscar_produtos.');
  end if;
  v_priced := app.price_items(v_store.id, v_items);
  if jsonb_array_length(v_priced -> 'errors') > 0 then
    return jsonb_build_object('error', 'Não deu para montar: ' || (select string_agg(e #>> '{}', '; ') from jsonb_array_elements(v_priced -> 'errors') e)
      || '. Produto com escolha obrigatória o cliente monta direto no app.');
  end if;
  insert into public.cart_drafts (city_id, store_id, profile_id, chat_id, items)
  values (v_store.city_id, v_store.id, v_chat.profile_id, v_chat.id, v_items) returning id into v_id;
  return jsonb_build_object(
    'draft', v_id, 'store', v_store.name, 'open', app.store_open_now(v_store.id),
    'min_order_cents', v_store.min_order_cents, 'subtotal_cents', (v_priced ->> 'subtotal_cents')::int,
    'items', (select jsonb_agg(jsonb_build_object('name', e ->> 'name', 'quantity', (e ->> 'quantity')::int, 'total_cents', (e ->> 'total_cents')::int))
              from jsonb_array_elements(v_priced -> 'items') e));
end $$;

revoke all on function public.wa_receive(text, text, text), public.wa_search(uuid, text[]), public.wa_make_draft(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.wa_receive(text, text, text), public.wa_search(uuid, text[]), public.wa_make_draft(uuid, uuid, jsonb) to service_role;

-- O app abre o link: só o dono do rascunho recebe a sacola, com o cardápio e o preço de agora.
create function public.cart_draft(draft uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  d public.cart_drafts;
  st public.stores;
  priced jsonb;
begin
  select * into d from public.cart_drafts x where x.id = draft and x.profile_id = (select auth.uid());
  if d.id is null then raise exception 'Este link é de outra conta ou não existe mais. Entre com o mesmo celular do WhatsApp.'; end if;
  if d.expires_at < now() then raise exception 'Este link venceu. Peça de novo pelo WhatsApp ou monte a sacola pelo app.'; end if;
  select * into st from public.stores where id = d.store_id;
  if st.status <> 'ativa' then raise exception 'Esta loja não está mais atendendo pelo app'; end if;
  priced := app.price_items(d.store_id, d.items);
  return jsonb_build_object(
    'store', jsonb_build_object('id', st.id, 'name', st.name, 'city_id', st.city_id, 'open', app.store_open_now(st.id)),
    'items', (select coalesce(jsonb_agg(jsonb_build_object(
                'product_id', e ->> 'product_id', 'name', e ->> 'name', 'photo_url', e -> 'photo_url',
                'quantity', (e ->> 'quantity')::int, 'unit_cents', (e ->> 'unit_price_cents')::int)), '[]')
              from jsonb_array_elements(priced -> 'items') e),
    'missing', jsonb_array_length(d.items) - jsonb_array_length(priced -> 'items'));
end $$;
revoke all on function public.cart_draft(uuid) from public, anon;
grant execute on function public.cart_draft(uuid) to authenticated;

select cron.schedule('whatsapp-limpeza', '23 6 * * *', $job$
  delete from public.cart_drafts where expires_at < now() - interval '7 days';
  delete from public.wa_inbound where created_at < now() - interval '7 days';
$job$);
