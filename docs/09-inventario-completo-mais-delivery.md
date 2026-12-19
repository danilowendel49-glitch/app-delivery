# Inventário completo do Mais Delivery, tela por tela (Orizona)

Lido em 18/12/2026 à noite, **só olhando**. Nada foi salvo, enviado, apagado ou alterado no Mais Delivery. Onde precisei ver um formulário, abri o formulário vazio de "Adicionar" e saí sem salvar. Para o painel da loja usei o **Estabelecimento Teste**.

Este documento completa o `06-inventario-mais-delivery.md` (lista geral de 08/12) e o `08-analise-tela-pedidos-mais-delivery.md` (tela de pedidos de 17/12). Aqui está o detalhe: cada campo, cada botão e cada regra que encontrei.

Dados de clientes, entregadores e documentos **não** foram copiados para cá.

## Como ler a coluna "No nosso app"

- **Tem**: já existe no nosso app.
- **Parcial**: existe uma parte; a coluna diz o que falta.
- **Falta**: ainda não existe.
- **Descartado**: o Reinaldo já disse em 08/12 que não quer.

Essa coluna é a minha leitura do nosso banco de dados e das telas que já construímos. Em cada item marcado "Parcial" eu confirmo no código antes de construir.

---

## 1. O que eu NÃO consegui ver (para não ficar escondido)

| O quê | Por quê | Como resolver |
|---|---|---|
| Conta Mercado Pago e Conta Asaas (cidade e loja) | Pedem o código do aplicativo autenticador | Não precisa: no nosso app o dinheiro passa pelo Asaas com divisão automática |
| Motivos de cancelamento | O login usado é "Sub Gerencial" e não tem permissão para essa tela | Abrir com o login principal, ou me dizer a lista de motivos |
| Tela de permissões da subgerência | Mesma falta de permissão | Idem. É a lista do que cada login extra pode ver |
| Botões "Lançamento" e "Gerar cupom" na lista de clientes | Não cliquei: não dá para saber se criam algo na hora | Me dizer o que cada um faz, ou abrir comigo olhando |
| App do cliente e app do entregador | Só existem no celular | Mandar prints ou gravação de tela |
| Painel de Leopoldo de Bulhões | É outro acesso | Entrar com o outro login |
| Comanda / Mesas e Integração iFood | Já descartados em 08/12 | Nada a fazer |

**Sobre o vídeo enviado:** eu não consigo assistir vídeo nem ouvir o som. Tirei 15 imagens paradas dele (uma por segundo) e só vi essas imagens. Elas **não mostram o Mais Delivery**: mostram três estilos de painel moderno (um escuro com gráficos azuis, um claro com cartões laranja e navegação em "pílulas" no topo, e um de vidro fosco sobre foto). Entendi como **inspiração de visual**. O estilo claro com laranja é o que mais combina com a nossa cor (#E8461A). Se a ideia era outra, me diga.

---

## 2. Descobertas que mudam decisões

1. **Pedido lançado tem comissão própria.** Na tela "Configurar comissões" cada loja tem cinco colunas separadas: pedido pelo App, pelo site (PWA), Comanda, **Lançado** e **Não atendido**. Hoje, em Orizona, o App está em 10% ou 12%, e o Lançado em várias lojas é menor (vi 8% e 5%). Isso responde a pergunta que estava aberta: lá a regra é **outra comissão para o lançado**, definida loja por loja. Hoje o nosso app usa a mesma comissão para tudo.
2. **O mapa de pedidos de lá usa Mapbox, não Google.** Dá para fazer o nosso mapa sem esperar a chave do Google Maps.
3. **O despacho de lá é manual**: o entregador vê os pedidos e escolhe; há um tempo de "livre escolha" de 3 minutos depois de "Pronto". O nosso já oferece primeiro ao mais perto, que é melhor.
4. **"Bandeira 2"**: acréscimo no valor da entrega por dia da semana e horário (até 3 faixas por dia, cada uma com seu valor). Hoje o nosso tem só o adicional de chuva.
5. **Cada entregador pode ter restrições próprias**: só entrega para certas lojas, não entrega para outras, não aceita certas formas de pagamento, só certos bairros, e limite próprio de entregas ao mesmo tempo.
6. **Cupom tem "percentual de reembolso para a loja"**: é quem paga o desconto (a plataforma ou a loja). Importante para o repasse de segunda.
7. **Montagem de produto tem 7 regras de preço** (somar, substituir, média, maior valor…). É assim que a pizza meio a meio é cobrada.
8. **Indique e Ganhe paga em todos os pedidos do indicado**, não só no primeiro (um percentual para quem indicou).

---

## 3. Painel do franqueado (gerencial)

### 3.1 Topo e menu

| Item | O que faz | No nosso app |
|---|---|---|
| Menu | Dashboard, Pedidos, Cadastros, Cobranças, Marketplace, Fidelidade, Licença, Suporte | Tem (organizado em Central, Resultados, Pedidos, Pessoas, Repasses, Marketing) |
| Trocar para qualquer loja | Lista com as 125 lojas e busca; um clique entra no painel daquela loja | Falta |
| Tema escuro | Botão de lua | Falta |
| Sino de avisos | Avisos da franqueadora | Falta |
| Título da aba "NOVO PEDIDO (1)" | Avisa pedido novo em qualquer tela | Tem |
| Balão de conversa | Mensagens ligadas a pedidos em andamento | Falta (fase 2) |
| Exportar em toda lista | Copiar, CSV, Excel, PDF, Imprimir, busca e itens por página | Parcial (só pedidos e repasses) |

### 3.2 Dashboard

| Item | Detalhe | No nosso app |
|---|---|---|
| 4 cartões | Total 12 meses; total 7 dias com o melhor dia; mês anterior até o mesmo dia; mês atual com % de variação | Parcial |
| Vendas 7 dias x semana anterior | Barras, com setas para trocar a semana | Parcial |
| Vendas últimos 12 meses | Barras, escolhe o ano | Falta |
| Vendas por dia x mesmo período do ano passado | Linhas | Falta |
| Mês a mês x ano anterior | Linhas | Falta |
| Top 10 lojas que mais venderam no mês | Rosca | Parcial |
| Top 10 lojas com mais vendas canceladas | Rosca | Falta |

### 3.3 Pedidos

Lista, kanban, detalhe, lançar pedido, impressão e avisos já estão no documento 08. Faltava o mapa:

| Item | Detalhe | No nosso app |
|---|---|---|
| Ver pedidos no mapa | Mapa da cidade com motos (nome e quantas entregas cada um leva), lojas e clientes | Falta |
| Filtros do mapa | Mostrar clientes a partir de qual situação; lojas a partir de qual situação; entregadores (só com pedido, todos os online, ou um); mostrar rotas sim/não | Falta |
| Caixa de observações | Avisos no rodapé do mapa | Tem ("Precisa de você agora") |
| Trocar situação e entregador na lista | Caixa de escolha em cada linha | Não copiado de propósito (ver doc 08) |

### 3.4 Cadastros

**Banners**

| Campo | Detalhe | No nosso app |
|---|---|---|
| Nome, imagem, ordem, ativo | Imagem até 300 KB, 1280x367 | Tem |
| Data de início e fim | | Tem |
| Vincular (o que abre ao tocar) | Nada, segmento, promoção, loja, loja e produto, cashback, indique e ganhe, pedido premiado, cadastro premiado, extrato da conta | Parcial (hoje é um link simples) |
| Horários | Por dia da semana, 2 faixas por dia; em branco vale a semana toda | Falta |

**Segmentos**: nome, ordem, ativo, imagem, e a lista mostra se tem lojas. No nosso app: **Parcial** (existem no banco; falta a tela para o franqueado mexer).

**Estabelecimentos (lista)**

| Item | Detalhe | No nosso app |
|---|---|---|
| Colunas | Código, cidade, bairro, nome, telefone com WhatsApp, segmentos, tipo de entregador, situação, CPF obrigatório, bolinha aberto/fechado com horário de hoje, conta de pagamento e validade, aceita cupons | Parcial |
| Mudar situação e "CPF obrigatório" direto na lista | | Falta |
| Ações em massa | Ativar todas as lojas; fechar todas as lojas | Falta |
| Ordenar lojas | Define a ordem em que aparecem no app | Falta |
| Funcionários da loja | Logins extras por loja | Falta |
| Copiar loja | Para esta cidade ou para outra cidade | Falta (útil para Leopoldo) |
| Chave Pix da loja | Botão em algumas lojas | Tem (Pix direto à loja) |

**Estabelecimento (ficha)**, 5 abas

| Aba | Campos | No nosso app |
|---|---|---|
| Geral | Nome/razão social, representante, descrição, e-mail, CNPJ, CPF do representante, tipo de empresa (Ltda, individual, MEI, associação), tempo de entrega "de X a Y" em minutos/horas/dias, calcular tempo automático, WhatsApp, cidade, até 4 segmentos, tipo de entrega, maior de idade, imagem, situação (ativo, fechado, inativo, arquivado, em análise), data de cadastro | Parcial |
| Endereço | CEP, bairro, rua, número, complemento, referência, ponto no mapa (colar do Google Maps) | Parcial |
| Horários | Por dia da semana | Tem |
| Google / Meta Pixel | Códigos de anúncio e 5 eventos (ver loja, ver cardápio, pôr no carrinho, iniciar compra, comprou) | Falta |
| Contratos | Assinatura depois do cadastro | Parcial (aceite no cadastro) |

**Bairros**: cidade, bairro, participa do frete grátis, situação. No nosso app: **Parcial** (existem no banco e cobram a taxa; falta a tela de cadastro).

**Valores de entrega**

| Item | Detalhe | No nosso app |
|---|---|---|
| Por bairro | Bairro e valor; adicionar um, adicionar todos, remover todos (22 bairros hoje) | Parcial (regra existe; falta a tela) |
| Por quilometragem | Faixas de km com valor | Parcial (idem) |

**Categorias e subcategorias de produto**: lá ficam todas as lojas misturadas (1.344 categorias). No nosso app cada loja cuida das suas: **Tem**, e melhor.

**Formas de pagamento**

| Campo | Detalhe | No nosso app |
|---|---|---|
| Lista | Crédito, crédito no app, débito, dinheiro, Pix no app, pagamento no balcão | Tem (fixas) |
| Pedido pago? | Não foi pago; pago para a loja; pago para a plataforma | Parcial |
| Taxa da forma de pagamento (%) | | Falta |
| Reter valor com a plataforma | Diz com quem o dinheiro fica | Parcial (regra fixa no repasse) |
| Criar, desativar e remover formas | | Falta |

**Entregadores (lista)**

| Item | Detalhe | No nosso app |
|---|---|---|
| Colunas | Nome, e-mail, telefone com WhatsApp, situação, data de cadastro | Tem |
| "Em entrega há X min" / "Há X sem entrega" | Quanto tempo está ocupado ou parado | Parcial |
| Entregas agora | Cada pedido com situação, minutos naquela situação e bairro de coleta e de entrega | Parcial |
| Mudar online/offline pela lista | | Falta |
| Ver no mapa | | Falta |

**Entregador (ficha)**, 6 abas

| Aba | Campos | No nosso app |
|---|---|---|
| Entregador | Nome, e-mail, senha, telefone, cidade, data, **máximo de entregas dele**, situação (online, offline, inativo, em análise), **só entrega para estas lojas**, **não aceita estas formas de pagamento**, **não entrega para estas lojas**, **só estes bairros**, validar conta | Parcial (falta tudo em negrito) |
| Dados | CPF, CNPJ, CNH e categoria, nascimento, estado civil, responsável e telefone, onde trabalha, carteira assinada, há quanto tempo, dias e horários, função, observações | Parcial |
| Motocicleta | Placa, Renavam, marca, modelo, ano, quilometragem, seguro | Parcial (modelo e placa) |
| Endereço residencial | | Falta |
| Disponibilidade | Dias e horários em que trabalha | Falta |
| Contratos | | Parcial (aceite) |

**Entregadores em análise**: aprovação de novos. No nosso app: **Tem** (com fotos).

**Contratos**: lista com número, data, cidade e tipo. **Modelar contrato**: editor com campos para arrastar (dados da empresa, do entregador ou loja, cidade, prazo), títulos, cláusulas, importar PDF/Word, modelo padrão e pré-visualização. No nosso app: **Falta** (hoje é um aceite simples).

**Cupom para todas as lojas**

| Campo | Detalhe | No nosso app |
|---|---|---|
| Código, quantas vezes pode ser usado, ativo | | Tem |
| Tipo | Porcentagem, valor em R$, frete grátis | Tem |
| Limite do desconto em R$ e valor mínimo da compra | | Tem |
| Começa em / válido até | | Tem |
| Só para quem receber o código (exclusivo) | | Parcial |
| Só no primeiro pedido | | Tem |
| Quantas vezes o mesmo cliente pode usar | | Parcial |
| Quais formas de pagamento | | Falta |
| Quais segmentos | | Falta |
| Entrega, balcão ou os dois | | Falta |
| **Percentual de reembolso para a loja** | Quem paga o desconto | Falta |
| Horários | Dias e horas em que vale | Falta |
| Lista | Mostra usado/limite, programado, validade, disponível agora | Parcial |

**Motivos de cancelamento**: não consegui abrir (sem permissão).

**Usuários (clientes)**

| Item | Detalhe | No nosso app |
|---|---|---|
| Lista | Código, nome, e-mail, CPF, telefone com WhatsApp, criação, último pedido, último acesso, tipo, situação, quem indicou | Falta |
| Filtros | Orgânicos ou lançados; com ou sem pedido; ativos, bloqueados, excluídos | Falta |
| Ações | Editar, endereços, gerar cupom, lançamento, pedidos, excluir | Falta |
| Adicionar cliente | Nome, e-mail, senha, telefone | Parcial (ao lançar pedido) |

### 3.5 Cobranças

| Item | Detalhe | No nosso app |
|---|---|---|
| **Configurar comissões** | Por loja, cinco tipos de pedido (App, PWA, Comanda, Lançado, Não atendido). Cada um: nada, percentual, mensalidade ou valor fixo por pedido. Linha para aplicar a todas | Parcial (uma comissão só por loja) |
| Gerar cobranças, avulsa, abertas, pagas, vencidas | Multa, juros, lembrete, receber por Mercado Pago | Descartado |

### 3.6 Marketplace: Configuração da cidade (6 abas)

| Aba | Campo | No nosso app |
|---|---|---|
| Dados | Razão social, representante, contato, CNPJ, endereço, ativo | Parcial |
| Entregas | Valor da entrega no pagamento online vai para a plataforma ou para a loja | Tem (regra fixa) |
| Entregas | Máximo de entregas por entregador | Tem (2) |
| Entregas | Frete grátis para todas as lojas, e a partir de qual valor | Falta |
| Entregas | Entregador vê a forma de pagamento antes de pegar | Falta |
| Entregas | Quem pode alterar a taxa de entrega (todas as lojas, só as com entregador próprio, só o franqueado) | Falta |
| Entregas | **Acréscimo na entrega por horário ("Bandeira 2")** | Parcial (só chuva) |
| Entregas | Entregador vê o telefone do cliente | Falta |
| Entregas | Meta de coleta e meta de entrega, em minutos | Parcial |
| Entregas | A partir de qual situação o entregador vê e pega; minutos de livre escolha | Tem, e melhor (oferta ao mais perto) |
| Pedidos | Pix fora do app vai para "Verificando" | Falta |
| Pedidos | Valor mínimo dos pedidos lançados pelas lojas | Falta |
| Pedidos | Link da versão web | Tem |
| Pedidos | Esconder situações no kanban; proibir certas mudanças de situação | Falta |
| Pedidos | Obrigar pagamento online na retirada | Falta |
| Pedidos | Permitir lançar pedido em bairro desativado | Falta |
| Cobranças | Inadimplente, Pix, multa, juros, lembrete | Descartado |
| Pagamento online | Operadora (Mercado Pago ou Asaas) | Tem (Asaas) |
| Pagamento online | Taxa % e fixa do Pix e do cartão | Parcial |
| Pagamento online | Tempo para aguardar pagamento (10, 15, 20 min) | Parcial |
| Pagamento online | Mostrar para a loja o pedido que ainda aguarda pagamento | Falta |
| Google / Meta Pixel | Códigos de anúncio da cidade | Falta |

### 3.7 Marketplace: Relatórios (40)

Todos saem em PDF, CSV ou Excel. Filtros disponíveis: cidade, loja, entregador, tipo de entregador (da loja ou da plataforma), bairro, forma de pagamento, origem do pedido (app Android, app iPhone, site, painel, WhatsApp, API…), entrega grátis ou paga, período, **dias da semana**, **faixa de horário**, situação, dias sem pedir, tipo de cupom e base da comissão (produtos, entregas, cupons, promoções).

| Grupo | Relatórios | No nosso app |
|---|---|---|
| Vendas | Pedidos concluídos (consolidado, detalhado, analítico, sintético); por situação; histórico de situação; cancelados; cancelamentos por tipo | Parcial (lista de pedidos com exportação) |
| Cardápio | Produtos, adicionais, sabores e promoções mais vendidos; produtos sem estoque; opções sem estoque | Falta |
| Entregadores | Entregas por entregador (analítico e sintético); tempo de entrega; tempo médio por entregador; metas; última vez online; avaliação | Parcial (repasse e metas) |
| Lojas | Que mais cancelam; há dias fechadas; com integração; avaliações; funcionários | Falta |
| Clientes | Lista; mais fiéis; sem pedidos; entraram e não pediram; acessos e conversão; avaliações | Falta |
| Dinheiro | Repasse às lojas; cupons usados (detalhado e sintético); pagamentos por cartão online; rejeitados por segurança | Parcial (repasse) |
| Outros | Cobranças em aberto; vencimento Mercado Pago; planilhas Power BI | Descartado / não se aplica |

### 3.8 Marketplace: Comunicação e lojas

| Item | Detalhe | No nosso app |
|---|---|---|
| Avisos para as lojas | Título, texto e "precisa aceitar"; a loja vê uma janela com "Li e concordo" | Falta |
| Notificação no celular | Título, mensagem, imagem, o que abre ao tocar (mesmas 10 opções do banner), público (já pediu, nunca pediu, todos), **data e hora para enviar** | Parcial (falta imagem, destino e conferir agendamento) |
| Sugestões de notificação | 60 textos prontos para clicar | Falta |
| Histórico de notificações | Criada, título, texto, enviada, quando | Tem |
| SMS em massa | R$ 0,09 cada; público inclui "lançados" | Descartado (sugestão: WhatsApp) |
| E-mail marketing | Título, subtítulo, imagem, texto, link; R$ 0,01 cada | A decidir |
| Ver e remover comentários | Data, loja, cliente, pedido, entregador, comentário, remover | Falta (o banco já permite esconder) |
| Lojas recebidas / em análise | Logo, nome, descrição, data, telefone, aceitar ou rejeitar, observação | Parcial |
| Lojas nacionais | 60 redes com botão "Obter" | Descartado |
| Desarquivar lojas | | Falta |
| Subgerência | Logins extras com nome, e-mail, telefone, ativo e permissões por tela | Falta |
| API de integração | Liga/desliga por loja e escolhe o sistema parceiro | Falta (futuro) |
| Feriados | Nome, data e tipo de bloqueio (libera abrir, bloqueia entregador da plataforma, bloqueia o da loja, bloqueia todos) | Parcial (existe no banco; falta a tela) |
| Instalador Windows | Painel da loja no computador | Tem (app da impressora) |
| Notas fiscais do suporte | | Descartado |

### 3.9 Fidelidade

| Item | Detalhe | No nosso app |
|---|---|---|
| Cashback: regras gerais | Validade (nunca, 30 a 360 dias), mínimo e máximo para resgatar, formas de pagamento que acumulam e que resgatam, origem do pedido, entrega ou retirada | Parcial |
| Cashback | Ativo, % de retorno, mostrar o % no app, **horários de "cashback turbinado"** | Parcial (falta o turbinado) |
| Indique e Ganhe | Valor para quem indica no 1º pedido do indicado; **% para quem indica em todos os pedidos seguintes**; valor para o indicado | Parcial |
| Lançamentos (extrato geral) | Crédito de cashback, débito, crédito da plataforma, indicado, quem indicou, expiração, prêmio, estorno; por período | Parcial (cada cliente vê a carteira; falta a visão geral) |
| Pedido premiado / Cadastro premiado | Sorteio: nome, período, data e hora, valor mínimo, link da live, lojas e pagamentos que valem, lista de prêmios e ganhadores | Falta (ninguém usa hoje em Orizona) |
| Grupo de WhatsApp | Um campo com o link do grupo | Falta |
| Carrinhos abandonados | Nome, WhatsApp, cliente novo?, data, loja; filtro por período | Falta (o banco já guarda os carrinhos) |

### 3.10 Licença e Suporte

Links da franqueadora (treinamento, Drive, Slack, YouTube, mapa do Brasil): **Descartado**. Chamados de suporte (número, situação, etiqueta, responsável, descrição, comentário): **Parcial** (existe no banco; falta a tela).

---

## 4. Painel da loja

### 4.1 Topo

| Item | Detalhe | No nosso app |
|---|---|---|
| Interruptor Aberto/Fechado | No cabeçalho, com aviso ao entrar se estiver fechado | Tem |
| Menu | Dashboard, Pedidos, Comanda, Produto, Configurações, Outros | Parcial (Pedidos e Cardápio) |

### 4.2 Produtos

| Item | Detalhe | No nosso app |
|---|---|---|
| Lista | Categoria, subcategoria, nome, ordem, níveis, sabores, adicionais, valor, estoque, ativo, disponível | Tem |
| Ações em massa | Ordenar categorias; excluir, ativar ou desativar os selecionados; ligar/desligar descrição na impressão | Falta |
| Ficha | Nome (45 letras), descrição (1000), categoria, subcategoria, valor, estoque, ordem, imagem, ativo | Tem |
| Tipo do produto | Normal ou **bebida** | Parcial (selo de bebida existe no pedido) |
| Máximo de sabores e de adicionais | | Tem (mínimo e máximo por grupo) |
| Maior de idade | Não; sim mostrando a descrição ao entregador; sim escondendo | Falta |
| Imprimir a descrição no pedido | | Falta |
| Horários do produto | Produto só aparece em certos horários | Parcial (hoje é por categoria) |
| Sabores | Por categoria, com valor; copiar | Tem (como grupo de opções) |
| Adicionais | Idem | Tem |
| Níveis do cardápio | Pergunta de montagem por categoria ou produto, mínimo e máximo | Tem |
| **Regra de preço do nível** | Somar; substituir; média e somar; média e substituir; maior valor e somar; maior valor e substituir; não mexer | Falta (hoje só soma) |
| Mostrar preço nas opções; controlar estoque da opção | | Parcial |

### 4.3 Promoções

| Campo | Detalhe | No nosso app |
|---|---|---|
| Título, descrição, início e fim | | Parcial (hoje é só preço "de/por" no produto) |
| Entrega, retirada ou os dois; frete grátis | | Falta |
| Onde aparece | Só no cardápio; tela de promoções; tela inicial; todas | Falta |
| Só primeiro pedido; limite por cliente; limite total | | Falta |
| Percentual de reembolso | Quem paga o desconto | Falta |
| Formas de pagamento | | Falta |
| Até 5 imagens 1280x720 | Arrasta para ordenar | Falta |
| Produtos e horários da promoção | | Falta |

### 4.4 Configurações da loja (7 abas)

| Aba | Campo | No nosso app |
|---|---|---|
| Geral | Aceita cupons; participa do cashback e do indique e ganhe | Falta |
| Geral | Entregador da loja vê telefone do cliente | Falta |
| Geral | Loja aparece no app | Parcial |
| Geral | Tipo e chave Pix | Tem |
| Pedidos | CPF obrigatório; pedido mínimo | Parcial (mínimo existe) |
| Pedidos | Tempo máximo para concluir (2 h) e para aceitar (15 min) | Parcial |
| Pedidos | Espera antes de marcar como pronto | Falta |
| Pedidos | Tipo de impressão (letra menor ou maior); imprimir descrição | Parcial |
| Pedidos | Esconder situações no kanban; bloquear mudanças | Falta |
| Entrega | Entrega, retirada ou os dois | Parcial |
| Entrega | Entregador da própria loja ou da plataforma | Falta |
| Entrega | Taxa de entrega da loja ou da cidade; frete grátis | Falta |
| Pagamentos | Quais formas a loja aceita, online e na entrega | Falta |
| Entrega por km / por bairro | Tabela própria da loja | Falta |
| Painel de pedidos | Juntar pedidos de várias lojas do mesmo dono em um painel | Falta |

### 4.5 Outros da loja

| Item | Detalhe | No nosso app |
|---|---|---|
| Dados da loja | Mesma ficha de 5 abas do item 3.4 | Parcial |
| Cupons da loja | Mesmo formulário do cupom geral | Parcial (o banco aceita cupom por loja; falta a tela na loja) |
| Funcionários | Nome, e-mail, senha, telefone, ativo | Falta |
| Entregadores da loja | Cadastro próprio | Falta |
| Avaliações | Cliente, comentário, nota, data e **resposta da loja** | Falta (o banco já tem o campo da resposta) |
| Relatórios | Os mesmos, só da loja | Falta |
| Divulgar loja | QR Code, link, imprimir, copiar, enviar por WhatsApp | Falta |
| Suporte | Botão de WhatsApp para o franqueado | Falta |
| Mesas, Comanda, Cobranças, iFood | | Descartado |

---

## 5. Ordem que eu sugiro para construir o que falta

**Primeiro (mexe em dinheiro ou trava a operação no piloto)**
1. Comissão separada para pedido lançado, por loja.
2. Tela de bairros e valores de entrega, com acréscimo por horário ("Bandeira 2") e frete grátis a partir de um valor.
3. Regras de preço da montagem (pizza meio a meio pelo maior valor ou pela média).
4. Cupom: quem paga o desconto, formas de pagamento, segmentos e horários.
5. Configurações da loja: formas de pagamento aceitas, entrega ou retirada, entregador próprio, pedido mínimo, tempo para aceitar.
6. Lista de clientes com filtros e histórico.

**Depois (dia a dia do franqueado)**
7. Mapa de pedidos e entregadores (com mapa gratuito, sem esperar o Google).
8. Restrições por entregador e disponibilidade.
9. Entrar no painel de qualquer loja com um clique; ativar ou fechar todas; ordenar lojas; copiar loja para Leopoldo.
10. Avisos para as lojas com "li e concordo".
11. Avaliações: resposta da loja e moderação.
12. Relatórios mais usados: mais vendidos, tempo de entrega, lojas que mais cancelam, clientes sumidos, cupons usados. Com filtro por dia da semana e horário.
13. Funcionários da loja e logins extras do franqueado com permissões.
14. Carrinhos abandonados com mensagem de recuperação.

**Por último (crescimento)**
15. Promoções completas da loja.
16. Banner e notificação que abrem direto uma loja, produto ou promoção; textos prontos.
17. Cashback turbinado por horário; indique e ganhe pagando em todos os pedidos.
18. Divulgar loja com QR Code; grupo de WhatsApp; feriados na tela.
19. Editor de contratos; códigos de anúncio (Pixel); sorteios; tema escuro.

## 6. Perguntas para o Danilo / Reinaldo

1. **Comissão do pedido lançado**: copio os valores de hoje do Mais Delivery, loja por loja?
2. **"Não atendido"** aparece com 0,50 na tabela de comissões. É uma cobrança da loja quando ela não atende o pedido?
3. **Motivos de cancelamento**: qual é a lista usada hoje?
4. **E-mail marketing e sorteios (pedido premiado)**: mantém ou descarta?
5. **Visual**: o vídeo era inspiração? Qual dos três estilos você prefere?
