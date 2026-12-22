-- Lote C: lei e confiança do cliente.
-- 1) "Para onde vai seu dinheiro": o cliente vê, em cada pedido, quanto fica com a loja, com o
--    entregador e com a plataforma (Portaria Senacon 61/2026). Sai por função porque a comissão
--    é coluna reservada.
-- 2) "Meus dados" (LGPD art. 18): o cliente baixa uma cópia de tudo o que o app guarda dele.

create or replace function public.my_order_split(order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  o public.orders;
  store_c int;
  courier_c int;
  rest int;
  has_courier boolean;
begin
  select * into o from public.orders x where x.id = order_id;
  if uid is null or o.id is null or o.customer_id is distinct from uid then
    raise exception 'Pedido não encontrado';
  end if;
  store_c := (app.order_split(o)->>'store_cents')::int;
  has_courier := o.type = 'entrega' and not o.own_delivery;
  -- O ganho do entregador é fechado quando ele aceita a entrega (já inclui bônus e Bandeira 2)
  if has_courier then courier_c := o.partner_amount_cents; end if;
  rest := o.total_cents - store_c - coalesce(courier_c, 0);
  return jsonb_build_object(
    'total_cents', o.total_cents,
    'store_cents', store_c,
    'has_courier', has_courier,
    'own_delivery', o.own_delivery,
    'courier_cents', courier_c,
    'courier_pending', has_courier and courier_c is null,
    'platform_cents', greatest(rest, 0),
    -- quando descontos, cashback ou bônus passam do que a plataforma recebeu, ela completa do bolso
    'platform_paid_cents', greatest(-rest, 0));
end $$;
revoke execute on function public.my_order_split(uuid) from public, anon;
grant execute on function public.my_order_split(uuid) to authenticated;

create or replace function public.my_data_export()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  p public.profiles;
  result jsonb;
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;
  select * into p from public.profiles where id = uid;
  result := jsonb_build_object(
    'gerado_em', to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI'),
    'cadastro', jsonb_build_object(
      'nome', p.full_name, 'telefone', p.phone, 'cpf', p.cpf, 'email', p.email, 'nascimento', p.birth_date,
      'conta_criada_em', p.created_at, 'codigo_de_indicacao', p.referral_code),
    'aceites', jsonb_build_object(
      'termos_aceitos_em', p.terms_accepted_at, 'versao_dos_termos', p.terms_version,
      'promocoes_por_notificacao', p.marketing_consent,
      'promocoes_por_email', p.marketing_email_consent, 'email_aceito_em', p.marketing_email_consent_at),
    'enderecos', (select coalesce(jsonb_agg(jsonb_build_object(
        'apelido', a.label, 'rua', a.street, 'numero', a.number, 'complemento', a.complement,
        'referencia', a.reference, 'bairro', n.name, 'cidade', c.name, 'local_marcado', a.location is not null,
        'criado_em', a.created_at) order by a.created_at), '[]')
      from public.addresses a join public.cities c on c.id = a.city_id
      left join public.neighborhoods n on n.id = a.neighborhood_id where a.profile_id = uid),
    'pedidos', (select coalesce(jsonb_agg(jsonb_build_object(
        'numero', o.number, 'data', o.created_at, 'loja', s.name, 'tipo', o.type, 'situacao', o.status,
        'pagamento', o.payment_method, 'produtos_centavos', o.subtotal_cents, 'entrega_centavos', o.delivery_fee_cents,
        'desconto_centavos', o.discount_cents, 'total_centavos', o.total_cents, 'endereco', o.address_snapshot,
        'observacao', o.notes,
        'itens', (select coalesce(jsonb_agg(jsonb_build_object('nome', i.product_snapshot->>'name', 'quantidade', i.quantity,
                    'total_centavos', i.total_cents)), '[]') from public.order_items i where i.order_id = o.id)
        ) order by o.created_at), '[]')
      from public.orders o join public.stores s on s.id = o.store_id where o.customer_id = uid),
    'avaliacoes', (select coalesce(jsonb_agg(jsonb_build_object('pedido', o.number, 'nota_da_loja', r.store_rating,
        'nota_do_entregador', r.partner_rating, 'comentario', r.comment, 'data', r.created_at) order by r.created_at), '[]')
      from public.reviews r join public.orders o on o.id = r.order_id where r.customer_id = uid),
    'gorjetas', (select coalesce(jsonb_agg(jsonb_build_object('pedido', o.number, 'valor_centavos', t.amount_cents,
        'data', t.created_at) order by t.created_at), '[]')
      from public.order_tips t join public.orders o on o.id = t.order_id where t.customer_id = uid),
    'lojas_favoritas', (select coalesce(jsonb_agg(s.name order by s.name), '[]')
      from public.favorite_stores f join public.stores s on s.id = f.store_id where f.profile_id = uid),
    'saldo_e_cashback', (select coalesce(jsonb_agg(jsonb_build_object('tipo', w.kind, 'valor_centavos', w.amount_cents,
        'data', w.created_at) order by w.created_at), '[]')
      from public.wallet_entries w where w.owner_type = 'cliente' and w.owner_id = uid),
    'pedidos_de_ajuda', (select coalesce(jsonb_agg(jsonb_build_object('assunto', t.subject, 'texto', t.body,
        'resposta', t.reply, 'situacao', t.status, 'data', t.created_at) order by t.created_at), '[]')
      from public.support_tickets t where t.author_id = uid),
    'celulares_que_recebem_avisos', (select count(*) from public.push_tokens t where t.profile_id = uid));

  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (p.city_id, uid, 'profiles', uid::text, 'baixar_meus_dados', null, jsonb_build_object('at', now()));
  return result;
end $$;
revoke execute on function public.my_data_export() from public, anon;
grant execute on function public.my_data_export() to authenticated;
