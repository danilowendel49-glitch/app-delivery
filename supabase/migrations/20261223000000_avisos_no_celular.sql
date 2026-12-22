-- Avisos no celular para a loja e para o entregador (lote A da revisão geral).
-- Antes: só o app do cliente registrava o celular, e o app empresarial só avisava com a tela aberta.
-- Agora:
--   1) cada celular registrado diz de qual app é (cliente ou parceiro), para o aviso do pedido do
--      cliente não cair no app empresarial da mesma pessoa e vice-versa;
--   2) pedido novo na loja e oferta de entrega entram numa fila própria (push_outbox), urgente e com
--      validade curta: aviso velho não é enviado;
--   3) a fila é disparada na hora (pg_net), sem esperar o relógio de 1 minuto das campanhas;
--   4) lembrete para a loja com 1 e 2 minutos sem aceitar (mesmos degraus do alerta da tela);
--   5) o "Pronto para ligar" passa a enxergar se as senhas das tarefas automáticas estão no cofre.

-- ---------------------------------------------------------------------------
-- 1) De qual app é o celular
-- ---------------------------------------------------------------------------
alter table public.push_tokens
  add column target text not null default 'cliente' check (target in ('cliente', 'parceiro'));
create index on public.push_tokens (profile_id, target);

-- (a versão antiga dava erro de nome ambíguo no "on conflict (token)": nenhum celular chegava a ser gravado)
drop function public.register_push_token(text, text);
create function public.register_push_token(token text, platform text default 'android', target text default 'cliente')
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or length(coalesce(token, '')) < 10 then return; end if;
  if coalesce(target, 'cliente') not in ('cliente', 'parceiro') then return; end if;
  insert into public.push_tokens (token, profile_id, platform, target, updated_at)
  values (token, (select auth.uid()), coalesce(platform, 'android'), coalesce(target, 'cliente'), now())
  on conflict on constraint push_tokens_pkey do update
    set profile_id = excluded.profile_id, platform = excluded.platform, target = excluded.target, updated_at = now();
end $$;
revoke execute on function public.register_push_token(text, text, text) from public, anon;
grant execute on function public.register_push_token(text, text, text) to authenticated;

-- Ao sair da conta, o celular para de receber os avisos dela
create function public.unregister_push_token(token text)
returns void language sql volatile security definer set search_path = '' as $$
  delete from public.push_tokens t where t.token = unregister_push_token.token and t.profile_id = (select auth.uid());
$$;
revoke execute on function public.unregister_push_token(text) from public, anon;
grant execute on function public.unregister_push_token(text) to authenticated;

-- Aviso do pedido para o cliente e campanhas: só os celulares com o app do cliente
create or replace function app.orders_customer_notice()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  msg text;
begin
  if new.status is not distinct from old.status then return new; end if;
  if not exists (select 1 from public.push_tokens t where t.profile_id = new.customer_id and t.target = 'cliente') then return new; end if;
  msg := app.order_customer_notice(new, old.status, (select s.name from public.stores s where s.id = new.store_id));
  if msg is null then return new; end if;
  insert into public.campaign_sends (campaign_id, city_id, profile_id, channel, message, ref)
  values (null, new.city_id, new.customer_id, 'push', msg, format('pedido:%s:%s', new.id, new.status))
  on conflict (profile_id, ref) where campaign_id is null do nothing;
  return new;
end $$;

create or replace function public.pending_sends(max integer default 200)
returns table (id uuid, channel public.campaign_channel, message text, phone text, tokens text[], email text, subject text, unsubscribe uuid)
language sql security definer set search_path = '' as $$
  select s.id, s.channel, s.message, p.phone,
         array(select t.token from public.push_tokens t where t.profile_id = s.profile_id and t.target = 'cliente'),
         case when s.channel = 'email' and p.marketing_email_consent then p.email end,
         (select c.title from public.campaigns c where c.id = s.campaign_id),
         case when s.channel = 'email' then app.unsubscribe_token(s.profile_id) end
  from public.campaign_sends s join public.profiles p on p.id = s.profile_id
  where s.status = 'pendente' order by s.created_at limit max;
$$;

-- ---------------------------------------------------------------------------
-- 2) Fila dos avisos de operação (pedido novo na loja, oferta para o entregador)
-- ---------------------------------------------------------------------------
create table public.push_outbox (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  target text not null check (target in ('cliente', 'parceiro')),
  kind text not null check (kind in ('pedido_novo', 'lembrete_loja', 'oferta')),
  title text not null,
  body text not null,
  data jsonb not null default '{}',
  ref text not null,
  expires_at timestamptz not null,
  status text not null default 'pendente'
    check (status in ('pendente', 'enviando', 'enviado', 'simulado', 'sem_contato', 'falhou', 'expirado')),
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (profile_id, ref)
);
comment on table public.push_outbox is 'Avisos urgentes de operação para o celular. Só o servidor lê e escreve. Não leva telefone nem endereço.';
create index on public.push_outbox (created_at) where status in ('pendente', 'enviando');
create index on public.push_outbox (city_id, created_at);
-- Só o servidor mexe: com RLS ligado e sem política, nenhuma conta do app lê ou grava
alter table public.push_outbox enable row level security;
revoke all on public.push_outbox from anon, authenticated;

-- Dispara a função enviar-mensagens agora. Sem as senhas no cofre (teste local), não faz nada.
-- Nunca derruba quem chamou: um aviso que não saiu não pode travar o pedido.
create function app.push_kick()
returns void language plpgsql security definer set search_path = '' as $$
declare
  base text;
  secret text;
begin
  select decrypted_secret into base from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'cron_secret';
  if base is null or secret is null then return; end if;
  perform net.http_post(
    url := base || '/functions/v1/enviar-mensagens',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', secret),
    body := '{"only":"urgente"}'::jsonb);
exception when others then
  null;
end $$;
revoke all on function app.push_kick() from public, anon, authenticated;

-- Põe um aviso na fila, só se a pessoa tem celular registrado naquele app. Devolve se entrou.
create function app.push_enqueue(city uuid, profile uuid, target text, kind text, title text, body text,
                                 data jsonb, ref text, expires timestamptz)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  if not exists (select 1 from public.push_tokens t where t.profile_id = profile and t.target = push_enqueue.target) then
    return false;
  end if;
  insert into public.push_outbox (city_id, profile_id, target, kind, title, body, data, ref, expires_at)
  values (city, profile, target, kind, left(title, 80), left(body, 200), coalesce(data, '{}'), ref, expires)
  on conflict on constraint push_outbox_profile_id_ref_key do nothing;
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke all on function app.push_enqueue(uuid, uuid, text, text, text, text, jsonb, text, timestamptz) from public, anon, authenticated;

-- Quem na loja recebe aviso de pedido: o dono e o funcionário que tem a tela Pedidos
create function app.store_order_watchers(s uuid)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select distinct r.profile_id from public.user_roles r
  where r.store_id = s and (r.role = 'loja_dono' or (r.role = 'loja_funcionario' and 'pedidos' = any (r.permissions)));
$$;
revoke all on function app.store_order_watchers(uuid) from public, anon, authenticated;

-- Pedido chegou na loja
create function app.orders_store_push()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  st_name text;
  who uuid;
  any_sent boolean := false;
begin
  if new.status <> 'enviado_loja' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'enviado_loja' then return new; end if;
  select s.name into st_name from public.stores s where s.id = new.store_id;
  for who in select * from app.store_order_watchers(new.store_id) loop
    if app.push_enqueue(new.city_id, who, 'parceiro', 'pedido_novo',
         'Pedido novo na ' || coalesce(st_name, 'loja'),
         format('Pedido #%s · %s. Toque para aceitar.', new.number, app.brl(new.total_cents)),
         jsonb_build_object('url', '/pedido-loja/' || new.id, 'order_id', new.id),
         'loja:' || new.id || ':novo', now() + interval '3 minutes') then
      any_sent := true;
    end if;
  end loop;
  if any_sent then perform app.push_kick(); end if;
  return new;
exception when others then
  -- O aviso é um extra: se der erro aqui, o pedido segue normalmente
  return new;
end $$;
revoke all on function app.orders_store_push() from public, anon, authenticated;

create trigger orders_store_push_upd after update of status on public.orders
  for each row execute function app.orders_store_push();
create trigger orders_store_push_ins after insert on public.orders
  for each row execute function app.orders_store_push();

-- Oferta de entrega para o entregador. Duas ofertas juntas (mesmo grupo) viram um aviso só.
create function app.dispatch_offers_push()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  secs int := greatest(5, extract(epoch from new.expires_at - now())::int);
begin
  if new.order_id is null or new.responded_at is not null then return new; end if;
  if app.push_enqueue(new.city_id, new.partner_id, 'parceiro', 'oferta',
       'Nova entrega para você',
       format('Coleta na %s, entrega em %s. Você tem %s segundos para aceitar.',
              coalesce(new.details->>'store_name', 'loja'), coalesce(new.details->>'neighborhood', 'seu raio'), secs),
       jsonb_build_object('url', '/', 'offer_id', new.id),
       'oferta:' || coalesce(new.group_id, new.id), new.expires_at) then
    perform app.push_kick();
  end if;
  return new;
exception when others then
  -- O aviso é um extra: se der erro aqui, a oferta segue normalmente
  return new;
end $$;
revoke all on function app.dispatch_offers_push() from public, anon, authenticated;

create trigger dispatch_offers_push after insert on public.dispatch_offers
  for each row execute function app.dispatch_offers_push();

-- Lembrete para a loja que ainda não aceitou: um com 1 minuto e outro com 2 (depois a central assume)
create function app.store_order_reminders(at_time timestamptz default now())
returns integer language plpgsql security definer set search_path = '' as $$
declare
  r record;
  who uuid;
  n int := 0;
begin
  for r in
    select o.id, o.city_id, o.store_id, o.number, s.name as store_name,
           extract(epoch from at_time - (select max(e.at) from public.order_events e where e.order_id = o.id and e.status = 'enviado_loja'))::int as waited
    from public.orders o join public.stores s on s.id = o.store_id
    where o.status = 'enviado_loja'
  loop
    continue when r.waited is null or r.waited < 60 or r.waited >= 180;
    for who in select * from app.store_order_watchers(r.store_id) loop
      if app.push_enqueue(r.city_id, who, 'parceiro', 'lembrete_loja',
           'Pedido esperando na ' || r.store_name,
           format('O pedido #%s espera há mais de %s. Aceite ou recuse.', r.number,
                  case when r.waited < 120 then '1 minuto' else '2 minutos' end),
           jsonb_build_object('url', '/pedido-loja/' || r.id, 'order_id', r.id),
           'loja:' || r.id || ':lembrete' || (case when r.waited < 120 then 1 else 2 end), at_time + interval '2 minutes') then
        n := n + 1;
      end if;
    end loop;
  end loop;
  if n > 0 then perform app.push_kick(); end if;
  -- Faxina: a fila não guarda histórico
  delete from public.push_outbox where created_at < at_time - interval '7 days';
  return n;
end $$;
revoke all on function app.store_order_reminders(timestamptz) from public, anon, authenticated;

select cron.schedule('lembrete-loja', '30 seconds', 'select app.store_order_reminders()');

-- ---------------------------------------------------------------------------
-- 3) O que a função enviar-mensagens usa
-- ---------------------------------------------------------------------------
-- Pega os avisos da vez e já marca como "enviando", para duas chamadas ao mesmo tempo não mandarem
-- o mesmo aviso duas vezes. O que venceu vira "expirado" e não sai.
create function public.claim_pushes(max integer default 100)
returns table (id uuid, kind text, title text, body text, data jsonb, ttl integer, tokens text[])
language plpgsql security definer set search_path = '' as $$
begin
  update public.push_outbox o set status = 'expirado', sent_at = now()
  where o.status in ('pendente', 'enviando') and o.expires_at <= now();
  return query
  with picked as (
    select o.id from public.push_outbox o
    where o.status = 'pendente' order by o.created_at limit max for update skip locked
  ), upd as (
    update public.push_outbox o set status = 'enviando' from picked where o.id = picked.id
    returning o.*
  )
  select u.id, u.kind, u.title, u.body, u.data,
         greatest(5, extract(epoch from u.expires_at - now())::int),
         array(select t.token from public.push_tokens t where t.profile_id = u.profile_id and t.target = u.target)
  from upd u order by u.created_at;
end $$;
revoke execute on function public.claim_pushes(integer) from public, anon, authenticated;
grant execute on function public.claim_pushes(integer) to service_role;

-- Celular que o Expo diz que não existe mais (app desinstalado) sai da lista
create function public.drop_push_tokens(dead text[])
returns void language sql volatile security definer set search_path = '' as $$
  delete from public.push_tokens t where t.token = any (dead);
$$;
revoke execute on function public.drop_push_tokens(text[]) from public, anon, authenticated;
grant execute on function public.drop_push_tokens(text[]) to service_role;

-- ---------------------------------------------------------------------------
-- 4) "Pronto para ligar": o que só o banco sabe
-- ---------------------------------------------------------------------------
-- As tarefas automáticas (mensagens, estornos, Pix vencido) dependem de duas senhas no cofre do banco.
-- Sem elas, as tarefas rodam e não fazem nada, sem erro nenhum. Aqui só sai sim ou não.
create function public.server_ready()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  has_url boolean := false;
  has_secret boolean := false;
  failing jsonb := '[]';
begin
  begin
    select exists (select 1 from vault.decrypted_secrets where name = 'project_url' and length(decrypted_secret) > 0),
           exists (select 1 from vault.decrypted_secrets where name = 'cron_secret' and length(decrypted_secret) > 0)
    into has_url, has_secret;
  exception when others then
    null;
  end;
  begin
    select coalesce(jsonb_agg(j.jobname order by j.jobname), '[]') into failing
    from cron.job j
    where (select d.status from cron.job_run_details d where d.jobid = j.jobid order by d.start_time desc limit 1) = 'failed';
  exception when others then
    null;
  end;
  return jsonb_build_object(
    'vault_project_url', has_url,
    'vault_cron_secret', has_secret,
    'jobs_failing', failing,
    'phones_cliente', (select count(*) from public.push_tokens where target = 'cliente'),
    'phones_parceiro', (select count(*) from public.push_tokens where target = 'parceiro'),
    'push_failed_24h', (select count(*) from public.push_outbox where status = 'falhou' and created_at > now() - interval '24 hours'));
end $$;
revoke execute on function public.server_ready() from public, anon, authenticated;
grant execute on function public.server_ready() to service_role;
