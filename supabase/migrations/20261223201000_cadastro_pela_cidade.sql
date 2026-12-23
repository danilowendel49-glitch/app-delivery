-- Cadastro pela cidade (pedido do Danilo, 22/12, revisão da demonstração).
-- 1) O operador da central também cadastra loja, se a tela "Lojas e entregadores" estiver liberada para ele.
--    A loja continua nascendo "Em análise" e quem aprova segue sendo o franqueado.
--    O operador vê os convites de dono de loja e cancela só os que ele mesmo criou.

create or replace function public.city_create_store(
  city uuid, name text, segment uuid, address text, owner_phone text, owner_name text default null, document text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.network_settings;
  new_id uuid;
  owner_state text;
  clean_name text := trim(coalesce(name, ''));
begin
  perform app.require_city_screen(city, 'pessoas');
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

create or replace function public.pending_invites(city uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if city is null then
    if not app.is_network_admin() then raise exception 'Só a rede vê os convites de todas as cidades'; end if;
  elsif not (app.city_can(city, 'pessoas') or app.is_network_admin()) then
    raise exception 'Esta tela não está liberada para você. Fale com o franqueado.';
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

create or replace function public.cancel_invite(invite uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  i public.role_invites;
begin
  select * into i from public.role_invites x where x.id = invite and x.accepted_at is null;
  if i.id is null then raise exception 'Convite não encontrado'; end if;
  if not (app.is_network_admin() or (i.role = 'loja_dono' and (app.is_city_admin(i.city_id)
          or (app.city_can(i.city_id, 'pessoas') and i.created_by = (select auth.uid()))))) then
    raise exception 'Você não pode cancelar este convite';
  end if;
  delete from public.role_invites where id = i.id;
end $$;

-- 2) A cidade cadastra o entregador (decisão do Danilo por card, 22/12: "Só aceita o contrato e o Pix").
--    A central digita os dados e envia as fotos dos documentos pelo computador. Quando a pessoa entra no
--    app empresarial com aquele telefone, ela só confere os dados e a chave Pix e aceita o contrato (o
--    contrato é pessoal: a cidade não aceita por ela). Cadastro feito pelo franqueado já entra aprovado;
--    feito pelo operador fica "em análise" para o franqueado aprovar (quem aprova entregador é o franqueado).
create table public.partner_invites (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  phone_key text not null check (phone_key ~ '^\d{10,11}$'),
  full_name text not null,
  cpf text not null check (cpf ~ '^\d{11}$'),
  vehicle public.vehicle_type not null default 'moto',
  vehicle_model text,
  plate text,
  pix_key text not null,
  documents jsonb not null default '{}',
  created_by uuid references public.profiles (id) on delete set null,
  approved_by_admin boolean not null default false,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  accepted_by uuid references public.profiles (id) on delete set null
);
comment on table public.partner_invites is
  'Entregador cadastrado pela cidade, esperando a pessoa entrar no app, conferir e aceitar o contrato. Escrita só pelas funções.';
create index partner_invites_city_idx on public.partner_invites (city_id);
create unique index partner_invites_open_uniq on public.partner_invites (phone_key) where accepted_at is null;
alter table public.partner_invites enable row level security;
-- sem policies: leitura e escrita só pelas funções abaixo

-- Fotos dos documentos enviadas pela cidade: partner-docs/<id do convite>/<arquivo>
-- (a tabela de convites não tem leitura direta, então a regra do arquivo pergunta a uma função)
create function app.partner_invite_city(invite uuid, open_only boolean)
returns uuid language sql stable security definer set search_path = '' as $$
  select i.city_id from public.partner_invites i where i.id = invite and (not open_only or i.accepted_at is null);
$$;
revoke all on function app.partner_invite_city(uuid, boolean) from public, anon;
grant execute on function app.partner_invite_city(uuid, boolean) to authenticated;

create policy partner_docs_invite_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'partner-docs' and app.city_can(app.partner_invite_city(app.path_owner(name), true), 'pessoas'));
create policy partner_docs_invite_select on storage.objects for select to authenticated
  using (bucket_id = 'partner-docs' and app.is_city_staff(app.partner_invite_city(app.path_owner(name), false)));

create function app.check_partner_documents(docs jsonb, owner uuid, v public.vehicle_type)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(docs) <> 'object' or docs->>'cnh' is null or docs->>'selfie' is null
     or (v <> 'bicicleta' and docs->>'veiculo' is null) then
    raise exception 'Envie as fotos dos documentos';
  end if;
  if exists (select 1 from jsonb_each_text(docs) d where d.key not in ('cnh', 'selfie', 'veiculo') or d.value not like owner::text || '/%') then
    raise exception 'Documentos inválidos';
  end if;
end $$;
revoke all on function app.check_partner_documents(jsonb, uuid, public.vehicle_type) from public, anon, authenticated;

-- Passo 1: dados (devolve o id do convite, que é a pasta das fotos)
create function public.city_create_partner(
  city uuid, full_name text, phone text, cpf text, vehicle public.vehicle_type, vehicle_model text, plate text, pix_key text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  k text := app.phone_key(phone);
  digits text := regexp_replace(coalesce(cpf, ''), '\D', '', 'g');
  clean_name text := trim(coalesce(full_name, ''));
  new_id uuid;
begin
  perform app.require_city_screen(city, 'pessoas');
  if length(clean_name) < 5 or position(' ' in clean_name) = 0 then raise exception 'Informe o nome completo'; end if;
  if k is null then raise exception 'Informe o celular com DDD'; end if;
  if length(digits) <> 11 or not app.valid_cpf(digits) then raise exception 'CPF inválido'; end if;
  if vehicle <> 'bicicleta' and nullif(trim(coalesce(plate, '')), '') is null then raise exception 'Informe a placa do veículo'; end if;
  if nullif(trim(coalesce(pix_key, '')), '') is null then raise exception 'Informe a chave Pix para receber'; end if;
  if exists (select 1 from public.partners p join public.profiles f on f.id = p.id
             where app.phone_key(f.phone) = k and p.status in ('aprovado', 'em_analise', 'suspenso')) then
    raise exception 'Este celular já tem cadastro de entregador';
  end if;
  if exists (select 1 from public.partner_invites i where i.phone_key = k and i.accepted_at is null) then
    raise exception 'Este celular já tem um cadastro esperando a pessoa entrar no app';
  end if;
  insert into public.partner_invites (city_id, phone_key, full_name, cpf, vehicle, vehicle_model, plate, pix_key, created_by, approved_by_admin)
  values (city, k, clean_name, digits, vehicle, nullif(trim(coalesce(vehicle_model, '')), ''),
          case when vehicle = 'bicicleta' then null else upper(trim(plate)) end, trim(pix_key),
          (select auth.uid()), app.is_city_admin(city))
  returning id into new_id;
  return new_id;
end $$;

-- Passo 2: fotos já enviadas para partner-docs/<convite>/...
create function public.city_set_partner_documents(invite uuid, documents jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  i public.partner_invites;
begin
  select * into i from public.partner_invites x where x.id = invite and x.accepted_at is null for update;
  if i.id is null then raise exception 'Cadastro não encontrado'; end if;
  perform app.require_city_screen(i.city_id, 'pessoas');
  perform app.check_partner_documents(documents, i.id, i.vehicle);
  update public.partner_invites set documents = city_set_partner_documents.documents where id = i.id;
end $$;

-- Lista para o painel (telefone só pelo fim, CPF mascarado)
create function public.city_partner_invites(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_city_screen(city, 'pessoas');
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', i.id, 'name', i.full_name, 'phone_end', right(i.phone_key, 4), 'vehicle', i.vehicle, 'plate', i.plate,
      'documents_ok', (i.documents ? 'cnh' and i.documents ? 'selfie' and (i.vehicle = 'bicicleta' or i.documents ? 'veiculo')),
      'approved_by_admin', i.approved_by_admin, 'created_at', i.created_at) order by i.created_at desc)
    from public.partner_invites i where i.city_id = city and i.accepted_at is null), '[]'::jsonb);
end $$;

create function public.city_cancel_partner_invite(invite uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  i public.partner_invites;
begin
  select * into i from public.partner_invites x where x.id = invite and x.accepted_at is null;
  if i.id is null then raise exception 'Cadastro não encontrado'; end if;
  if not (app.is_city_admin(i.city_id) or (app.city_can(i.city_id, 'pessoas') and i.created_by = (select auth.uid()))) then
    raise exception 'Você não pode cancelar este cadastro';
  end if;
  delete from public.partner_invites where id = i.id;
end $$;

-- No app: o cadastro que a cidade fez para o meu telefone (a pessoa vê os próprios dados inteiros)
create function public.my_partner_invite()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  k text;
  i public.partner_invites;
begin
  if uid is null then return null; end if;
  select app.phone_key(p.phone) into k from public.profiles p where p.id = uid;
  if k is null then return null; end if;
  select * into i from public.partner_invites x where x.phone_key = k and x.accepted_at is null;
  if i.id is null then return null; end if;
  return jsonb_build_object('id', i.id, 'city', (select c.name from public.cities c where c.id = i.city_id),
    'full_name', i.full_name, 'cpf', i.cpf, 'vehicle', i.vehicle, 'vehicle_model', i.vehicle_model, 'plate', i.plate,
    'pix_key', i.pix_key, 'documents_ok', (i.documents ? 'cnh' and i.documents ? 'selfie' and (i.vehicle = 'bicicleta' or i.documents ? 'veiculo')),
    'approved', i.approved_by_admin);
end $$;

-- A pessoa confere, pode corrigir a chave Pix, e aceita o contrato
create function public.partner_accept_invite(pix_key text, accept_contract boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  k text;
  i public.partner_invites;
  existing public.partners;
  st public.partner_status;
begin
  if uid is null then raise exception 'Entre com seu telefone primeiro'; end if;
  select app.phone_key(p.phone) into k from public.profiles p where p.id = uid;
  select * into i from public.partner_invites x where x.phone_key = k and x.accepted_at is null for update;
  if i.id is null then raise exception 'Não achamos cadastro feito pela central para o seu celular'; end if;
  if not coalesce(accept_contract, false) then raise exception 'É preciso aceitar o contrato de parceiro'; end if;
  if nullif(trim(coalesce(pix_key, '')), '') is null then raise exception 'Informe a chave Pix para receber'; end if;
  perform app.check_partner_documents(i.documents, i.id, i.vehicle);
  select * into existing from public.partners where id = uid;
  if existing.id is not null and existing.status not in ('recusado', 'em_analise') then raise exception 'Você já é parceiro'; end if;
  st := case when i.approved_by_admin then 'aprovado' else 'em_analise' end;

  perform app.as_server();
  update public.profiles set full_name = i.full_name, cpf = i.cpf, city_id = i.city_id where id = uid;
  insert into public.partners (id, city_id, vehicle, vehicle_model, plate, documents, status, pix_key, contract_accepted_at, created_at)
  values (uid, i.city_id, i.vehicle, i.vehicle_model, i.plate, i.documents, st, trim(pix_key), now(), now())
  on conflict (id) do update set city_id = excluded.city_id, vehicle = excluded.vehicle, vehicle_model = excluded.vehicle_model,
    plate = excluded.plate, documents = excluded.documents, status = excluded.status, pix_key = excluded.pix_key,
    contract_accepted_at = now(), review_note = null, created_at = now();
  if st = 'aprovado' then
    insert into public.user_roles (profile_id, role, city_id, store_id, permissions)
    select uid, 'parceiro', i.city_id, null, '{}'
    where not exists (select 1 from public.user_roles r where r.profile_id = uid and r.role = 'parceiro' and r.city_id = i.city_id);
  end if;
  update public.partner_invites set accepted_at = now(), accepted_by = uid where id = i.id;
  return st::text;
end $$;

do $$
declare
  f text;
begin
  foreach f in array array['city_create_partner(uuid, text, text, text, public.vehicle_type, text, text, text)',
                           'city_set_partner_documents(uuid, jsonb)', 'city_partner_invites(uuid)', 'city_cancel_partner_invite(uuid)',
                           'my_partner_invite()', 'partner_accept_invite(text, boolean)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
