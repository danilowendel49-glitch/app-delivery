# Inventário do painel Mais Delivery (Orizona) — marque o que fica

Lido em 08/12/2026, apenas leitura, nada foi alterado.
**Decisões do Reinaldo (08/12):** DESCARTAR 28, 29, 30, 31 (ele recebe e repassa às lojas toda segunda), 68, 81, 82. Leopoldo de Bulhões tem o mesmo painel, só mudam as lojas; cada cidade fica separada.

Como responder: mande os **números que quer DESCARTAR** (ex.: "descartar 14, 22, 41") e, se quiser, os que quer **MELHORAR**. O que você não citar eu considero **MANTER**.
Minha sugestão está na coluna "Sugestão" (M = manter, M+ = manter e automatizar/melhorar, D = descartar, ? = depende de você).

## Números que achei pelo caminho
- Orizona tem **125 estabelecimentos** cadastrados (fora os arquivados).
- Novembro/2026: **R$ 374.305 em pedidos orgânicos** + **501 pedidos lançados**. Vendas dos últimos 12 meses: **R$ 3,79 milhões**.
- Você paga ao Mais Delivery **R$ 4.192,56/mês** (R$ 199 fixo + 1% dos pedidos orgânicos + R$ 0,50 por pedido lançado + SMS/e-mail). Em 12 meses isso passa de **R$ 45 mil** só em Orizona. Esse é o custo que o app próprio substitui.

---

## A. Painel do franqueado (Gerencial / admin da cidade)

### Pedidos e operação
| # | Funcionalidade | O que faz | Sugestão |
|---|---|---|---|
| 1 | Dashboard de vendas | Vendas 7 dias, 12 meses, comparação com ano anterior | M+ (incluir lucro, ticket médio, tempo de entrega) |
| 2 | Lista de pedidos | Todos os pedidos da cidade, filtro por status e data | M |
| 3 | Pedidos em Kanban | Quadro por status (aguardando, preparo, pronto, saiu, entregue) | M |
| 4 | Lançar pedido manual | Franqueado/loja lança pedido que veio por telefone/WhatsApp | M+ (pedido por WhatsApp com IA) |
| 5 | Pedidos no mapa | Ver pedidos no mapa da cidade | M |
| 6 | Avisar estabelecimento / enviar mensagem | Contato com a loja ou cliente a partir do pedido | M+ (chat dentro do app) |
| 7 | Impressão (completa / cozinha) | Comanda impressa | M |
| 8 | Ver pagamento online / reembolso | Consulta pagamento Pix/cartão online | M |

### Cadastros
| # | Funcionalidade | O que faz | Sugestão |
|---|---|---|---|
| 9 | Banners do app | Banners da tela inicial com ordem e ativo/inativo | M+ (agendar início/fim automático) |
| 10 | Segmentos | Categorias da vitrine (Pizza, Açaí, Pet Shop, Hortifruti…) | M |
| 11 | Estabelecimentos | Cadastro das lojas, horário, gateway, aceita cupom, abrir/fechar todos | M |
| 12 | Funcionários da loja | Logins de funcionários por loja | M |
| 13 | Copiar loja para outro marketplace | Duplica loja para outra cidade | M (útil para Leopoldo) |
| 14 | Bairros | Lista de bairros, participa de frete grátis | M+ (trocar por mapa/raio) |
| 15 | Valores de entrega | Taxa por bairro ou por faixa de KM | M+ (cálculo automático por distância) |
| 16 | Categorias de produtos (gerencial) | Hoje as categorias de TODAS as lojas ficam misturadas aqui ("AÇAÍ - BRUTUS", "2 L - KING SALGADOS"…) | M+ (cada loja cuida das suas) |
| 17 | Subcategorias | Idem, ex. tamanhos de copo de açaí | M+ |
| 18 | Formas de pagamento | Crédito, débito, dinheiro, Pix online, cartão online, balcão | M |
| 19 | Entregadores | Lista, status online, entregas atuais, ver no mapa | M |
| 20 | Entregadores em análise | Aprovação de novos entregadores (tem pendentes desde janeiro) | M+ (validação automática de CNH/documentos) |
| 21 | Contratos de entregador e de loja | Assinatura de contrato | M+ (aceite digital no cadastro) |
| 22 | Modelar contrato (entregador/loja) | Editor de texto do contrato com campos automáticos | M |
| 23 | Cupom para todas as lojas | Cupons (%, R$, limite, 1º pedido, exclusivo, programado) | M+ (cupons automáticos por regra) |
| 24 | Motivos de cancelamento | Lista de motivos | M |
| 25 | Usuários (clientes) | Base de clientes, orgânicos x lançados, com/sem pedido, quem indicou | M |
| 26 | Feriados | Bloqueia abertura em feriados | M |

### Cobranças das lojas
| # | Funcionalidade | O que faz | Sugestão |
|---|---|---|---|
| 27 | Configurar comissões | Por loja: %, mensalidade ou valor fixo, separado por pedido App, PWA, Comanda, Lançado, Não atendido | M |
| 28 | Gerar cobranças | Gera as cobranças do período (manual) | **D (Reinaldo)** |
| 29 | Cobrança avulsa | Cobrança extra para uma ou todas as lojas | **D (Reinaldo)** |
| 30 | Listar cobranças (abertas, pagas, vencidas) | Controle de recebimento, multa e juros | **D (Reinaldo)** |
| 31 | Mostrar loja inadimplente fechada no app | Bloqueio por falta de pagamento | **D (Reinaldo)** |

### Configuração do marketplace (cidade)
| # | Funcionalidade | O que faz | Sugestão |
|---|---|---|---|
| 32 | Dados da operação | Razão social, CNPJ, endereço | M |
| 33 | Regras de entrega | Máx. de entregas por entregador, frete grátis geral, quem pode alterar taxa, adicional (bandeira 2/chuva), entregador ver pagamento/telefone | M |
| 34 | Metas de tempo | Meta de coleta e de entrega em minutos | M+ (alertas quando estourar) |
| 35 | Regra de pega de pedidos | Entregador escolhe livremente o pedido a partir de certo status, por X minutos | M+ (despacho automático) |
| 36 | Regras de pedidos | Pix offline vai para "Verificando", valor mínimo, ocultar status no Kanban | M |
| 37 | Pagamento online | Gateway (Mercado Pago / Asaas), taxas Pix/cartão, tempo para aguardar pagamento | M |
| 38 | Conta Mercado Pago / Conta Asaas | Saldo e repasses (pede código 2FA) | ? (escolher 1 gateway com split automático) |
| 39 | Pixel Meta / Google Tag / Analytics | Rastreamento de anúncios | M |
| 40 | Link PWA | Versão web do app | M |

### Relatórios (40 tipos)
| # | Funcionalidade | Sugestão |
|---|---|---|
| 41 | Vendas: pedidos concluídos (consolidado, detalhado, analítico, sintético), por status, histórico de situação | M (virar painel, não planilha) |
| 42 | Produtos/adicionais/sabores/promoções mais vendidos, produtos sem estoque | M |
| 43 | Entregadores: entregas por entregador, tempo médio, metas, última vez online, avaliação | M |
| 44 | Lojas: que mais cancelam, há dias fechadas, com integração, avaliações, funcionários | M |
| 45 | Clientes: mais fiéis, sem pedidos, acessaram e não pediram, conversão de acessos | M+ (disparar campanha direto do relatório) |
| 46 | Financeiro: repasse às lojas, cobranças em aberto, cupons usados, pagamentos online, vínculos Mercado Pago | M |
| 47 | Rejeitados por segurança (antifraude) | M |
| 48 | Planilhas Power BI | ? |

### Marketing e fidelidade
| # | Funcionalidade | O que faz | Sugestão |
|---|---|---|---|
| 49 | Notificação push | Hoje você cria e envia na mão (ex.: cupom SEGUNDOU todo dia) | M+ (agendadas e automáticas por gatilho) |
| 50 | SMS em massa | R$ 0,09 por SMS | D (trocar por WhatsApp) |
| 51 | E-mail marketing | R$ 0,01 por e-mail | ? |
| 52 | Grupo de WhatsApp | Link do grupo de promoções | M |
| 53 | Cashback | % de retorno, validade, mín./máx. de resgate | M |
| 54 | Indique e Ganhe | Bônus para quem indica e para o indicado | M |
| 55 | Gamificação / pedido premiado / cadastro premiado | Sorteios e prêmios (nenhum ativo hoje) | ? |
| 56 | Carrinhos abandonados | Lista com nome e WhatsApp de quem desistiu | M+ (mensagem automática de recuperação) |
| 57 | Ver/remover comentários | Moderação de avaliações | M |
| 58 | Avisos para estabelecimentos | Comunicados para as lojas | M |

### Gestão de lojas e acessos
| # | Funcionalidade | O que faz | Sugestão |
|---|---|---|---|
| 59 | Lojas recebidas / pré-cadastro | Loja se cadastra e você aceita/rejeita (há pendentes desde janeiro) | M+ (cadastro guiado e cardápio por IA) |
| 60 | Lojas nacionais (redes) | "Obter" redes nacionais cadastradas | D |
| 61 | Desarquivar lojas | Recupera lojas arquivadas | M |
| 62 | Subgerência | Logins extras com permissões (ex.: central, totem) | M |
| 63 | API de integração | Liga lojas a PDVs e sistemas de terceiros | M |
| 64 | Notas fiscais do suporte | NF do que você paga ao Mais Delivery | D (deixa de existir) |
| 65 | Licença: links de treinamento, Slack, Drive, YouTube, mapa de calor Brasil, status Mercado Pago | Conteúdo da franqueadora | D |
| 66 | Suporte (chamados) | Abrir chamado com a franqueadora | ? (vira suporte interno) |

---

## B. Painel da loja (o que cada estabelecimento usa)

| # | Funcionalidade | O que faz | Sugestão |
|---|---|---|---|
| 67 | Pedidos lista/Kanban + lançar pedido | Recebe e move pedidos | M |
| 68 | Comanda / Mesas | Pedido no salão por mesa | **D (Reinaldo)** |
| 69 | Produtos | Nome, valor, estoque, ativo/disponível, copiar | M+ (cadastro por foto do cardápio com IA) |
| 70 | Sabores (ex.: pizza meio a meio) | | M |
| 71 | Adicionais | | M |
| 72 | Níveis do cardápio e opções | Perguntas de montagem ("qual carne?", "quer fritas?") | M |
| 73 | Configuração da loja | Cupom, cashback, CPF obrigatório, pedido mínimo, tempos máximos, tipo de entrega, entregador próprio ou da plataforma, taxa da loja ou do gerencial, frete grátis, pagamentos, painel unificado de várias lojas | M |
| 74 | Dados da loja | Descrição, segmentos (até 4), WhatsApp, +18, foto, endereço, horários, tempo de entrega automático, Pixel | M |
| 75 | Promoções | "De/Por", frete grátis, só 1º pedido, limite | M |
| 76 | Cupons da loja | | M |
| 77 | Funcionários com permissões | | M |
| 78 | Entregadores próprios da loja | | M |
| 79 | Avaliações com resposta | | M |
| 80 | Relatórios da loja | Mesmos relatórios, filtrados | M |
| 81 | Cobranças a vencer / pagas | Quanto a loja deve ao app | **D (Reinaldo)** |
| 82 | Integração iFood | Lê pedidos do iFood automaticamente | **D (Reinaldo)** |
| 83 | Divulgar loja | QR Code, link, enviar por WhatsApp | M |
| 84 | App Windows (instalador) | Painel da loja no computador com impressão | M |

## C. O que NÃO consegui ver por aqui
- Painel de **Leopoldo de Bulhões** (é outro acesso; parece igual, mas vale confirmar).
- **App do cliente** e **app do entregador** (só existem no celular). Se puder, me mande prints das telas principais ou me diga o que mais incomoda neles.
