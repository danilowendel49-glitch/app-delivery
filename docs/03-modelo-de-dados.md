# Modelo de dados inicial

Banco: PostgreSQL (Supabase) com PostGIS. Toda tabela de operação tem `city_id`. Nomes em inglês no código; descrições em português.

| Tabela | Campos principais | Observação |
| --- | --- | --- |
| `franchises` | id, nome, documento, contato, plano de cobrança | Dono de uma ou mais cidades |
| `cities` | id, franchise_id, nome, uf, fuso, área (polígono), status (implantacao, ativa, pausada), regras (json: tempo de aceite, comissão padrão, bônus chuva) | Isolamento de tudo |
| `profiles` | id (= auth user), nome, telefone, cpf, papel, city_id, store_id | Um usuário pode ter mais de um papel |
| `addresses` | id, profile_id, city_id, texto, número, complemento, referência, ponto (geography), bairro_id | Só endereços da cidade atual aparecem |
| `neighborhoods` | id, city_id, nome, polígono, taxa_entrega | Taxa por bairro |
| `delivery_fee_rules` | id, city_id, tipo (bairro, km), faixas json, adicional_chuva | |
| `segments` | id, city_id, nome, ícone, ordem | Lanches, Pizza, Mercado... |
| `stores` | id, city_id, nome, documento, segmento_id, logo, capa, endereço, ponto, área de entrega (polígono), pedido_minimo, tempo_preparo, comissão_pct, subconta_gateway, status, nota | |
| `store_hours` | store_id, dia_semana, abre, fecha | Mais feriados por cidade |
| `store_staff` | store_id, profile_id, permissões | |
| `menu_categories` | id, store_id, nome, ordem, horário opcional | |
| `products` | id, store_id, categoria_id, nome, descrição, preço, foto, ativo, estoque | |
| `option_groups` | id, product_id, nome, mín, máx, obrigatório | "Escolha até 3" |
| `options` | id, group_id, nome, preço, ativo | |
| `carts` | id, profile_id, store_id, itens json, atualizado_em | Carrinho abandonado |
| `orders` | id, número, city_id, store_id, cliente_id, endereço snapshot, tipo (entrega, retirada), agendado_para, status, subtotal, taxa_entrega, desconto, taxa_servico, total, forma_pagamento, troco_para, código_entrega, obs | |
| `order_items` | order_id, product snapshot, quantidade, opções snapshot, preço | Guarda cópia do preço do momento |
| `order_events` | order_id, status, em, por | Linha do tempo e auditoria |
| `payments` | id, order_id, gateway, gateway_id, método, valor, status, split json | Webhooks atualizam |
| `refunds` | id, payment_id, valor, motivo, aprovado_por | |
| `partners` | id (profile), city_id, tipo (moto, carro), veículo, placa, docs, status, nota, taxa_aceite, online, posição (geography), atualizado_em | Entregador e motorista |
| `dispatch_offers` | id, order_or_ride_id, partner_id, valor, enviado_em, respondido_em, resposta | Histórico do despacho |
| `rides` | id, city_id, passageiro_id, partner_id, categoria, origem, destino, preço, status, código, eventos | Fase 3 |
| `wallet_entries` | id, owner_type (loja, parceiro, cidade, cliente), owner_id, tipo, valor, referência, semana | Base do fechamento |
| `payouts` | id, owner, semana, valor, status, comprovante | Repasse de segunda |
| `coupons` | id, city_id, store_id opcional, código, tipo, valor, regras, validade, limite | |
| `campaigns` | id, city_id, gatilho, canal (push, whatsapp), mensagem, cupom, agenda | |
| `banners` | id, city_id, imagem, link, início, fim, ordem | |
| `reviews` | id, order_id, nota_loja, nota_entregador, comentário, resposta_loja, moderado | |
| `support_tickets` | id, city_id, pedido, autor, assunto, fotos, status | |
| `franchise_leads` | id, cidade, nome, contato, etapa, próximos passos | Painel da rede |
| `franchise_invoices` | id, franchise_id, mês, valor, status | Royalties |
| `audit_log` | id, quem, o_que, antes, depois, quando | |
