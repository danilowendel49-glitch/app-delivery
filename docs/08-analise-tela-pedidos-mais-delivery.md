# Análise da tela "Pedidos" do painel Mais Delivery (Orizona)

Lida em 17/12/2026, só olhando. Nada foi alterado no Mais Delivery (nenhum status, entregador ou pagamento mexido).
Dados de clientes reais não foram copiados para cá.

## O que a tela antiga tem

| Função | Como é lá | No nosso app |
|---|---|---|
| Lista de pedidos | Tabela com loja, cliente, entregador, pedido e situação; cada linha pintada pela cor da situação | **Novo:** "Todos os pedidos" com faixa colorida por situação |
| Filtros | Situação, data inicial e final, busca livre, busca por coluna, 10/25/50/100 por página | **Novo:** período (até 3 meses), situação, loja, busca (nº, cliente, telefone, entregador, bairro), por página e páginas |
| Exportar | Copiar, CSV, Excel, PDF, imprimir | **Novo:** planilha que abre certo no Excel (";" e vírgula) e imprimir lista |
| Kanban | Colunas por situação, cartão com nº, selos, cliente, loja, bairro de retirada → entrega, valor, entregador | Já tínhamos. **Novo:** selos e cor da situação no cartão |
| Selos | "Possui bebida", "Pedido lançado", "Reembolsado" | **Novo:** Bebida, 1º pedido, Lançado, Reembolsado |
| Trocar situação e entregador direto na lista | Caixa de seleção em cada linha | Não copiado de propósito: no nosso app a situação segue regras (loja aceita, código de entrega). A central passa o entregador no detalhe |
| Visualizar pedido | Abas Pedido, Detalhes (itens com adicionais), Cliente, Histórico de alterações, Chat | **Novo:** detalhe completo: itens e adicionais, conta (subtotal, entrega, cupom, saldo, total, comissão), pagamento com código do Asaas e reembolso, cliente/loja/entregador, histórico com quem fez e quanto tempo ficou em cada passo |
| Impressão completa / cozinha | PDF | **Novo:** imprimir completa ou só cozinha (sem valores) pelo navegador. A impressora térmica da loja continua automática |
| Avisar estabelecimento | Link de WhatsApp para a loja | **Novo:** "Avisar a loja", "WhatsApp do cliente" e "WhatsApp do entregador" com mensagem pronta |
| Ver pagamento online | Consulta o gateway | Mostramos a situação que o Asaas já mandou (webhook), sem botão |
| Lançar pedido | Loja, telefone, nome, entrega/retirada, bairro, endereço, valor, taxa, já pago?, forma, situação, bebida, observação | **Novo:** igual, na central e no painel da loja. Taxa vem do bairro. Telefone novo vira conta (o cliente vê o pedido quando entrar no app). Nova forma "Pix pago direto à loja" |
| Título da aba "NOVO PEDIDO (1)" | Avisa pedido novo | **Novo:** aba mostra "(1) Novo pedido" e som de alerta na central |
| Pedidos no mapa | Mapa com pedidos, lojas, entregadores e "pontos de atenção" | **Falta:** precisa da chave do Google Maps. Os "pontos de atenção" já existem no "Precisa de você agora" |
| Alterar subtotal | Botão no detalhe | **Feito (22/12):** a central altera o valor dos produtos de pedido em andamento pago na entrega ou direto à loja, com motivo e histórico. Pedido pago pelo app não muda |
| Chat do pedido | Aba de chat | **Falta:** fase 2 (chat dentro do app) |

## Regras de dinheiro novas
- Pedido lançado: total = valor + entrega, em centavos. Não cobra online.
- "Pix pago direto à loja" conta no repasse de segunda como dinheiro que já ficou com a loja (igual maquininha): a loja fica devendo comissão e entrega.
- Comissão do pedido lançado é a mesma da loja (no Mais é configurável à parte; dá para separar depois).
