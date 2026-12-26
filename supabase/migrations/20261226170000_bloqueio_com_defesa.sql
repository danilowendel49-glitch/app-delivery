-- Bloqueio de entregador com direito de defesa (26/12, regras do Danilo por card).
--   1. O operador da central (ou o franqueado) abre o caso com motivo da lista, o que aconteceu e, se tiver, o pedido e fotos.
--   2. O entregador é avisado e tem 3 dias (regra da cidade defense_days, 1 a 15) para mandar a defesa pelo app.
--      Enquanto isso continua trabalhando. Em caso grave (fraude, roubo, agressão) o franqueado pode parar na hora,
--      e o entregador continua podendo se defender.
--   3. Só o franqueado decide, depois da defesa ou do prazo: arquivar, advertência, suspensão de 1 a 30 dias
--      (volta sozinha) ou desligamento. Sempre com motivo escrito, que o entregador vê.
--   4. A rede vê os casos, mas não muda.
-- Bloquear agora só por caso: a suspensão direta (city_set_partner_status 'suspenso') deixa de existir.
-- Reativar continua com o franqueado.

-- ---------------------------------------------------------------------------
-- 1. Casos
-- ---------------------------------------------------------------------------
create table public.partner_cases (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  partner_id uuid not null references public.partners (id) on delete cascade,
  reason text not null check (reason in ('fraude', 'roubo', 'agressao', 'nao_entregou', 'atrasos', 'abandono',
                                         'conduta', 'transito', 'documentos', 'outro')),
  details text not null check (length(btrim(details)) between 10 and 1000),
  order_id uuid references public.orders (id) on delete set null,
  evidence text[] not null default '{}' check (cardinality(evidence) <= 5),
  opened_by uuid not null references public.profiles (id),
  opened_at timestamptz not null default now(),
  defense_due timestamptz not null,
  held_at timestamptz,
  held_by uuid references public.profiles (id),
  hold_note text check (hold_note is null or length(hold_note) <= 500),
  defense text check (defense is null or length(btrim(defense)) between 10 and 2000),
  defense_evidence text[] not null default '{}' check (cardinality(defense_evidence) <= 5),
  defense_at timestamptz,
  decision text check (decision in ('arquivado', 'advertencia', 'suspensao', 'desligamento')),
  decision_note text check (decision_note is null or length(btrim(decision_note)) between 10 and 1000),
  suspend_days smallint check (suspend_days is null or suspend_days between 1 and 30),
  suspend_until timestamptz,
  decided_by uuid references public.profiles (id),
  decided_at timestamptz,
  restored_at timestamptz,
  check ((decision = 'suspensao') = (suspend_days is not null))
);
comment on table public.partner_cases is
  'Caso de bloqueio de entregador com direito de defesa. Só as funções do banco leem e gravam.';
create index partner_cases_city_idx on public.partner_cases (city_id, opened_at desc);
create index partner_cases_partner_idx on public.partner_cases (partner_id, opened_at desc);
create index partner_cases_order_idx on public.partner_cases (order_id) where order_id is not null;
create index partner_cases_restore_idx on public.partner_cases (suspend_until) where decision = 'suspensao' and restored_at is null;
alter table public.partner_cases enable row level security;
-- Sem regras de acesso: o app usa só as funções abaixo.
revoke all on public.partner_cases from anon, authenticated;

-- Avisos de caso no celular do entregador
alter table public.push_outbox drop constraint push_outbox_kind_check;
alter table public.push_outbox add constraint push_outbox_kind_check
  check (kind in ('pedido_novo', 'lembrete_loja', 'oferta', 'aviso', 'chamado', 'encomenda', 'conversa', 'caso'));

create function app.case_reason_label(r text)
returns text language sql immutable set search_path = '' as $$
  select case r
    when 'fraude' then 'Fraude ou golpe no pagamento'
    when 'roubo' then 'Pedido ou dinheiro desviado'
    when 'agressao' then 'Agressão, ameaça ou assédio'
    when 'nao_entregou' then 'Pedido não entregue'
    when 'atrasos' then 'Atrasos repetidos'
    when 'abandono' then 'Aceita e abandona pedidos'
    when 'conduta' then 'Falta de respeito com cliente ou loja'
    when 'transito' then 'Direção perigosa'
    when 'documentos' then 'Documento vencido ou irregular'
    else 'Outro motivo' end;
$$;

create function app.case_is_grave(r text)
returns boolean language sql immutable set search_path = '' as $$
  select r in ('fraude', 'roubo', 'agressao');
$$;

create function app.defense_days(city uuid)
returns int language sql stable security definer set search_path = '' as $$
  select least(15, greatest(1, coalesce((select nullif(c.rules->>'defense_days', '')::int from public.cities c where c.id = city), 3)));
$$;
revoke all on function app.defense_days(uuid) from public, anon;

-- Ainda tem algo que segura o entregador parado? (parado na hora, suspensão em vigor ou desligado)
create function app.partner_case_blocked(pid uuid, except_case uuid default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.partner_cases c
    where c.partner_id = pid and c.id is distinct from except_case
      and ((c.decision is null and c.held_at is not null)
           or c.decision = 'desligamento'
           or (c.decision = 'suspensao' and c.restored_at is null and c.suspend_until > now())));
$$;
revoke all on function app.partner_case_blocked(uuid, uuid) from public, anon, authenticated;

create function app.case_log(c public.partner_cases, action text, extra jsonb default '{}')
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, after)
  values (c.city_id, (select auth.uid()), 'partner_cases', c.id::text, action,
          jsonb_build_object('partner_id', c.partner_id, 'reason', c.reason) || extra);
$$;
revoke all on function app.case_log(public.partner_cases, text, jsonb) from public, anon, authenticated;

create function app.case_notify(c public.partner_cases, title text, body text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.push_enqueue(c.city_id, c.partner_id, 'parceiro', 'caso', title, body,
                           jsonb_build_object('url', '/defesa'), 'caso-' || c.id || '-' || extract(epoch from now())::bigint,
                           now() + interval '3 days');
end $$;
revoke all on function app.case_notify(public.partner_cases, text, text) from public, anon, authenticated;

-- Como o caso aparece (para o entregador, para a central e para a rede)
create function app.case_json(c public.partner_cases, for_staff boolean)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', c.id, 'reason', c.reason, 'reason_label', app.case_reason_label(c.reason), 'grave', app.case_is_grave(c.reason),
    'details', c.details, 'order_id', c.order_id, 'order_number', (select o.number from public.orders o where o.id = c.order_id),
    'evidence', to_jsonb(c.evidence), 'opened_at', c.opened_at, 'defense_due', c.defense_due,
    'defense_open', c.decision is null and now() <= c.defense_due,
    'held', c.decision is null and c.held_at is not null, 'held_at', c.held_at, 'hold_note', c.hold_note,
    'defense', c.defense, 'defense_evidence', to_jsonb(c.defense_evidence), 'defense_at', c.defense_at,
    'decision', c.decision, 'decision_note', c.decision_note, 'suspend_days', c.suspend_days, 'suspend_until', c.suspend_until,
    'decided_at', c.decided_at,
    'can_decide', c.decision is null and (c.defense_at is not null or now() > c.defense_due),
    'status', case when c.decision is not null then 'decidido'
                   when c.defense_at is not null or now() > c.defense_due then 'para_decidir'
                   else 'aguardando_defesa' end)
  || case when for_staff then jsonb_build_object(
       'partner_name', (select p.full_name from public.profiles p where p.id = c.partner_id),
       'opened_by_name', (select p.full_name from public.profiles p where p.id = c.opened_by),
       'decided_by_name', (select p.full_name from public.profiles p where p.id = c.decided_by))
     else '{}'::jsonb end;
$$;
revoke all on function app.case_json(public.partner_cases, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Fotos da prova e da defesa: partner-cases/<id do caso>/<prova|defesa>-<marca>.jpg
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('partner-cases', 'partner-cases', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create function app.case_photo_access(name text, writing boolean)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.partner_cases c
    where c.id = app.path_owner(name)
      and (case when writing
             then c.decision is null and (
                    (split_part(split_part(name, '/', 2), '-', 1) = 'prova' and app.is_city_staff(c.city_id))
                    or (split_part(split_part(name, '/', 2), '-', 1) = 'defesa' and c.partner_id = (select auth.uid()) and now() <= c.defense_due))
             else c.partner_id = (select auth.uid()) or app.is_city_staff(c.city_id) or app.is_network_admin() end));
$$;
revoke all on function app.case_photo_access(text, boolean) from public, anon;
grant execute on function app.case_photo_access(text, boolean) to authenticated;

create policy partner_cases_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'partner-cases' and app.case_photo_access(name, true));
create policy partner_cases_photos_select on storage.objects for select to authenticated
  using (bucket_id = 'partner-cases' and app.case_photo_access(name, false));

-- Junta a foto que acabou de subir ao caso (central: prova; entregador: defesa)
create function public.case_add_photo(case_id uuid, path text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.partner_cases;
  kind text := split_part(split_part(coalesce(path, ''), '/', 2), '-', 1);
begin
  select * into c from public.partner_cases x where x.id = case_add_photo.case_id for update;
  if c.id is null or not (c.partner_id = (select auth.uid()) or app.is_city_staff(c.city_id)) then raise exception 'Caso não encontrado'; end if;
  if c.decision is not null then raise exception 'Este caso já foi decidido'; end if;
  if split_part(path, '/', 1) <> c.id::text or path !~ '^[0-9a-f-]{36}/(prova|defesa)-[a-z0-9]+\.(jpg|png|webp)$' then
    raise exception 'Foto inválida';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'partner-cases' and o.name = path) then
    raise exception 'A foto não chegou. Tente de novo.';
  end if;
  if kind = 'defesa' then
    if c.partner_id <> (select auth.uid()) then raise exception 'Foto inválida'; end if;
    if now() > c.defense_due then raise exception 'O prazo da defesa acabou'; end if;
    if cardinality(c.defense_evidence) >= 5 then raise exception 'Mande no máximo 5 fotos'; end if;
    update public.partner_cases set defense_evidence = array_append(defense_evidence, path) where id = c.id;
  else
    if not app.is_city_staff(c.city_id) then raise exception 'Foto inválida'; end if;
    if cardinality(c.evidence) >= 5 then raise exception 'Mande no máximo 5 fotos'; end if;
    update public.partner_cases set evidence = array_append(evidence, path) where id = c.id;
  end if;
end $$;
revoke all on function public.case_add_photo(uuid, text) from public, anon;
grant execute on function public.case_add_photo(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Central: abrir, parar na hora, decidir
-- ---------------------------------------------------------------------------
create function public.city_open_partner_case(partner uuid, reason text, details text, order_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  p public.partners;
  c public.partner_cases;
  txt text := nullif(btrim(coalesce(details, '')), '');
begin
  select * into p from public.partners x where x.id = partner;
  if p.id is null or not app.is_city_staff(p.city_id) then raise exception 'Entregador não encontrado'; end if;
  if p.status not in ('aprovado', 'suspenso') then raise exception 'Só dá para abrir caso de entregador aprovado'; end if;
  if reason is null or reason not in ('fraude', 'roubo', 'agressao', 'nao_entregou', 'atrasos', 'abandono', 'conduta', 'transito', 'documentos', 'outro') then
    raise exception 'Escolha o motivo';
  end if;
  if txt is null or char_length(txt) < 10 then raise exception 'Conte o que aconteceu (pelo menos 10 letras)'; end if;
  if order_id is not null and not exists (select 1 from public.orders o where o.id = city_open_partner_case.order_id and o.city_id = p.city_id) then
    raise exception 'Pedido não encontrado nesta cidade';
  end if;
  if exists (select 1 from public.partner_cases x where x.partner_id = p.id and x.decision is null and x.reason = city_open_partner_case.reason) then
    raise exception 'Já existe um caso aberto com esse motivo para este entregador';
  end if;
  insert into public.partner_cases (city_id, partner_id, reason, details, order_id, opened_by, defense_due)
  values (p.city_id, p.id, reason, left(txt, 1000), order_id, (select auth.uid()), now() + make_interval(days => app.defense_days(p.city_id)))
  returning * into c;
  perform app.case_log(c, 'caso_aberto');
  perform app.case_notify(c, 'A central abriu um caso sobre você',
    'Motivo: ' || app.case_reason_label(c.reason) || '. Você tem até ' ||
    to_char(c.defense_due at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24:MI') || ' para mandar sua defesa no app.');
  return c.id;
end $$;
revoke all on function public.city_open_partner_case(uuid, text, text, uuid) from public, anon;
grant execute on function public.city_open_partner_case(uuid, text, text, uuid) to authenticated;

-- Caso grave: o franqueado para o entregador na hora (ele ainda se defende)
create function public.city_hold_partner(case_id uuid, note text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.partner_cases;
  txt text := nullif(btrim(coalesce(note, '')), '');
begin
  select * into c from public.partner_cases x where x.id = city_hold_partner.case_id for update;
  if c.id is null or not app.is_city_staff(c.city_id) then raise exception 'Caso não encontrado'; end if;
  perform app.require_city_admin(c.city_id);
  if c.decision is not null then raise exception 'Este caso já foi decidido'; end if;
  if not app.case_is_grave(c.reason) then raise exception 'Só caso grave (fraude, roubo, agressão) para o entregador antes da decisão'; end if;
  if c.held_at is not null then raise exception 'O entregador já está parado por este caso'; end if;
  if txt is null or char_length(txt) < 10 then raise exception 'Escreva por que precisa parar agora (pelo menos 10 letras)'; end if;
  update public.partner_cases set held_at = now(), held_by = (select auth.uid()), hold_note = left(txt, 500) where id = c.id
  returning * into c;
  perform app.set_partner_offline(c.partner_id);
  update public.partners set status = 'suspenso' where id = c.partner_id and status = 'aprovado';
  perform app.case_log(c, 'parado_na_hora', jsonb_build_object('note', c.hold_note));
  perform app.case_notify(c, 'Você foi parado até a decisão do caso',
    'Motivo: ' || app.case_reason_label(c.reason) || '. Mande sua defesa no app até ' ||
    to_char(c.defense_due at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24:MI') || '.');
end $$;
revoke all on function public.city_hold_partner(uuid, text) from public, anon;
grant execute on function public.city_hold_partner(uuid, text) to authenticated;

-- Decisão: só o franqueado, só depois da defesa ou do prazo, sempre com motivo
create function public.city_decide_partner_case(case_id uuid, decision text, note text, days int default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.partner_cases;
  txt text := nullif(btrim(coalesce(note, '')), '');
  msg text;
begin
  select * into c from public.partner_cases x where x.id = city_decide_partner_case.case_id for update;
  if c.id is null or not app.is_city_staff(c.city_id) then raise exception 'Caso não encontrado'; end if;
  perform app.require_city_admin(c.city_id);
  if c.decision is not null then raise exception 'Este caso já foi decidido'; end if;
  if c.defense_at is null and now() <= c.defense_due then
    raise exception 'Espere a defesa do entregador ou o fim do prazo (%)', to_char(c.defense_due at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24:MI');
  end if;
  if decision is null or decision not in ('arquivado', 'advertencia', 'suspensao', 'desligamento') then raise exception 'Escolha a decisão'; end if;
  if txt is null or char_length(txt) < 10 then raise exception 'Escreva o motivo da decisão (o entregador vai ler)'; end if;
  if decision = 'suspensao' and (days is null or days < 1 or days > 30) then raise exception 'A suspensão vai de 1 a 30 dias'; end if;

  update public.partner_cases set
    decision = city_decide_partner_case.decision, decision_note = left(txt, 1000),
    suspend_days = case when city_decide_partner_case.decision = 'suspensao' then days end,
    suspend_until = case when city_decide_partner_case.decision = 'suspensao' then now() + make_interval(days => days) end,
    decided_by = (select auth.uid()), decided_at = now()
  where id = c.id returning * into c;

  if c.decision in ('suspensao', 'desligamento') then
    perform app.set_partner_offline(c.partner_id);
    update public.partners set status = 'suspenso' where id = c.partner_id;
  elsif c.held_at is not null and not app.partner_case_blocked(c.partner_id) then
    -- Estava parado e o caso terminou sem punição: volta a trabalhar
    update public.partners set status = 'aprovado' where id = c.partner_id and status = 'suspenso';
  end if;

  perform app.case_log(c, 'decidido', jsonb_build_object('decision', c.decision, 'days', c.suspend_days, 'note', c.decision_note));
  msg := case c.decision
    when 'arquivado' then 'O caso foi arquivado, sem punição.'
    when 'advertencia' then 'Você recebeu uma advertência. Leia o motivo no app.'
    when 'suspensao' then 'Você está suspenso por ' || c.suspend_days || ' dia(s), até ' ||
                          to_char(c.suspend_until at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24:MI') || '. Volta sozinho.'
    else 'Seu cadastro foi desligado. Leia o motivo no app.' end;
  perform app.case_notify(c, 'Decisão do seu caso', msg);
end $$;
revoke all on function public.city_decide_partner_case(uuid, text, text, int) from public, anon;
grant execute on function public.city_decide_partner_case(uuid, text, text, int) to authenticated;

-- Lista da central (a rede também vê, só leitura)
create function public.city_partner_cases(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (app.is_city_staff(city) or app.is_network_admin()) then raise exception 'Sem acesso a esta cidade'; end if;
  return (select coalesce(jsonb_agg(app.case_json(c, true) order by (c.decision is null) desc, c.opened_at desc), '[]')
          from (select * from public.partner_cases x where x.city_id = city order by x.opened_at desc limit 200) c);
end $$;
revoke all on function public.city_partner_cases(uuid) from public, anon;
grant execute on function public.city_partner_cases(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Entregador: ver os casos e mandar a defesa
-- ---------------------------------------------------------------------------
create function public.partner_my_cases()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
begin
  return (select coalesce(jsonb_agg(app.case_json(c, false) order by c.opened_at desc), '[]')
          from public.partner_cases c where c.partner_id = p.id);
end $$;
revoke all on function public.partner_my_cases() from public, anon;
grant execute on function public.partner_my_cases() to authenticated;

create function public.partner_case_defense(case_id uuid, defense text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  c public.partner_cases;
  txt text := nullif(btrim(coalesce(defense, '')), '');
begin
  select * into c from public.partner_cases x where x.id = partner_case_defense.case_id and x.partner_id = p.id for update;
  if c.id is null then raise exception 'Caso não encontrado'; end if;
  if c.decision is not null then raise exception 'Este caso já foi decidido'; end if;
  if now() > c.defense_due then raise exception 'O prazo da defesa acabou'; end if;
  if txt is null or char_length(txt) < 10 then raise exception 'Escreva sua defesa (pelo menos 10 letras)'; end if;
  update public.partner_cases set defense = left(txt, 2000), defense_at = now() where id = c.id returning * into c;
  perform app.case_log(c, 'defesa_enviada');
end $$;
revoke all on function public.partner_case_defense(uuid, text) from public, anon;
grant execute on function public.partner_case_defense(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Suspensão acaba sozinha
-- ---------------------------------------------------------------------------
create function app.restore_suspended_partners()
returns int language plpgsql security definer set search_path = '' as $$
declare
  c public.partner_cases;
  n int := 0;
begin
  for c in select * from public.partner_cases x
           where x.decision = 'suspensao' and x.restored_at is null and x.suspend_until <= now()
           for update skip locked loop
    update public.partner_cases set restored_at = now() where id = c.id;
    if not app.partner_case_blocked(c.partner_id, c.id) then
      update public.partners set status = 'aprovado' where id = c.partner_id and status = 'suspenso';
      perform app.case_notify(c, 'Sua suspensão acabou', 'Você já pode ficar online e receber pedidos de novo.');
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function app.restore_suspended_partners() from public, anon, authenticated;
select cron.schedule('suspensao-acaba', '*/5 * * * *', 'select app.restore_suspended_partners()');

-- ---------------------------------------------------------------------------
-- 6. Suspender direto não existe mais (só por caso). Reativar continua com o franqueado.
-- ---------------------------------------------------------------------------
create or replace function public.city_set_partner_status(partner_id uuid, status public.partner_status, note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.partners;
begin
  select * into p from public.partners where id = partner_id for update;
  perform app.require_city_admin(p.city_id);
  if status = 'suspenso' then raise exception 'Para bloquear, abra um caso: o entregador tem direito de defesa'; end if;
  if status <> 'aprovado' then raise exception 'Use reativar'; end if;
  perform app.as_server();
  update public.partners set status = city_set_partner_status.status, review_note = nullif(trim(coalesce(note, '')), '') where id = p.id;
  -- Reativar à mão encerra a suspensão em vigor (fica registrado)
  update public.partner_cases set restored_at = now()
  where partner_cases.partner_id = p.id and decision = 'suspensao' and restored_at is null;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, after)
  values (p.city_id, (select auth.uid()), 'partners', p.id::text, 'reativado', jsonb_build_object('note', note));
end $$;
