-- Ficha do cliente no painel da cidade (aba Clientes): mais informações sobre quem compra e anotações da central.
-- Telefone e e-mail saem mascarados; o número inteiro continua só por reveal_contact (registra quem viu).

-- ---------------------------------------------------------------------------
-- 1. Anotações da central sobre o cliente (só a equipe da cidade vê, nunca o cliente nem a loja)
-- ---------------------------------------------------------------------------
create table public.customer_notes (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  body text not null check (length(trim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);
create index customer_notes_profile_idx on public.customer_notes (profile_id, city_id, created_at desc);
create index customer_notes_city_idx on public.customer_notes (city_id);
create index customer_notes_author_idx on public.customer_notes (author_id);
alter table public.customer_notes enable row level security;
alter table public.customer_notes force row level security;
-- Sem política: leitura e escrita só pelas funções abaixo.
revoke all on public.customer_notes from anon, authenticated;
comment on table public.customer_notes is 'Anotações internas da central sobre um cliente da cidade. Só pelas funções city_customer_detail e city_customer_note.';

-- Cliente da cidade = já pediu lá, ou está na cidade e não é da equipe (mesma regra da lista city_customers).
create function app.is_city_customer(c uuid, person uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.orders o where o.customer_id = person and o.city_id = c)
      or exists (select 1 from public.profiles p where p.id = person and p.city_id = c
                 and not exists (select 1 from public.user_roles r where r.profile_id = p.id and r.role <> 'cliente'));
$$;
revoke all on function app.is_city_customer(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Ficha completa
-- ---------------------------------------------------------------------------
create function public.city_customer_detail(city uuid, customer uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.profiles;
begin
  perform app.require_city_screen(city, 'clientes');
  if customer is null or not app.is_city_customer(city, customer) then raise exception 'Cliente não encontrado nesta cidade'; end if;
  select * into p from public.profiles x where x.id = customer;

  return jsonb_build_object(
    'id', p.id,
    'full_name', p.full_name,
    'phone', app.mask_phone(p.phone),
    'email', app.mask_email(p.email),
    'created_at', p.created_at,
    'terms_ok', p.terms_version is not distinct from app.terms_version(),
    'terms_accepted_at', p.terms_accepted_at,
    'marketing_email', p.marketing_email_consent,
    'referred_by', (select r.full_name from public.profiles r where r.id = p.referred_by),
    'friends_referred', (select count(*) from public.profiles f where f.referred_by = p.id),
    'registered_by', (select jsonb_build_object('by', coalesce(a.full_name, 'Equipe'), 'at', i.created_at)
      from public.customer_invites i left join public.profiles a on a.id = i.created_by
      where i.accepted_by = p.id and i.city_id = city order by i.accepted_at desc limit 1),
    'balance_cents', greatest(0, app.customer_balance(p.id, city)),
    'stats', (select jsonb_build_object(
        'delivered', count(*) filter (where o.status = 'entregue'),
        'spent_cents', coalesce(sum(o.total_cents) filter (where o.status = 'entregue'), 0),
        'avg_cents', coalesce(round(avg(o.total_cents) filter (where o.status = 'entregue')), 0),
        'cancelled', count(*) filter (where o.status::text like 'cancelado%'),
        'first_at', min(o.created_at) filter (where o.status = 'entregue'),
        'last_at', max(o.created_at) filter (where o.status = 'entregue'),
        'coupons_used', count(*) filter (where o.status = 'entregue' and o.coupon_id is not null),
        'discount_cents', coalesce(sum(o.discount_cents) filter (where o.status = 'entregue'), 0),
        'cashback_used_cents', coalesce(sum(o.cashback_used_cents) filter (where o.status = 'entregue'), 0),
        'pickup', count(*) filter (where o.status = 'entregue' and o.type = 'retirada'))
      from public.orders o where o.customer_id = p.id and o.city_id = city),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('method', x.payment_method, 'count', x.n) order by x.n desc), '[]')
      from (select o.payment_method, count(*) as n from public.orders o
            where o.customer_id = p.id and o.city_id = city and o.status = 'entregue' group by o.payment_method) x),
    'top_stores', (select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'count', x.n, 'spent_cents', x.spent) order by x.n desc, x.spent desc), '[]')
      from (select s.name, count(*) as n, sum(o.total_cents) as spent from public.orders o join public.stores s on s.id = o.store_id
            where o.customer_id = p.id and o.city_id = city and o.status = 'entregue'
            group by s.name order by count(*) desc, sum(o.total_cents) desc limit 3) x),
    'favorites', (select coalesce(jsonb_agg(s.name order by s.name), '[]')
      from public.favorite_stores f join public.stores s on s.id = f.store_id where f.profile_id = p.id and f.city_id = city),
    'addresses', (select coalesce(jsonb_agg(jsonb_build_object(
        'label', a.label, 'street', a.street, 'number', a.number, 'complement', a.complement, 'reference', a.reference,
        'neighborhood', n.name, 'has_pin', a.location is not null) order by a.created_at), '[]')
      from public.addresses a left join public.neighborhoods n on n.id = a.neighborhood_id
      where a.profile_id = p.id and a.city_id = city),
    'reviews', (select coalesce(jsonb_agg(jsonb_build_object('store', x.name, 'store_rating', x.store_rating,
        'partner_rating', x.partner_rating, 'comment', x.comment, 'at', x.created_at) order by x.created_at desc), '[]')
      from (select s.name, r.store_rating, r.partner_rating, r.comment, r.created_at from public.reviews r
            join public.stores s on s.id = r.store_id
            where r.customer_id = p.id and r.city_id = city order by r.created_at desc limit 5) x),
    'tickets', (select coalesce(jsonb_agg(jsonb_build_object('subject', t.subject, 'status', t.status, 'category', t.category,
        'at', t.created_at) order by t.created_at desc), '[]')
      from (select * from public.support_tickets t where t.author_id = p.id and t.city_id = city
            order by t.created_at desc limit 5) t),
    'notes', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'body', x.body, 'at', x.created_at,
        'author', coalesce(x.author, 'Equipe')) order by x.created_at desc), '[]')
      from (select n.id, n.body, n.created_at, a.full_name as author from public.customer_notes n
            left join public.profiles a on a.id = n.author_id
            where n.profile_id = p.id and n.city_id = city order by n.created_at desc limit 30) x)
  );
end $$;
revoke execute on function public.city_customer_detail(uuid, uuid) from public, anon;
grant execute on function public.city_customer_detail(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Escrever e apagar anotação
-- ---------------------------------------------------------------------------
create function public.city_customer_note(city uuid, customer uuid, body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  txt text := trim(coalesce(body, ''));
  new_id uuid;
begin
  perform app.require_city_screen(city, 'clientes');
  if customer is null or not app.is_city_customer(city, customer) then raise exception 'Cliente não encontrado nesta cidade'; end if;
  if length(txt) = 0 then raise exception 'Escreva a anotação'; end if;
  if length(txt) > 500 then raise exception 'Anotação muito longa (até 500 letras)'; end if;
  insert into public.customer_notes (city_id, profile_id, author_id, body)
  values (city, customer, (select auth.uid()), txt) returning id into new_id;
  return new_id;
end $$;
revoke execute on function public.city_customer_note(uuid, uuid, text) from public, anon;
grant execute on function public.city_customer_note(uuid, uuid, text) to authenticated;

-- Quem escreveu apaga a sua; o franqueado apaga qualquer uma da cidade.
create function public.city_customer_note_delete(note uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  n public.customer_notes;
begin
  select * into n from public.customer_notes x where x.id = note;
  if n.id is null then raise exception 'Anotação não encontrada'; end if;
  perform app.require_city_screen(n.city_id, 'clientes');
  if n.author_id is distinct from (select auth.uid()) and not app.is_city_admin(n.city_id) then
    raise exception 'Só quem escreveu ou o franqueado pode apagar';
  end if;
  delete from public.customer_notes where id = note;
end $$;
revoke execute on function public.city_customer_note_delete(uuid) from public, anon;
grant execute on function public.city_customer_note_delete(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Pré-cadastro pela central (escolha do Danilo em 23/12, por card)
-- A central deixa nome, telefone e endereço prontos para quem tem dificuldade. Nenhuma conta é criada
-- e ninguém aceita termos pelo cliente: quando ele entra no app com o próprio telefone (código por SMS),
-- o nome e o endereço aparecem sozinhos, e o app pede o aceite dos termos como em todo primeiro acesso.
-- ---------------------------------------------------------------------------
create table public.customer_invites (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  -- últimos 10 ou 11 dígitos do telefone (DDD + número), mesma chave de role_invites
  phone_key text not null check (phone_key ~ '^\d{10,11}$'),
  full_name text not null check (length(full_name) between 2 and 80),
  street text check (street is null or length(street) <= 120),
  number text check (number is null or length(number) <= 20),
  complement text check (complement is null or length(complement) <= 80),
  reference text check (reference is null or length(reference) <= 160),
  neighborhood_id uuid references public.neighborhoods (id),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  accepted_by uuid references public.profiles (id) on delete set null,
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles (id) on delete set null
);
comment on table public.customer_invites is
  'Pré-cadastro de cliente feito pela central. Vira conta só quando o cliente entra com o próprio telefone e aceita os termos. Escrita só pelas funções.';
create unique index customer_invites_open_uniq on public.customer_invites (phone_key) where accepted_at is null and cancelled_at is null;
create index customer_invites_city_idx on public.customer_invites (city_id, created_at desc);
create index customer_invites_accepted_by_idx on public.customer_invites (accepted_by);
create index customer_invites_created_by_idx on public.customer_invites (created_by);
create index customer_invites_cancelled_by_idx on public.customer_invites (cancelled_by);
create index customer_invites_neighborhood_idx on public.customer_invites (neighborhood_id);
alter table public.customer_invites enable row level security;
alter table public.customer_invites force row level security;
revoke all on public.customer_invites from anon, authenticated;

-- Pré-cadastrar. Devolve o id do convite.
create function public.city_customer_preregister(
  city uuid, phone text, full_name text, client_asked boolean,
  street text default null, number text default null, complement text default null,
  reference text default null, neighborhood uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  k text := app.phone_key(phone);
  nm text := regexp_replace(trim(coalesce(full_name, '')), '\s+', ' ', 'g');
  st text := nullif(trim(coalesce(street, '')), '');
  new_id uuid;
begin
  perform app.require_city_screen(city, 'clientes');
  if not coalesce(client_asked, false) then
    raise exception 'Confirme que o próprio cliente pediu o cadastro e passou os dados';
  end if;
  if k is null then raise exception 'Informe o celular com DDD'; end if;
  if length(nm) < 2 then raise exception 'Informe o nome do cliente'; end if;
  if length(nm) > 80 then raise exception 'Nome muito longo'; end if;
  if neighborhood is not null and not exists (select 1 from public.neighborhoods n where n.id = neighborhood and n.city_id = city) then
    raise exception 'O bairro não é desta cidade';
  end if;
  if st is null and (nullif(trim(coalesce(number, '')), '') is not null or neighborhood is not null) then
    raise exception 'Informe a rua do endereço';
  end if;
  if exists (select 1 from public.profiles p where app.phone_key(p.phone) = k) then
    raise exception 'Esse celular já tem conta no app. Peça para o cliente entrar com ele, sem cadastro novo';
  end if;
  if exists (select 1 from public.customer_invites i where i.phone_key = k and i.accepted_at is null and i.cancelled_at is null) then
    raise exception 'Esse celular já tem um pré-cadastro esperando o primeiro acesso';
  end if;
  insert into public.customer_invites (city_id, phone_key, full_name, street, number, complement, reference, neighborhood_id, created_by)
  values (city, k, nm, st, nullif(trim(coalesce(number, '')), ''), nullif(trim(coalesce(complement, '')), ''),
          nullif(trim(coalesce(reference, '')), ''), neighborhood, (select auth.uid()))
  returning id into new_id;
  return new_id;
end $$;
revoke execute on function public.city_customer_preregister(uuid, text, text, boolean, text, text, text, text, uuid) from public, anon;
grant execute on function public.city_customer_preregister(uuid, text, text, boolean, text, text, text, text, uuid) to authenticated;

-- Pré-cadastros esperando o primeiro acesso (telefone escondido, como no resto do painel)
create function public.city_customer_invites(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_city_screen(city, 'clientes');
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'full_name', i.full_name, 'phone', app.mask_phone(i.phone_key),
      'has_address', i.street is not null, 'created_at', i.created_at,
      'created_by', coalesce(a.full_name, 'Equipe')) order by i.created_at desc), '[]')
    from public.customer_invites i left join public.profiles a on a.id = i.created_by
    where i.city_id = city and i.accepted_at is null and i.cancelled_at is null);
end $$;
revoke execute on function public.city_customer_invites(uuid) from public, anon;
grant execute on function public.city_customer_invites(uuid) to authenticated;

-- Cancelar um pré-cadastro (digitou errado, cliente desistiu). Os dados digitados são apagados.
create function public.city_customer_invite_cancel(invite uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  i public.customer_invites;
begin
  select * into i from public.customer_invites x where x.id = invite;
  if i.id is null or i.accepted_at is not null or i.cancelled_at is not null then raise exception 'Pré-cadastro não encontrado'; end if;
  perform app.require_city_screen(i.city_id, 'clientes');
  update public.customer_invites
     set cancelled_at = now(), cancelled_by = (select auth.uid()),
         full_name = 'Cancelado', street = null, number = null, complement = null, reference = null, neighborhood_id = null
   where id = invite;
end $$;
revoke execute on function public.city_customer_invite_cancel(uuid) from public, anon;
grant execute on function public.city_customer_invite_cancel(uuid) to authenticated;

-- Quando o cliente entra no app com aquele telefone, o pré-cadastro vira os dados dele.
-- Os termos NÃO são marcados: o app pede o aceite (my_signup_state.needs_terms continua verdadeiro).
create function app.accept_customer_invite()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  k text := app.phone_key(new.phone);
  i public.customer_invites;
begin
  if k is null then return new; end if;
  select * into i from public.customer_invites x
  where x.phone_key = k and x.accepted_at is null and x.cancelled_at is null for update;
  if i.id is null then return new; end if;
  update public.customer_invites set accepted_at = now(), accepted_by = new.id where id = i.id;
  update public.profiles
     set full_name = case when coalesce(length(trim(full_name)), 0) < 2 then i.full_name else full_name end,
         city_id = coalesce(city_id, i.city_id)
   where id = new.id;
  if i.street is not null then
    insert into public.addresses (profile_id, city_id, neighborhood_id, street, number, complement, reference, label)
    values (new.id, i.city_id, i.neighborhood_id, i.street, i.number, i.complement, i.reference, 'Casa');
  end if;
  return new;
end $$;
revoke all on function app.accept_customer_invite() from public, anon, authenticated;
create trigger profiles_accept_customer_invite after insert or update of phone on public.profiles
  for each row execute function app.accept_customer_invite();

