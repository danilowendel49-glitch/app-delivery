-- Suporte (briefing, seções 7, 8 e 25): a loja abre um chamado de dúvida, sugestão ou problema,
-- a equipe da cidade responde e a rede acompanha os números. A tabela support_tickets já existia
-- (assunto, fotos, situação); aqui entram a categoria, o texto, a loja, a resposta e as travas.

alter table public.support_tickets
  add column store_id uuid references public.stores (id),
  add column category text not null default 'duvida',
  add column body text not null default '',
  add column reply text,
  add column replied_at timestamptz,
  add column replied_by uuid references public.profiles (id),
  add column closed_at timestamptz,
  add constraint support_category_known check (category in ('duvida', 'sugestao', 'problema')),
  add constraint support_status_known check (status in ('aberto', 'respondido', 'fechado')),
  add constraint support_subject_size check (char_length(trim(subject)) between 3 and 120),
  add constraint support_body_size check (char_length(body) <= 2000),
  add constraint support_reply_size check (reply is null or char_length(reply) <= 2000);
create index support_tickets_city_status on public.support_tickets (city_id, status, created_at desc);
create index support_tickets_store on public.support_tickets (store_id) where store_id is not null;

-- Quem trabalha na loja vê os chamados da loja (antes só o autor e a cidade viam)
drop policy support_select on public.support_tickets;
create policy support_select on public.support_tickets for select to authenticated
  using (author_id = (select auth.uid()) or app.is_city_staff(city_id)
    or (store_id is not null and app.is_store_staff(store_id)));

create function app.support_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    -- chamado sempre nasce aberto e sem resposta, na cidade da loja
    new.status := 'aberto';
    new.reply := null; new.replied_at := null; new.replied_by := null; new.closed_at := null;
    if new.store_id is not null then
      if not app.is_server() and not app.is_store_staff(new.store_id) and not app.is_city_staff(new.city_id) then
        raise exception 'Você não trabalha nesta loja';
      end if;
      if app.store_city(new.store_id) is distinct from new.city_id then
        raise exception 'A loja não é desta cidade';
      end if;
    end if;
    return new;
  end if;

  -- Depois de aberto, o chamado em si não muda: só a resposta e a situação
  if new.city_id is distinct from old.city_id or new.store_id is distinct from old.store_id
     or new.author_id is distinct from old.author_id or new.order_id is distinct from old.order_id
     or new.subject is distinct from old.subject or new.body is distinct from old.body
     or new.category is distinct from old.category or new.created_at is distinct from old.created_at then
    raise exception 'O chamado não pode ser alterado depois de aberto';
  end if;
  if new.reply is distinct from old.reply then
    if nullif(trim(coalesce(new.reply, '')), '') is null then raise exception 'Escreva a resposta'; end if;
    new.reply := trim(new.reply);
    -- o tempo de resposta conta até a primeira resposta
    new.replied_at := coalesce(old.replied_at, now());
    new.replied_by := (select auth.uid());
    if new.status = 'aberto' then new.status := 'respondido'; end if;
  else
    new.replied_at := old.replied_at; new.replied_by := old.replied_by;
  end if;
  if new.status = 'fechado' and old.status <> 'fechado' then new.closed_at := now();
  elsif new.status <> 'fechado' then new.closed_at := null;
  else new.closed_at := old.closed_at; end if;
  return new;
end $$;
create trigger support_guard before insert or update on public.support_tickets
  for each row execute function app.support_guard();

-- Números do suporte para o painel da rede, por cidade (últimos 30 dias para o que é período)
create function public.network_support()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  since timestamptz := now() - interval '30 days';
  result jsonb;
begin
  if not app.is_network_admin() then raise exception 'Só a conta da rede acessa o painel da rede'; end if;
  select coalesce(jsonb_agg(x order by x.name), '[]') into result from (
    select c.id as city_id, c.name,
      (select count(*) from public.support_tickets t where t.city_id = c.id and t.status = 'aberto') as open,
      (select count(*) from public.support_tickets t where t.city_id = c.id and t.status = 'respondido') as answered,
      (select count(*) from public.support_tickets t where t.city_id = c.id and t.status = 'fechado' and t.closed_at >= since) as closed_30d,
      (select count(*) from public.support_tickets t where t.city_id = c.id and t.created_at >= since) as created_30d,
      (select count(*) from public.support_tickets t where t.city_id = c.id and t.created_at >= since and t.category = 'duvida') as duvida,
      (select count(*) from public.support_tickets t where t.city_id = c.id and t.created_at >= since and t.category = 'sugestao') as sugestao,
      (select count(*) from public.support_tickets t where t.city_id = c.id and t.created_at >= since and t.category = 'problema') as problema,
      (select round(avg(extract(epoch from t.replied_at - t.created_at) / 60)) from public.support_tickets t
         where t.city_id = c.id and t.created_at >= since and t.replied_at is not null) as avg_reply_min,
      (select min(t.created_at) from public.support_tickets t where t.city_id = c.id and t.status = 'aberto') as oldest_open_at
    from public.cities c) x;
  return result;
end $$;
revoke all on function public.network_support() from public, anon;
grant execute on function public.network_support() to authenticated;
