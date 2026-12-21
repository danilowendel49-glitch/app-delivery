-- Cadastrar loja, dono e cidade pelos painéis (antes só dava direto no banco).
-- A cidade cadastra a loja e o telefone do dono; a rede cadastra a cidade e o telefone do franqueado.
-- Se a pessoa ainda não entrou no app, fica um convite: quando ela entrar com aquele telefone,
-- o acesso aparece sozinho. O telefone do perfil só o servidor grava (app.profiles_guard), então
-- ninguém "pega" o convite de outra pessoa trocando o próprio telefone.

-- ---------------------------------------------------------------------------
-- 1. Convites
-- ---------------------------------------------------------------------------
create table public.role_invites (
  id uuid primary key default gen_random_uuid(),
  -- últimos 11 dígitos do telefone (DDD + número), sem +55
  phone_key text not null check (phone_key ~ '^\d{10,11}$'),
  person_name text,
  role public.app_role not null check (role in ('loja_dono', 'cidade_admin')),
  city_id uuid not null references public.cities (id),
  store_id uuid references public.stores (id) on delete cascade,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  accepted_by uuid references public.profiles (id) on delete set null,
  check ((role = 'loja_dono') = (store_id is not null))
);
comment on table public.role_invites is
  'Acesso de dono de loja ou franqueado esperando a pessoa entrar no app com o telefone. Escrita só pelas funções.';
create index role_invites_phone_idx on public.role_invites (phone_key) where accepted_at is null;
create index role_invites_city_idx on public.role_invites (city_id);
create index role_invites_store_idx on public.role_invites (store_id);
create unique index role_invites_open_uniq on public.role_invites (phone_key, role, city_id, coalesce(store_id, city_id))
  where accepted_at is null;

alter table public.role_invites enable row level security;
-- sem policies: leitura e escrita só pelas funções abaixo

-- Telefone digitado no painel -> chave de comparação (DDD + número)
create function app.phone_key(p text)
returns text language plpgsql immutable set search_path = '' as $$
declare
  d text := regexp_replace(coalesce(p, ''), '\D', '', 'g');
begin
  if d like '55%' and length(d) >= 12 then d := substr(d, 3); end if;
  if length(d) not between 10 and 11 then return null; end if;
  return d;
end $$;

-- Dá o papel para quem já tem conta, ou deixa o convite. Devolve 'ligado' ou 'convite'.
create function app.grant_or_invite(p_phone text, p_name text, p_role public.app_role, p_city uuid, p_store uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  k text := app.phone_key(p_phone);
  target uuid;
begin
  if k is null then raise exception 'Informe o telefone com DDD'; end if;
  select p.id into target from public.profiles p
  where app.phone_key(p.phone) = k order by p.created_at limit 1;
  if target is not null then
    if not exists (select 1 from public.user_roles r where r.profile_id = target and r.role = p_role
                   and r.city_id = p_city and r.store_id is not distinct from p_store) then
      insert into public.user_roles (profile_id, role, city_id, store_id) values (target, p_role, p_city, p_store);
    end if;
    return 'ligado';
  end if;
  if not exists (select 1 from public.role_invites i where i.accepted_at is null and i.phone_key = k
                 and i.role = p_role and i.city_id = p_city and i.store_id is not distinct from p_store) then
    insert into public.role_invites (phone_key, person_name, role, city_id, store_id, created_by)
    values (k, nullif(trim(coalesce(p_name, '')), ''), p_role, p_city, p_store, (select auth.uid()));
  end if;
  return 'convite';
end $$;
revoke all on function app.grant_or_invite(text, text, public.app_role, uuid, uuid) from public, anon, authenticated;

-- Quando o perfil ganha telefone (login novo), os convites viram acesso
create function app.accept_role_invites()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  k text := app.phone_key(new.phone);
  i public.role_invites;
begin
  if k is null then return new; end if;
  for i in select * from public.role_invites x where x.accepted_at is null and x.phone_key = k for update loop
    if not exists (select 1 from public.user_roles r where r.profile_id = new.id and r.role = i.role
                   and r.city_id = i.city_id and r.store_id is not distinct from i.store_id) then
      insert into public.user_roles (profile_id, role, city_id, store_id) values (new.id, i.role, i.city_id, i.store_id);
    end if;
    update public.role_invites set accepted_at = now(), accepted_by = new.id where id = i.id;
  end loop;
  if new.full_name is null then
    update public.profiles set full_name = (select x.person_name from public.role_invites x
      where x.accepted_by = new.id and x.person_name is not null order by x.created_at limit 1)
    where id = new.id and full_name is null;
  end if;
  return new;
end $$;
create trigger profiles_accept_invites after insert or update of phone on public.profiles
  for each row execute function app.accept_role_invites();

-- ---------------------------------------------------------------------------
-- 2. Cidade cadastra loja + dono
-- ---------------------------------------------------------------------------
-- A loja nasce "Em análise" e fechada: aparece em "Esperando sua aprovação" e o franqueado aprova
-- quando o cardápio estiver pronto. Comissão, comissão do lançado, cashback e taxa "Não atendido"
-- vêm do padrão da rede (Configurações da rede).
create function public.city_create_store(
  city uuid, name text, segment uuid, address text, owner_phone text, owner_name text default null, document text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.network_settings;
  new_id uuid;
  owner_state text;
  clean_name text := trim(coalesce(name, ''));
begin
  perform app.require_city_admin(city);
  if length(clean_name) < 2 then raise exception 'Informe o nome da loja'; end if;
  if length(clean_name) > 80 then raise exception 'Nome da loja muito longo'; end if;
  if segment is not null and not exists (select 1 from public.segments g where g.id = segment and g.city_id = city) then
    raise exception 'Segmento não é desta cidade';
  end if;
  if app.phone_key(owner_phone) is null then raise exception 'Informe o telefone do dono com DDD'; end if;
  if exists (select 1 from public.stores t where t.city_id = city and lower(t.name) = lower(clean_name)) then
    raise exception 'Já existe uma loja com esse nome nesta cidade';
  end if;
  select * into s from public.network_settings limit 1;
  perform app.as_server();
  insert into public.stores (city_id, segment_id, name, address, document, status, is_open,
                             commission_bp, launched_commission_bp, cashback_bp, unattended_fee_cents)
  values (city, segment, clean_name, nullif(trim(coalesce(address, '')), ''), nullif(trim(coalesce(document, '')), ''),
          'em_analise', false,
          coalesce(s.default_commission_bp, 800), s.default_launched_commission_bp,
          coalesce(s.default_cashback_bp, 0), coalesce(s.default_unattended_fee_cents, 50))
  returning id into new_id;
  owner_state := app.grant_or_invite(owner_phone, owner_name, 'loja_dono', city, new_id);
  return jsonb_build_object('store_id', new_id, 'owner', owner_state);
end $$;

-- Mais um dono numa loja que já existe (sócio, ou o mesmo dono com outra loja)
create function public.city_add_store_owner(store uuid, phone text, person_name text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  c uuid := app.store_city(store);
begin
  perform app.require_city_admin(c);
  return app.grant_or_invite(phone, person_name, 'loja_dono', c, store);
end $$;

-- ---------------------------------------------------------------------------
-- 3. Rede cadastra cidade + franqueado
-- ---------------------------------------------------------------------------
-- A cidade nasce "Em implantação" (o cliente ainda não vê) com os segmentos de sempre.
create function public.network_create_city(name text, state text, admin_phone text, admin_name text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid;
  admin_state text;
  clean_name text := trim(coalesce(name, ''));
  uf text := upper(trim(coalesce(state, '')));
  commission integer;
begin
  if not app.is_network_admin() then raise exception 'Só a rede cadastra cidades'; end if;
  if length(clean_name) < 2 then raise exception 'Informe o nome da cidade'; end if;
  if uf !~ '^[A-Z]{2}$' then raise exception 'Informe o estado com duas letras (ex.: GO)'; end if;
  if app.phone_key(admin_phone) is null then raise exception 'Informe o telefone do franqueado com DDD'; end if;
  if exists (select 1 from public.cities c where lower(c.name) = lower(clean_name) and c.state = uf) then
    raise exception 'Essa cidade já está cadastrada';
  end if;
  select default_commission_bp into commission from public.network_settings limit 1;
  insert into public.cities (name, state, status, rules)
  values (clean_name, uf, 'implantacao',
          jsonb_build_object('accept_minutes', 3, 'default_commission_bp', coalesce(commission, 800), 'rain_bonus_cents', 0))
  returning id into new_id;
  insert into public.segments (city_id, name, icon, position)
  select new_id, g.name, g.icon, g.pos
  from (values ('Lanches', 'burger', 1), ('Pizza', 'pizza', 2), ('Açaí', 'acai', 3),
               ('Mercado', 'cart', 4), ('Farmácia', 'pill', 5), ('Gás e água', 'flame', 6)) as g (name, icon, pos);
  admin_state := app.grant_or_invite(admin_phone, admin_name, 'cidade_admin', new_id, null);
  return jsonb_build_object('city_id', new_id, 'admin', admin_state);
end $$;

create function public.network_add_city_admin(city uuid, phone text, person_name text default null)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_network_admin() then raise exception 'Só a rede escolhe o franqueado'; end if;
  if not exists (select 1 from public.cities c where c.id = city) then raise exception 'Cidade não encontrada'; end if;
  return app.grant_or_invite(phone, person_name, 'cidade_admin', city, null);
end $$;

-- Abrir a cidade para os clientes, ou pausar
create function public.network_set_city_status(city uuid, status public.city_status)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_network_admin() then raise exception 'Só a rede muda a situação da cidade'; end if;
  if status = 'ativa' and not exists (select 1 from public.user_roles r where r.city_id = city and r.role = 'cidade_admin') then
    raise exception 'A cidade precisa de um franqueado com acesso antes de abrir';
  end if;
  update public.cities c set status = network_set_city_status.status where c.id = city;
  if not found then raise exception 'Cidade não encontrada'; end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Convites pendentes (para mostrar "esperando entrar no app" e poder cancelar)
-- ---------------------------------------------------------------------------
create function public.pending_invites(city uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if city is null then
    if not app.is_network_admin() then raise exception 'Só a rede vê os convites de todas as cidades'; end if;
  elsif not (app.is_city_admin(city) or app.is_network_admin()) then
    raise exception 'Só o franqueado da cidade pode fazer isso';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', i.id, 'role', i.role, 'city_id', i.city_id, 'city', c.name, 'store_id', i.store_id, 'store', t.name,
      'name', i.person_name,
      -- só o fim do número, para conferir sem expor o telefone inteiro
      'phone_end', right(i.phone_key, 4), 'created_at', i.created_at) order by i.created_at desc)
    from public.role_invites i
    join public.cities c on c.id = i.city_id
    left join public.stores t on t.id = i.store_id
    where i.accepted_at is null
      and (pending_invites.city is null or i.city_id = pending_invites.city)
      -- a cidade só vê convites de loja; convite de franqueado é coisa da rede
      and (pending_invites.city is null or i.role = 'loja_dono' or app.is_network_admin())
  ), '[]'::jsonb);
end $$;

create function public.cancel_invite(invite uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  i public.role_invites;
begin
  select * into i from public.role_invites x where x.id = invite and x.accepted_at is null;
  if i.id is null then raise exception 'Convite não encontrado'; end if;
  if not (app.is_network_admin() or (i.role = 'loja_dono' and app.is_city_admin(i.city_id))) then
    raise exception 'Você não pode cancelar este convite';
  end if;
  delete from public.role_invites where id = i.id;
end $$;

do $$
declare
  f text;
begin
  foreach f in array array['city_create_store(uuid, text, uuid, text, text, text, text)', 'city_add_store_owner(uuid, text, text)',
                           'network_create_city(text, text, text, text)', 'network_add_city_admin(uuid, text, text)',
                           'network_set_city_status(uuid, public.city_status)', 'pending_invites(uuid)', 'cancel_invite(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on function app.phone_key(text) from public, anon, authenticated;
revoke all on function app.accept_role_invites() from public, anon, authenticated;
