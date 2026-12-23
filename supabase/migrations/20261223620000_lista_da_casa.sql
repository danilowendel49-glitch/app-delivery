-- Lista da casa: o cliente guarda a compra de sempre (gás, água, mercado do mês) com um nome
-- e, se quiser, o app lembra de repor a cada tantos dias.
--
-- A lista aponta para um pedido entregue do próprio cliente. "Pedir agora" usa o reorder_items
-- que já existe, então o preço e o cardápio são sempre os de hoje e nada de dinheiro mora aqui.
-- O lembrete é um aviso comum do app (campaign_sends sem campanha): respeita a preferência
-- "lembretes" do cliente e o horário de silêncio da cidade.

create table public.home_lists (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  city_id uuid not null references public.cities (id),
  store_id uuid not null references public.stores (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  remind_every_days integer check (remind_every_days between 1 and 90),
  next_remind_at timestamptz,
  created_at timestamptz not null default now(),
  unique (profile_id, order_id),
  check ((remind_every_days is null) = (next_remind_at is null))
);
create index on public.home_lists (profile_id, city_id);
create index on public.home_lists (store_id);
create index on public.home_lists (order_id);
create index on public.home_lists (next_remind_at) where next_remind_at is not null;
alter table public.home_lists enable row level security;
-- só o dono lê; gravar é só pelas funções abaixo
create policy home_lists_select on public.home_lists for select to authenticated
  using (profile_id = (select auth.uid()));
revoke insert, update, delete on public.home_lists from anon, authenticated;

create function app.home_list_days(days integer)
returns integer language plpgsql immutable set search_path = '' as $$
begin
  if days is null or days = 0 then return null; end if;
  if days < 1 or days > 90 then raise exception 'O lembrete vai de 1 a 90 dias'; end if;
  return days;
end $$;
revoke all on function app.home_list_days(integer) from public, anon, authenticated;

-- Guarda um pedido entregue como lista (ou muda o nome e o lembrete da lista que já existe para ele).
create function public.save_home_list(order_id uuid, name text, remind_days integer default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  o public.orders;
  nm text := btrim(coalesce(name, ''));
  d integer := app.home_list_days(remind_days);
  out_id uuid;
begin
  if uid is null then raise exception 'Entre na sua conta'; end if;
  if char_length(nm) < 1 or char_length(nm) > 40 then raise exception 'Dê um nome de até 40 letras para a lista'; end if;
  select * into o from public.orders x where x.id = save_home_list.order_id and x.customer_id = uid;
  if o.id is null then raise exception 'Pedido não encontrado'; end if;
  if o.status <> 'entregue' then raise exception 'Só dá para guardar um pedido que já foi entregue'; end if;
  if (select count(*) from public.home_lists l where l.profile_id = uid and l.order_id <> o.id) >= 20 then
    raise exception 'Você já tem 20 listas. Apague uma para guardar outra.';
  end if;
  insert into public.home_lists (profile_id, city_id, store_id, order_id, name, remind_every_days, next_remind_at)
  values (uid, o.city_id, o.store_id, o.id, nm, d, case when d is not null then now() + make_interval(days => d) end)
  on conflict on constraint home_lists_profile_id_order_id_key do update
    set name = excluded.name, remind_every_days = excluded.remind_every_days, next_remind_at = excluded.next_remind_at
  returning id into out_id;
  return out_id;
end $$;
revoke execute on function public.save_home_list(uuid, text, integer) from public, anon;
grant execute on function public.save_home_list(uuid, text, integer) to authenticated;

-- As listas do cliente na cidade em que ele está (nada de uma cidade aparece em outra).
create function public.my_home_lists(city uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from (
    select l.id, l.name, l.order_id, l.store_id, s.name as store_name, s.logo_url as store_logo,
           s.status in ('ativa', 'pausada') as store_ok,
           l.remind_every_days, l.next_remind_at, l.created_at,
           (select coalesce(jsonb_agg(jsonb_build_object('name', coalesce(i.product_snapshot->>'name', 'Item'), 'quantity', i.quantity) order by i.id), '[]')
              from public.order_items i where i.order_id = l.order_id) as items
    from public.home_lists l join public.stores s on s.id = l.store_id
    where l.profile_id = (select auth.uid()) and l.city_id = my_home_lists.city) x;
$$;
revoke execute on function public.my_home_lists(uuid) from public, anon;
grant execute on function public.my_home_lists(uuid) to authenticated;

-- Muda o lembrete (0 ou vazio desliga).
create function public.set_home_list_reminder(list uuid, remind_days integer)
returns void language plpgsql security definer set search_path = '' as $$
declare d integer := app.home_list_days(remind_days);
begin
  update public.home_lists l
     set remind_every_days = d, next_remind_at = case when d is not null then now() + make_interval(days => d) end
   where l.id = list and l.profile_id = (select auth.uid());
  if not found then raise exception 'Lista não encontrada'; end if;
end $$;
revoke execute on function public.set_home_list_reminder(uuid, integer) from public, anon;
grant execute on function public.set_home_list_reminder(uuid, integer) to authenticated;

-- O cliente pediu pela lista: o próximo lembrete conta a partir de agora.
create function public.home_list_used(list uuid)
returns void language sql security definer set search_path = '' as $$
  update public.home_lists l
     set next_remind_at = now() + make_interval(days => l.remind_every_days)
   where l.id = list and l.profile_id = (select auth.uid()) and l.remind_every_days is not null;
$$;
revoke execute on function public.home_list_used(uuid) from public, anon;
grant execute on function public.home_list_used(uuid) to authenticated;

create function public.delete_home_list(list uuid)
returns void language sql security definer set search_path = '' as $$
  delete from public.home_lists l where l.id = list and l.profile_id = (select auth.uid());
$$;
revoke execute on function public.delete_home_list(uuid) from public, anon;
grant execute on function public.delete_home_list(uuid) to authenticated;

-- Lembretes vencidos viram aviso no app (e push, se o celular estiver cadastrado).
-- Quem desligou "lembretes" não recebe; a loja fora do ar também não gera aviso.
-- Em qualquer caso a data anda, para a lista não ficar tentando de hora em hora.
create function app.home_list_reminders()
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  with due as (
    select l.* from public.home_lists l
    where l.next_remind_at is not null and l.next_remind_at <= now()
    order by l.next_remind_at limit 500
    for update skip locked
  ), sent as (
    insert into public.campaign_sends (campaign_id, city_id, profile_id, channel, message, ref, title, url, deliver_after)
    select null, d.city_id, d.profile_id, 'push',
           format('Está na hora de repor "%s" em %s. Toque para pedir de novo em segundos.', d.name, s.name),
           format('lista:%s:%s', d.id, to_char(d.next_remind_at at time zone 'America/Sao_Paulo', 'YYYYMMDD')),
           'Hora de repor', '/listas', coalesce(app.quiet_until(d.city_id), now())
    from due d
    join public.stores s on s.id = d.store_id and s.status = 'ativa'
    join public.profiles p on p.id = d.profile_id and app.wants_kind(p, 'lembretes')
    on conflict (profile_id, ref) where campaign_id is null do nothing
    returning 1
  ), moved as (
    update public.home_lists l
       set next_remind_at = now() + make_interval(days => l.remind_every_days)
      from due d where l.id = d.id
    returning 1
  )
  select (select count(*) from sent)::int into n from (select count(*) from moved) m;
  return n;
end $$;
revoke all on function app.home_list_reminders() from public, anon, authenticated;

select cron.schedule('lista-da-casa-lembretes', '7 * * * *', $job$ select app.home_list_reminders(); $job$);
