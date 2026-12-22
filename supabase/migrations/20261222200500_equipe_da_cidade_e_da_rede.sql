-- Lote 6: equipe da cidade (subgerente com permissão por tela), usuários da rede e padrão de cupom da rede.

-- ---------------------------------------------------------------------------
-- 1) Telas do painel da cidade e quem pode abrir cada uma
-- ---------------------------------------------------------------------------
-- Central e Pedidos são o trabalho de todo mundo da equipe. As outras o franqueado escolhe por pessoa.
create or replace function app.city_screens() returns text[]
language sql immutable set search_path = '' as $$
  select array['mapa', 'saude', 'dashboard', 'relatorios', 'pessoas', 'lojas', 'avisos', 'clientes', 'avaliacoes', 'suporte',
               'caixa', 'repasses', 'notas', 'marketing', 'premios', 'fidelidade', 'pico', 'taxas'];
$$;

-- Franqueado e rede abrem tudo. Operador sem lista abre tudo (como sempre foi).
-- Operador com lista (subgerente) abre só as telas da lista.
create or replace function app.city_can(c uuid, screen text) returns boolean
language sql stable security definer set search_path = '' as $$
  -- Passa primeiro pela regra de equipe da cidade (que já confere o segundo fator quando ele é exigido)
  select app.is_city_staff(c) and (app.is_network_admin() or exists (
    select 1 from public.user_roles r
    where r.profile_id = (select auth.uid()) and r.city_id = c
      and (r.role = 'cidade_admin'
           or (r.role = 'cidade_operador' and (cardinality(r.permissions) = 0 or screen = any (r.permissions))))));
$$;

create or replace function app.require_city_screen(c uuid, screen text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if c is null or not app.is_city_staff(c) then raise exception 'Sem acesso a esta cidade'; end if;
  if not app.city_can(c, screen) then raise exception 'Esta tela não está liberada para você. Fale com o franqueado.'; end if;
end $$;
revoke all on function app.city_screens(), app.city_can(uuid, text), app.require_city_screen(uuid, text) from public, anon;
grant execute on function app.city_screens(), app.city_can(uuid, text), app.require_city_screen(uuid, text) to authenticated;

-- Quem já era operador continua abrindo tudo (a lista antiga não era usada pelo painel)
update public.user_roles set permissions = '{}' where role = 'cidade_operador' and permissions <> '{}';

-- Só as telas que existem entram na lista de um operador da cidade
create or replace function app.user_roles_city_screens() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.role = 'cidade_operador' and not (new.permissions <@ (app.city_screens() || array['central'])) then
    raise exception 'Tela desconhecida na lista de permissões';
  end if;
  return new;
end $$;
create trigger user_roles_city_screens before insert or update of permissions, role on public.user_roles
  for each row execute function app.user_roles_city_screens();

-- ---------------------------------------------------------------------------
-- 2) Convite de operador leva as telas junto
-- ---------------------------------------------------------------------------
alter table public.role_invites
  add column permissions text[] not null default '{}',
  drop constraint role_invites_role_check,
  add constraint role_invites_role_check check (role in ('loja_dono', 'cidade_admin', 'cidade_operador'));

create or replace function app.accept_role_invites()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  k text := app.phone_key(new.phone);
  i public.role_invites;
begin
  if k is null then return new; end if;
  for i in select * from public.role_invites x where x.accepted_at is null and x.phone_key = k for update loop
    if not exists (select 1 from public.user_roles r where r.profile_id = new.id and r.role = i.role
                   and r.city_id = i.city_id and r.store_id is not distinct from i.store_id) then
      insert into public.user_roles (profile_id, role, city_id, store_id, permissions)
      values (new.id, i.role, i.city_id, i.store_id, i.permissions);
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

-- ---------------------------------------------------------------------------
-- 3) Equipe da cidade: o franqueado vê, coloca, muda as telas e tira
-- ---------------------------------------------------------------------------
create or replace function app.clean_city_screens(screens text[]) returns text[]
language plpgsql immutable set search_path = '' as $$
declare
  list text[];
begin
  -- null ou vazio = todas as telas
  if screens is null or cardinality(screens) = 0 then return '{}'; end if;
  if not (screens <@ (app.city_screens() || array['central'])) then raise exception 'Tela desconhecida na lista'; end if;
  select array_agg(distinct s order by s) into list from unnest(screens || array['central']) s;
  return list;
end $$;
revoke all on function app.clean_city_screens(text[]) from public, anon, authenticated;

create or replace function public.city_team(city uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_city_admin(city);
  return jsonb_build_object(
    'screens', to_jsonb(app.city_screens()),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'role_id', r.id, 'profile_id', r.profile_id, 'name', p.full_name, 'phone_end', right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 4),
        'role', r.role, 'screens', to_jsonb(r.permissions), 'me', r.profile_id = (select auth.uid()), 'since', r.created_at)
        order by (r.role = 'cidade_admin') desc, p.full_name, r.created_at)
      from public.user_roles r join public.profiles p on p.id = r.profile_id
      where r.city_id = city_team.city and r.role in ('cidade_admin', 'cidade_operador')), '[]'::jsonb),
    'invites', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.person_name, 'phone_end', right(i.phone_key, 4),
        'screens', to_jsonb(i.permissions), 'created_at', i.created_at) order by i.created_at desc)
      from public.role_invites i
      where i.city_id = city_team.city and i.role = 'cidade_operador' and i.accepted_at is null), '[]'::jsonb));
end $$;

-- Coloca a pessoa na equipe pelo telefone. Quem ainda não tem conta fica como convite e entra sozinho no primeiro login.
create or replace function public.city_add_operator(city uuid, phone text, person_name text default null, screens text[] default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  list text[] := app.clean_city_screens(screens);
  k text := app.phone_key(phone);
  r text;
begin
  perform app.require_city_admin(city);
  if exists (select 1 from public.user_roles x join public.profiles p on p.id = x.profile_id
             where x.city_id = city_add_operator.city and x.role = 'cidade_admin' and app.phone_key(p.phone) = k) then
    raise exception 'Essa pessoa já é franqueada desta cidade e abre todas as telas';
  end if;
  r := app.grant_or_invite(phone, person_name, 'cidade_operador', city, null);
  if r = 'ligado' then
    update public.user_roles x set permissions = list
    from public.profiles p
    where p.id = x.profile_id and app.phone_key(p.phone) = k and x.city_id = city_add_operator.city and x.role = 'cidade_operador';
  else
    update public.role_invites i set permissions = list
    where i.phone_key = k and i.city_id = city_add_operator.city and i.role = 'cidade_operador' and i.accepted_at is null;
  end if;
  return r;
end $$;

create or replace function public.city_set_operator_screens(role_id uuid, screens text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.user_roles;
begin
  select * into r from public.user_roles x where x.id = role_id and x.role = 'cidade_operador';
  if r.id is null then raise exception 'Pessoa não encontrada na equipe'; end if;
  perform app.require_city_admin(r.city_id);
  update public.user_roles set permissions = app.clean_city_screens(screens) where id = r.id;
end $$;

create or replace function public.city_remove_operator(role_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.user_roles;
begin
  select * into r from public.user_roles x where x.id = role_id and x.role = 'cidade_operador';
  if r.id is null then raise exception 'Pessoa não encontrada na equipe'; end if;
  perform app.require_city_admin(r.city_id);
  delete from public.user_roles where id = r.id;
end $$;

create or replace function public.city_cancel_operator_invite(invite uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  i public.role_invites;
begin
  select * into i from public.role_invites x where x.id = invite and x.accepted_at is null and x.role = 'cidade_operador';
  if i.id is null then raise exception 'Convite não encontrado'; end if;
  perform app.require_city_admin(i.city_id);
  delete from public.role_invites where id = i.id;
end $$;

-- ---------------------------------------------------------------------------
-- 4) Usuários da rede
-- ---------------------------------------------------------------------------
create or replace function public.network_team() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_network_admin() then raise exception 'Só a rede vê os usuários da rede'; end if;
  return jsonb_build_object(
    'admins', coalesce((
      select jsonb_agg(jsonb_build_object('role_id', r.id, 'name', p.full_name,
        'phone_end', right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 4), 'me', r.profile_id = (select auth.uid()), 'since', r.created_at)
        order by r.created_at)
      from public.user_roles r join public.profiles p on p.id = r.profile_id where r.role = 'rede_admin'), '[]'::jsonb),
    'cities', coalesce((
      select jsonb_agg(jsonb_build_object('city_id', c.id, 'city', c.name,
        'people', (select coalesce(jsonb_agg(jsonb_build_object('role_id', r.id, 'name', p.full_name, 'role', r.role,
                     'phone_end', right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 4), 'screens', to_jsonb(r.permissions))
                     order by (r.role = 'cidade_admin') desc, p.full_name), '[]'::jsonb)
                   from public.user_roles r join public.profiles p on p.id = r.profile_id
                   where r.city_id = c.id and r.role in ('cidade_admin', 'cidade_operador'))) order by c.name)
      from public.cities c), '[]'::jsonb));
end $$;

-- A pessoa precisa já ter entrado no app com o telefone: acesso de rede não fica esperando em convite.
create or replace function public.network_add_admin(phone text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  k text := app.phone_key(phone);
  target public.profiles;
begin
  if not app.is_network_admin() then raise exception 'Só a rede coloca usuários da rede'; end if;
  if k is null then raise exception 'Informe o telefone com DDD'; end if;
  select p.* into target from public.profiles p where app.phone_key(p.phone) = k order by p.created_at limit 1;
  if target.id is null then
    raise exception 'Ninguém entrou no app com esse telefone ainda. Peça para a pessoa entrar uma vez e tente de novo.';
  end if;
  if exists (select 1 from public.user_roles r where r.profile_id = target.id and r.role = 'rede_admin') then
    raise exception 'Essa pessoa já é usuária da rede';
  end if;
  insert into public.user_roles (profile_id, role) values (target.id, 'rede_admin');
  return coalesce(target.full_name, 'Pessoa');
end $$;

create or replace function public.network_remove_admin(role_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.user_roles;
begin
  if not app.is_network_admin() then raise exception 'Só a rede tira usuários da rede'; end if;
  -- Um de cada vez, para nunca tirar os dois últimos ao mesmo tempo
  perform pg_advisory_xact_lock(hashtext('rede:usuarios'));
  select * into r from public.user_roles x where x.id = role_id and x.role = 'rede_admin';
  if r.id is null then raise exception 'Usuário não encontrado'; end if;
  if r.profile_id = (select auth.uid()) then raise exception 'Você não pode tirar o seu próprio acesso. Peça a outro usuário da rede.'; end if;
  if (select count(*) from public.user_roles x where x.role = 'rede_admin') <= 1 then
    raise exception 'A rede precisa de pelo menos um usuário';
  end if;
  delete from public.user_roles where id = r.id;
end $$;

-- A rede também tira um franqueado ou operador de uma cidade
create or replace function public.network_remove_city_member(role_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_network_admin() then raise exception 'Só a rede faz isso'; end if;
  delete from public.user_roles x where x.id = role_id and x.role in ('cidade_admin', 'cidade_operador');
  if not found then raise exception 'Pessoa não encontrada'; end if;
end $$;

-- ---------------------------------------------------------------------------
-- 5) Padrão de cupom da rede: o formulário de cupom da cidade já abre preenchido assim
-- ---------------------------------------------------------------------------
alter table public.network_settings
  add column coupon_default_store_share_bp integer not null default 0 check (coupon_default_store_share_bp between 0 and 10000),
  add column coupon_default_valid_days integer check (coupon_default_valid_days between 1 and 365),
  add column coupon_default_min_order_cents integer not null default 0 check (coupon_default_min_order_cents between 0 and 100000),
  add column coupon_default_usage_limit integer check (coupon_default_usage_limit between 1 and 1000000);

create or replace function public.coupon_defaults() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('store_share_bp', s.coupon_default_store_share_bp, 'valid_days', s.coupon_default_valid_days,
    'min_order_cents', s.coupon_default_min_order_cents, 'usage_limit', s.coupon_default_usage_limit)
  from public.network_settings s
  where (select auth.uid()) is not null;
$$;

create or replace function public.network_save_coupon_defaults(store_share_bp integer, valid_days integer, min_order_cents integer, usage_limit integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_network_admin() then raise exception 'Só a rede muda as configurações da rede'; end if;
  if store_share_bp is null or store_share_bp < 0 or store_share_bp > 10000 then raise exception 'A parte da loja vai de 0 a 100%%'; end if;
  if valid_days is not null and (valid_days < 1 or valid_days > 365) then raise exception 'A validade vai de 1 a 365 dias'; end if;
  if min_order_cents is null or min_order_cents < 0 or min_order_cents > 100000 then raise exception 'Pedido mínimo inválido'; end if;
  if usage_limit is not null and (usage_limit < 1 or usage_limit > 1000000) then raise exception 'Limite de usos inválido'; end if;
  update public.network_settings set coupon_default_store_share_bp = store_share_bp, coupon_default_valid_days = valid_days,
    coupon_default_min_order_cents = min_order_cents, coupon_default_usage_limit = usage_limit,
    updated_at = now(), updated_by = (select auth.uid())
  where id;
end $$;

do $$
declare
  f text;
begin
  foreach f in array array['city_team(uuid)', 'city_add_operator(uuid, text, text, text[])', 'city_set_operator_screens(uuid, text[])',
    'city_remove_operator(uuid)', 'city_cancel_operator_invite(uuid)', 'network_team()', 'network_add_admin(text)',
    'network_remove_admin(uuid)', 'network_remove_city_member(uuid)', 'coupon_defaults()',
    'network_save_coupon_defaults(integer, integer, integer, integer)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on function app.user_roles_city_screens() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6) As telas de dinheiro, números, clientes e marketing passam a pedir a permissão da tela no banco
-- ---------------------------------------------------------------------------
-- tela: caixa
CREATE OR REPLACE FUNCTION public.city_cash_day(city uuid, day date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  d date := coalesce(day, app.sp_day(now()));
begin
  perform app.require_city_screen(city, 'caixa');
  return jsonb_build_object(
    'day', d,
    'today', app.sp_day(now()),
    'can_adjust', app.is_city_admin(city),
    'pix_key', (select s.pix_key from public.city_cash_settings s where s.city_id = city),
    'pix_holder', (select s.pix_holder from public.city_cash_settings s where s.city_id = city),
    'note', (select n.note from public.cash_day_notes n where n.city_id = city and n.day = d),
    'older_open', (select jsonb_build_object('orders', count(*), 'cents', coalesce(sum(-w.amount_cents - coalesce(c.returned_cents, 0)), 0),
                          'last_day', max(app.sp_day(w.created_at)))
      from public.wallet_entries w left join public.cash_checks c on c.order_id = w.order_id
      where w.city_id = city and w.owner_type = 'parceiro' and w.kind = 'dinheiro_recebido'
        and app.sp_day(w.created_at) < d and w.created_at > now() - interval '30 days'
        and coalesce(c.status, 'aguardando') in ('aguardando', 'problema')
        and not app.partner_week_locked(w.owner_id, w.week)),
    'partners', (select coalesce(jsonb_agg(x order by x.name), '[]') from (
      select pa.id, coalesce(pf.full_name, 'Entregador') as name, app.mask_phone(pf.phone) as phone,
             sum(-w.amount_cents)::int as received_cents,
             sum(coalesce(c.returned_cents, 0))::int as returned_cents,
             bool_or(app.partner_week_locked(pa.id, w.week)) as locked,
             max(c.messaged_at) as messaged_at,
             jsonb_agg(jsonb_build_object('id', w.order_id, 'number', o.number, 'store_name', s.name, 'total_cents', -w.amount_cents,
                       'change_for_cents', o.change_for_cents, 'at', w.created_at, 'status', coalesce(c.status, 'aguardando'),
                       'returned_cents', coalesce(c.returned_cents, 0), 'note', c.note) order by w.created_at) as orders
      from public.wallet_entries w
      join public.partners pa on pa.id = w.owner_id
      join public.profiles pf on pf.id = pa.id
      left join public.orders o on o.id = w.order_id
      left join public.stores s on s.id = o.store_id
      left join public.cash_checks c on c.order_id = w.order_id
      where w.city_id = city and w.owner_type = 'parceiro' and w.kind = 'dinheiro_recebido' and app.sp_day(w.created_at) = d
      group by pa.id, pf.full_name, pf.phone) x));
end $function$;

-- tela: caixa
CREATE OR REPLACE FUNCTION public.city_cash_messaged(city uuid, partner uuid, day date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  n int;
begin
  perform app.require_city_screen(city, 'caixa');
  insert into public.cash_checks (order_id, city_id, partner_id, expected_cents, messaged_at)
  select w.order_id, w.city_id, w.owner_id, -w.amount_cents, now()
  from public.wallet_entries w left join public.cash_checks c on c.order_id = w.order_id
  where w.city_id = city and w.owner_type = 'parceiro' and w.owner_id = partner and w.kind = 'dinheiro_recebido'
    and app.sp_day(w.created_at) = day and coalesce(c.status, 'aguardando') in ('aguardando', 'parcial', 'problema')
  on conflict on constraint cash_checks_pkey do update set messaged_at = now();
  get diagnostics n = row_count;
  return n;
end $function$;

-- tela: caixa
CREATE OR REPLACE FUNCTION public.city_check_cash(order_id uuid, status text, returned_cents integer DEFAULT NULL::integer, note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  e public.wallet_entries;
  got int;
  before public.cash_checks;
  after public.cash_checks;
begin
  select * into e from public.wallet_entries w
  where w.order_id = city_check_cash.order_id and w.owner_type = 'parceiro' and w.kind = 'dinheiro_recebido';
  if e.id is null then raise exception 'Este pedido não tem dinheiro com entregador'; end if;
  perform app.require_city_screen(e.city_id, 'caixa');
  if status not in ('aguardando', 'entregou', 'parcial', 'problema') then raise exception 'Situação inválida'; end if;
  if app.partner_week_locked(e.owner_id, e.week) then raise exception 'O repasse desta semana já foi fechado para este entregador'; end if;

  got := case status when 'entregou' then -e.amount_cents when 'parcial' then coalesce(returned_cents, 0) else 0 end;
  if status = 'parcial' and (got <= 0 or got >= -e.amount_cents) then
    raise exception 'No parcial, o valor devolvido precisa ser maior que zero e menor que o total do pedido';
  end if;

  select * into before from public.cash_checks c where c.order_id = e.order_id;
  insert into public.cash_checks (order_id, city_id, partner_id, expected_cents, returned_cents, status, note, checked_by)
  values (e.order_id, e.city_id, e.owner_id, -e.amount_cents, got, status, nullif(trim(note), ''), (select auth.uid()))
  on conflict on constraint cash_checks_pkey do update
    set expected_cents = excluded.expected_cents, returned_cents = excluded.returned_cents, status = excluded.status,
        note = excluded.note, checked_by = excluded.checked_by, updated_at = now()
  returning * into after;

  -- O que foi devolvido deixa de ser descontado no repasse da semana
  delete from public.wallet_entries w where w.owner_type = 'parceiro' and w.owner_id = e.owner_id
    and w.kind = 'dinheiro_entregue' and w.ref = 'caixa:' || e.order_id;
  if got > 0 then
    insert into public.wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, order_id, week, ref)
    values (e.city_id, 'parceiro', e.owner_id, 'dinheiro_entregue', got, e.order_id, e.week, 'caixa:' || e.order_id);
  end if;

  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (e.city_id, (select auth.uid()), 'cash_checks', e.order_id::text, 'conferencia_caixa', to_jsonb(before), to_jsonb(after));
  return to_jsonb(after);
end $function$;

-- tela: caixa
CREATE OR REPLACE FUNCTION public.city_check_cash_all(city uuid, partner uuid, day date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o uuid;
  n int := 0;
begin
  perform app.require_city_screen(city, 'caixa');
  for o in select w.order_id from public.wallet_entries w
           left join public.cash_checks c on c.order_id = w.order_id
           where w.city_id = city and w.owner_type = 'parceiro' and w.owner_id = partner and w.kind = 'dinheiro_recebido'
             and app.sp_day(w.created_at) = day and coalesce(c.status, 'aguardando') = 'aguardando' loop
    perform public.city_check_cash(o, 'entregou');
    n := n + 1;
  end loop;
  return n;
end $function$;

-- tela: caixa
CREATE OR REPLACE FUNCTION public.city_set_cash_note(city uuid, day date, note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform app.require_city_screen(city, 'caixa');
  if nullif(trim(note), '') is null then
    delete from public.cash_day_notes n where n.city_id = city and n.day = city_set_cash_note.day;
  else
    insert into public.cash_day_notes (city_id, day, note, updated_by) values (city, day, left(trim(note), 2000), (select auth.uid()))
    on conflict on constraint cash_day_notes_pkey do update set note = excluded.note, updated_by = excluded.updated_by, updated_at = now();
  end if;
end $function$;

-- tela: caixa
CREATE OR REPLACE FUNCTION public.city_adjustments(city uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform app.require_city_screen(city, 'caixa');
  return jsonb_build_object(
    'can_adjust', app.is_city_admin(city),
    'this_week', app.week_of(now()),
    'partners', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(pf.full_name, 'Entregador')) order by pf.full_name), '[]')
      from public.partners p join public.profiles pf on pf.id = p.id where p.city_id = city and p.status = 'aprovado'),
    'items', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from (
      select a.id, a.partner_id, coalesce(pf.full_name, 'Entregador') as partner_name, a.kind, a.total_cents, a.installments,
             a.first_week, a.note, a.created_at, a.canceled_at,
             (select coalesce(jsonb_agg(jsonb_build_object('week', w.week, 'amount_cents', abs(w.amount_cents),
                       'closed', app.partner_week_locked(a.partner_id, w.week)) order by w.week), '[]')
              from public.wallet_entries w where w.owner_type = 'parceiro' and w.owner_id = a.partner_id and w.kind = a.kind
                and w.ref like 'ajuste:' || a.id || ':%') as parcels
      from public.partner_adjustments a join public.profiles pf on pf.id = a.partner_id
      where a.city_id = city and a.created_at > now() - interval '120 days') x));
end $function$;

-- tela: repasses
CREATE OR REPLACE FUNCTION public.city_payouts(city uuid, week date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  wk date := coalesce(app.week_of(week::timestamp at time zone 'America/Sao_Paulo'), app.week_of(now()) - 7);
begin
  perform app.require_city_screen(city, 'repasses');
  perform app.close_week(city, wk);
  return jsonb_build_object(
    'week', wk,
    'week_end', wk + 6,
    'can_pay', app.is_city_admin(city),
    'stores', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', s.name, 'pix_key', s.pix_key, 'amount_cents', p.amount_cents,
        'status', p.status, 'paid_at', p.paid_at, 'details', p.details, 'payout_frequency', s.payout_frequency,
        'period_start', p.week, 'period_end', p.period_end) order by s.name), '[]')
      from public.payouts p join public.stores s on s.id = p.owner_id
      where p.city_id = city and p.owner_type = 'loja' and p.period_end between wk and wk + 6),
    'partners', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(pf.full_name, 'Entregador'), 'pix_key', pa.pix_key,
        'amount_cents', p.amount_cents, 'status', p.status, 'paid_at', p.paid_at, 'details', p.details) order by pf.full_name), '[]')
      from public.payouts p join public.partners pa on pa.id = p.owner_id join public.profiles pf on pf.id = pa.id
      where p.city_id = city and p.owner_type = 'parceiro' and p.week = wk),
    'commission_cents', (select coalesce(sum(o.commission_cents), 0) from public.orders o
      where o.city_id = city and o.status = 'entregue' and app.week_of(app.status_at(o.id, 'entregue')) = wk));
end $function$;

-- tela: repasses
CREATE OR REPLACE FUNCTION public.city_store_charges(city uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare today date := app.sp_day(now());
begin
  if not app.city_can(city, 'repasses') then raise exception 'Sem permissão nesta cidade'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'store_id', s.id, 'store', s.name, 'week', p.week, 'period_end', p.period_end, 'frequency', s.payout_frequency,
      'amount_cents', -p.amount_cents, 'status', p.status, 'due_date', p.due_date, 'paid_at', p.paid_at, 'warned_at', p.warned_at,
      'state', case when p.status = 'recebido' then 'recebida' when p.due_date < today then 'vencida' else 'em_aberto' end,
      'store_blocked', s.billing_blocked_at is not null) order by p.due_date desc, s.name), '[]')
    from public.payouts p join public.stores s on s.id = p.owner_id
    where p.city_id = city and p.owner_type = 'loja' and p.amount_cents < 0 and p.status <> 'pago'
      and p.week >= today - 180);
end $function$;

-- tela: notas
CREATE OR REPLACE FUNCTION public.city_invoices_month(city uuid, month date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m date := date_trunc('month', coalesce(month, app.sp_day(now())))::date;
  m_end date := (m + interval '1 month' - interval '1 day')::date;
begin
  perform app.require_city_screen(city, 'notas');
  return jsonb_build_object(
    'month', m,
    'month_end', m_end,
    'this_month', date_trunc('month', app.sp_day(now()))::date,
    'can_mark', app.is_city_admin(city),
    'city_name', (select c.name from public.cities c where c.id = city),
    'stores', (select coalesce(jsonb_agg(x order by x.name), '[]') from (
      select s.id, s.name, count(o.id)::int as orders,
             coalesce(sum(o.subtotal_cents), 0)::int as sales_cents,
             coalesce(sum(o.commission_cents), 0)::int as commission_cents,
             (select k.issued_at from public.store_invoice_marks k where k.store_id = s.id and k.month = m) as issued_at
      from public.stores s
      left join public.orders o on o.store_id = s.id and o.status = 'entregue'
        and app.sp_day(app.status_at(o.id, 'entregue')) between m and m_end
      where s.city_id = city
      group by s.id, s.name
      having count(o.id) > 0 or exists (select 1 from public.store_invoice_marks k where k.store_id = s.id and k.month = m)) x));
end $function$;

-- tela: relatorios
CREATE OR REPLACE FUNCTION public.city_reports(city uuid, from_day date, to_day date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  t0 timestamptz := (from_day::timestamp at time zone 'America/Sao_Paulo');
  t1 timestamptz := ((to_day + 1)::timestamp at time zone 'America/Sao_Paulo');
begin
  if not app.city_can(city, 'relatorios') then raise exception 'Sem permissão nesta cidade'; end if;
  if from_day is null or to_day is null or to_day < from_day then raise exception 'Período inválido'; end if;
  if to_day - from_day > 92 then raise exception 'Escolha um período de até 3 meses'; end if;

  return (
    with o as materialized (
      select o.*, (o.created_at at time zone 'America/Sao_Paulo')::date as day, app.is_sale(o.status) as sale,
        o.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado') as lost
      from public.orders o
      where o.city_id = city and o.created_at >= t0 and o.created_at < t1
    ),
    ev as materialized (
      select e.order_id,
        min(e.at) filter (where e.status = 'aceito') as accepted_at,
        min(e.at) filter (where e.status = 'pronto') as ready_at,
        min(e.at) filter (where e.status = 'coletado') as picked_at,
        min(e.at) filter (where e.status = 'entregue') as delivered_at
      from public.order_events e join o on o.id = e.order_id
      group by e.order_id
    ),
    t as (
      select o.id, o.day, o.store_id, o.partner_id, o.type,
        extract(epoch from (ev.ready_at - ev.accepted_at)) / 60 as prep_min,
        extract(epoch from (ev.delivered_at - ev.picked_at)) / 60 as route_min,
        extract(epoch from (ev.delivered_at - o.created_at)) / 60 as total_min
      from o join ev on ev.order_id = o.id
      where o.status = 'entregue'
    )
    select jsonb_build_object(
      'from_day', from_day, 'to_day', to_day,
      'totals', (select jsonb_build_object(
          'orders', count(*) filter (where sale), 'sold_cents', coalesce(sum(total_cents) filter (where sale), 0),
          'commission_cents', coalesce(sum(commission_cents) filter (where sale), 0),
          'delivery_fee_cents', coalesce(sum(delivery_fee_cents) filter (where sale), 0),
          'discount_cents', coalesce(sum(discount_cents) filter (where sale), 0),
          'lost', count(*) filter (where lost), 'lost_cents', coalesce(sum(total_cents) filter (where lost), 0),
          'avg_prep_min', (select round(avg(prep_min)::numeric, 1) from t),
          'avg_route_min', (select round(avg(route_min)::numeric, 1) from t where type = 'entrega'),
          'avg_total_min', (select round(avg(total_min)::numeric, 1) from t)) from o),
      'days', (select coalesce(jsonb_agg(d order by d.day), '[]') from (
          select o.day, count(*) filter (where sale) as orders, coalesce(sum(total_cents) filter (where sale), 0) as sold_cents,
            coalesce(sum(commission_cents) filter (where sale), 0) as commission_cents,
            coalesce(sum(delivery_fee_cents) filter (where sale), 0) as delivery_fee_cents,
            coalesce(sum(discount_cents) filter (where sale), 0) as discount_cents,
            count(*) filter (where lost) as lost,
            (select round(avg(total_min)::numeric, 1) from t where t.day = o.day) as avg_total_min
          from o group by o.day) d),
      'stores', (select coalesce(jsonb_agg(d order by d.sold_cents desc, d.name), '[]') from (
          select s.id, s.name, count(*) filter (where sale) as orders, coalesce(sum(o.total_cents) filter (where sale), 0) as sold_cents,
            coalesce(sum(o.subtotal_cents) filter (where sale), 0) as subtotal_cents,
            coalesce(sum(o.commission_cents) filter (where sale), 0) as commission_cents,
            coalesce(sum(o.discount_store_cents) filter (where sale), 0) as discount_store_cents,
            count(*) filter (where o.status in ('cancelado_loja', 'recusado')) as lost_by_store,
            count(*) filter (where o.status in ('cancelado_cliente', 'cancelado_sistema')) as lost_other,
            (select round(avg(prep_min)::numeric, 1) from t where t.store_id = s.id) as avg_prep_min
          from o join public.stores s on s.id = o.store_id group by s.id, s.name) d),
      'missed', (select coalesce(jsonb_agg(d order by d.missed desc, d.missed_cents desc, d.name), '[]') from (
          select s.id, s.name,
            count(*) filter (where o.status = 'cancelado_sistema' and o.cancel_reason = 'A loja não aceitou a tempo') as missed,
            coalesce(sum(o.total_cents) filter (where o.status = 'cancelado_sistema' and o.cancel_reason = 'A loja não aceitou a tempo'), 0) as missed_cents,
            count(*) filter (where o.status not in ('criado', 'aguardando_pagamento', 'agendado')
                               and coalesce(o.cancel_reason, '') not like 'Pagamento%') as received
          from o join public.stores s on s.id = o.store_id group by s.id, s.name) d where d.missed > 0),
      'cancellations', (select coalesce(jsonb_agg(d order by d.orders desc, d.reason), '[]') from (
          select o.status, coalesce(nullif(trim(o.cancel_reason), ''), 'Sem motivo informado') as reason,
            count(*) as orders, coalesce(sum(o.total_cents), 0) as lost_cents,
            coalesce(sum(o.unattended_fee_cents), 0) as unattended_fee_cents
          from o where lost group by 1, 2) d),
      'partners', (select coalesce(jsonb_agg(d order by d.deliveries desc, d.name), '[]') from (
          select p.id, coalesce(pf.full_name, 'Entregador') as name, count(*) as deliveries,
            coalesce(sum(coalesce(o.partner_amount_cents, 0) + o.partner_bonus_cents), 0) as paid_cents,
            round(sum(coalesce(o.partner_km, 0)), 1) as km,
            (select round(avg(route_min)::numeric, 1) from t where t.partner_id = p.id) as avg_route_min
          from o join public.partners p on p.id = o.partner_id join public.profiles pf on pf.id = p.id
          where o.status = 'entregue' group by p.id, pf.full_name) d),
      'coupons', (select coalesce(jsonb_agg(d order by d.orders desc, d.code), '[]') from (
          select c.code, c.title, c.store_id is not null as store_coupon, count(*) as orders,
            coalesce(sum(o.discount_cents), 0) as discount_cents,
            coalesce(sum(o.discount_store_cents), 0) as discount_store_cents,
            coalesce(sum(o.total_cents), 0) as sold_cents
          from o join public.coupons c on c.id = o.coupon_id where sale group by c.id, c.code, c.title, c.store_id) d),
      'products', (select coalesce(jsonb_agg(d order by d.quantity desc, d.name), '[]') from (
          select coalesce(i.product_snapshot->>'name', 'Produto') as name, s.name as store,
            sum(i.quantity) as quantity, coalesce(sum(i.total_cents), 0) as total_cents
          from o join public.order_items i on i.order_id = o.id join public.stores s on s.id = o.store_id
          where sale group by 1, 2 order by 3 desc limit 200) d),
      'payments', (select coalesce(jsonb_agg(d order by d.sold_cents desc), '[]') from (
          select o.payment_method as method, o.source, count(*) as orders, coalesce(sum(o.total_cents), 0) as sold_cents
          from o where sale group by 1, 2) d)
    )
  );
end $function$;

-- tela: clientes
CREATE OR REPLACE FUNCTION public.city_customers(city uuid, search text DEFAULT NULL::text, filter text DEFAULT 'todos'::text, page integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  result jsonb;
  q text := nullif(trim(coalesce(search, '')), '');
begin
  if not app.city_can(city, 'clientes') then raise exception 'Sem acesso a esta cidade'; end if;
  with base as (
    select p.id, p.full_name, p.phone, p.created_at,
           count(o.id) filter (where o.status = 'entregue')::int as orders,
           coalesce(sum(o.total_cents) filter (where o.status = 'entregue'), 0)::int as spent_cents,
           max(o.created_at) filter (where o.status = 'entregue') as last_order_at,
           count(o.id) filter (where o.status::text like 'cancelado%')::int as cancelled
    from public.profiles p
    left join public.orders o on o.customer_id = p.id and o.city_id = city
    -- Quem já pediu na cidade entra sempre; quem só se cadastrou entra se não for da equipe (loja, entregador, cidade)
    where o.id is not null
       or (p.city_id = city and not exists (select 1 from public.user_roles r where r.profile_id = p.id and r.role <> 'cliente'))
    group by p.id
  ), filtered as (
    select * from base b
    where (q is null or b.full_name ilike '%' || q || '%' or b.phone ilike '%' || regexp_replace(q, '\D', '', 'g') || '%' and regexp_replace(q, '\D', '', 'g') <> '')
      and case filter
        when 'sem_pedido' then b.orders = 0
        when 'novos' then b.created_at >= now() - interval '30 days'
        when 'sumidos' then b.orders > 0 and b.last_order_at < now() - interval '30 days'
        when 'fieis' then b.orders >= 5
        else true end
  )
  select jsonb_build_object(
    'total', (select count(*) from filtered),
    'counts', (select jsonb_build_object(
        'todos', count(*), 'sem_pedido', count(*) filter (where orders = 0),
        'novos', count(*) filter (where created_at >= now() - interval '30 days'),
        'sumidos', count(*) filter (where orders > 0 and last_order_at < now() - interval '30 days'),
        'fieis', count(*) filter (where orders >= 5)) from base),
    'rows', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from (
        select f.id, f.full_name, app.mask_phone(f.phone) as phone, f.created_at, f.orders, f.spent_cents, f.last_order_at, f.cancelled
        from filtered f order by f.last_order_at desc nulls last, f.created_at desc
        limit 50 offset greatest(page, 0) * 50) t)
  ) into result;
  return result;
end $function$;

-- tela: marketing
CREATE OR REPLACE FUNCTION public.city_marketing(city uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  since timestamptz := now() - interval '30 days';
begin
  perform app.require_city_screen(city, 'marketing');
  return jsonb_build_object(
    'coupons', (select coalesce(jsonb_agg(x order by x.active desc, x.created_at desc), '[]') from (
      select c.id, c.code, c.title, c.type, c.value, c.rules, c.valid_from, c.valid_to, c.usage_limit, c.active, c.created_at,
             c.store_id, s.name as store_name, c.store_share_bp,
             (select count(*) from public.orders o where o.coupon_id = c.id and app.is_sale(o.status)) as uses,
             (select coalesce(sum(o.discount_cents), 0) from public.orders o where o.coupon_id = c.id and app.is_sale(o.status)) as discount_cents,
             (select coalesce(sum(o.discount_store_cents), 0) from public.orders o where o.coupon_id = c.id and app.is_sale(o.status)) as discount_store_cents,
             (select coalesce(sum(o.total_cents), 0) from public.orders o where o.coupon_id = c.id and app.is_sale(o.status)) as sales_cents
      from public.coupons c left join public.stores s on s.id = c.store_id
      where c.city_id = city and c.profile_id is null) x),
    'banners', (select coalesce(jsonb_agg(to_jsonb(b) || jsonb_build_object('store_name', s.name) order by b.active desc, b.position), '[]')
      from public.banners b left join public.stores s on s.id = b.store_id where b.city_id = city),
    'campaigns', (select coalesce(jsonb_agg(x order by x.created_at), '[]') from (
      select c.id, c.title, c.trigger, c.channel, c.message, c.coupon_id, cp.code as coupon_code, c.schedule, c.active, c.last_run_at, c.created_at,
             (select count(*) from public.campaign_sends s where s.campaign_id = c.id and s.created_at > since) as sent_30d,
             (select count(*) from public.campaign_sends s where s.campaign_id = c.id and s.status = 'pendente') as pending,
             (select count(distinct o.id) from public.campaign_sends s join public.orders o on o.customer_id = s.profile_id
                and o.created_at between s.created_at and s.created_at + interval '48 hours' and app.is_sale(o.status)
              where s.campaign_id = c.id and s.created_at > since) as orders_48h
      from public.campaigns c left join public.coupons cp on cp.id = c.coupon_id where c.city_id = city) x),
    'audience', (select count(*) from public.profiles p where p.city_id = city and p.marketing_consent),
    'audience_email', (select count(*) from public.profiles p where p.city_id = city and p.marketing_email_consent and p.email is not null),
    'stores', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'cashback_bp', s.cashback_bp) order by s.name), '[]')
      from public.stores s where s.city_id = city and s.status = 'ativa'),
    'cashback', jsonb_build_object(
      'given_30d', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w where w.city_id = city and w.owner_type = 'cliente'
        and w.kind in ('cashback', 'indicacao', 'indicacao_boas_vindas') and w.created_at > since),
      'used_30d', (select coalesce(-sum(w.amount_cents), 0) from public.wallet_entries w where w.city_id = city and w.owner_type = 'cliente'
        and w.kind in ('cashback_usado') and w.created_at > since)
        - (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w where w.city_id = city and w.owner_type = 'cliente'
        and w.kind = 'cashback_devolvido' and w.created_at > since),
      'open_balance', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w where w.city_id = city and w.owner_type = 'cliente')),
    'referral', jsonb_build_object(
      'reward_cents', app.city_rule(city, 'referral_reward_cents', 1000),
      'friend_cents', app.city_rule(city, 'referral_friend_cents', 1000),
      'signups_30d', (select count(*) from public.wallet_entries w where w.city_id = city and w.kind = 'indicacao_boas_vindas' and w.created_at > since),
      'converted_30d', (select count(*) from public.wallet_entries w where w.city_id = city and w.kind = 'indicacao' and w.created_at > since)),
    'is_admin', app.is_city_admin(city));
end $function$;

-- tela: premios
CREATE OR REPLACE FUNCTION public.city_prizes(city uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  w public.city_wheels;
begin
  perform app.require_city_screen(city, 'premios');
  select * into w from public.city_wheels where city_id = city_prizes.city;
  return jsonb_build_object(
    'is_admin', app.is_city_admin(city),
    'wheel', jsonb_build_object('active', coalesce(w.active, false), 'open', app.wheel_open(city),
      'starts_at', w.starts_at, 'ends_at', w.ends_at, 'min_order_cents', coalesce(w.min_order_cents, 0),
      'prize_valid_days', coalesce(w.prize_valid_days, 7)),
    'prizes', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'label', p.label, 'kind', p.kind, 'value', p.value,
        'weight', p.weight, 'min_order_cents', p.min_order_cents, 'max_discount_cents', p.max_discount_cents, 'active', p.active,
        'won', (select count(*) from public.wheel_spins s where s.prize_id = p.id)) order by p.created_at, p.id), '[]')
      from public.wheel_prizes p where p.city_id = city_prizes.city),
    'wheel_stats', (select jsonb_build_object(
        'earned', count(*), 'spun', count(*) filter (where s.spun_at is not null),
        'coupons', count(s.coupon_id),
        'coupons_used', (select count(distinct o.coupon_id) from public.orders o
                         join public.wheel_spins s2 on s2.coupon_id = o.coupon_id
                         where s2.city_id = city_prizes.city and s2.earned_at > now() - interval '30 days' and app.is_sale(o.status)),
        'discount_cents', (select coalesce(sum(o.discount_cents), 0) from public.orders o
                           join public.wheel_spins s2 on s2.coupon_id = o.coupon_id
                           where s2.city_id = city_prizes.city and s2.earned_at > now() - interval '30 days' and app.is_sale(o.status)))
      from public.wheel_spins s where s.city_id = city_prizes.city and s.earned_at > now() - interval '30 days'),
    'raffles', (select coalesce(jsonb_agg(x.j order by x.created_at desc), '[]') from (
      select f.created_at, jsonb_build_object('id', f.id, 'title', f.title, 'prize', f.prize, 'starts_at', f.starts_at,
        'ends_at', f.ends_at, 'draw_at', f.draw_at, 'min_order_cents', f.min_order_cents, 'claim_days', f.claim_days,
        'status', f.status, 'drawn_at', f.drawn_at,
        'tickets', (select count(*) from public.raffle_tickets t where t.raffle_id = f.id),
        'participants', (select count(distinct t.customer_id) from public.raffle_tickets t where t.raffle_id = f.id),
        'draws', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'position', d.position, 'number', t.number,
            'customer_name', pr.full_name, 'order_number', o.number, 'status', d.status, 'drawn_at', d.drawn_at,
            'claim_until', d.claim_until, 'tickets_count', d.tickets_count) order by d.position), '[]')
          from public.raffle_draws d
          join public.raffle_tickets t on t.id = d.ticket_id
          join public.orders o on o.id = t.order_id
          join public.profiles pr on pr.id = d.customer_id
          where d.raffle_id = f.id)) as j
      from public.raffles f where f.city_id = city_prizes.city
      order by f.created_at desc limit 50) x));
end $function$;

-- tela: taxas
CREATE OR REPLACE FUNCTION public.city_store_fees(city uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform app.require_city_screen(city, 'taxas');
  return (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'commission_bp', s.commission_bp,
      'launched_commission_bp', s.launched_commission_bp, 'unattended_fee_cents', s.unattended_fee_cents,
      'payout_frequency', s.payout_frequency, 'free_delivery_paid_by', s.free_delivery_paid_by,
      'free_delivery_above_cents', s.free_delivery_above_cents, 'status', s.status) order by s.name), '[]'::jsonb)
    from public.stores s where s.city_id = city);
end $function$;

-- tela: saude
CREATE OR REPLACE FUNCTION public.city_health(city uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not app.city_can(city, 'saude') then raise exception 'Sem permissão nesta cidade'; end if;
  return jsonb_build_object(
    'checked_at', now(),
    -- Comanda esperando impressão há mais de 5 minutos: impressora desligada ou programa fechado
    'printers', (select coalesce(jsonb_agg(d order by d.since), '[]') from (
        select s.id as store_id, s.name as store, count(*) as jobs, min(j.created_at) as since
        from public.print_jobs j join public.stores s on s.id = j.store_id
        where j.city_id = city and j.printed_at is null
          and j.created_at < now() - interval '5 minutes' and j.created_at > now() - interval '24 hours'
        group by s.id, s.name) d),
    -- Pedido esperando a loja aceitar há mais de 3 minutos: som desligado ou painel fechado
    'stores', (select coalesce(jsonb_agg(d order by d.since), '[]') from (
        select s.id as store_id, s.name as store, count(*) as orders, min(app.status_at(o.id, 'enviado_loja')) as since
        from public.orders o join public.stores s on s.id = o.store_id
        where o.city_id = city and o.status = 'enviado_loja'
          and app.status_at(o.id, 'enviado_loja') < now() - interval '3 minutes'
        group by s.id, s.name) d),
    -- Reembolso que falhou, ou que está na fila há mais de 30 minutos, ou esperando aprovação há mais de 2 horas
    'refunds', (select coalesce(jsonb_agg(d order by d.since), '[]') from (
        select r.id, o.id as order_id, o.number, s.name as store, r.amount_cents, r.status, r.reason, r.created_at as since
        from public.refunds r join public.payments p on p.id = r.payment_id
        join public.orders o on o.id = p.order_id join public.stores s on s.id = o.store_id
        where o.city_id = city and (r.status = 'falhou'
          or (r.status = 'pendente' and r.created_at < now() - interval '30 minutes')
          or (r.status = 'aguardando_aprovacao' and r.created_at < now() - interval '2 hours'))) d),
    -- Pagamento confirmado em pedido cancelado e sem nenhuma devolução registrada
    'payments', (select coalesce(jsonb_agg(d order by d.since), '[]') from (
        select o.id as order_id, o.number, s.name as store, p.amount_cents, o.updated_at as since
        from public.payments p join public.orders o on o.id = p.order_id join public.stores s on s.id = o.store_id
        where o.city_id = city and p.status = 'confirmado' and p.method in ('pix_online', 'cartao_online') and p.amount_cents > 0
          and o.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado')
          and not exists (select 1 from public.refunds r where r.payment_id = p.id)) d),
    -- Pedido pronto sem entregador há mais de 10 minutos
    'dispatch', (select coalesce(jsonb_agg(d order by d.since), '[]') from (
        select o.id as order_id, o.number, s.name as store, app.status_at(o.id, 'pronto') as since
        from public.orders o join public.stores s on s.id = o.store_id
        where o.city_id = city and o.type = 'entrega' and o.status = 'pronto' and o.partner_id is null and not o.own_delivery
          and app.status_at(o.id, 'pronto') < now() - interval '10 minutes') d),
    -- Mensagens (WhatsApp, e-mail) que deram erro nas últimas 24 horas
    'messages', (select count(*) from public.campaign_sends m
        where m.city_id = city and m.status = 'falhou' and m.created_at > now() - interval '24 hours'),
    'online_partners', (select count(*) from public.partners pa where pa.city_id = city and pa.online)
  );
end $function$;

-- tela: mapa
CREATE OR REPLACE FUNCTION public.city_map(city uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not app.city_can(city, 'mapa') then raise exception 'Sem permissão nesta cidade'; end if;
  return jsonb_build_object(
    'center', app.city_center(city),
    'stores', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'lat', app.lat(s.location), 'lng', app.lng(s.location),
        'open', app.store_open_now(s.id)) order by s.name), '[]')
      from public.stores s where s.city_id = city and s.status = 'ativa' and s.location is not null),
    'partners', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(pf.full_name, 'Entregador'),
        'lat', app.lat(p.position), 'lng', app.lng(p.position), 'online', p.online, 'updated_at', p.position_updated_at,
        'active_orders', app.partner_active_orders(p.id), 'on_shift', app.partner_on_shift(p.id, city)) order by pf.full_name), '[]')
      from public.partners p join public.profiles pf on pf.id = p.id
      where p.city_id = city and p.status = 'aprovado' and p.position is not null
        and (p.online or app.partner_active_orders(p.id) > 0)),
    'orders', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'number', o.number, 'status', o.status, 'store', s.name,
        'partner_id', o.partner_id, 'lat', app.lat(app.order_destination(o)), 'lng', app.lng(app.order_destination(o)),
        'waiting_partner', o.partner_id is null and o.dispatch_started_at is not null) order by o.number), '[]')
      from public.orders o join public.stores s on s.id = o.store_id
      where o.city_id = city and o.type = 'entrega' and o.status in ('aceito', 'em_preparo', 'pronto', 'coletado')
        and app.order_destination(o) is not null));
end $function$;

-- tela: pico
CREATE OR REPLACE FUNCTION public.city_peak(city uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare w public.peak_windows;
begin
  if not app.city_can(city, 'pico') then raise exception 'Sem permissão nesta cidade'; end if;
  w := app.peak_now(city);
  return jsonb_build_object(
    'bonus_enabled', app.city_rule(city, 'peak_bonus_enabled', 0) = 1,
    'bonus_cents', greatest(app.city_rule(city, 'peak_bonus_cents', 100), 0)::int,
    'now', case when w.id is null then null else jsonb_build_object('id', w.id, 'end_time', w.end_time, 'max_partners', w.max_partners) end,
    'windows', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'weekday', p.weekday, 'start_time', p.start_time, 'end_time', p.end_time, 'max_partners', p.max_partners) order by p.weekday, p.start_time), '[]')
      from public.peak_windows p where p.city_id = city),
    'online', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(pf.full_name, 'Entregador'), 'since', s.started_at,
        'active_orders', app.partner_active_orders(p.id), 'waiting', app.peak_waiting(p.id, city)) order by s.started_at), '[]')
      from public.partners p join public.profiles pf on pf.id = p.id
      join public.partner_sessions s on s.partner_id = p.id and s.ended_at is null
      where p.city_id = city and p.online and p.status = 'aprovado'));
end $function$;

-- tela: fidelidade
CREATE OR REPLACE FUNCTION public.city_loyalty_ledger(city uuid, from_day date, to_day date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  tz text;
  t0 timestamptz;
  t1 timestamptz;
begin
  if not app.city_can(city, 'fidelidade') then
    raise exception 'Sem acesso a esta cidade';
  end if;
  if to_day < from_day or to_day - from_day > 366 then
    raise exception 'Escolha um período de até um ano';
  end if;
  select c.time_zone into tz from public.cities c where c.id = city;
  t0 := (from_day::timestamp at time zone tz);
  t1 := ((to_day + 1)::timestamp at time zone tz);
  return jsonb_build_object(
    'totals', (select coalesce(jsonb_object_agg(k.kind, jsonb_build_object('count', k.n, 'cents', k.cents)), '{}')
               from (select w.kind, count(*) as n, sum(w.amount_cents) as cents from public.wallet_entries w
                     where w.city_id = city and w.owner_type = 'cliente' and w.created_at >= t0 and w.created_at < t1
                     group by w.kind) k),
    'entries', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', e.id, 'at', e.created_at, 'kind', e.kind, 'cents', e.amount_cents,
                  'customer', coalesce(p.full_name, 'Cliente'), 'order_number', o.number, 'store', s.name)
                  order by e.created_at desc), '[]')
                from (select * from public.wallet_entries w
                      where w.city_id = city and w.owner_type = 'cliente' and w.created_at >= t0 and w.created_at < t1
                      order by w.created_at desc limit 2000) e
                left join public.profiles p on p.id = e.owner_id
                left join public.orders o on o.id = e.order_id
                left join public.stores s on s.id = o.store_id),
    'limited', (select count(*) > 2000 from public.wallet_entries w
                where w.city_id = city and w.owner_type = 'cliente' and w.created_at >= t0 and w.created_at < t1)
  );
end $function$;
