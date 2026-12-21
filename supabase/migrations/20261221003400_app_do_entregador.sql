-- App do entregador (briefing, ordem de construção item 5):
-- 1) extrato semana a semana: cada lançamento da carteira e se o Pix da semana já saiu;
-- 2) ocorrências fora do pedido (acidente, veículo, roubo, app): vão para o Suporte da cidade;
-- 3) troca da chave Pix do repasse: fica pendente até a cidade aprovar (decisão do Danilo, 21/12).
--    Enquanto isso o repasse continua na chave antiga.

-- ---------------------------------------------------------------------------
-- 1) Extrato
-- ---------------------------------------------------------------------------
create function public.partner_statement(week date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  current_wk date := app.week_of(now());
  wk date := coalesce(app.week_of(partner_statement.week::timestamp at time zone 'America/Sao_Paulo'), current_wk);
  pay public.payouts;
begin
  if p.id is null then raise exception 'Só para entregadores'; end if;
  if wk > current_wk then wk := current_wk; end if;
  select * into pay from public.payouts x where x.owner_type = 'parceiro' and x.owner_id = p.id and x.week = wk;

  return jsonb_build_object(
    'week', wk,
    'week_end', wk + 6,
    'payout_date', wk + 7,
    'current', wk = current_wk,
    'payout_status', coalesce(pay.status, case when wk = current_wk then 'aberta' else 'aguardando_conferencia' end),
    'paid_at', pay.paid_at,
    'payout_cents', pay.amount_cents,
    'total_cents', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w
      where w.owner_type = 'parceiro' and w.owner_id = p.id and w.week = wk),
    'lines', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', w.id, 'kind', w.kind, 'amount_cents', w.amount_cents, 'at', w.created_at,
        'order_number', o.number, 'store_name', s.name,
        'note', a.note,
        'installment', case when a.id is not null and a.installments > 1 then split_part(w.ref, ':', 3) || ' de ' || a.installments end)
        order by w.created_at, w.id), '[]')
      from public.wallet_entries w
      left join public.orders o on o.id = w.order_id
      left join public.stores s on s.id = o.store_id
      left join public.partner_adjustments a on w.ref like 'ajuste:%' and a.id::text = split_part(w.ref, ':', 2)
      where w.owner_type = 'parceiro' and w.owner_id = p.id and w.week = wk),
    -- Últimas 12 semanas com movimento (para escolher o período)
    'weeks', (select coalesce(jsonb_agg(jsonb_build_object('week', x.week, 'total_cents', x.total,
        'status', coalesce(py.status, case when x.week = current_wk then 'aberta' else 'aguardando_conferencia' end)) order by x.week desc), '[]')
      from (select w.week, sum(w.amount_cents)::int as total from public.wallet_entries w
            where w.owner_type = 'parceiro' and w.owner_id = p.id and w.week <= current_wk
            group by w.week order by w.week desc limit 12) x
      left join public.payouts py on py.owner_type = 'parceiro' and py.owner_id = p.id and py.week = x.week));
end $$;
revoke all on function public.partner_statement(date) from public, anon;
grant execute on function public.partner_statement(date) to authenticated;

-- ---------------------------------------------------------------------------
-- 2) Ocorrências fora do pedido
-- ---------------------------------------------------------------------------
create function public.partner_occurrence(kind text, note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  label text;
  txt text := nullif(left(trim(coalesce(note, '')), 1000), '');
  pname text;
  subj text;
  ticket uuid;
begin
  if p.id is null then raise exception 'Só para entregadores'; end if;
  label := case kind when 'acidente' then 'Sofri um acidente' when 'veiculo' then 'Problema no veículo'
                     when 'roubo' then 'Roubo ou assalto' when 'app' then 'Problema no app'
                     when 'documentos' then 'Atualizar documentos ou veículo' when 'outro' then 'Outro assunto' end;
  if label is null then raise exception 'Escolha o que aconteceu'; end if;
  if kind in ('outro', 'documentos') and txt is null then raise exception 'Conte em poucas palavras o que aconteceu'; end if;

  select split_part(trim(coalesce(pf.full_name, 'Entregador')), ' ', 1) into pname from public.profiles pf where pf.id = p.id;
  subj := 'Entregador · ' || coalesce(nullif(pname, ''), 'Entregador') || ': ' || label;

  -- Tocar duas vezes no mesmo assunto não abre dois chamados
  select t.id into ticket from public.support_tickets t
  where t.author_id = p.id and t.order_id is null and t.subject = subj and t.status = 'aberto';
  if ticket is not null then return ticket; end if;
  if (select count(*) from public.support_tickets t where t.author_id = p.id and t.order_id is null and t.status = 'aberto') >= 3 then
    raise exception 'Você já tem 3 ocorrências abertas. A central vai responder.';
  end if;

  insert into public.support_tickets (city_id, author_id, subject, category, body)
  values (p.city_id, p.id, subj, 'problema', coalesce(txt, ''))
  returning id into ticket;

  -- Acidente, veículo ou roubo com entrega em andamento: acende o aviso dos pedidos na central,
  -- para alguém passar a entrega para outro entregador. Não muda nada no cadastro de quem avisou.
  if kind in ('acidente', 'veiculo', 'roubo') then
    perform app.as_server();
    update public.orders set dispatch_alert = true
    where partner_id = p.id and status in ('aceito', 'em_preparo', 'pronto', 'coletado');
  end if;
  return ticket;
end $$;
revoke all on function public.partner_occurrence(text, text) from public, anon;
grant execute on function public.partner_occurrence(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3) Troca da chave Pix do repasse com aprovação da cidade
-- ---------------------------------------------------------------------------
create table public.partner_pix_requests (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  partner_id uuid not null references public.partners (id) on delete cascade,
  old_key text,
  new_key text not null,
  status text not null default 'pendente' check (status in ('pendente', 'aprovada', 'recusada', 'cancelada')),
  review_note text,
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint partner_pix_requests_key_format check (
    new_key ~ '^\+55[1-9][0-9]{9,10}$'                                   -- celular
    or new_key ~ '^[0-9]{11}$'                                            -- CPF
    or new_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'  -- chave aleatória
    or (new_key ~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' and length(new_key) <= 77)),  -- e-mail
  constraint partner_pix_requests_note_size check (review_note is null or char_length(review_note) <= 300)
);
create unique index partner_pix_requests_one_pending on public.partner_pix_requests (partner_id) where status = 'pendente';
create index partner_pix_requests_city on public.partner_pix_requests (city_id, status, created_at desc);
alter table public.partner_pix_requests enable row level security;
create policy partner_pix_requests_select on public.partner_pix_requests for select to authenticated
  using (partner_id = (select auth.uid()) or app.is_city_staff(city_id));
-- Ninguém grava direto: só pelas funções abaixo
revoke all on public.partner_pix_requests from anon, authenticated;
grant select on public.partner_pix_requests to authenticated;

-- Entregador aprovado não troca mais a chave do repasse direto: passa pelo pedido de troca.
-- (No cadastro em análise ou recusado a chave ainda muda, porque a cidade confere o cadastro inteiro.)
create function app.partners_pix_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.pix_key is distinct from old.pix_key and old.status not in ('em_analise', 'recusado')
     and not app.is_server() and not app.is_city_staff(old.city_id) then
    raise exception 'Para trocar a chave Pix do repasse, peça a troca pelo app. A central aprova.';
  end if;
  return new;
end $$;
create trigger partners_pix_guard before update on public.partners for each row execute function app.partners_pix_guard();

create function public.partner_request_pix(new_key text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  k text := trim(coalesce(new_key, ''));
  req uuid;
begin
  if p.id is null then raise exception 'Só para entregadores'; end if;
  if p.status <> 'aprovado' then raise exception 'Seu cadastro ainda não foi aprovado. A chave vai junto com o cadastro.'; end if;
  if k = coalesce(p.pix_key, '') then raise exception 'Essa já é a sua chave do repasse'; end if;
  -- Um pedido novo substitui o que estava esperando
  update public.partner_pix_requests set status = 'cancelada', reviewed_at = now()
  where partner_id = p.id and status = 'pendente';
  begin
    insert into public.partner_pix_requests (city_id, partner_id, old_key, new_key)
    values (p.city_id, p.id, p.pix_key, k) returning id into req;
  exception when check_violation then
    raise exception 'Essa chave não parece certa. Use celular, CPF, e-mail ou chave aleatória.';
  end;
  return req;
end $$;

create function public.partner_cancel_pix_request()
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
begin
  if p.id is null then raise exception 'Só para entregadores'; end if;
  update public.partner_pix_requests set status = 'cancelada', reviewed_at = now()
  where partner_id = p.id and status = 'pendente';
end $$;

-- Só o franqueado (administrador da cidade) aprova ou recusa, como no cadastro do entregador.
create function public.city_review_pix(request_id uuid, approve boolean, note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.partner_pix_requests;
  txt text := nullif(left(trim(coalesce(note, '')), 300), '');
begin
  select * into r from public.partner_pix_requests x where x.id = request_id for update;
  if r.id is null then raise exception 'Pedido de troca não encontrado'; end if;
  if not app.is_city_admin(r.city_id) then raise exception 'Só o franqueado da cidade aprova a troca da chave'; end if;
  if r.status <> 'pendente' then raise exception 'Este pedido de troca já foi resolvido'; end if;
  if not approve and txt is null then raise exception 'Escreva o motivo da recusa (vai para o entregador)'; end if;

  update public.partner_pix_requests
  set status = case when approve then 'aprovada' else 'recusada' end, review_note = txt,
      reviewed_by = (select auth.uid()), reviewed_at = now()
  where id = r.id;
  if approve then
    perform app.as_server();
    update public.partners set pix_key = r.new_key where id = r.partner_id;
  end if;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (r.city_id, (select auth.uid()), 'partner_pix_requests', r.id::text,
          case when approve then 'aprovar_troca_pix' else 'recusar_troca_pix' end,
          jsonb_build_object('pix_key', r.old_key), jsonb_build_object('pix_key', case when approve then r.new_key else r.old_key end));
end $$;

-- Pedidos de troca esperando a cidade
create function public.city_pix_requests(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_city_staff(city) then raise exception 'Sem permissão nesta cidade'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'partner_id', r.partner_id,
      'name', coalesce(pf.full_name, 'Entregador'), 'old_key', r.old_key, 'new_key', r.new_key, 'created_at', r.created_at)
      order by r.created_at), '[]')
    from public.partner_pix_requests r join public.profiles pf on pf.id = r.partner_id
    where r.city_id = city and r.status = 'pendente');
end $$;

do $$
declare f text;
begin
  foreach f in array array['partner_request_pix(text)', 'partner_cancel_pix_request()', 'city_review_pix(uuid, boolean, text)', 'city_pix_requests(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke execute on function app.partners_pix_guard() from public, anon, authenticated;
