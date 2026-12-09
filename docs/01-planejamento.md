# Planejamento — App de delivery próprio

> Cópia do documento de planejamento aprovado em 08/12/2026. A versão viva fica em https://claude.ai/artifact/WCHdBdFMrgVhBfpnmqDjoh (conta original).

## Resumo

O plano é construir um app próprio, com marca própria, que substitui o Mais Delivery em Orizona-GO e Leopoldo de Bulhões-GO e acaba com o trabalho manual da operação. O MVP traz só o que é usado hoje, deixa automáticos o repasse, a cobrança, o despacho e o marketing, e ganha um visual no nível de iFood e 99.

- **Custo atual:** R$ 4.192,56 por mês só em Orizona (R$ 199 fixo + 1% dos pedidos orgânicos + R$ 0,50 por pedido lançado), mais de R$ 45 mil por ano por cidade.
- **Tamanho de Orizona:** 125 lojas, R$ 374 mil em pedidos orgânicos em novembro/2026 e R$ 3,79 milhões nos últimos 12 meses.
- **Objetivo:** menos tempo no operacional e mais tempo para crescer. Depois entram no mesmo app a entrega de produtos e as corridas de passageiro, como a 99 faz. A plataforma já nasce pronta para várias cidades e para a venda de franquias.

## Decisões já tomadas

- **Fora do MVP:** gerar cobranças, cobrança avulsa, listar cobranças e bloqueio de loja inadimplente (itens 28 a 31 do inventário), comanda/mesas (68), cobranças no painel da loja (81) e integração iFood (82).
- **Repasse:** hoje o dinheiro entra na conta do Reinaldo e ele repassa às lojas toda segunda à mão. No app novo o repasse é automático: split no pagamento online, e fechamento semanal calculado para o que foi pago na entrega.
- **Cidades separadas:** cada cidade tem o próprio catálogo, painel, clientes, lojas e entregadores. O cliente de uma cidade não pede na outra.

## Trabalho manual que precisa acabar

- Repasse semanal às lojas feito à mão.
- Push e cupom criados um a um quase toda noite.
- Categorias de todas as lojas misturadas no painel do franqueado.
- Entregadores e lojas "em análise" parados desde janeiro.
- Carrinhos abandonados listados, mas sem mensagem automática.
- Pedido parado em "Sem entregador": hoje o entregador escolhe e o sistema não despacha.
- Atraso e reclamação de "chegou frio" sem alerta.

## Problemas do app atual que o novo deve resolver

**Cliente:** escolha de cidade confusa (o certo é detectar pelo GPS), endereços de outras cidades misturados, pedido que fica "não enviado" depois de pagar, nomes de pagamento confusos, taxa R$ 0,00 que vira R$ 5,00 no fim, adicionais numa lista corrida sem grupos e visual fraco.

**Entregador:** relatório raso, todos os pedidos parecem iguais (sem distância e sem valor real), dados do cliente aparecem antes de aceitar, nenhuma sugestão de juntar entregas na mesma rota.

## Escopo do MVP

| Peça | Plataforma | O que entra |
| --- | --- | --- |
| App do cliente | Android, iOS e web (PWA) | Cidade pelo GPS; vitrine com banners, promoções, abertos agora e segmentos; busca; cardápio com sabores, adicionais em grupos e níveis; carrinho com "peça também"; endereço só da cidade atual com pino no mapa; Pix e cartão online, dinheiro e cartão na entrega com nomes claros; cupom; acompanhamento no mapa; avaliação; cashback, indique e ganhe, extrato |
| Painel da loja | Web, Windows (impressora), Android e iOS | Pedidos em lista e Kanban com alerta sonoro; impressão completa e de cozinha; cardápio (categorias próprias, produtos, sabores, adicionais, níveis, estoque); promoções e cupons; horários e pausa; funcionários com permissão; entregador próprio opcional; avaliações com resposta; relatórios; extrato de repasses; QR Code e link da loja |
| App do entregador | Android e iOS | Cadastro com fotos de documentos; online/offline; oferta de pedido; rota até loja e cliente; código de entrega; ganhos; contrato aceito no cadastro |
| Painel da cidade | Web | Dashboard; pedidos em lista, Kanban e mapa; lançar pedido; lojas, segmentos, bairros e taxa por bairro ou km; formas de pagamento; entregadores; cupons; motivos de cancelamento; clientes; feriados; comissões por loja; regras da cidade; banners; push; cashback e indique e ganhe; carrinhos abandonados; moderação de avaliações; avisos às lojas; subgerência com permissões; relatórios; Pixel Meta e Google |

Ficam para depois: SMS em massa (trocar por WhatsApp), e-mail marketing, gamificação, lojas nacionais, API para PDV de terceiros, comanda/mesas, integração iFood e Power BI.

## Automações

| Hoje (manual) | No app novo (automático) | Fase |
| --- | --- | --- |
| Repasse às lojas toda segunda | Split no Pix e cartão; pedidos pagos na entrega entram num extrato e são compensados no repasse seguinte | MVP |
| Pedido parado "Sem entregador" | Despacho automático para o entregador mais perto e livre, com tempo para aceitar; se ninguém aceitar, sobe a prioridade e avisa o admin | MVP |
| Push e cupom toda noite | Campanhas agendadas e por gatilho (sumido há 15 dias, primeiro pedido, aniversário, chuva, segunda fraca) | MVP |
| Carrinho abandonado só listado | WhatsApp ou push 20 minutos depois, com cupom opcional | MVP |
| Categorias de todas as lojas no painel | Cada loja cuida do próprio cardápio; cadastro por foto do cardápio ou link do Instagram lido por IA | MVP |
| Aprovação parada | Cadastro guiado com documentos, contrato aceito e fila de aprovação com lembrete | MVP |
| Atraso sem aviso | Alerta quando passa a meta de coleta ou entrega; botão "pedir pressa" | MVP |
| Olhar relatório | Resumo diário no WhatsApp do franqueado e de cada loja | Fase 2 |

## Multi-serviço

1. Comida e lojas (MVP): restaurantes, mercado, farmácia, bebidas, pet, gás e água.
2. Entrega de pacotes ponto a ponto (fase 2), com os mesmos entregadores.
3. Entregas para lojas fora do app (fase 2).
4. Corridas de passageiro em moto e carro (fase 3).

## Várias cidades e franquias

Três níveis de acesso: **rede** (dono da marca, vê todas as cidades), **cidade** (franqueado, vê só a sua) e **loja** (vê só a própria loja). Um app único nas lojas Apple e Google para todas as cidades.

Funções de franquia: página "Leve o app para sua cidade" com funil de interessados; abrir cidade em um clique a partir de um modelo; cobrança automática do franqueado (mensalidade, percentual ou valor por pedido, configurável por cidade); split com loja, franqueado e rede; ranking entre cidades; treinamentos dentro do painel; campanhas nacionais; redes nacionais com cardápio único; chamados de suporte.

## Fases

1. Desenho (feito: planejamento e protótipos).
2. MVP em Orizona com 5 a 10 lojas de teste.
3. Migração das 125 lojas e da base de clientes.
4. Leopoldo de Bulhões no mesmo sistema.
5. Fase 2: pedido por WhatsApp com IA, resumo diário, pacotes, site da loja.
6. Fase 3: corridas de passageiro e venda de franquias.

## O que não pode ficar de fora (além do app)

Contrato com o Mais Delivery (multa, exclusividade, dados), marca registrada no INPI, Circular de Oferta de Franquia (Lei 13.966/2019), gateway com split e orientação do contador (inclusive IBS/CBS), LGPD e exclusão de conta, contrato de autônomo e seguro dos entregadores, custos mensais da plataforma, plano de migração e lançamento, segurança e backup, app leve para internet fraca, e metas de sucesso.
