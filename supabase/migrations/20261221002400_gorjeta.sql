-- Gorjeta na avaliação (regra do Danilo, 21/12): o cliente paga por Pix, direto na chave do entregador.
-- O dinheiro NÃO passa pelo app nem pela operação: o app só mostra a chave ao cliente do pedido entregue
-- e guarda o valor que o cliente disse ter enviado, como aviso para o entregador conferir no banco.

-- 1) Chave Pix de gorjeta: separada da chave do repasse, porque esta o cliente vê.
--    Vazia = o entregador não recebe gorjeta pelo app.
alter table public.partners add column tip_pix_key text;
alter table public.partners add constraint partners_tip_pix_key_check check (
  tip_pix_key is null
  or tip_pix_key ~ '^\+55[1-9][0-9]{9,10}$'                                  -- celular
  or tip_pix_key ~ '^[0-9]{11}$'                                             -- CPF
  or tip_pix_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'  -- chave aleatória
  or (tip_pix_key ~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' and length(tip_pix_key) <= 77)  -- e-mail
);

-- 2) Gorjeta informada pelo cliente (uma por pedido). Ninguém grava direto: só pela função.
create table public.order_tips (
  order_id uuid primary key references public.orders (id) on delete cascade,
  city_id uuid not null references public.cities (id),
  partner_id uuid not null references public.partners (id),
  customer_id uuid not null references public.profiles (id),
  amount_cents integer not null check (amount_cents between 100 and 20000),
  created_at timestamptz not null default now()
);
create index order_tips_partner_idx on public.order_tips (partner_id, created_at desc);
create index order_tips_city_idx on public.order_tips (city_id);
create index order_tips_customer_idx on public.order_tips (customer_id);
alter table public.order_tips enable row level security;
revoke all on public.order_tips from anon, authenticated;
grant select on public.order_tips to authenticated;
create policy order_tips_select on public.order_tips for select to authenticated
  using (customer_id = (select auth.uid()) or partner_id = (select auth.uid()) or app.is_city_staff(city_id));

-- 3) O que o cliente precisa para dar a gorjeta. Só o dono do pedido, só pedido entregue por entregador
--    que cadastrou a chave, e só por 7 dias. Devolve o primeiro nome, nunca o nome inteiro.
create function public.order_tip_info(order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  o public.orders;
  key text;
  pname text;
  tip public.order_tips;
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;
  select * into o from public.orders x where x.id = order_tip_info.order_id;
  if o.id is null or o.customer_id is distinct from uid then raise exception 'Pedido não encontrado'; end if;
  select t.* into tip from public.order_tips t where t.order_id = o.id;
  if o.status <> 'entregue' or o.partner_id is null or o.created_at < now() - interval '7 days' then
    return jsonb_build_object('available', false, 'tipped_cents', tip.amount_cents);
  end if;
  select pa.tip_pix_key, split_part(trim(coalesce(pf.full_name, '')), ' ', 1)
    into key, pname
  from public.partners pa join public.profiles pf on pf.id = pa.id where pa.id = o.partner_id;
  if key is null then
    return jsonb_build_object('available', false, 'tipped_cents', tip.amount_cents);
  end if;
  return jsonb_build_object(
    'available', true,
    'partner_name', coalesce(nullif(pname, ''), 'Entregador'),
    'pix_key', key,
    'city', (select c.name from public.cities c where c.id = o.city_id),
    'tipped_cents', tip.amount_cents);
end $$;
revoke all on function public.order_tip_info(uuid) from public, anon;
grant execute on function public.order_tip_info(uuid) to authenticated;

-- 4) "Já enviei": o cliente avisa quanto mandou. É só um aviso; o app não confere o Pix.
create function public.order_tip_declare(order_id uuid, amount_cents integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  o public.orders;
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;
  select * into o from public.orders x where x.id = order_tip_declare.order_id;
  if o.id is null or o.customer_id is distinct from uid then raise exception 'Pedido não encontrado'; end if;
  if o.status <> 'entregue' or o.partner_id is null then raise exception 'A gorjeta é só para pedido entregue por entregador'; end if;
  if o.created_at < now() - interval '7 days' then raise exception 'Este pedido é antigo para gorjeta'; end if;
  if (select pa.tip_pix_key from public.partners pa where pa.id = o.partner_id) is null then
    raise exception 'Este entregador não recebe gorjeta pelo app';
  end if;
  if amount_cents is null or amount_cents < 100 or amount_cents > 20000 then
    raise exception 'A gorjeta vai de R$ 1,00 a R$ 200,00';
  end if;
  insert into public.order_tips (order_id, city_id, partner_id, customer_id, amount_cents)
  values (o.id, o.city_id, o.partner_id, uid, order_tip_declare.amount_cents)
  on conflict on constraint order_tips_pkey do nothing;
end $$;
revoke all on function public.order_tip_declare(uuid, integer) from public, anon;
grant execute on function public.order_tip_declare(uuid, integer) to authenticated;

-- 5) Avaliação do pedido pelo cliente (a tela ainda não existia). Uma por pedido, até 30 dias depois.
create function public.review_order(order_id uuid, store_rating integer, partner_rating integer default null, comment text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  o public.orders;
  rid uuid;
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;
  select * into o from public.orders x where x.id = review_order.order_id;
  if o.id is null or o.customer_id is distinct from uid then raise exception 'Pedido não encontrado'; end if;
  if o.status <> 'entregue' then raise exception 'Você avalia depois que o pedido chega'; end if;
  if o.created_at < now() - interval '30 days' then raise exception 'Este pedido é antigo para avaliar'; end if;
  if store_rating is null or store_rating not between 1 and 5 then raise exception 'Dê de 1 a 5 estrelas para a loja'; end if;
  if partner_rating is not null and partner_rating not between 1 and 5 then raise exception 'Dê de 1 a 5 estrelas para o entregador'; end if;
  if exists (select 1 from public.reviews r where r.order_id = o.id) then raise exception 'Você já avaliou este pedido'; end if;
  insert into public.reviews (city_id, order_id, store_id, customer_id, store_rating, partner_rating, comment)
  values (o.city_id, o.id, o.store_id, uid, review_order.store_rating,
          case when o.partner_id is not null then review_order.partner_rating end,
          nullif(left(trim(coalesce(review_order.comment, '')), 500), ''))
  returning id into rid;
  return rid;
end $$;
revoke all on function public.review_order(uuid, integer, integer, text) from public, anon;
grant execute on function public.review_order(uuid, integer, integer, text) to authenticated;
