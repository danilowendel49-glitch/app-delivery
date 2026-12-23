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
