-- Notificações para os clientes (23/12, pedido do Danilo: "chamar mais a atenção do cliente").
-- Pacote A: título próprio, foto, abrir direto a loja/sacola/cupons, botão "Pedir agora" e a central de avisos no app.
-- Pacote B: momentos novos (loja favorita abriu, cupom vencendo, hora de sempre, boas-vindas, hora de repor,
--           loja nova) e o aviso "entregador chegando".
-- Pacote C: limite por semana, horário de silêncio, não mandar para quem acabou de pedir, o cliente escolhe o que
--           recebe, público escolhido e resultado (abriram, pediram) com teste de dois textos.

-- ---------------------------------------------------------------------------
-- Estrutura
-- ---------------------------------------------------------------------------
alter table public.campaigns
  add column push_title text check (push_title is null or char_length(push_title) <= 60),
  add column image_url text,
  add column link jsonb not null default '{}',
  add column audience jsonb not null default '{}',
  add column message_b text check (message_b is null or char_length(message_b) <= 500);
comment on column public.campaigns.link is 'Ao tocar: {"kind": "auto"|"inicio"|"loja"|"promocoes"|"sacola"|"carteira", "store_id": uuid}';
comment on column public.campaigns.audience is 'Para quem: {"kind": "todos"|"ja_pediu"|"nunca_pediu"|"pediu_loja"|"bairro", "store_id", "neighborhood_id"}';
comment on column public.campaigns.message_b is 'Segundo texto (teste A/B): metade dos clientes recebe cada um';

alter table public.campaigns drop constraint campaigns_trigger_check;
alter table public.campaigns add constraint campaigns_trigger_check
  check (trigger in ('manual', 'sumido', 'carrinho', 'aniversario', 'chuva', 'dia_fraco',
                     'favorita_abriu', 'cupom_vencendo', 'hora_de_sempre', 'boas_vindas', 'repor', 'loja_nova'));

alter table public.campaign_sends
  add column title text,
  add column image_url text,
  add column url text,
  add column variant text check (variant in ('A', 'B')),
  add column deliver_after timestamptz not null default now(),
  add column opened_at timestamptz,
  add column read_at timestamptz;
create index campaign_sends_inbox_idx on public.campaign_sends (profile_id, created_at desc) where channel = 'push';

-- O que o cliente quer receber (promoções, novidades das lojas favoritas, lembretes). Os avisos do pedido sempre chegam.
alter table public.profiles add column notify_prefs jsonb not null default '{}';

-- ---------------------------------------------------------------------------
-- Regras de envio
-- ---------------------------------------------------------------------------
-- De que tipo é cada momento (o cliente desliga por tipo)
create function app.campaign_kind(trg text)
returns text language sql immutable set search_path = '' as $$
  select case
    when trg in ('favorita_abriu', 'loja_nova') then 'favoritas'
    when trg in ('carrinho', 'cupom_vencendo', 'repor') then 'lembretes'
    else 'promocoes' end;
$$;

create function app.wants_kind(p public.profiles, kind text)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce((p.notify_prefs->>kind)::boolean, true);
$$;

-- Está no público escolhido para a mensagem?
create function app.in_audience(c public.campaigns, p public.profiles)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  k text := coalesce(c.audience->>'kind', 'todos');
begin
  if k = 'todos' then return true; end if;
  if k = 'ja_pediu' then
    return exists (select 1 from public.orders o where o.customer_id = p.id and o.city_id = c.city_id and app.is_sale(o.status));
  elsif k = 'nunca_pediu' then
    return not exists (select 1 from public.orders o where o.customer_id = p.id and app.is_sale(o.status));
  elsif k = 'pediu_loja' then
    return exists (select 1 from public.orders o where o.customer_id = p.id and app.is_sale(o.status)
                   and o.store_id = nullif(c.audience->>'store_id', '')::uuid);
  elsif k = 'bairro' then
    return exists (select 1 from public.addresses a where a.profile_id = p.id
                   and a.neighborhood_id = nullif(c.audience->>'neighborhood_id', '')::uuid);
  end if;
  return true;
end $$;

-- Para onde o toque leva (só caminhos do app, nunca um site de fora)
create function app.campaign_url(c public.campaigns, extra jsonb default '{}')
returns text language sql stable security definer set search_path = '' as $$
  select case coalesce(nullif(c.link->>'kind', ''), 'auto')
    when 'inicio' then '/'
    when 'promocoes' then '/promocoes'
    when 'sacola' then '/sacola'
    when 'carteira' then '/carteira'
    when 'loja' then case when nullif(c.link->>'store_id', '') is not null then '/loja/' || (c.link->>'store_id') else '/' end
    else coalesce(extra->>'url', case c.trigger
      when 'carrinho' then '/sacola'
      when 'cupom_vencendo' then '/carteira'
      else '/' end)
  end
  || coalesce('?cupom=' || (select cp.code from public.coupons cp where cp.id = c.coupon_id), '');
$$;

-- Horário de silêncio da cidade (padrão 22h às 8h). Devolve null fora do silêncio, ou a hora em que ele acaba.
create function app.quiet_until(city uuid, at_time timestamptz default now())
returns timestamptz language plpgsql stable security definer set search_path = '' as $$
declare
  local_now timestamp := at_time at time zone 'America/Sao_Paulo';
  hr int := extract(hour from local_now)::int;
  qs int := app.city_rule(city, 'quiet_start', 22)::int;
  qe int := app.city_rule(city, 'quiet_end', 8)::int;
  day date := local_now::date;
begin
  if qs = qe then return null; end if;
  if not ((qs > qe and (hr >= qs or hr < qe)) or (qs < qe and hr >= qs and hr < qe)) then return null; end if;
  if hr >= qe and qs > qe then day := day + 1; end if;
  return (day + make_time(qe, 0, 0)) at time zone 'America/Sao_Paulo';
end $$;

-- Propagandas que a pessoa já recebeu nos últimos 7 dias (todas as mensagens da cidade e os cupons "volta" das lojas)
create function app.promo_count_7d(p uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.campaign_sends s
  where s.profile_id = p and s.created_at > now() - interval '7 days'
    and (s.campaign_id is not null or s.ref like 'volta:%') and s.status <> 'falhou';
$$;

-- Põe a mensagem na fila respeitando as regras do pacote C. Devolve 1 se entrou na fila.
create or replace function app.queue_send(c public.campaigns, prof public.profiles, ref text, extra jsonb default '{}')
returns integer language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
  n int;
  cap int := app.city_rule(c.city_id, 'message_week_cap', 3)::int;
  quiet timestamptz := app.quiet_until(c.city_id);
  v text;
  tpl text := c.message;
  ex jsonb := extra || jsonb_build_object('cupom', coalesce((select cp.code from public.coupons cp where cp.id = c.coupon_id), ''));
begin
  if not app.wants_kind(prof, app.campaign_kind(c.trigger)) then return 0; end if;
  if not app.in_audience(c, prof) then return 0; end if;
  -- Quem acabou de pedir não recebe propaganda nas 2 horas seguintes
  if exists (select 1 from public.orders o where o.customer_id = prof.id and o.created_at > now() - interval '2 hours'
             and app.is_sale(o.status)) then return 0; end if;
  -- Limite por semana (0 = sem limite)
  if cap > 0 and app.promo_count_7d(prof.id) >= cap then return 0; end if;
  -- No silêncio, o automático espera a próxima rodada; o manual sai quando o silêncio acaba
  if quiet is not null and c.trigger <> 'manual' then return 0; end if;
  if nullif(trim(coalesce(c.message_b, '')), '') is not null then
    v := case when abs(hashtext(prof.id::text || c.id::text)) % 2 = 0 then 'A' else 'B' end;
    if v = 'B' then tpl := c.message_b; end if;
  end if;
  insert into public.campaign_sends (campaign_id, city_id, profile_id, channel, message, ref, title, image_url, url, variant, deliver_after)
  values (c.id, c.city_id, prof.id, c.channel, app.render_message(tpl, prof, ex), queue_send.ref,
          nullif(app.render_message(coalesce(c.push_title, ''), prof, ex), ''),
          coalesce(c.image_url, extra->>'image'), app.campaign_url(c, extra), v, coalesce(quiet, now()))
  on conflict (campaign_id, profile_id, ref) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- Os momentos (antigos e novos)
-- ---------------------------------------------------------------------------
create or replace function app.run_campaign(c public.campaigns, manual boolean default false)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  n int := 0;
  rec record;
  pr public.profiles;
  local_now timestamp := now() at time zone 'America/Sao_Paulo';
  today text := to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD');
begin
  if c.trigger = 'manual' then
    if not manual then return 0; end if;
    for pr in select p.* from public.profiles p where p.city_id = c.city_id and app.accepts_channel(p, c.channel) loop
      n := n + app.queue_send(c, pr, 'manual:' || to_char(local_now, 'YYYY-MM-DD HH24:MI'));
    end loop;

  elsif c.trigger = 'carrinho' then
    for rec in
      select p as prof, ct.id as cart_id, ct.updated_at as cart_at, s.name as store_name
      from public.carts ct join public.profiles p on p.id = ct.profile_id join public.stores s on s.id = ct.store_id
      where ct.city_id = c.city_id and app.accepts_channel(p, c.channel) and jsonb_array_length(ct.items) > 0
        and ct.updated_at < now() - make_interval(mins => coalesce((c.schedule->>'minutes')::int, 20))
        and ct.updated_at > now() - interval '3 hours'
        and not exists (select 1 from public.orders o where o.customer_id = p.id and o.created_at > ct.updated_at)
    loop
      n := n + app.queue_send(c, rec.prof,
        'carrinho:' || rec.cart_id || ':' || floor(extract(epoch from rec.cart_at))::bigint, jsonb_build_object('loja', rec.store_name));
    end loop;

  elsif c.trigger = 'sumido' then
    for rec in
      select p as prof, last.id as last_order
      from public.profiles p
      cross join lateral (select o.id, o.created_at from public.orders o where o.customer_id = p.id and o.status = 'entregue'
                          order by o.created_at desc limit 1) last
      where p.city_id = c.city_id and app.accepts_channel(p, c.channel)
        and last.created_at < now() - make_interval(days => coalesce((c.schedule->>'days')::int, 15))
    loop
      n := n + app.queue_send(c, rec.prof, 'sumido:' || rec.last_order);
    end loop;

  elsif c.trigger = 'aniversario' then
    if extract(hour from local_now) < 9 then return 0; end if;
    for pr in select p.* from public.profiles p
      where p.city_id = c.city_id and app.accepts_channel(p, c.channel) and p.birth_date is not null
        and to_char(p.birth_date, 'MM-DD') = to_char(local_now, 'MM-DD')
    loop
      n := n + app.queue_send(c, pr, 'aniversario:' || to_char(local_now, 'YYYY'));
    end loop;

  elsif c.trigger = 'chuva' then
    if app.rain_bonus(c.city_id) = 0 then return 0; end if;
    for pr in select p.* from public.profiles p where p.city_id = c.city_id and app.accepts_channel(p, c.channel) loop
      n := n + app.queue_send(c, pr, 'chuva:' || (select ci.rules->>'rain_until' from public.cities ci where ci.id = c.city_id));
    end loop;

  elsif c.trigger = 'dia_fraco' then
    if not (extract(isodow from local_now)::int in (select jsonb_array_elements_text(coalesce(c.schedule->'weekdays', '[1,2]'))::int)
            and extract(hour from local_now)::int >= coalesce((c.schedule->>'hour')::int, 18)) then
      return 0;
    end if;
    for pr in select p.* from public.profiles p where p.city_id = c.city_id and app.accepts_channel(p, c.channel) loop
      n := n + app.queue_send(c, pr, 'dia_fraco:' || today);
    end loop;

  elsif c.trigger = 'favorita_abriu' then
    -- A loja favorita abriu nos últimos 30 minutos (estava fechada meia hora atrás). Uma por pessoa por dia.
    for rec in
      select distinct on (p.id) p as prof, s.id as store_id, s.name as store_name, s.cover_url
      from public.favorite_stores f
      join public.profiles p on p.id = f.profile_id
      join public.stores s on s.id = f.store_id
      where f.city_id = c.city_id and s.status = 'ativa' and app.accepts_channel(p, c.channel)
        and app.store_open_now(s.id) and not app.store_open_now(s.id, now() - interval '30 minutes')
      order by p.id, f.created_at
    loop
      n := n + app.queue_send(c, rec.prof, 'favorita:' || today,
        jsonb_build_object('loja', rec.store_name, 'url', '/loja/' || rec.store_id, 'image', rec.cover_url));
    end loop;

  elsif c.trigger = 'cupom_vencendo' then
    -- Cupom pessoal (roleta, "volta", indicação) que vence nas próximas 24 horas e ainda não foi usado
    for rec in
      select distinct on (p.id) p as prof, k.id as coupon_id, k.code
      from public.coupons k join public.profiles p on p.id = k.profile_id
      where k.city_id = c.city_id and k.active and app.accepts_channel(p, c.channel)
        and k.valid_to between now() and now() + interval '24 hours'
        and not exists (select 1 from public.orders o where o.coupon_id = k.id and o.customer_id = p.id and app.is_sale(o.status))
      order by p.id, k.valid_to
    loop
      n := n + app.queue_send(c, rec.prof, 'vencendo:' || rec.coupon_id, jsonb_build_object('cupom_pessoal', rec.code));
    end loop;

  elsif c.trigger = 'hora_de_sempre' then
    -- Sai uns 45 minutos antes da hora em que a pessoa mais costuma pedir (pelo menos 3 pedidos naquela hora)
    for rec in
      select p as prof
      from public.profiles p
      cross join lateral (
        select extract(hour from o.created_at at time zone 'America/Sao_Paulo')::int as hr, count(*) as qty
        from public.orders o where o.customer_id = p.id and o.status = 'entregue' and o.created_at > now() - interval '90 days'
        group by 1 order by 2 desc, 1 limit 1) usual
      where p.city_id = c.city_id and app.accepts_channel(p, c.channel) and usual.qty >= 3
        and local_now >= local_now::date + make_time(usual.hr, 0, 0) - interval '45 minutes'
        and local_now < local_now::date + make_time(usual.hr, 0, 0)
        and not exists (select 1 from public.orders o where o.customer_id = p.id
                        and o.created_at at time zone 'America/Sao_Paulo' >= local_now::date)
    loop
      n := n + app.queue_send(c, rec.prof, 'hora:' || today);
    end loop;

  elsif c.trigger = 'boas_vindas' then
    -- Criou a conta há X dias (padrão 1) e ainda não pediu. Cada mensagem de boas-vindas sai uma vez por pessoa;
    -- para uma sequência, crie até 3 com dias diferentes (ex.: 1, 3 e 6).
    for pr in select p.* from public.profiles p
      where p.city_id = c.city_id and app.accepts_channel(p, c.channel)
        and p.created_at < now() - make_interval(days => coalesce((c.schedule->>'days')::int, 1))
        and p.created_at > now() - make_interval(days => coalesce((c.schedule->>'days')::int, 1) + 3)
        and not exists (select 1 from public.orders o where o.customer_id = p.id and app.is_sale(o.status))
    loop
      n := n + app.queue_send(c, pr, 'boas_vindas');
    end loop;

  elsif c.trigger = 'repor' then
    -- Último pedido numa loja do ramo escolhido (padrão "Gás e água") há X dias (padrão 25). Uma vez por pedido.
    for rec in
      select p as prof, last.id as last_order, last.store_id, last.store_name
      from public.profiles p
      cross join lateral (
        select o.id, o.created_at, s.id as store_id, s.name as store_name
        from public.orders o join public.stores s on s.id = o.store_id
        where o.customer_id = p.id and o.status = 'entregue'
          and s.segment_id = coalesce(nullif(c.schedule->>'segment_id', '')::uuid,
                                      (select g.id from public.segments g where g.city_id = c.city_id and g.icon = 'flame' limit 1))
        order by o.created_at desc limit 1) last
      where p.city_id = c.city_id and app.accepts_channel(p, c.channel)
        and last.created_at < now() - make_interval(days => coalesce((c.schedule->>'days')::int, 25))
        and last.created_at > now() - make_interval(days => coalesce((c.schedule->>'days')::int, 25) + 10)
    loop
      n := n + app.queue_send(c, rec.prof, 'repor:' || rec.last_order,
        jsonb_build_object('loja', rec.store_name, 'url', '/loja/' || rec.store_id));
    end loop;

  elsif c.trigger = 'loja_nova' then
    -- Loja que entrou no app nos últimos 3 dias e está aberta agora. Uma vez por loja.
    for rec in
      select s.id, s.name, s.cover_url from public.stores s
      where s.city_id = c.city_id and s.status = 'ativa' and s.created_at > now() - interval '3 days' and app.store_open_now(s.id)
    loop
      for pr in select p.* from public.profiles p where p.city_id = c.city_id and app.accepts_channel(p, c.channel) loop
        n := n + app.queue_send(c, pr, 'loja_nova:' || rec.id,
          jsonb_build_object('loja', rec.name, 'url', '/loja/' || rec.id, 'image', rec.cover_url));
      end loop;
    end loop;
  end if;

  update public.campaigns set last_run_at = now() where id = c.id;
  return n;
end $$;
revoke all on function app.run_campaign(public.campaigns, boolean) from public, anon, authenticated;

-- {cupom} no "cupom vencendo" é o cupom da própria pessoa
create or replace function app.render_message(tpl text, prof public.profiles, extra jsonb default '{}')
returns text language sql stable set search_path = '' as $$
  select replace(replace(replace(tpl,
    '{nome}', coalesce(nullif(split_part(trim(coalesce(prof.full_name, '')), ' ', 1), ''), 'cliente')),
    '{loja}', coalesce(extra->>'loja', '')),
    '{cupom}', coalesce(nullif(extra->>'cupom_pessoal', ''), extra->>'cupom', ''));
$$;

-- ---------------------------------------------------------------------------
-- Avisos do pedido: título com o nome da loja, toque abre o pedido, e "entregador chegando"
-- ---------------------------------------------------------------------------
create or replace function app.orders_customer_notice()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  msg text;
  store_name text := (select s.name from public.stores s where s.id = new.store_id);
begin
  if new.status is not distinct from old.status then return new; end if;
  if not exists (select 1 from public.push_tokens t where t.profile_id = new.customer_id and t.target = 'cliente') then return new; end if;
  msg := app.order_customer_notice(new, old.status, store_name);
  if msg is null then return new; end if;
  insert into public.campaign_sends (campaign_id, city_id, profile_id, channel, message, ref, title, url)
  values (null, new.city_id, new.customer_id, 'push', msg, format('pedido:%s:%s', new.id, new.status), store_name, '/pedido/' || new.id)
  on conflict (profile_id, ref) where campaign_id is null do nothing;
  return new;
end $$;

-- Entregador a menos de 300 m do endereço: avisa uma vez por pedido
create function app.partner_near_notice()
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
    and exists (select 1 from public.push_tokens t where t.profile_id = o.customer_id and t.target = 'cliente')
    and extensions.st_dwithin(new.position,
          extensions.st_setsrid(extensions.st_makepoint((o.address_snapshot->>'lng')::float8, (o.address_snapshot->>'lat')::float8), 4326)::extensions.geography,
          300)
  on conflict (profile_id, ref) where campaign_id is null do nothing;
  return new;
end $$;
revoke all on function app.partner_near_notice() from public, anon, authenticated;
create trigger partners_near_notice after update of position on public.partners
  for each row execute function app.partner_near_notice();

-- O cupom "volta" da loja também abre a loja ao tocar
create function app.winback_send_url()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.campaign_id is null and new.url is null and new.ref like 'volta:%' then
    new.url := '/loja/' || split_part(new.ref, ':', 2);
    new.title := (select s.name from public.stores s where s.id = nullif(split_part(new.ref, ':', 2), '')::uuid);
  end if;
  return new;
end $$;
revoke all on function app.winback_send_url() from public, anon, authenticated;
create trigger campaign_sends_winback_url before insert on public.campaign_sends
  for each row execute function app.winback_send_url();

-- ---------------------------------------------------------------------------
-- Fila para o servidor: título, foto e caminho; o que está no silêncio espera
-- ---------------------------------------------------------------------------
drop function public.pending_sends(integer);
create function public.pending_sends(max integer default 200)
returns table (id uuid, channel public.campaign_channel, message text, phone text, tokens text[], email text, subject text,
               unsubscribe uuid, title text, image_url text, url text, is_order boolean)
language sql security definer set search_path = '' as $$
  select s.id, s.channel, s.message, p.phone,
         array(select t.token from public.push_tokens t where t.profile_id = s.profile_id and t.target = 'cliente'),
         case when s.channel = 'email' and p.marketing_email_consent then p.email end,
         (select c.title from public.campaigns c where c.id = s.campaign_id),
         case when s.channel = 'email' then app.unsubscribe_token(s.profile_id) end,
         s.title, s.image_url, s.url, s.ref like 'pedido:%'
  from public.campaign_sends s join public.profiles p on p.id = s.profile_id
  where s.status = 'pendente' and s.deliver_after <= now() order by s.created_at limit max;
$$;
revoke execute on function public.pending_sends(integer) from public, anon, authenticated;
grant execute on function public.pending_sends(integer) to service_role;

select cron.schedule('enviar-mensagens', '* * * * *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/enviar-mensagens',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{}'::jsonb)
  where exists (select 1 from vault.decrypted_secrets where name = 'project_url')
    and exists (select 1 from vault.decrypted_secrets where name = 'cron_secret')
    and exists (select 1 from public.campaign_sends where status = 'pendente' and deliver_after <= now());
$job$);

-- ---------------------------------------------------------------------------
-- Central de avisos no app do cliente
-- ---------------------------------------------------------------------------
create function public.my_notices(max integer default 50)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from (
    select s.id, coalesce(s.title, case when s.ref like 'pedido:%' then 'Seu pedido' else 'Novidade' end) as title,
           s.message, s.image_url, s.url, s.created_at, s.read_at is not null as read,
           case when s.ref like 'pedido:%' then 'pedido' else 'promo' end as kind
    from public.campaign_sends s
    where s.profile_id = (select auth.uid()) and s.channel = 'push' and s.deliver_after <= now()
      and s.created_at > now() - interval '30 days' and s.status <> 'falhou'
    order by s.created_at desc limit least(greatest(coalesce(max, 50), 1), 100)) x;
$$;
revoke execute on function public.my_notices(integer) from public, anon;
grant execute on function public.my_notices(integer) to authenticated;

create function public.my_notices_unread()
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.campaign_sends s
  where s.profile_id = (select auth.uid()) and s.channel = 'push' and s.read_at is null and s.deliver_after <= now()
    and s.created_at > now() - interval '30 days' and s.status <> 'falhou';
$$;
revoke execute on function public.my_notices_unread() from public, anon;
grant execute on function public.my_notices_unread() to authenticated;

create function public.mark_notices_read()
returns void language sql volatile security definer set search_path = '' as $$
  update public.campaign_sends s set read_at = now()
  where s.profile_id = (select auth.uid()) and s.channel = 'push' and s.read_at is null and s.deliver_after <= now();
$$;
revoke execute on function public.mark_notices_read() from public, anon;
grant execute on function public.mark_notices_read() to authenticated;

-- Tocou na notificação (ou no aviso da central): conta como aberta
create function public.notice_opened(send_id uuid)
returns void language sql volatile security definer set search_path = '' as $$
  update public.campaign_sends s set opened_at = coalesce(s.opened_at, now()), read_at = coalesce(s.read_at, now())
  where s.id = send_id and s.profile_id = (select auth.uid());
$$;
revoke execute on function public.notice_opened(uuid) from public, anon;
grant execute on function public.notice_opened(uuid) to authenticated;

-- O que o cliente quer receber
create function public.my_notify_prefs()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'promocoes', app.wants_kind(p, 'promocoes'), 'favoritas', app.wants_kind(p, 'favoritas'), 'lembretes', app.wants_kind(p, 'lembretes'),
    'marketing_consent', p.marketing_consent)
  from public.profiles p where p.id = (select auth.uid());
$$;
revoke execute on function public.my_notify_prefs() from public, anon;
grant execute on function public.my_notify_prefs() to authenticated;

create function public.set_notify_prefs(prefs jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  clean jsonb := '{}';
  k text;
begin
  if (select auth.uid()) is null then raise exception 'Entre na sua conta'; end if;
  foreach k in array array['promocoes', 'favoritas', 'lembretes'] loop
    if jsonb_typeof(prefs->k) = 'boolean' then clean := clean || jsonb_build_object(k, (prefs->>k)::boolean); end if;
  end loop;
  update public.profiles p set notify_prefs = p.notify_prefs || clean where p.id = (select auth.uid());
  return public.my_notify_prefs();
end $$;
revoke execute on function public.set_notify_prefs(jsonb) from public, anon;
grant execute on function public.set_notify_prefs(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Painel da cidade
-- ---------------------------------------------------------------------------
create or replace function public.city_save_campaign(city uuid, data jsonb)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  cid uuid := nullif(data->>'id', '')::uuid;
  cp uuid := nullif(data->>'coupon_id', '')::uuid;
  msg text := trim(coalesce(data->>'message', ''));
  msg_b text := nullif(trim(coalesce(data->>'message_b', '')), '');
  ttl text := nullif(trim(coalesce(data->>'push_title', '')), '');
  img text := nullif(trim(coalesce(data->>'image_url', '')), '');
  lnk jsonb := coalesce(data->'link', '{}');
  aud jsonb := coalesce(data->'audience', '{}');
  trg text := data->>'trigger';
begin
  perform app.require_city_admin(city);
  if length(msg) < 10 then raise exception 'Escreva a mensagem (pelo menos 10 letras)'; end if;
  if length(msg) > 500 or length(coalesce(msg_b, '')) > 500 then raise exception 'A mensagem pode ter até 500 letras'; end if;
  if msg_b is not null and length(msg_b) < 10 then raise exception 'Escreva o segundo texto (pelo menos 10 letras) ou deixe vazio'; end if;
  if length(coalesce(ttl, '')) > 60 then raise exception 'O título pode ter até 60 letras'; end if;
  if img is not null and img !~ '^https://' then raise exception 'A foto precisa ser enviada pelo painel'; end if;
  if cp is not null and not exists (select 1 from public.coupons c where c.id = cp and c.city_id = city) then
    raise exception 'Cupom não encontrado nesta cidade';
  end if;
  if trg not in ('manual', 'sumido', 'carrinho', 'aniversario', 'chuva', 'dia_fraco',
                 'favorita_abriu', 'cupom_vencendo', 'hora_de_sempre', 'boas_vindas', 'repor', 'loja_nova') then
    raise exception 'Escolha quando a mensagem sai';
  end if;
  if coalesce(lnk->>'kind', 'auto') not in ('auto', 'inicio', 'loja', 'promocoes', 'sacola', 'carteira') then
    raise exception 'Escolha o que abre ao tocar';
  end if;
  if lnk->>'kind' = 'loja' and not exists (select 1 from public.stores s where s.id = nullif(lnk->>'store_id', '')::uuid and s.city_id = city) then
    raise exception 'Escolha a loja que abre ao tocar';
  end if;
  lnk := jsonb_strip_nulls(jsonb_build_object('kind', coalesce(lnk->>'kind', 'auto'), 'store_id', nullif(lnk->>'store_id', '')));
  if coalesce(aud->>'kind', 'todos') not in ('todos', 'ja_pediu', 'nunca_pediu', 'pediu_loja', 'bairro') then
    raise exception 'Escolha para quem vai';
  end if;
  if aud->>'kind' = 'pediu_loja' and not exists (select 1 from public.stores s where s.id = nullif(aud->>'store_id', '')::uuid and s.city_id = city) then
    raise exception 'Escolha a loja do público';
  end if;
  if aud->>'kind' = 'bairro' and not exists (select 1 from public.neighborhoods b where b.id = nullif(aud->>'neighborhood_id', '')::uuid and b.city_id = city) then
    raise exception 'Escolha o bairro';
  end if;
  aud := jsonb_strip_nulls(jsonb_build_object('kind', coalesce(aud->>'kind', 'todos'),
    'store_id', case when aud->>'kind' = 'pediu_loja' then aud->>'store_id' end,
    'neighborhood_id', case when aud->>'kind' = 'bairro' then aud->>'neighborhood_id' end));
  if cid is null then
    insert into public.campaigns (city_id, title, trigger, channel, message, coupon_id, schedule, active, push_title, image_url, link, audience, message_b)
    values (city, nullif(trim(data->>'title'), ''), trg, (data->>'channel')::public.campaign_channel, msg, cp,
            coalesce(data->'schedule', '{}'), coalesce((data->>'active')::boolean, true), ttl, img, lnk, aud, msg_b)
    returning id into cid;
  else
    update public.campaigns c set title = nullif(trim(data->>'title'), ''), trigger = trg,
      channel = (data->>'channel')::public.campaign_channel, message = msg, coupon_id = cp,
      schedule = coalesce(data->'schedule', '{}'), active = coalesce((data->>'active')::boolean, true),
      push_title = ttl, image_url = img, link = lnk, audience = aud, message_b = msg_b
    where c.id = cid and c.city_id = city;
    if not found then raise exception 'Campanha não encontrada'; end if;
  end if;
  return cid;
end $$;

-- Limite por semana e horário de silêncio
create function public.city_save_message_rules(city uuid, week_cap integer, quiet_start integer, quiet_end integer)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app.require_city_admin(city);
  if week_cap is null or week_cap < 0 or week_cap > 21 then raise exception 'O limite vai de 0 (sem limite) a 21 por semana'; end if;
  if quiet_start not between 0 and 23 or quiet_end not between 0 and 23 then raise exception 'Use horas de 0 a 23'; end if;
  update public.cities c set rules = coalesce(c.rules, '{}') || jsonb_build_object(
    'message_week_cap', week_cap, 'quiet_start', quiet_start, 'quiet_end', quiet_end)
  where c.id = city;
end $$;
revoke execute on function public.city_save_message_rules(uuid, integer, integer, integer) from public, anon;
grant execute on function public.city_save_message_rules(uuid, integer, integer, integer) to authenticated;

-- Resultado por mensagem e por texto (A/B), mais as regras de envio e as listas para o formulário
create function app.campaign_stats(c uuid, v text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'sent', count(*) filter (where s.status in ('enviado', 'simulado')),
    'opened', count(*) filter (where s.opened_at is not null),
    'orders', (select count(distinct o.id) from public.campaign_sends s2 join public.orders o on o.customer_id = s2.profile_id
                 and o.created_at between s2.created_at and s2.created_at + interval '48 hours' and app.is_sale(o.status)
               where s2.campaign_id = c and s2.created_at > now() - interval '30 days' and (v is null or s2.variant = v)))
  from public.campaign_sends s
  where s.campaign_id = c and s.created_at > now() - interval '30 days' and (v is null or s.variant = v);
$$;
revoke all on function app.campaign_stats(uuid, text) from public, anon, authenticated;

create function public.city_message_extras(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_city_screen(city, 'marketing');
  return jsonb_build_object(
    'rules', jsonb_build_object(
      'week_cap', app.city_rule(city, 'message_week_cap', 3)::int,
      'quiet_start', app.city_rule(city, 'quiet_start', 22)::int,
      'quiet_end', app.city_rule(city, 'quiet_end', 8)::int),
    'campaigns', (select coalesce(jsonb_object_agg(c.id, jsonb_build_object(
        'push_title', c.push_title, 'image_url', c.image_url, 'link', c.link, 'audience', c.audience, 'message_b', c.message_b,
        'stats', app.campaign_stats(c.id),
        'stats_a', case when c.message_b is not null then app.campaign_stats(c.id, 'A') end,
        'stats_b', case when c.message_b is not null then app.campaign_stats(c.id, 'B') end)), '{}')
      from public.campaigns c where c.city_id = city),
    'neighborhoods', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'name', n.name) order by n.name), '[]')
      from public.neighborhoods n where n.city_id = city),
    'segments', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'icon', g.icon) order by g.position), '[]')
      from public.segments g where g.city_id = city),
    'with_app', (select count(distinct t.profile_id) from public.push_tokens t join public.profiles p on p.id = t.profile_id
      where p.city_id = city and t.target = 'cliente'));
end $$;
revoke execute on function public.city_message_extras(uuid) from public, anon;
grant execute on function public.city_message_extras(uuid) to authenticated;
