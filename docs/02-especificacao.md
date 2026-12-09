# Especificação técnica

Documento para quem vai construir. Descreve o que o sistema faz, as regras e as integrações. As telas estão desenhadas nos protótipos (pasta `prototipos/`).

## 1. Visão das peças

| Peça | Usuário | Plataforma | Protótipo |
| --- | --- | --- | --- |
| App do cliente | Cliente final | Android, iOS, web (PWA) | `prototipos/1-app-cliente` e aba Corrida em `6-corridas-passageiro` |
| App do parceiro (entregador e motorista) | Entregador, motorista | Android, iOS | `prototipos/2-app-entregador` e tela Motorista em `6-corridas-passageiro` |
| Painel da loja | Dono e funcionários da loja | Web responsivo + app de impressão no Windows | `prototipos/3-painel-loja` |
| Painel da cidade | Franqueado e subgerentes | Web | `prototipos/4-painel-cidade` |
| Painel da rede | Dono da marca | Web | `prototipos/5-painel-rede-franquias` |
| Backend | Todos | Nuvem | — |

Um único backend serve todos. Cada registro pertence a uma **cidade** (`city_id`) e o acesso é filtrado por ela.

## 2. Papéis e permissões

| Papel | Vê | Pode |
| --- | --- | --- |
| `rede_admin` | Todas as cidades | Criar cidades, franqueados, regras da rede, cobrança dos franqueados |
| `cidade_admin` | Só a sua cidade | Tudo da operação da cidade |
| `cidade_operador` | Só a sua cidade | Permissões escolhidas pelo admin (ex.: só pedidos) |
| `loja_dono` | Só a sua loja | Tudo da loja |
| `loja_funcionario` | Só a sua loja | Permissões escolhidas (ex.: só pedidos e impressão) |
| `parceiro` | Ofertas e as próprias corridas | Aceitar, entregar, ver ganhos |
| `cliente` | Lojas da cidade atual e os próprios pedidos | Comprar, avaliar, pedir corrida |

Regra de ouro: toda consulta no banco é limitada por cidade e por papel (Row Level Security no Postgres).

## 3. Ciclo do pedido (delivery)

Estados: `criado` → `aguardando_pagamento` (só Pix/cartão online) → `enviado_loja` → `aceito` → `em_preparo` → `pronto` → `coletado` → `entregue`. Saídas: `cancelado_cliente`, `cancelado_loja`, `cancelado_sistema`, `recusado`.

Regras:
- Pix: gera cobrança no gateway; o pedido só vai para a loja quando o webhook confirma o pagamento. Expira em 10 min.
- A loja tem X minutos para aceitar (configurável por cidade, padrão 3). Passou: liga/WhatsApp para a loja, alerta no painel da cidade; passou 2X: cancela e reembolsa sozinho.
- Retirada no balcão pula a etapa de entregador.
- Pedido agendado entra na fila da loja no horário marcado menos o tempo de preparo.
- Cada mudança de estado grava data/hora (linha do tempo) e notifica o cliente.
- O código de entrega (4 números) é exigido para marcar `entregue`.

## 4. Despacho automático

1. Quando o pedido fica `em_preparo` (ou X min antes do preparo previsto), o sistema busca parceiros `online`, livres, a até N km da loja, ordenados por distância, nota e taxa de aceite.
2. Oferece ao primeiro com 30 s para aceitar (15 s em corrida). Recusou ou expirou: próximo.
3. Depois de 3 rodadas sem aceite: aumenta o valor com bônus configurável e alerta o painel da cidade ("Precisa de você").
4. Agrupamento: se outro pedido da mesma loja (ou de loja a até 300 m) vai para bairro próximo, oferece os dois juntos.
5. Antes de aceitar, o parceiro vê valor, distâncias e bairro. Nome, telefone mascarado e endereço completo só depois.

## 5. Preço, taxas e dinheiro

- **Taxa de entrega:** por bairro ou por km (faixas), definida pela cidade; a loja pode subsidiar (frete grátis acima de R$ X). Adicional automático de chuva/pico ligado pela cidade.
- **Comissão:** percentual por loja (padrão da cidade, ex.: 8%), sobre o subtotal.
- **Ganho do entregador:** valor por entrega + km extra + bônus; corridas: percentual do valor (ex.: 90%).
- **Taxa de serviço ao cliente:** opcional, desligada por padrão.
- **Split (pagamento online):** no momento do pagamento, o gateway divide: loja recebe subtotal − comissão; cidade recebe comissão + taxa de entrega; entregador recebe pela carteira semanal. Cada loja e cada franqueado é uma subconta no gateway.
- **Pagamento na entrega (dinheiro/maquininha):** a loja ou o entregador fica com o dinheiro; o sistema registra quanto deve a quem e compensa no fechamento semanal.
- **Fechamento semanal (segunda):** calcula o saldo de cada loja e de cada entregador; mostra para conferência; paga por Pix em lote (ou cobra quem ficou devendo). Extrato enviado no WhatsApp.
- **Reembolso:** cancelamento antes da loja aceitar = reembolso total automático. Depois, segue a política (quem errou paga), com aprovação no painel da cidade.
- **Cobrança do franqueado (rede):** mensalidade e/ou royalties calculados todo mês e cobrados no dia 5.

## 6. Cardápio

Loja → categorias (da própria loja) → produtos → grupos de complementos (mínimo, máximo, obrigatório) → opções com preço. Suporte a pizza meio a meio (maior preço ou média, escolha da loja), tamanhos, estoque e "esgotado hoje", horários por categoria (ex.: café da manhã), fotos. Importação por planilha e por foto do cardápio lida por IA, sempre com revisão da loja.

## 7. Marketing

Cupons (valor, %, frete grátis, primeiro pedido, por loja ou da cidade, limite de uso, validade), banners por cidade com agendamento, push e WhatsApp segmentados, gatilhos automáticos (sumido há 15 dias, carrinho abandonado após 20 min, aniversário, chuva, dia fraco), cashback em carteira, indique e ganhe. Pixel Meta e Google Analytics no app web.

## 8. Corridas de passageiro (fase 3)

Categorias por cidade (moto, carro, carro grande) com tabela: bandeirada + km + minuto, mínimo. Preço fechado antes de pedir. Código de 4 números para iniciar. Compartilhar viagem, botão de segurança (190 + localização), alerta de parada fora da rota. Cadastro do motorista com CNH com EAR, documento e foto do veículo, antecedentes. Mesma carteira do entregador.

## 9. Integrações

| Função | Recomendação | Alternativa |
| --- | --- | --- |
| Pagamento com split, Pix, cartão, subcontas | Asaas (já usado pelo Reinaldo) | Pagar.me, Mercado Pago |
| Mapas, endereço e rotas | Google Maps Platform (Places, Geocoding, Routes) | Mapbox ou MapLibre com OpenStreetMap, mais barato |
| Push | Expo Notifications (FCM/APNs) | OneSignal |
| WhatsApp | WhatsApp Business Platform (Cloud API da Meta) | Provedor parceiro (Z-API não oficial: evitar) |
| SMS de login | Supabase Auth com Twilio ou provedor nacional | Login por WhatsApp |
| Impressora térmica | Pequeno app Windows (Tauri ou Electron) que recebe pedidos e imprime ESC/POS | QZ Tray |
| IA (cardápio por foto, atendimento, resumo) | API do Claude | — |
| Erros e monitoramento | Sentry | — |
| Nota fiscal de serviço | Emissão pelo gateway ou por um emissor de NFS-e | Contador |

## 10. Requisitos não funcionais

- App do cliente abre em menos de 3 s em Android simples com 4G fraco; imagens otimizadas.
- Tempo real (novos pedidos, posição do entregador) por websockets.
- Disponibilidade alta na sexta e sábado à noite; backups diários; ambiente de testes separado do de produção.
- LGPD: consentimento de marketing, exclusão de conta, dados de clientes acessíveis só ao necessário.
- Login com dois fatores nos painéis; registro de auditoria.
- Tudo em português do Brasil, moeda R$, fuso America/Sao_Paulo.
