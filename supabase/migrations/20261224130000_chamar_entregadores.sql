-- Chamar entregadores desligados (decisão do Danilo por card, 24/12): no pico o gestor aperta "Chamar
-- entregadores" e os entregadores aprovados que estão desligados recebem um aviso no celular. Só convida:
-- não obriga, não pune e não vira escala. No máximo 1 chamado a cada 30 minutos por cidade.
-- Sem a chave de avisos no cofre, o aviso aparece no app do entregador ao abrir (partner_peak.call).

create table public.partner_calls (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  called integer not null default 0 check (called >= 0),
  bonus_cents integer not null default 0 check (bonus_cents >= 0)
);
comment on table public.partner_calls is
  'Chamado da central para entregadores desligados no pico. Só convida: quem não vier não perde nada.';
create index partner_calls_city_idx on public.partner_calls (city_id, created_at desc);
alter table public.partner_calls enable row level security;
-- Leitura e escrita só pelas funções abaixo
revoke all on public.partner_calls from anon, authenticated;

alter table public.push_outbox drop constraint push_outbox_kind_check;
alter table public.push_outbox add constraint push_outbox_kind_check
  check (kind in ('pedido_novo', 'lembrete_loja', 'oferta', 'aviso', 'chamado'));

-- Último chamado da cidade nos últimos 30 minutos
create function app.partner_call_recent(c uuid)
returns public.partner_calls language sql stable security definer set search_path = '' as $$
  select k.* from public.partner_calls k where k.city_id = c and k.created_at > now() - interval '30 minutes'
  order by k.created_at desc limit 1;
$$;
revoke all on function app.partner_call_recent(uuid) from public, anon, authenticated;

-- A central chama. Quem tem a tela Central (equipe da cidade). Devolve quantos foram chamados.
create function public.city_call_partners(city uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  last public.partner_calls;
  cid uuid;
  who uuid;
  n int := 0;
  sent boolean := false;
  bonus int := app.peak_bonus(city);
  cname text := (select c.name from public.cities c where c.id = city);
  msg text;
begin
  perform app.require_city_staff(city);
  -- uma cidade por vez: dois cliques ao mesmo tempo não viram dois chamados
  perform pg_advisory_xact_lock(hashtext('partner_call:' || city::text));
  last := app.partner_call_recent(city);
  if last.id is not null then
    raise exception 'Os entregadores já foram chamados às %. Dá para chamar de novo a partir das %.',
      to_char(last.created_at at time zone 'America/Sao_Paulo', 'HH24:MI'),
      to_char((last.created_at + interval '30 minutes') at time zone 'America/Sao_Paulo', 'HH24:MI');
  end if;
  insert into public.partner_calls (city_id, created_by, bonus_cents) values (city, (select auth.uid()), bonus) returning id into cid;
  msg := case when bonus > 0 then format('Se puder, fique online. Agora cada entrega paga + %s. Sem obrigação.', app.brl(bonus))
              else 'Se puder, fique online para receber pedidos. Sem obrigação.' end;
  for who in
    select p.id from public.partners p
    where p.city_id = city and p.status = 'aprovado' and not p.online and not p.moto_only
  loop
    n := n + 1;
    if app.push_enqueue(city, who, 'parceiro', 'chamado', left(format('Muito pedido em %s agora', cname), 80), msg,
                        jsonb_build_object('url', '/'), 'chamado:' || cid, now() + interval '30 minutes') then
      sent := true;
    end if;
  end loop;
  update public.partner_calls set called = n where id = cid;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (city, (select auth.uid()), 'partner_calls', cid::text, 'chamar_entregadores', null,
          jsonb_build_object('called', n, 'bonus_cents', bonus));
  if sent then perform app.push_kick(); end if;
  return jsonb_build_object('called', n, 'at', now(), 'next_at', now() + interval '30 minutes');
end $$;
revoke all on function public.city_call_partners(uuid) from public, anon;
grant execute on function public.city_call_partners(uuid) to authenticated;

-- App do entregador: mostra o chamado recente (só para quem está desligado ver o convite)
create or replace function public.partner_peak()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me public.partners := app.me_partner(); w public.peak_windows; boost timestamptz; k public.partner_calls;
begin
  w := app.peak_now(me.city_id);
  boost := app.peak_boost_until(me.city_id);
  k := app.partner_call_recent(me.city_id);
  return jsonb_build_object(
    'bonus_cents', case when app.city_rule(me.city_id, 'peak_bonus_enabled', 0) = 1 or boost is not null
                        then greatest(app.city_rule(me.city_id, 'peak_bonus_cents', 100), 0)::int else 0 end,
    'active', w.id is not null or boost is not null,
    'until', case when boost is not null and (w.id is null or to_char(boost at time zone 'America/Sao_Paulo', 'HH24:MI:SS') > w.end_time::text)
                  then to_char(boost at time zone 'America/Sao_Paulo', 'HH24:MI:SS') else w.end_time::text end,
    'max_partners', w.max_partners,
    'call', case when k.id is not null and not me.moto_only then jsonb_build_object('at', k.created_at, 'bonus_cents', k.bonus_cents) end,
    'waiting', me.online and app.peak_waiting(me.id, me.city_id),
    'ahead', case when me.online then app.peak_ahead(me.id, me.city_id) else null end,
    'windows', (select coalesce(jsonb_agg(jsonb_build_object('weekday', p.weekday, 'start_time', p.start_time, 'end_time', p.end_time) order by p.weekday, p.start_time), '[]')
      from public.peak_windows p where p.city_id = me.city_id));
end $$;
revoke all on function public.partner_peak() from public, anon;
grant execute on function public.partner_peak() to authenticated;

-- Central: último chamado dos últimos 30 minutos (para mostrar "chamados às 18:10" no lugar do botão)
create function public.city_last_call(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare k public.partner_calls;
begin
  perform app.require_city_staff(city);
  k := app.partner_call_recent(city);
  if k.id is null then return null; end if;
  return jsonb_build_object('at', k.created_at, 'called', k.called, 'next_at', k.created_at + interval '30 minutes',
    'came', (select count(*)::int from public.partner_sessions s join public.partners p on p.id = s.partner_id
             where p.city_id = city and s.started_at >= k.created_at and not p.moto_only));
end $$;
revoke all on function public.city_last_call(uuid) from public, anon;
grant execute on function public.city_last_call(uuid) to authenticated;
