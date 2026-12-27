-- Demonstração do Caixa: pedidos pagos em dinheiro entregues hoje (para a conferência do dia),
-- um vale parcelado e uma bonificação. Tudo fictício.
do $$
declare
  orizona constant uuid := 'c0000000-0000-0000-0000-00000000000a';
  burger constant uuid := '5a000000-0000-0000-0000-000000000001';
  acai constant uuid := '5a000000-0000-0000-0000-000000000003';
  owner constant uuid := 'a0000000-0000-0000-0000-000000000004';
  franq constant uuid := 'a0000000-0000-0000-0000-000000000002';
  customers uuid[] := array['a0000000-0000-0000-0000-000000000006', 'a0000000-0000-0000-0000-000000000020',
    'a0000000-0000-0000-0000-000000000021']::uuid[];
  partners uuid[] := array['a0000000-0000-0000-0000-000000000008', 'a0000000-0000-0000-0000-000000000011']::uuid[];
  change int[] := array[5000, null, 10000, null, 6000, null];
  i int;
  cust uuid;
  st uuid;
  o uuid;
  dcode text;
  back interval;
begin
  if exists (select 1 from public.orders where notes = 'demo caixa') then return; end if;
  perform app.as_server();
  delete from public.store_hours where store_id in (burger, acai);
  insert into public.store_hours (store_id, weekday, opens_at, closes_at)
  select s, d, '00:00', '00:00' from unnest(array[burger, acai]) s cross join generate_series(0, 6) d;

  for i in 1..6 loop
    cust := customers[1 + (i % 3)];
    st := case when i % 3 = 0 then acai else burger end;
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', cust, 'role', 'authenticated')::text, true);
    o := (public.place_order(st, 'entrega', (select a.id from public.addresses a where a.profile_id = cust limit 1),
            (select jsonb_build_array(jsonb_build_object('product_id', p.id, 'quantity', 2 + (i % 3)))
             from public.products p where p.store_id = st and p.name = 'Item simples'),
            'dinheiro_entrega', null, change[i], 'demo caixa') ->> 'order_id')::uuid;
    -- o código de entrega só o cliente enxerga: ele mesmo lê, como no app
    dcode := public.my_order_code(o);
    perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
    perform public.store_accept_order(o);
    perform set_config('request.jwt.claims', json_build_object('sub', franq, 'role', 'authenticated')::text, true);
    perform public.city_assign_partner(o, partners[1 + (i % 2)]);
    perform set_config('request.jwt.claims', json_build_object('sub', partners[1 + (i % 2)], 'role', 'authenticated')::text, true);
    perform public.partner_pickup_order(o);
    perform public.complete_order(o, dcode);
    perform set_config('role', 'postgres', true);

    -- Espalha as entregas pelos últimos minutos, sem sair do dia de hoje
    back := least(make_interval(mins => (7 - i) * 9),
                  now() - (app.sp_day(now())::timestamp at time zone 'America/Sao_Paulo') - interval '1 minute');
    update public.order_events e set at = e.at - back where e.order_id = o;
    update public.orders set created_at = created_at - back - interval '25 minutes', updated_at = updated_at - back where id = o;
    update public.wallet_entries set created_at = created_at - back where order_id = o;
  end loop;

  delete from public.store_hours where store_id in (burger, acai);
  insert into public.store_hours (store_id, weekday, opens_at, closes_at)
  select s, d, case when d = 0 then '10:00' else '08:00' end::time, '23:00' from unnest(array[burger, acai]) s cross join generate_series(0, 6) d;

  -- Vale parcelado e bonificação, lançados pelo franqueado
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', franq, 'role', 'authenticated')::text, true);
  perform public.city_add_adjustment(orizona, partners[1], 'vale', 15000, 3, null, 'Adiantamento para o conserto da moto');
  perform public.city_add_adjustment(orizona, partners[2], 'bonificacao', 3000, 1, null, 'Cobriu o turno de domingo');
  perform public.city_set_cash_pix(orizona, 'central@demo.app.br', 'Central [MARCA] Orizona');
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
