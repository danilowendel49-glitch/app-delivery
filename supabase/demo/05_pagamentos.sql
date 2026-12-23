-- Demonstração da aba Pagamentos: duas maquininhas fictícias em Orizona, a hamburgueria com o dinheiro
-- da maquininha ficando com o franqueado e a forma (crédito, débito, Pix) nos pedidos já feitos.
do $$
declare
  orizona constant uuid := 'c0000000-0000-0000-0000-00000000000a';
  burger constant uuid := '5a000000-0000-0000-0000-000000000001';
begin
  insert into public.city_card_machines (city_id, operator, label, serial, accepts_credit, accepts_debit, accepts_pix, credit_bp, debit_bp, pix_bp, is_default, notes)
  values (orizona, 'stone', 'Stone da central', '0001', true, true, true, 319, 149, 75, true, 'Exemplo fictício'),
         (orizona, 'pagbank', 'PagBank reserva', null, true, true, false, 349, 199, 0, false, 'Exemplo fictício');
  update public.stores set card_held_by = 'operacao' where id = burger;
  -- pedidos de maquininha já feitos: a forma vai variando; os da hamburgueria ficam com o franqueado
  update public.orders o set card_kind = (array['credito', 'debito', 'pix'])[1 + abs(hashtext(o.id::text)) % 3],
                             on_delivery_holder = case when o.store_id = burger then 'operacao' else 'loja' end
  where o.city_id = orizona and o.payment_method = 'cartao_entrega';
end $$;
