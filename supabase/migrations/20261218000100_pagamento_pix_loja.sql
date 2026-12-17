-- Pedido lançado pela central/loja que o cliente já pagou por Pix direto na conta da loja.
-- (Arquivo separado: um valor novo de enum só pode ser usado depois que esta migração termina.)
alter type public.payment_method add value if not exists 'pix_loja';
