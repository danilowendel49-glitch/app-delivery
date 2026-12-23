-- Pedido ao vivo na ilha dinâmica e na tela de bloqueio do iPhone ("Atividade ao Vivo"), como iFood
-- e Mercado Livre fazem. No Android o aviso do pedido passa a se atualizar no lugar (função enviar-mensagens).
--
-- Como funciona:
--   1) O app do cliente abre a Atividade ao Vivo quando o pedido está na loja (na tela do pedido ou ao
--      abrir o app com pedido em andamento) e manda para cá o código dela (um por pedido e por celular).
--      Com isso, cada mudança do pedido atualiza a ilha mesmo com o app fechado.
--   2) A fila (live_activity_outbox) é disparada na hora para a função pedido-ao-vivo, que fala com a Apple.
--      Sem a chave da Apple no cofre, a função marca "simulado" e nada sai.
--   Não usamos o "abrir pelo servidor" da Apple (iOS 17.2): a Atividade aberta assim não avisa o app do
--   código dela enquanto ele está fechado, e ficaria parada na primeira etapa.
--
-- O que vai para a tela: só número, loja, etapa e previsão (app.order_live_props). Nada de endereço,
-- telefone ou código de entrega, porque a tela de bloqueio aparece para quem pegar o celular.

-- ---------------------------------------------------------------------------
-- 1) Códigos da Atividade ao Vivo
-- ---------------------------------------------------------------------------
create table public.live_activity_tokens (
  token text primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  -- App de teste (build de desenvolvimento) fala com o servidor de teste da Apple
  sandbox boolean not null default false,
  updated_at timestamptz not null default now()
);
comment on table public.live_activity_tokens is 'Códigos da Atividade ao Vivo do iPhone. Só o servidor lê. Não leva dado pessoal.';
create index on public.live_activity_tokens (order_id);
create index on public.live_activity_tokens (profile_id);
alter table public.live_activity_tokens enable row level security;
revoke all on public.live_activity_tokens from anon, authenticated;

-- O app registra o código. Só do próprio pedido e só enquanto ele está em andamento.
create function public.register_live_activity(token text, order_id uuid, sandbox boolean default false)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null or length(coalesce(token, '')) < 16 or length(token) > 400 then return; end if;
  if not exists (
    select 1 from public.orders o
    where o.id = register_live_activity.order_id and o.customer_id = me
      and o.status not in ('entregue', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado')
  ) then
    raise exception 'Pedido não encontrado';
  end if;
  insert into public.live_activity_tokens (token, profile_id, order_id, sandbox, updated_at)
  values (token, me, register_live_activity.order_id, coalesce(sandbox, false), now())
  on conflict on constraint live_activity_tokens_pkey do update
    set profile_id = excluded.profile_id, order_id = excluded.order_id, sandbox = excluded.sandbox, updated_at = now();
end $$;
revoke execute on function public.register_live_activity(text, uuid, boolean) from public, anon;
grant execute on function public.register_live_activity(text, uuid, boolean) to authenticated;

-- Ao sair da conta: o celular para de receber a Atividade dessa pessoa
create function public.unregister_live_activity(token text)
returns void language sql volatile security definer set search_path = '' as $$
  delete from public.live_activity_tokens t where t.token = unregister_live_activity.token and t.profile_id = (select auth.uid());
$$;
revoke execute on function public.unregister_live_activity(text) from public, anon;
grant execute on function public.unregister_live_activity(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2) O que aparece na ilha (o mesmo que packages/shared/src/live-order.ts monta no app)
-- ---------------------------------------------------------------------------
create function app.order_live_props(o public.orders)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  store_name text;
  prep int;
  accepted timestamptz;
  base timestamptz;
  stage text;
  keys text[];
  pos int;
  eta text := '';
  label text;
  now_text text;
  icon text;
  done boolean := o.status = 'entregue';
  f text := 'HH24:MI';
begin
  select s.name, s.prep_minutes into store_name, prep from public.stores s where s.id = o.store_id;
  if o.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado') then
    return jsonb_build_object('orderId', o.id, 'number', o.number, 'store', coalesce(store_name, ''),
      'title', case when o.status = 'recusado' then 'Pedido recusado' else 'Pedido cancelado' end,
      'detail', 'Abra o app para ver o motivo.', 'eta', '', 'etaLabel', '', 'step', 0, 'steps', 0,
      'icon', 'xmark.circle.fill', 'done', true, 'cancelled', true);
  end if;

  stage := case
    when o.status = 'enviado_loja' then 'recebido'
    when o.status in ('aceito', 'em_preparo') then 'preparando'
    when o.status = 'pronto' then 'pronto'
    when o.status = 'coletado' then case when o.partner_at_customer_at is not null then 'na_porta' else 'saiu' end
    when o.status = 'entregue' then 'entregue'
  end;
  if stage is null then return null; end if;
  keys := case when o.type = 'entrega' then array['recebido', 'preparando', 'pronto', 'saiu', 'na_porta', 'entregue']
               else array['recebido', 'preparando', 'pronto', 'entregue'] end;
  pos := array_position(keys, stage);

  label := case stage
    when 'recebido' then 'Recebido' when 'preparando' then 'Preparando' when 'pronto' then 'Pronto'
    when 'saiu' then 'Saiu para entrega' when 'na_porta' then 'Entregador na porta'
    when 'entregue' then case when o.type = 'retirada' then 'Retirado' else 'Entregue' end end;
  now_text := case stage
    when 'recebido' then 'O pedido chegou à loja e espera o aceite.'
    when 'preparando' then 'A loja aceitou e está preparando o seu pedido.'
    when 'pronto' then case when o.type = 'entrega' then 'O pedido está pronto e aguarda o entregador.' else 'O pedido está pronto. Pode retirar na loja.' end
    when 'saiu' then 'O entregador pegou o pedido e está a caminho.'
    when 'na_porta' then 'O entregador chegou. Tenha o código de entrega em mãos.'
    when 'entregue' then case when o.type = 'entrega' then 'Pedido entregue. Bom apetite!' else 'Pedido retirado. Bom apetite!' end end;
  icon := case stage
    when 'recebido' then 'bag.fill' when 'preparando' then 'flame.fill' when 'pronto' then 'checkmark.circle.fill'
    when 'saiu' then 'scooter' when 'na_porta' then 'house.fill' else 'checkmark.seal.fill' end;

  if not done then
    if o.scheduled_for is not null then
      eta := to_char(o.scheduled_for at time zone 'America/Sao_Paulo', f);
    else
      select min(e.at) into accepted from public.order_events e where e.order_id = o.id and e.status = 'aceito';
      base := coalesce(accepted, o.created_at);
      prep := coalesce(prep, 30);
      eta := to_char((base + make_interval(mins => prep + case when o.type = 'entrega' then 10 else 0 end)) at time zone 'America/Sao_Paulo', f)
          || ' – '
          || to_char((base + make_interval(mins => prep + case when o.type = 'entrega' then 20 else 5 end)) at time zone 'America/Sao_Paulo', f);
    end if;
  end if;

  return jsonb_build_object('orderId', o.id, 'number', o.number, 'store', coalesce(store_name, ''),
    'title', label, 'detail', now_text, 'eta', eta,
    'etaLabel', case when done then '' when o.scheduled_for is not null then 'Agendado'
                     when o.type = 'entrega' then 'Chega entre' else 'Retire entre' end,
    'step', pos, 'steps', array_length(keys, 1), 'icon', icon, 'done', done, 'cancelled', false);
end $$;
revoke all on function app.order_live_props(public.orders) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3) Fila para a Apple
-- ---------------------------------------------------------------------------
create table public.live_activity_outbox (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  order_id uuid not null references public.orders (id) on delete cascade,
  token text not null,
  sandbox boolean not null default false,
  event text not null check (event in ('update', 'end')),
  props jsonb not null,
  -- Mesmo pedido, mesmo celular, mesma etapa: sai uma vez só
  ref text not null,
  status text not null default 'pendente'
    check (status in ('pendente', 'enviando', 'enviado', 'simulado', 'falhou', 'expirado')),
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (token, ref)
);
comment on table public.live_activity_outbox is 'Atualizações da Atividade ao Vivo do iPhone. Só o servidor lê e escreve. Não leva dado pessoal.';
create index on public.live_activity_outbox (created_at) where status in ('pendente', 'enviando');
alter table public.live_activity_outbox enable row level security;
revoke all on public.live_activity_outbox from anon, authenticated;

-- Dispara a função pedido-ao-vivo agora. Sem as senhas no cofre (teste local), não faz nada.
create function app.live_kick()
returns void language plpgsql security definer set search_path = '' as $$
declare
  base text;
  secret text;
begin
  select decrypted_secret into base from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'cron_secret';
  if base is null or secret is null then return; end if;
  perform net.http_post(
    url := base || '/functions/v1/pedido-ao-vivo',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', secret),
    body := '{}'::jsonb);
exception when others then
  null;
end $$;
revoke all on function app.live_kick() from public, anon, authenticated;

-- Cada mudança do pedido entra na fila de cada Atividade aberta. Devolve quantas entraram.
create function app.order_live_enqueue(o public.orders)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  props jsonb := app.order_live_props(o);
  ref text;
  n int;
begin
  if props is null then return 0; end if;
  ref := o.status::text || case when o.status = 'coletado' and o.partner_at_customer_at is not null then ':porta' else '' end;
  insert into public.live_activity_outbox (city_id, order_id, token, sandbox, event, props, ref)
  select o.city_id, o.id, t.token, t.sandbox, case when (props->>'done')::boolean then 'end' else 'update' end, props, ref
  from public.live_activity_tokens t
  where t.order_id = o.id
  on conflict on constraint live_activity_outbox_token_ref_key do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function app.order_live_enqueue(public.orders) from public, anon, authenticated;

create function app.orders_live_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status is not distinct from old.status
     and new.partner_at_customer_at is not distinct from old.partner_at_customer_at then
    return new;
  end if;
  if new.customer_id is null then return new; end if;
  if app.order_live_enqueue(new) > 0 then perform app.live_kick(); end if;
  return new;
exception when others then
  -- A ilha é um extra: se der erro aqui, o pedido segue normalmente
  return new;
end $$;
revoke all on function app.orders_live_activity() from public, anon, authenticated;

create trigger orders_live_activity after update of status, partner_at_customer_at on public.orders
  for each row execute function app.orders_live_activity();

-- ---------------------------------------------------------------------------
-- 4) O que a função pedido-ao-vivo usa
-- ---------------------------------------------------------------------------
-- Pega a fila e marca "enviando" (duas chamadas juntas não mandam duas vezes). Mais de 30 min parado: expira.
create function public.claim_live_activities(max integer default 100)
returns table (id uuid, token text, sandbox boolean, event text, props jsonb, created_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  update public.live_activity_outbox q set status = 'expirado', sent_at = now()
  where q.status in ('pendente', 'enviando') and q.created_at < now() - interval '30 minutes';
  return query
  with picked as (
    select q.id from public.live_activity_outbox q
    where q.status = 'pendente' order by q.created_at limit max for update skip locked
  ), upd as (
    update public.live_activity_outbox q set status = 'enviando' from picked where q.id = picked.id
    returning q.*
  )
  select u.id, u.token, u.sandbox, u.event, u.props, u.created_at from upd u order by u.created_at;
end $$;
revoke execute on function public.claim_live_activities(integer) from public, anon, authenticated;
grant execute on function public.claim_live_activities(integer) to service_role;

-- Resultado do envio. Código que a Apple diz que não vale mais sai da lista.
create function public.finish_live_activity(item uuid, result text, err text default null, drop_token boolean default false)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  tk text;
begin
  if result not in ('enviado', 'simulado', 'falhou') then raise exception 'Resultado inválido'; end if;
  update public.live_activity_outbox q set status = result, error = left(err, 300), sent_at = now()
  where q.id = item returning q.token into tk;
  if drop_token and tk is not null then delete from public.live_activity_tokens t where t.token = tk; end if;
end $$;
revoke execute on function public.finish_live_activity(uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.finish_live_activity(uuid, text, text, boolean) to service_role;

-- Faxina: códigos de pedido que já acabou e fila velha
create function app.live_activity_cleanup()
returns void language sql security definer set search_path = '' as $$
  delete from public.live_activity_tokens t
  where (t.updated_at < now() - interval '1 day'
    or exists (select 1 from public.orders o where o.id = t.order_id
               and o.status in ('entregue', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado')
               and o.updated_at < now() - interval '2 hours'));
  delete from public.live_activity_outbox where created_at < now() - interval '7 days';
$$;
revoke all on function app.live_activity_cleanup() from public, anon, authenticated;

-- Rede de segurança: se o disparo na hora falhou, tenta de novo a cada minuto (só quando há fila)
select cron.schedule('pedido-ao-vivo', '* * * * *', $job$
  select app.live_kick() where exists (select 1 from public.live_activity_outbox where status = 'pendente');
$job$);
select cron.schedule('pedido-ao-vivo-faxina', '17 4 * * *', 'select app.live_activity_cleanup()');
