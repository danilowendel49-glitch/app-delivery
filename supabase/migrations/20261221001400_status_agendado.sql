-- Status novo do pedido: "agendado" (guardado até a hora de ir para a loja).
-- Fica num arquivo só dele porque o Postgres não deixa usar um valor novo de enum
-- na mesma transação em que ele é criado.
alter type public.order_status add value if not exists 'agendado' after 'aguardando_pagamento';
