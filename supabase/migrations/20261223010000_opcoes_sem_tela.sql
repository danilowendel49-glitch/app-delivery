-- Lote B da revisão geral: opções que existiam no servidor mas não tinham como ligar.
--   1) Chuva: um botão liga por algumas horas o bônus do entregador e o acréscimo do cliente, e desliga sozinho.
--   2) Avisos da central para os entregadores (com registro de quem leu).
--   3) A tarefa automática da escala, que rodava sem efeito, sai do relógio.
-- Metas dos entregadores, regras do despacho e valores do indique e ganhe já funcionavam no banco:
-- só faltava a tela (sem mudança aqui). Logo e capa da loja usam a pasta de fotos que já existe.

-- ---------------------------------------------------------------------------
-- 1) Chuva
-- ---------------------------------------------------------------------------
-- Valores (só o franqueado): quanto o entregador ganha a mais por entrega e quanto o cliente paga a mais.
create function public.city_set_rain_values(city uuid, bonus_cents integer, extra_cents integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_city_admin(city) then
    raise exception 'Só o franqueado altera os valores da chuva';
  end if;
  if coalesce(bonus_cents, -1) < 0 or coalesce(extra_cents, -1) < 0 or bonus_cents > 2000 or extra_cents > 2000 then
    raise exception 'Informe valores entre R$ 0,00 e R$ 20,00';
  end if;
  update public.cities c set rules = c.rules || jsonb_build_object('rain_bonus_cents', bonus_cents) where c.id = city;
  if exists (select 1 from public.delivery_fee_rules r where r.city_id = city) then
    update public.delivery_fee_rules r set rain_extra_cents = extra_cents where r.city_id = city;
  else
    insert into public.delivery_fee_rules (city_id, type, rain_extra_cents) values (city, 'bairro', extra_cents);
  end if;
end $$;

-- Liga ou desliga (qualquer pessoa da central com a tela Taxas e regras). Ligada, vale por "hours" horas.
create function public.city_set_rain(city uuid, turn_on boolean, hours integer default 2)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  until_at timestamptz;
begin
  perform app.require_city_screen(city, 'taxas');
  if turn_on and (hours is null or hours < 1 or hours > 12) then
    raise exception 'Escolha de 1 a 12 horas';
  end if;
  until_at := case when turn_on then now() + make_interval(hours => hours) end;
  update public.cities c
    set rules = case when turn_on then c.rules || jsonb_build_object('rain_until', until_at) else c.rules - 'rain_until' end
  where c.id = city;
  if not exists (select 1 from public.delivery_fee_rules r where r.city_id = city) then
    insert into public.delivery_fee_rules (city_id, type) values (city, 'bairro');
  end if;
  update public.delivery_fee_rules r set rain_extra_on = turn_on where r.city_id = city;
  -- Quem ligou e quando fica no histórico pelo gatilho de auditoria de cities
  return public.city_rain(city);
end $$;

-- Situação da chuva para a tela
create function public.city_rain(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  c public.cities;
  r public.delivery_fee_rules;
  until_at timestamptz;
begin
  if not app.is_city_staff(city) then
    raise exception 'Sem acesso a esta cidade';
  end if;
  select * into c from public.cities where id = city;
  select * into r from public.delivery_fee_rules f where f.city_id = city order by f.updated_at desc limit 1;
  until_at := (c.rules->>'rain_until')::timestamptz;
  return jsonb_build_object(
    'on', until_at is not null and until_at > now(),
    'until', case when until_at > now() then until_at end,
    'bonus_cents', coalesce((c.rules->>'rain_bonus_cents')::int, 0),
    'extra_cents', coalesce(r.rain_extra_cents, 0),
    'can_switch', app.city_can(city, 'taxas'),
    'is_admin', app.is_city_admin(city));
end $$;

-- Passou a hora: o acréscimo do cliente desliga junto com o bônus do entregador
create function app.rain_expire()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  update public.delivery_fee_rules r set rain_extra_on = false
  from public.cities c
  where c.id = r.city_id and r.rain_extra_on
    and ((c.rules->>'rain_until') is null or (c.rules->>'rain_until')::timestamptz <= now());
  get diagnostics n = row_count;
  update public.cities c set rules = c.rules - 'rain_until'
  where (c.rules->>'rain_until') is not null and (c.rules->>'rain_until')::timestamptz <= now();
  return n;
end $$;
revoke all on function app.rain_expire() from public, anon, authenticated;
select cron.schedule('chuva-desliga', '* * * * *', 'select app.rain_expire()');

revoke all on function public.city_set_rain_values(uuid, integer, integer), public.city_set_rain(uuid, boolean, integer),
  public.city_rain(uuid) from public, anon;
grant execute on function public.city_set_rain_values(uuid, integer, integer), public.city_set_rain(uuid, boolean, integer),
  public.city_rain(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2) Avisos da central para os entregadores
-- ---------------------------------------------------------------------------
create table public.partner_notices (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  title text not null check (length(btrim(title)) between 1 and 120),
  body text not null check (length(btrim(body)) between 1 and 4000),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  archived_at timestamptz
);
comment on table public.partner_notices is
  'Aviso da central para os entregadores aprovados da cidade. Só informa: não bloqueia o entregador de trabalhar.';
create index partner_notices_city_idx on public.partner_notices (city_id, created_at desc);

create table public.partner_notice_reads (
  notice_id uuid not null references public.partner_notices (id) on delete cascade,
  partner_id uuid not null references public.partners (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (notice_id, partner_id)
);
create index partner_notice_reads_partner_idx on public.partner_notice_reads (partner_id);

alter table public.partner_notices enable row level security;
alter table public.partner_notice_reads enable row level security;
-- Leitura e escrita só pelas funções abaixo
revoke all on public.partner_notices, public.partner_notice_reads from anon, authenticated;

alter table public.push_outbox drop constraint push_outbox_kind_check;
alter table public.push_outbox add constraint push_outbox_kind_check
  check (kind in ('pedido_novo', 'lembrete_loja', 'oferta', 'aviso'));

create function public.city_save_partner_notice(city uuid, title text, body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  nid uuid;
  who uuid;
  sent boolean := false;
begin
  perform app.require_city_screen(city, 'avisos');
  insert into public.partner_notices (city_id, title, body, created_by)
  values (city, btrim(city_save_partner_notice.title), btrim(city_save_partner_notice.body), (select auth.uid()))
  returning id into nid;
  -- Quem tem o app instalado recebe na hora; os outros veem ao abrir o app
  for who in select p.id from public.partners p where p.city_id = city and p.status = 'aprovado' loop
    if app.push_enqueue(city, who, 'parceiro', 'aviso', 'Aviso da central', btrim(city_save_partner_notice.title),
                        jsonb_build_object('url', '/'), 'aviso:' || nid, now() + interval '12 hours') then
      sent := true;
    end if;
  end loop;
  if sent then perform app.push_kick(); end if;
  return nid;
end $$;

create function public.city_archive_partner_notice(notice_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c uuid;
begin
  select n.city_id into c from public.partner_notices n where n.id = notice_id;
  if c is null or not app.city_can(c, 'avisos') then
    raise exception 'Aviso não encontrado';
  end if;
  update public.partner_notices set archived_at = coalesce(archived_at, now()) where id = notice_id;
end $$;

-- Lista da central: cada aviso com quem leu e quem falta (entregadores aprovados). Só o primeiro nome.
create function public.city_partner_notices(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_city_screen(city, 'avisos');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', n.id, 'title', n.title, 'body', n.body, 'created_at', n.created_at, 'archived_at', n.archived_at,
      'read', (select coalesce(jsonb_agg(jsonb_build_object('partner_id', r.partner_id, 'name', coalesce(pr.full_name, 'Entregador'),
                 'read_at', r.read_at) order by r.read_at), '[]')
               from public.partner_notice_reads r join public.profiles pr on pr.id = r.partner_id
               where r.notice_id = n.id),
      'missing', (select coalesce(jsonb_agg(jsonb_build_object('partner_id', p.id, 'name', coalesce(pr.full_name, 'Entregador')) order by pr.full_name), '[]')
                  from public.partners p join public.profiles pr on pr.id = p.id
                  where p.city_id = n.city_id and p.status = 'aprovado'
                    and not exists (select 1 from public.partner_notice_reads r where r.notice_id = n.id and r.partner_id = p.id))
    ) order by n.created_at desc)
    from public.partner_notices n where n.city_id = city
  ), '[]');
end $$;

-- Avisos que o entregador ainda não leu
create function public.partner_pending_notices()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_agg(jsonb_build_object('id', n.id, 'title', n.title, 'body', n.body, 'created_at', n.created_at) order by n.created_at)
    from public.partner_notices n join public.partners p on p.city_id = n.city_id
    where p.id = (select auth.uid()) and p.status = 'aprovado' and n.archived_at is null
      and not exists (select 1 from public.partner_notice_reads r where r.notice_id = n.id and r.partner_id = p.id)
  ), '[]');
$$;

create function public.partner_read_notice(notice_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.partner_notices n join public.partners p on p.city_id = n.city_id
                 where n.id = notice_id and p.id = (select auth.uid())) then
    raise exception 'Aviso não encontrado';
  end if;
  insert into public.partner_notice_reads (notice_id, partner_id) values (notice_id, (select auth.uid()))
  on conflict do nothing;
end $$;

revoke all on function public.city_save_partner_notice(uuid, text, text), public.city_archive_partner_notice(uuid),
  public.city_partner_notices(uuid), public.partner_pending_notices(), public.partner_read_notice(uuid) from public, anon;
grant execute on function public.city_save_partner_notice(uuid, text, text), public.city_archive_partner_notice(uuid),
  public.city_partner_notices(uuid), public.partner_pending_notices(), public.partner_read_notice(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3) Escala: a tarefa automática sai do relógio (a escala segue desligada; o código fica guardado)
-- ---------------------------------------------------------------------------
select cron.unschedule('escala-liberar-vagas') where exists (select 1 from cron.job where jobname = 'escala-liberar-vagas');
