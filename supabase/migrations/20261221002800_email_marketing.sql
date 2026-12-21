-- E-mail marketing (decisão do Danilo: manter e-mail de propaganda; só recebe quem aceitar).
-- O aceite de e-mail é separado do aceite de notificação e WhatsApp, fica com a data em que foi dado,
-- e todo e-mail leva um link para sair da lista sem precisar entrar no app.

alter table public.profiles
  add column marketing_email_consent boolean not null default false,
  add column marketing_email_consent_at timestamptz;

-- Guarda quando o aceite foi dado; sem e-mail cadastrado não há aceite
create function app.profiles_email_consent()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.marketing_email_consent and new.email is null then
    if tg_op = 'UPDATE' and old.marketing_email_consent and old.email is not null then
      new.marketing_email_consent := false;  -- apagou o e-mail: sai da lista
    else
      raise exception 'Cadastre seu e-mail para receber promoções por e-mail';
    end if;
  end if;
  if new.marketing_email_consent and (tg_op = 'INSERT' or not old.marketing_email_consent) then
    new.marketing_email_consent_at := now();
  elsif not new.marketing_email_consent then
    new.marketing_email_consent_at := null;
  end if;
  return new;
end $$;
create trigger profiles_email_consent before insert or update on public.profiles
  for each row execute function app.profiles_email_consent();

-- O cliente aceita receber por este canal?
create function app.accepts_channel(p public.profiles, ch public.campaign_channel)
returns boolean language sql immutable set search_path = '' as $$
  select case when ch = 'email' then p.marketing_email_consent and p.email is not null else p.marketing_consent end;
$$;

-- Link de saída da lista: um código por cliente, sem leitura direta
create table public.email_unsubscribe (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  token uuid not null unique default gen_random_uuid()
);
alter table public.email_unsubscribe enable row level security;
revoke all on public.email_unsubscribe from anon, authenticated;

create function app.unsubscribe_token(p uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare t uuid;
begin
  insert into public.email_unsubscribe (profile_id) values (p) on conflict on constraint email_unsubscribe_pkey do nothing;
  select u.token into t from public.email_unsubscribe u where u.profile_id = p;
  return t;
end $$;
revoke all on function app.unsubscribe_token(uuid) from public;

-- Página pública "Sair da lista": desliga só o e-mail de propaganda. Não diz de quem é o código.
create function public.email_unsubscribe(token uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare pid uuid;
begin
  select u.profile_id into pid from public.email_unsubscribe u where u.token = email_unsubscribe.token;
  if pid is null then return false; end if;
  update public.profiles p set marketing_email_consent = false where p.id = pid and p.marketing_email_consent;
  return true;
end $$;
revoke all on function public.email_unsubscribe(uuid) from public;
grant execute on function public.email_unsubscribe(uuid) to anon, authenticated;

-- 1) As campanhas passam a olhar o aceite do canal delas
CREATE OR REPLACE FUNCTION app.run_campaign(c campaigns, manual boolean DEFAULT false)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  n int := 0;
  rec record;
  pr public.profiles;
  local_now timestamp := now() at time zone 'America/Sao_Paulo';
begin
  if c.trigger = 'manual' then
    if not manual then return 0; end if;
    for pr in select p.* from public.profiles p where p.city_id = c.city_id and app.accepts_channel(p, c.channel) loop
      n := n + app.queue_send(c, pr, 'manual:' || to_char(local_now, 'YYYY-MM-DD HH24:MI'));
    end loop;

  elsif c.trigger = 'carrinho' then
    -- Sacola parada há X minutos (até 3 h), sem pedido depois disso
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
    -- Último pedido entregue há mais de X dias (uma vez por "sumiço")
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
    -- Quando a cidade liga o adicional de chuva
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
      n := n + app.queue_send(c, pr, 'dia_fraco:' || to_char(local_now, 'YYYY-MM-DD'));
    end loop;
  end if;

  update public.campaigns set last_run_at = now() where id = c.id;
  return n;
end $function$;
CREATE OR REPLACE FUNCTION public.city_marketing(city uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  since timestamptz := now() - interval '30 days';
begin
  perform app.require_city_staff(city);
  return jsonb_build_object(
    'coupons', (select coalesce(jsonb_agg(x order by x.active desc, x.created_at desc), '[]') from (
      select c.id, c.code, c.title, c.type, c.value, c.rules, c.valid_from, c.valid_to, c.usage_limit, c.active, c.created_at,
             c.store_id, s.name as store_name, c.store_share_bp,
             (select count(*) from public.orders o where o.coupon_id = c.id and app.is_sale(o.status)) as uses,
             (select coalesce(sum(o.discount_cents), 0) from public.orders o where o.coupon_id = c.id and app.is_sale(o.status)) as discount_cents,
             (select coalesce(sum(o.discount_store_cents), 0) from public.orders o where o.coupon_id = c.id and app.is_sale(o.status)) as discount_store_cents,
             (select coalesce(sum(o.total_cents), 0) from public.orders o where o.coupon_id = c.id and app.is_sale(o.status)) as sales_cents
      from public.coupons c left join public.stores s on s.id = c.store_id
      where c.city_id = city and c.profile_id is null) x),
    'banners', (select coalesce(jsonb_agg(to_jsonb(b) || jsonb_build_object('store_name', s.name) order by b.active desc, b.position), '[]')
      from public.banners b left join public.stores s on s.id = b.store_id where b.city_id = city),
    'campaigns', (select coalesce(jsonb_agg(x order by x.created_at), '[]') from (
      select c.id, c.title, c.trigger, c.channel, c.message, c.coupon_id, cp.code as coupon_code, c.schedule, c.active, c.last_run_at, c.created_at,
             (select count(*) from public.campaign_sends s where s.campaign_id = c.id and s.created_at > since) as sent_30d,
             (select count(*) from public.campaign_sends s where s.campaign_id = c.id and s.status = 'pendente') as pending,
             (select count(distinct o.id) from public.campaign_sends s join public.orders o on o.customer_id = s.profile_id
                and o.created_at between s.created_at and s.created_at + interval '48 hours' and app.is_sale(o.status)
              where s.campaign_id = c.id and s.created_at > since) as orders_48h
      from public.campaigns c left join public.coupons cp on cp.id = c.coupon_id where c.city_id = city) x),
    'audience', (select count(*) from public.profiles p where p.city_id = city and p.marketing_consent),
    'audience_email', (select count(*) from public.profiles p where p.city_id = city and p.marketing_email_consent and p.email is not null),
    'stores', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'cashback_bp', s.cashback_bp) order by s.name), '[]')
      from public.stores s where s.city_id = city and s.status = 'ativa'),
    'cashback', jsonb_build_object(
      'given_30d', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w where w.city_id = city and w.owner_type = 'cliente'
        and w.kind in ('cashback', 'indicacao', 'indicacao_boas_vindas') and w.created_at > since),
      'used_30d', (select coalesce(-sum(w.amount_cents), 0) from public.wallet_entries w where w.city_id = city and w.owner_type = 'cliente'
        and w.kind in ('cashback_usado') and w.created_at > since)
        - (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w where w.city_id = city and w.owner_type = 'cliente'
        and w.kind = 'cashback_devolvido' and w.created_at > since),
      'open_balance', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w where w.city_id = city and w.owner_type = 'cliente')),
    'referral', jsonb_build_object(
      'reward_cents', app.city_rule(city, 'referral_reward_cents', 1000),
      'friend_cents', app.city_rule(city, 'referral_friend_cents', 1000),
      'signups_30d', (select count(*) from public.wallet_entries w where w.city_id = city and w.kind = 'indicacao_boas_vindas' and w.created_at > since),
      'converted_30d', (select count(*) from public.wallet_entries w where w.city_id = city and w.kind = 'indicacao' and w.created_at > since)),
    'is_admin', app.is_city_admin(city));
end $function$;

-- 2) A fila de envio entrega também o e-mail, o assunto e o código de saída
drop function public.pending_sends(integer);
create function public.pending_sends(max integer default 200)
returns table (id uuid, channel public.campaign_channel, message text, phone text, tokens text[], email text, subject text, unsubscribe uuid)
language sql security definer set search_path = '' as $$
  select s.id, s.channel, s.message, p.phone,
         array(select t.token from public.push_tokens t where t.profile_id = s.profile_id),
         case when s.channel = 'email' and p.marketing_email_consent then p.email end,
         (select c.title from public.campaigns c where c.id = s.campaign_id),
         case when s.channel = 'email' then app.unsubscribe_token(s.profile_id) end
  from public.campaign_sends s join public.profiles p on p.id = s.profile_id
  where s.status = 'pendente' order by s.created_at limit max;
$$;
revoke all on function public.pending_sends(integer) from public, anon, authenticated;
grant execute on function public.pending_sends(integer) to service_role;

