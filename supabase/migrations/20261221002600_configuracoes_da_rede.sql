-- Configurações da rede (briefing, seção 25, item 10): padrões de comissão, cashback e taxa "Não atendido",
-- botão para aplicar o padrão a todas as lojas (pedido do Danilo em 21/12) e feriados nacionais.
-- Só a conta da rede altera. Pedidos antigos não mudam: a comissão fica copiada no pedido na hora da compra.

-- 1) Padrões da rede (uma linha só)
create table public.network_settings (
  id boolean primary key default true check (id),
  default_commission_bp integer not null default 800 check (default_commission_bp between 0 and 10000),
  -- vazio = pedido lançado paga a mesma comissão do app
  default_launched_commission_bp integer check (default_launched_commission_bp between 0 and 10000),
  default_cashback_bp integer not null default 0 check (default_cashback_bp between 0 and 2000),
  default_unattended_fee_cents integer not null default 50 check (default_unattended_fee_cents between 0 and 100000),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id)
);
insert into public.network_settings default values;
alter table public.network_settings enable row level security;
revoke all on public.network_settings from anon, authenticated;
-- Ninguém lê nem grava direto: só pelas funções abaixo.

create function app.net_default(field text)
returns integer language sql stable security definer set search_path = '' as $$
  select case field
    when 'commission' then s.default_commission_bp
    when 'launched' then s.default_launched_commission_bp
    when 'cashback' then s.default_cashback_bp
    when 'unattended' then s.default_unattended_fee_cents end
  from public.network_settings s;
$$;
revoke all on function app.net_default(text) from public;
grant execute on function app.net_default(text) to authenticated, anon, service_role;

-- Loja nova nasce com o padrão da rede (quando o cadastro não informa outro valor)
alter table public.stores
  alter column commission_bp set default app.net_default('commission'),
  alter column launched_commission_bp set default app.net_default('launched'),
  alter column cashback_bp set default app.net_default('cashback'),
  alter column unattended_fee_cents set default app.net_default('unattended');

-- 2) Ler os padrões e quantas lojas estão fora deles
create function public.network_settings_get()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  s public.network_settings;
begin
  if not app.is_network_admin() then raise exception 'Só a rede vê as configurações da rede'; end if;
  select * into s from public.network_settings;
  return jsonb_build_object(
    'default_commission_bp', s.default_commission_bp,
    'default_launched_commission_bp', s.default_launched_commission_bp,
    'default_cashback_bp', s.default_cashback_bp,
    'default_unattended_fee_cents', s.default_unattended_fee_cents,
    'updated_at', s.updated_at,
    'stores', (select count(*) from public.stores),
    'differ', jsonb_build_object(
      'commission', (select count(*) from public.stores t where t.commission_bp <> s.default_commission_bp),
      'launched', (select count(*) from public.stores t where t.launched_commission_bp is distinct from s.default_launched_commission_bp),
      'cashback', (select count(*) from public.stores t where t.cashback_bp <> s.default_cashback_bp),
      'unattended', (select count(*) from public.stores t where t.unattended_fee_cents <> s.default_unattended_fee_cents)),
    'holidays', (select coalesce(jsonb_agg(jsonb_build_object('day', h.day, 'name', h.name) order by h.day), '[]') from public.network_holidays h));
end $$;

-- 3) Feriados nacionais: a lista da rede é copiada para todas as cidades (e para cidade nova)
create table public.network_holidays (
  day date primary key,
  name text not null check (char_length(trim(name)) between 2 and 80)
);
alter table public.network_holidays enable row level security;
revoke all on public.network_holidays from anon, authenticated;

create function public.network_save_settings(commission_bp integer, launched_commission_bp integer, cashback_bp integer, unattended_fee_cents integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  old public.network_settings;
  new public.network_settings;
begin
  if not app.is_network_admin() then raise exception 'Só a rede muda as configurações da rede'; end if;
  if commission_bp is null or commission_bp < 0 or commission_bp > 10000 then raise exception 'A comissão vai de 0%% a 100%%'; end if;
  if launched_commission_bp is not null and (launched_commission_bp < 0 or launched_commission_bp > 10000) then
    raise exception 'A comissão do pedido lançado vai de 0%% a 100%%';
  end if;
  if cashback_bp is null or cashback_bp < 0 or cashback_bp > 2000 then raise exception 'O cashback pode ser de 0%% a 20%%'; end if;
  if unattended_fee_cents is null or unattended_fee_cents < 0 or unattended_fee_cents > 100000 then
    raise exception 'A taxa Não atendido vai de R$ 0,00 a R$ 1.000,00';
  end if;
  select * into old from public.network_settings for update;
  update public.network_settings s set
    default_commission_bp = network_save_settings.commission_bp,
    default_launched_commission_bp = network_save_settings.launched_commission_bp,
    default_cashback_bp = network_save_settings.cashback_bp,
    default_unattended_fee_cents = network_save_settings.unattended_fee_cents,
    updated_at = now(), updated_by = (select auth.uid())
  where s.id  -- a API recusa UPDATE sem WHERE
  returning * into new;
  insert into public.audit_log (actor_id, table_name, record_id, action, before, after)
  values ((select auth.uid()), 'network_settings', 'rede', 'padroes', to_jsonb(old), to_jsonb(new));
end $$;

-- 4) Aplicar o padrão a todas as lojas (ou só às de uma cidade). Escolhe-se o que aplicar.
create function public.network_apply_defaults(fields text[], city uuid default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  s public.network_settings;
  changed integer;
begin
  if not app.is_network_admin() then raise exception 'Só a rede aplica o padrão às lojas'; end if;
  if fields is null or cardinality(fields) = 0 then raise exception 'Escolha o que aplicar'; end if;
  if exists (select 1 from unnest(fields) f where f not in ('commission', 'launched', 'cashback', 'unattended')) then
    raise exception 'Campo desconhecido';
  end if;
  if city is not null and not exists (select 1 from public.cities c where c.id = city) then raise exception 'Cidade não encontrada'; end if;
  select * into s from public.network_settings;
  perform app.as_server();
  with target as (
    select t.id, t.city_id, t.commission_bp, t.launched_commission_bp, t.cashback_bp, t.unattended_fee_cents
    from public.stores t
    where (city is null or t.city_id = city) and (
         ('commission' = any (fields) and t.commission_bp <> s.default_commission_bp)
      or ('launched' = any (fields) and t.launched_commission_bp is distinct from s.default_launched_commission_bp)
      or ('cashback' = any (fields) and t.cashback_bp <> s.default_cashback_bp)
      or ('unattended' = any (fields) and t.unattended_fee_cents <> s.default_unattended_fee_cents))
    for update
  ), upd as (
    update public.stores t set
      commission_bp = case when 'commission' = any (fields) then s.default_commission_bp else t.commission_bp end,
      launched_commission_bp = case when 'launched' = any (fields) then s.default_launched_commission_bp else t.launched_commission_bp end,
      cashback_bp = case when 'cashback' = any (fields) then s.default_cashback_bp else t.cashback_bp end,
      unattended_fee_cents = case when 'unattended' = any (fields) then s.default_unattended_fee_cents else t.unattended_fee_cents end
    from target g where t.id = g.id
    returning t.id, t.city_id, to_jsonb(g) - 'id' - 'city_id' as before,
      jsonb_build_object('commission_bp', t.commission_bp, 'launched_commission_bp', t.launched_commission_bp,
                         'cashback_bp', t.cashback_bp, 'unattended_fee_cents', t.unattended_fee_cents) as after
  ), logged as (
    insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
    select u.city_id, (select auth.uid()), 'stores', u.id::text, 'padrao_da_rede', u.before, u.after from upd u
    returning 1
  )
  select count(*) into changed from logged;
  return changed;
end $$;

create function public.network_set_holiday(day date, name text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  label text := trim(coalesce(name, ''));
begin
  if not app.is_network_admin() then raise exception 'Só a rede cadastra feriado nacional'; end if;
  if day is null then raise exception 'Informe o dia'; end if;
  if char_length(label) < 2 or char_length(label) > 80 then raise exception 'Informe o nome do feriado'; end if;
  insert into public.network_holidays (day, name) values (network_set_holiday.day, label)
  on conflict on constraint network_holidays_pkey do update set name = excluded.name;
  insert into public.holidays (city_id, day, name)
  select c.id, network_set_holiday.day, label from public.cities c
  on conflict on constraint holidays_city_id_day_key do nothing;
end $$;

-- Tira da lista da rede e das cidades que ainda têm o feriado com o mesmo nome (o que a cidade renomeou fica)
create function public.network_remove_holiday(day date)
returns void language plpgsql security definer set search_path = '' as $$
declare
  label text;
begin
  if not app.is_network_admin() then raise exception 'Só a rede remove feriado nacional'; end if;
  delete from public.network_holidays h where h.day = network_remove_holiday.day returning h.name into label;
  if label is null then return; end if;
  delete from public.holidays h where h.day = network_remove_holiday.day and h.name = label;
end $$;

create function app.city_national_holidays()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.holidays (city_id, day, name)
  select new.id, h.day, h.name from public.network_holidays h
  on conflict (city_id, day) do nothing;
  return new;
end $$;
create trigger city_national_holidays after insert on public.cities
  for each row execute function app.city_national_holidays();

do $$
declare f text;
begin
  foreach f in array array['network_settings_get()', 'network_save_settings(integer, integer, integer, integer)',
                           'network_apply_defaults(text[], uuid)', 'network_set_holiday(date, text)', 'network_remove_holiday(date)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
