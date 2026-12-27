-- Demonstração: royalties dos meses passados já fechados e pagos.
-- Sem isto, o fechamento automático das 3h30 (Brasília) cria a conta do mês passado com vencimento
-- já vencido (dia 10) quando a demonstração é recarregada depois do dia 10, e a gestão da cidade
-- aparece "travada pela rede" logo na manhã seguinte. Só para o banco de demonstração.
do $$
declare
  m date;
  first_month date := (select date_trunc('month', min(created_at) at time zone 'America/Sao_Paulo')::date from public.orders);
begin
  perform app.as_server();
  if first_month is null then return; end if;
  m := first_month;
  while m < date_trunc('month', app.sp_today())::date loop
    perform app.close_royalties(m);
    m := (m + interval '1 month')::date;
  end loop;
  update public.city_royalties set status = 'paga', paid_at = due_date::timestamp at time zone 'America/Sao_Paulo', note = 'Demonstração'
  where status = 'aberta' and due_date < app.sp_today();
  perform app.refresh_city_block(c.id) from public.cities c;
end $$;
