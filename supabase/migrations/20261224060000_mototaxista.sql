-- Mototáxi, etapa 5: cadastro do mototaxista, aprovação pela cidade e escolha do modo ao ficar online.
-- O mototáxi segue DESLIGADO por cidade (só a rede liga, depois da prefeitura, do advogado e do seguro).
-- Regras de quem pode ser mototaxista (Lei 12.009/2009 e Resolução Contran 943/2022, que voltaram a valer depois que
-- a MP 1.360/2026 caducou): 21 anos ou mais, CNH categoria A há pelo menos 2 anos com EAR (exerce atividade
-- remunerada), curso especializado e moto com documento em dia. Pedimos também antecedentes e foto do capacete extra.

-- 1. Cadastro do mototaxista (um por parceiro). Quem só faz mototáxi tem partners.moto_only = true.
alter table public.partners add column moto_only boolean not null default false;
alter table public.partners add constraint partners_moto_only_mode check (not moto_only or work_mode = 'moto');

create table public.moto_pilots (
  partner_id uuid primary key references public.partners (id) on delete cascade,
  city_id uuid not null references public.cities (id),
  status text not null default 'em_analise' check (status in ('em_analise', 'aprovado', 'recusado', 'suspenso')),
  birth_date date not null,
  cnh_category text not null check (cnh_category in ('A', 'AB', 'AC', 'AD', 'AE')),
  cnh_first_date date not null,
  cnh_ear boolean not null default false,
  course_done boolean not null default false,
  vehicle_model text,
  vehicle_year integer check (vehicle_year between 1990 and 2100),
  plate text not null,
  extra_helmet boolean not null default false,
  is_woman boolean not null default false,
  documents jsonb not null default '{}',
  review_note text,
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  rides_done integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index moto_pilots_city_idx on public.moto_pilots (city_id, status);
comment on table public.moto_pilots is 'Cadastro de mototaxista. Escrita só pelas funções; a cidade aprova.';
alter table public.moto_pilots enable row level security;
create policy moto_pilots_select_own on public.moto_pilots for select to authenticated using (partner_id = (select auth.uid()));
revoke insert, update, delete on public.moto_pilots from anon, authenticated;

-- Quem só faz mototáxi não é aprovado como entregador pela tela de entregadores
create function app.partners_moto_only_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.moto_only and new.status = 'aprovado' and old.status is distinct from 'aprovado'
     and not exists (select 1 from public.moto_pilots m where m.partner_id = new.id and m.status = 'aprovado') then
    raise exception 'Este cadastro é de mototaxista: aprove em Encomendas e mototáxi > Mototaxistas';
  end if;
  return new;
end $$;
create trigger partners_moto_only_guard before update of status on public.partners
  for each row execute function app.partners_moto_only_guard();

-- 2. Despacho: quem está no modo passageiros não recebe pedido nem encomenda; corrida de passageiro só com a moto livre
create or replace function app.partner_can_take(pid uuid, city uuid, n integer)
returns boolean language sql stable set search_path = '' as $$
  select (case when n >= 99 then app.partner_active_orders(pid) = 0
               else app.partner_active_orders(pid) + n <= app.partner_max_orders(pid, city) end)
     and coalesce((select p.work_mode from public.partners p where p.id = pid), 'entregas') = case when n >= 99 then 'moto' else 'entregas' end
     and not exists (select 1 from public.dispatch_offers d where d.partner_id = pid and d.responded_at is null)
     and app.partner_on_shift(pid, city)
     and not app.peak_waiting(pid, city);
$$;

-- 3. Cadastro pelo app empresarial
create function public.moto_pilot_sign_up(
  city uuid, full_name text, cpf text, birth_date date, cnh_category text, cnh_first_date date, cnh_ear boolean,
  course_done boolean, vehicle_model text, vehicle_year integer, plate text, pix_key text, extra_helmet boolean,
  is_woman boolean, documents jsonb, accept_contract boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  digits text := regexp_replace(coalesce(cpf, ''), '\D', '', 'g');
  today date := app.sp_today();
  pa public.partners;
  mp public.moto_pilots;
begin
  if uid is null then raise exception 'Entre com seu telefone primeiro'; end if;
  if not exists (select 1 from public.cities c where c.id = city and c.status = 'ativa') then raise exception 'Cidade não atendida'; end if;
  select * into pa from public.partners x where x.id = uid;
  select * into mp from public.moto_pilots x where x.partner_id = uid;
  if mp.partner_id is not null and mp.status in ('aprovado', 'suspenso') then raise exception 'Você já tem cadastro de mototaxista'; end if;
  if pa.id is not null and pa.city_id <> city then raise exception 'Seu cadastro de entregador é de outra cidade'; end if;
  if pa.id is null then
    if length(trim(coalesce(full_name, ''))) < 5 or position(' ' in trim(full_name)) = 0 then raise exception 'Informe o nome completo'; end if;
    if length(digits) <> 11 or not app.valid_cpf(digits) then raise exception 'CPF inválido'; end if;
    if nullif(trim(coalesce(pix_key, '')), '') is null then raise exception 'Informe a chave Pix para receber'; end if;
  end if;
  if moto_pilot_sign_up.birth_date is null or moto_pilot_sign_up.birth_date > today - interval '21 years' then
    raise exception 'Para ser mototaxista é preciso ter 21 anos ou mais';
  end if;
  if moto_pilot_sign_up.cnh_category is null or moto_pilot_sign_up.cnh_category not in ('A', 'AB', 'AC', 'AD', 'AE') then
    raise exception 'A CNH precisa ter a categoria A';
  end if;
  if moto_pilot_sign_up.cnh_first_date is null or moto_pilot_sign_up.cnh_first_date > today - interval '2 years' then
    raise exception 'É preciso ter a CNH categoria A há pelo menos 2 anos';
  end if;
  if not coalesce(moto_pilot_sign_up.cnh_ear, false) then raise exception 'A CNH precisa ter a observação EAR (exerce atividade remunerada)'; end if;
  if not coalesce(moto_pilot_sign_up.course_done, false) then raise exception 'É preciso ter o curso de mototaxista (Contran)'; end if;
  if not coalesce(moto_pilot_sign_up.extra_helmet, false) then raise exception 'É preciso ter um capacete para o passageiro'; end if;
  if nullif(trim(coalesce(plate, '')), '') is null then raise exception 'Informe a placa da moto'; end if;
  if moto_pilot_sign_up.vehicle_year is not null and moto_pilot_sign_up.vehicle_year < extract(year from today)::int - 15 then
    raise exception 'A moto precisa ter no máximo 15 anos de uso';
  end if;
  if not coalesce(accept_contract, false) then raise exception 'É preciso aceitar o contrato de mototaxista'; end if;
  if jsonb_typeof(documents) <> 'object' or documents->>'cnh' is null or documents->>'selfie' is null or documents->>'crlv' is null
     or documents->>'curso' is null or documents->>'antecedentes' is null or documents->>'capacete' is null then
    raise exception 'Envie as fotos dos documentos';
  end if;
  if exists (select 1 from jsonb_each_text(documents) d where d.value not like uid::text || '/%') then
    raise exception 'Documentos inválidos';
  end if;

  perform app.as_server();
  if pa.id is null then
    update public.profiles set full_name = trim(moto_pilot_sign_up.full_name), cpf = digits, city_id = city where id = uid;
    insert into public.partners (id, city_id, vehicle, vehicle_model, plate, documents, status, pix_key, contract_accepted_at,
      created_at, moto_only, work_mode)
    values (uid, city, 'moto', nullif(trim(vehicle_model), ''), upper(trim(plate)), jsonb_build_object('cnh', documents->>'cnh', 'selfie', documents->>'selfie'),
      'em_analise', trim(pix_key), now(), now(), true, 'moto');
  end if;
  insert into public.moto_pilots (partner_id, city_id, status, birth_date, cnh_category, cnh_first_date, cnh_ear, course_done,
    vehicle_model, vehicle_year, plate, extra_helmet, is_woman, documents)
  values (uid, city, 'em_analise', moto_pilot_sign_up.birth_date, moto_pilot_sign_up.cnh_category, moto_pilot_sign_up.cnh_first_date, true, true,
    nullif(trim(vehicle_model), ''), moto_pilot_sign_up.vehicle_year, upper(trim(plate)), true, coalesce(moto_pilot_sign_up.is_woman, false), documents)
  on conflict (partner_id) do update set status = 'em_analise', birth_date = excluded.birth_date, cnh_category = excluded.cnh_category,
    cnh_first_date = excluded.cnh_first_date, vehicle_model = excluded.vehicle_model, vehicle_year = excluded.vehicle_year,
    plate = excluded.plate, is_woman = excluded.is_woman, documents = excluded.documents, review_note = null, updated_at = now();
end $$;
revoke all on function public.moto_pilot_sign_up(uuid, text, text, date, text, date, boolean, boolean, text, integer, text, text, boolean, boolean, jsonb, boolean) from public, anon;
grant execute on function public.moto_pilot_sign_up(uuid, text, text, date, text, date, boolean, boolean, text, integer, text, text, boolean, boolean, jsonb, boolean) to authenticated;

-- 4. O que o app empresarial precisa saber para mostrar os modos
create function public.partner_modes()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  pa public.partners;
  mp public.moto_pilots;
  s public.ride_settings;
begin
  select * into pa from public.partners x where x.id = (select auth.uid());
  if pa.id is null then
    return jsonb_build_object('partner', false, 'moto_status', (select m.status from public.moto_pilots m where m.partner_id = (select auth.uid())));
  end if;
  select * into mp from public.moto_pilots x where x.partner_id = pa.id;
  select * into s from public.ride_settings x where x.city_id = pa.city_id and x.kind = 'moto';
  return jsonb_build_object(
    'partner', true, 'city_id', pa.city_id, 'plate', pa.plate, 'work_mode', pa.work_mode, 'moto_only', pa.moto_only,
    'delivery_status', case when pa.moto_only then null else pa.status end,
    'moto_status', mp.status, 'moto_note', mp.review_note,
    'moto_city_on', coalesce(s.enabled and not s.paused, false),
    'can_switch', not pa.moto_only and mp.status = 'aprovado' and pa.status = 'aprovado');
end $$;
revoke all on function public.partner_modes() from public, anon;
grant execute on function public.partner_modes() to authenticated;

-- 5. Trocar entre "Entregas e encomendas" (com bag) e "Passageiros" (sem bag)
create function public.partner_set_mode(mode text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  pa public.partners := app.me_partner();
  mp public.moto_pilots;
begin
  if mode not in ('entregas', 'moto') then raise exception 'Modo desconhecido'; end if;
  if pa.work_mode = mode then return; end if;
  if pa.moto_only then raise exception 'Seu cadastro é só de mototaxista. Para fazer entregas, faça o cadastro de entregador.'; end if;
  if app.partner_active_orders(pa.id) > 0 then raise exception 'Termine o que está fazendo antes de trocar de modo'; end if;
  if exists (select 1 from public.dispatch_offers d where d.partner_id = pa.id and d.responded_at is null) then
    raise exception 'Responda a oferta aberta antes de trocar de modo';
  end if;
  if mode = 'moto' then
    select * into mp from public.moto_pilots x where x.partner_id = pa.id;
    if mp.status is distinct from 'aprovado' then raise exception 'Seu cadastro de mototaxista ainda não foi aprovado pela cidade'; end if;
    if not exists (select 1 from public.ride_settings s where s.city_id = pa.city_id and s.kind = 'moto' and s.enabled) then
      raise exception 'O mototáxi ainda não está ligado na sua cidade';
    end if;
  end if;
  perform app.as_server();
  update public.partners set work_mode = mode where id = pa.id;
end $$;
revoke all on function public.partner_set_mode(text) from public, anon;
grant execute on function public.partner_set_mode(text) to authenticated;

-- 6. Ficar online no modo passageiros pede cadastro de mototaxista aprovado e o mototáxi ligado na cidade
create or replace function public.partner_set_online(online boolean, lat float8 default null, lng float8 default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
begin
  if not online then
    perform app.set_partner_offline(p.id);
    return;
  end if;
  if p.status <> 'aprovado' then raise exception 'Seu cadastro ainda não foi aprovado pela cidade'; end if;
  if p.work_mode = 'moto' then
    if not exists (select 1 from public.moto_pilots m where m.partner_id = p.id and m.status = 'aprovado') then
      raise exception 'Seu cadastro de mototaxista ainda não foi aprovado pela cidade';
    end if;
    if not exists (select 1 from public.ride_settings s where s.city_id = p.city_id and s.kind = 'moto' and s.enabled) then
      raise exception 'O mototáxi ainda não está ligado na sua cidade';
    end if;
  end if;
  if lat is null or lng is null then raise exception 'Ligue a localização do celular para receber pedidos'; end if;
  perform app.as_server();
  update public.partners set online = true, position = app.point(lat, lng), position_updated_at = now() where id = p.id;
  if not exists (select 1 from public.partner_sessions s where s.partner_id = p.id and s.ended_at is null) then
    insert into public.partner_sessions (partner_id, city_id) values (p.id, p.city_id);
  end if;
  perform app.run_dispatch();
end $$;

-- 7. Cidade: lista e aprovação (só o franqueado aprova; segurança do passageiro)
create function public.city_moto_pilots(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if city is null or not app.is_city_staff(city) then raise exception 'Sem acesso a esta cidade'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', m.partner_id, 'name', pf.full_name, 'phone', app.mask_phone(pf.phone), 'status', m.status,
      'age', extract(year from age(app.sp_today(), m.birth_date))::int,
      'cnh_category', m.cnh_category, 'cnh_years', extract(year from age(app.sp_today(), m.cnh_first_date))::int,
      'vehicle_model', m.vehicle_model, 'vehicle_year', m.vehicle_year, 'plate', m.plate, 'is_woman', m.is_woman,
      'documents', m.documents, 'moto_only', pa.moto_only, 'delivery_status', case when pa.moto_only then null else pa.status end,
      'online', pa.online and pa.work_mode = 'moto', 'rating', pa.rating, 'rides_done', m.rides_done,
      'review_note', m.review_note, 'created_at', m.created_at)
      order by (m.status = 'em_analise') desc, m.created_at desc), '[]')
    from public.moto_pilots m
    join public.partners pa on pa.id = m.partner_id
    join public.profiles pf on pf.id = m.partner_id
    where m.city_id = city);
end $$;
revoke all on function public.city_moto_pilots(uuid) from public, anon;
grant execute on function public.city_moto_pilots(uuid) to authenticated;

create function public.city_review_moto_pilot(pilot uuid, decision text, note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  mp public.moto_pilots;
  pa public.partners;
begin
  select * into mp from public.moto_pilots x where x.partner_id = pilot for update;
  if mp.partner_id is null or not app.is_city_admin(mp.city_id) then raise exception 'Só o franqueado da cidade aprova mototaxista'; end if;
  if decision not in ('aprovado', 'recusado', 'suspenso') then raise exception 'Decisão desconhecida'; end if;
  if decision <> 'aprovado' and nullif(trim(coalesce(note, '')), '') is null then raise exception 'Informe o motivo'; end if;
  select * into pa from public.partners x where x.id = pilot for update;
  perform app.as_server();
  update public.moto_pilots set status = decision, review_note = nullif(trim(coalesce(note, '')), ''),
    reviewed_by = (select auth.uid()), reviewed_at = now(), updated_at = now()
  where partner_id = pilot;
  if pa.moto_only then
    update public.partners set status = decision::public.partner_status, review_note = nullif(trim(coalesce(note, '')), '') where id = pilot;
  end if;
  if decision <> 'aprovado' and pa.work_mode = 'moto' then
    perform app.set_partner_offline(pilot);
    if not pa.moto_only then update public.partners set work_mode = 'entregas' where id = pilot; end if;
  end if;
  if decision = 'aprovado' then
    insert into public.user_roles (profile_id, role, city_id, store_id, permissions)
    select pilot, 'parceiro', mp.city_id, null, '{}'
    where not exists (select 1 from public.user_roles r where r.profile_id = pilot and r.role = 'parceiro' and r.city_id = mp.city_id);
  end if;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (mp.city_id, (select auth.uid()), 'moto_pilots', pilot::text, decision, jsonb_build_object('status', mp.status),
          jsonb_build_object('status', decision, 'note', nullif(trim(coalesce(note, '')), '')));
end $$;
revoke all on function public.city_review_moto_pilot(uuid, text, text) from public, anon;
grant execute on function public.city_review_moto_pilot(uuid, text, text) to authenticated;
