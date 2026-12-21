-- Link de acompanhamento: uma página que abre sem instalar o app e sem login, para mandar por WhatsApp
-- (bom para pedido lançado por telefone). O link é secreto, vence sozinho e mostra só o andamento:
-- nada de telefone, rua, valores ou código de entrega.

create table public.order_track_links (
  order_id uuid primary key references public.orders(id) on delete cascade,
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
alter table public.order_track_links enable row level security;
alter table public.order_track_links force row level security;
-- Ninguém lê a tabela direto: o link sai por order_track_link e a página lê por track_order
revoke all on public.order_track_links from anon, authenticated;

-- Quem pode pegar o link: o cliente do pedido, a loja e a central
create or replace function public.order_track_link(order_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  o public.orders;
  tk text;
begin
  select * into o from public.orders x where x.id = order_track_link.order_id;
  if o.id is null or uid is null
     or not (o.customer_id = uid or app.is_store_staff(o.store_id) or app.is_city_staff(o.city_id)) then
    raise exception 'Pedido não encontrado';
  end if;
  insert into public.order_track_links (order_id, created_by) values (o.id, uid)
  on conflict on constraint order_track_links_pkey do nothing;
  select l.token into tk from public.order_track_links l where l.order_id = o.id;
  return tk;
end $$;
revoke all on function public.order_track_link(uuid) from public, anon;
grant execute on function public.order_track_link(uuid) to authenticated;

-- A página pública: só o andamento. Vale até 12 horas depois de entregue ou cancelado, e no máximo 8 dias.
create or replace function public.track_order(token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  o public.orders;
  ended timestamptz;
begin
  if token is null or token !~ '^[0-9a-f]{64}$' then return null; end if;
  select x.* into o from public.order_track_links l join public.orders x on x.id = l.order_id where l.token = track_order.token;
  if o.id is null then return null; end if;
  if o.status in ('entregue', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado') then
    ended := app.status_at(o.id, o.status);
  end if;
  if o.created_at < now() - interval '8 days' or (ended is not null and ended < now() - interval '12 hours') then
    return jsonb_build_object('expired', true);
  end if;
  return jsonb_build_object(
    'number', o.number, 'status', o.status, 'type', o.type, 'created_at', o.created_at, 'scheduled_for', o.scheduled_for,
    'store', (select s.name from public.stores s where s.id = o.store_id),
    'prep_minutes', (select s.prep_minutes from public.stores s where s.id = o.store_id),
    'customer', (select split_part(trim(coalesce(p.full_name, '')), ' ', 1) from public.profiles p where p.id = o.customer_id),
    'neighborhood', o.address_snapshot ->> 'neighborhood',
    'partner', (select split_part(trim(coalesce(p.full_name, '')), ' ', 1) from public.profiles p where p.id = o.partner_id),
    'items', (select count(*) from public.order_items i where i.order_id = o.id),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('status', e.status, 'at', e.at) order by e.id), '[]')
               from public.order_events e where e.order_id = o.id and e.status <> 'criado'));
end $$;
revoke all on function public.track_order(text) from public;
grant execute on function public.track_order(text) to anon, authenticated;
