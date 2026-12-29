# [MARCA] · App de delivery

Plataforma de delivery multi-cidade (Orizona-GO e Leopoldo de Bulhões-GO): app do cliente, app do parceiro, painéis da loja, da cidade e da rede.
Leia o `CLAUDE.md` e a pasta `docs/` para entender o projeto. As telas aprovadas estão em `prototipos/`.

## Estrutura

| Pasta | O que é |
| --- | --- |
| `apps/cliente` | App do cliente (Expo: Android, iOS e web) |
| `apps/parceiro` | App do entregador e motorista (Expo, tema escuro) |
| `apps/paineis` | Site Next.js com `/loja`, `/cidade` e `/rede` |
| `apps/impressora` | Programa que imprime os pedidos na impressora térmica da loja (Windows) |
| `packages/shared` | Regras usadas por todos: dinheiro em centavos, estados do pedido, papéis |
| `packages/ui` | Cores, fonte e medidas da marca |
| `supabase/` | Banco de dados: `migrations/` (tabelas e regras de acesso), `seed/` (dados de teste), `tests/` (testes do banco), `functions/` |

## Do zero no seu computador

1. Instale o [Node.js 22 ou mais novo](https://nodejs.org) e o pnpm: `npm install -g pnpm`.
2. Na pasta do projeto: `pnpm install`.
3. Copie `.env.example` para `.env` e preencha quando chegar a etapa que pede cada chave.

## Banco de dados no seu computador

Precisa do [Docker Desktop](https://www.docker.com/products/docker-desktop/) aberto.

```
pnpm db:start     # liga o banco com os dados de teste (a 1ª vez demora para baixar)
pnpm db:test      # roda os testes de permissão do banco
pnpm db:reset     # apaga tudo e recria com os dados de teste
pnpm db:stop      # desliga
```

O `pnpm db:start` mostra a `API_URL` e a `PUBLISHABLE_KEY`. Crie estes arquivos com elas:

| Arquivo | Conteúdo |
| --- | --- |
| `apps/paineis/.env.local` | `NEXT_PUBLIC_SUPABASE_URL=...` e `NEXT_PUBLIC_SUPABASE_ANON_KEY=...` |
| `apps/cliente/.env.local` | `EXPO_PUBLIC_SUPABASE_URL=...` e `EXPO_PUBLIC_SUPABASE_ANON_KEY=...` |
| `apps/parceiro/.env.local` | igual ao do cliente |

### Pessoas de teste

Todas entram com o código **123456** (nenhum SMS é enviado no computador). Os dados são fictícios.

| Celular | Quem é |
| --- | --- |
| (62) 90000-0001 | Dono da rede (vê as duas cidades) |
| (62) 90000-0002 | Franqueado de Orizona |
| (62) 90000-0003 | Franqueado de Leopoldo de Bulhões |
| (62) 90000-0010 | Operador de Orizona |
| (62) 90000-0004 | Dono da loja Burger da Praça (Orizona) |
| (62) 90000-0005 | Dono da Lanchonete Leopoldo |
| (62) 90000-0006 | Cliente de Orizona |
| (62) 90000-0007 | Cliente de Leopoldo |
| (62) 90000-0008 | Entregador de Orizona |
| (62) 90000-0009 | Entregador de Leopoldo |
| (62) 90000-0011 a 0013 | Mais três entregadores de Orizona (para testar o despacho) |
| (62) 90000-0014 | Dono da loja Container (teste em Orizona) |
| (62) 90000-0015 | Dono da loja Rústica (teste em Orizona) |

## Rodar cada parte

| Comando | Abre |
| --- | --- |
| `pnpm dev:paineis` | Painéis em http://localhost:3000 |
| `pnpm dev:cliente` | App do cliente. Aperte `w` para abrir no navegador ou leia o QR Code com o app Expo Go no celular |
| `pnpm dev:parceiro` | App do parceiro, do mesmo jeito |

## Painel da loja e impressora

- Em `/loja` a loja vê os pedidos ao vivo (lista ou kanban), com som de alerta para pedido novo. Clique em "🔔 Ativar som" uma vez ao abrir.
- O caminho é **Aceitar e imprimir → Pedido pronto → Entreguei ao entregador**. Na retirada, a loja confirma com o código de 4 dígitos que o cliente mostra.
- Recusar e cancelar pedem um motivo. Se o pedido foi pago online, o reembolso segue a regra de pagamento abaixo.
- Ao aceitar, o pedido entra na fila de impressão. O programa `apps/impressora` (veja o README dele) fica aberto no computador do balcão e imprime sozinho. Se a impressora falhar, o pedido continua na fila e sai quando ela voltar.

## App do entregador e despacho

- O entregador fica online no app (precisa de cadastro aprovado e da localização ligada). O app manda a posição a cada 20 s. Quem fica 15 min sem sinal sai do ar sozinho.
- Quando a loja aceita um pedido de entrega, o sistema oferece ao entregador mais perto da loja. Em caso de empate na distância, vale quem está sem entrega, depois a nota e a taxa de aceite. Ele tem 30 s para aceitar.
- A busca começa a até 2 km da loja. A cada 30 s sem ninguém aceitar, a área cresce 1 km, até 5 km. Assim mais entregadores entram aos poucos.
- Cada entregador leva até 2 entregas ao mesmo tempo. Quem já tem 1 ainda recebe ofertas (até no meio da rota). Quem tem 2 fica de fora, e a oferta passa para o próximo mais perto. Quando ele entrega uma, já pode receber outra.
- Se ele recusar ou deixar o tempo passar, a oferta vai para o próximo. Com a área já no máximo e todos tendo recusado, começa outra rodada. Depois de 3 rodadas sem ninguém aceitar, o valor sobe R$ 2,00 e o pedido fica marcado para a cidade ("precisa de você").
- Tudo isso se ajusta por cidade em `cities.rules`: `dispatch_start_radius_km`, `dispatch_radius_step_km`, `dispatch_step_seconds`, `dispatch_radius_km` e `partner_max_orders`.
- Dois pedidos da mesma loja (ou de lojas a até 300 m) indo para o mesmo bairro saem juntos na mesma oferta, para quem está sem nenhuma entrega.
- Antes de aceitar, o entregador vê só o valor, as distâncias, o bairro e se precisa cobrar. Nome, endereço e telefone mascarado aparecem depois do aceite.
- Ganho por entrega: R$ 5,00 até 3 km, mais R$ 1,00 por km a mais, mais o adicional de chuva quando a cidade liga. Tudo isso se ajusta nas regras da cidade (`cities.rules`).
- Ao entregar, a carteira recebe o ganho, o bônus e as metas batidas. Se ele recebeu dinheiro do cliente, esse valor é descontado no fechamento de segunda.
- O relógio do despacho roda a cada 10 s no banco (`app.run_dispatch`, pelo pg_cron).
- Se o entregador fica online longe das lojas (mais que o raio da cidade), o app avisa na tela "Você está longe das lojas", porque nenhum pedido vai chegar.
- Na demonstração online (`EXPO_PUBLIC_DEMO=1`) a posição do entregador no navegador fica no centro das lojas da cidade dele, já que o computador não está em Orizona. No app instalado vale o GPS de verdade.

## Painel da cidade e cadastro do entregador

Entre em `/cidade` com o franqueado de Orizona, (62) 90000-0002. O operador, (62) 90000-0010, vê e age na central, mas não aprova pessoas nem marca repasses.

- **Central de pedidos:** todos os pedidos da cidade ao vivo, em colunas ou em lista. Em "Precisa de você agora" aparecem só os casos que pedem uma pessoa:
  - pedido sem entregador depois das rodadas (botões "oferecer + R$ 2,00" e "passar para um entregador");
  - loja que não aceitou (botão para ligar);
  - reembolso de pedido que a loja já tinha aceitado (o franqueado aprova);
  - entrega em rota há mais de 40 min.
  Abrindo um pedido dá para ver a linha do tempo, passar para um entregador ou cancelar com motivo.
- **Dashboard:** vendas, comissão, pedidos e ticket médio, comparados com o período anterior (hoje, 7 dias, mês ou 12 meses). Também mostra as lojas que mais vendem, os bairros, o horário de pico e a saúde da operação.
- **Repasses de segunda:** toda segunda às 00h05 o sistema fecha a semana anterior, de segunda a domingo. Mostra quanto cada loja e cada entregador recebe, já descontando o que ficou em dinheiro com eles e a comissão. O franqueado paga pelo app do banco e marca "pago". Saldo negativo vira "Cobrar por Pix". O botão "Baixar relatório" gera uma planilha (CSV).
- **Lojas e entregadores:** aprovar ou recusar (com motivo) lojas e entregadores novos, vendo as fotos dos documentos. Também mostra a lista de lojas com as vendas de 7 dias e o ranking de entregadores, com a opção de suspender.
- **Cadastro do entregador (app do parceiro):** quem ainda não é parceiro toca em "Quero ser entregador" e preenche: cidade, nome, CPF, chave Pix, veículo, placa, foto do documento, selfie e foto do veículo, e aceita o contrato. As fotos ficam guardadas de forma privada: só a pessoa e a central da cidade veem. Se a cidade recusar, o motivo aparece no app com o botão "Corrigir e reenviar".

## Marketing: cupons, banners, cashback, indicação e mensagens

No painel da cidade, em **Cupons e avisos** (só o franqueado altera; o operador acompanha):

- **Cupons:** valor fixo, porcentagem (com teto) ou entrega grátis. Dá para pôr pedido mínimo, só no primeiro pedido, limite por cliente e no total, validade e loja específica. Os cupons marcados aparecem em "Meus cupons" no app.
- **Banners:** chamada, frase, botão, foto opcional e período. Ao tocar, o banner abre uma loja ou a lista de lojas.
- **Mensagens automáticas** (push e WhatsApp):
  - carrinho abandonado (20 min);
  - cliente sumido (15 dias);
  - aniversário;
  - chuva (quando a cidade liga o adicional);
  - dia fraco (dias e hora escolhidos);
  - envio manual.
  O banco confere a cada 5 minutos e nunca manda a mesma coisa duas vezes. Só recebe quem aceitou receber promoções no app (LGPD). A função `enviar-mensagens` faz o envio: com as chaves no `.env` das funções vai de verdade; sem elas fica "simulado". WhatsApp de marketing precisa de um modelo aprovado na Meta, com uma variável no corpo.
- **Cashback por loja:** a porcentagem volta para a carteira do cliente quando o pedido é entregue. No pagamento, "Usar meu saldo" desconta do total. O saldo só cobre a parte da cidade (comissão e entrega), então a loja recebe sempre o valor cheio.
- **Indique e ganhe:** cada cliente tem um código na Carteira. O amigo que usa o código antes do primeiro pedido ganha R$ 10,00 na hora. Quem indicou ganha R$ 10,00 quando o pedido do amigo é entregue. Os dois valores são ajustáveis.
- **Medição na web:** com `EXPO_PUBLIC_GA_ID` e/ou `EXPO_PUBLIC_META_PIXEL_ID`, o app do cliente na web liga o Google Analytics e o Pixel da Meta e registra cada pedido feito.

## Demonstração online (um link só)

Um endereço com tudo junto, para abrir no computador e no celular:
`/` (página da demonstração), `/app` (app do cliente), `/parceiro` (app do entregador) e os painéis
(`/loja`, `/cidade`, `/rede`). Na tela de entrar aparece o botão **Demonstração**: entra com um toque,
sem SMS. Senha de todas as contas de teste: `demo1234`. Pagamentos e mensagens ficam simulados.

**Formato de app:**
- Cada parte (Cliente, Entregador, Loja, Cidade e Rede) pode ser instalada como app (PWA), com ícone e login próprios.
  No Android e no computador aparece o botão "Instalar" no canto. No iPhone: Compartilhar > Adicionar à Tela de Início.
  Os arquivos ficam em `apps/paineis/public/` (`manifestos/`, `icones/` e `instalar.js`).
- `/aparelhos` ("Ver tudo junto"): cliente e entregador em formato de celular, lado a lado, com um painel ao lado, tudo ao vivo.
- Cada painel guarda o próprio login (`/entrar?area=loja|cidade|rede`). Assim dá para ter a loja e a cidade abertas ao mesmo tempo com pessoas diferentes.

Use um projeto Supabase só de **teste** (ex.: `app-delivery-teste`). O botão abaixo APAGA os dados dele.

1. **Segredos no GitHub** (Settings > Secrets and variables > Actions > New repository secret):
   `DEMO_SUPABASE_ACCESS_TOKEN` (supabase.com/dashboard/account/tokens), `DEMO_SUPABASE_PROJECT_ID`
   (Project Settings > General > Reference ID) e `DEMO_SUPABASE_DB_PASSWORD` (a senha do banco),
   todos do projeto **de teste**. Enquanto eles não existirem, a Demonstração usa os segredos
   `SUPABASE_*` do "Banco na nuvem" e avisa no Actions.

   **Trava**: cada banco tem uma marca (`app.environment`): `demonstracao` ou `producao`. Um banco
   novo de verdade nasce `producao`, e a Demonstração para antes de apagar qualquer coisa nele
   (`supabase/demo-trava.sql`). O banco de demonstração ganha a marca `demonstracao` ao ser recarregado.
   Quando for criar o banco de verdade: crie outro projeto Supabase, coloque os dados dele nos
   segredos `SUPABASE_*` e passe os de teste para `DEMO_SUPABASE_*`.
2. **Carregar o banco**: aba Actions > "Demonstração" > Run workflow > digite `APAGAR` > Run.
   Leva uns 5 minutos. Rode de novo sempre que quiser voltar os dados ao começo.
3. **Vercel** (vercel.com, entrar com o GitHub): Add New > Project > importar `app-delivery`.
   Em *Root Directory* escolha `apps/paineis`. Em *Environment Variables* coloque
   `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY` (Supabase > Project Settings > API:
   a URL e a chave pública "anon"/"publishable"; nunca a "service_role"/"secret"). Deploy.
   O comando de build já está em `apps/paineis/vercel.json` (`scripts/demo-build.sh`).

**Publicar só as funções (sem apagar nada):** quando uma função do servidor (`supabase/functions`) muda
na main, o Actions "Funções do servidor" publica sozinho o código novo no projeto do Banco na nuvem e,
se existir, no projeto de teste. Também dá para rodar à mão: Actions > "Funções do servidor" > Run workflow.
Ele não apaga dados, não recarrega a demonstração e não troca nenhum segredo das funções (chaves,
modos simulados, `CRON_SECRET`). Num projeto novo, os segredos das funções continuam sendo colocados
à mão no cofre (`npx supabase secrets set ...`), como explicado em cada seção abaixo.

No seu computador: `pnpm db:demo` carrega o mesmo movimento no banco local, e
`pnpm demo:build` monta o endereço único (precisa do `.env` dos painéis).

## Segurança das contas

O que o app faz sozinho depois de publicado:

- **Código de login**: depois de 3 códigos errados, o telefone fica 15 minutos sem poder entrar, e a tela avisa quantas tentativas restam.
- **Segundo fator** para as contas da rede e da cidade: além do código por SMS, a pessoa confirma um código de 6 números de um
  aplicativo autenticador (Google Authenticator, Microsoft Authenticator ou Authy). Cada um ativa em **Segurança** no painel.
  A conta da rede pode exigir de todos em **Configurações**. Quem perdeu o celular pede para a rede zerar o fator.
- **Trocar de telefone**: no Perfil dos apps, com um código no número antigo e outro no novo. Quem perdeu o número antigo
  procura a central: o franqueado troca em **Clientes**, com motivo, e a troca fica registrada.
- **Telefone escondido** nos painéis (aparece como `(62) 9••••-1234`). O botão **Ver número** mostra o telefone inteiro e deixa
  registrado quem viu. O franqueado acompanha em **Segurança**, junto com as mudanças em cupons e as trocas de telefone.

O que precisa ser ligado à mão no painel do Supabase (uma vez, no projeto de verdade):

1. **Authentication > Sign In / Providers > Phone**: "SMS OTP Expiry" em **300** segundos (5 minutos) e "Enable phone confirmations" ligado.
2. **Authentication > Multi-Factor**: TOTP ligado (já vem ligado em projetos novos).

O bloqueio do segundo fator (3 códigos errados em 15 minutos = 15 minutos de espera) é feito pelo próprio banco
(`app.mfa_state_at`, dentro de `app.two_factor_ok`), porque o gancho "MFA Verification Attempt" do Supabase só existe
no plano Team. O banco lê as tentativas em `auth.mfa_challenges`: mesmo que o Supabase aceite um código certo durante
o bloqueio, os dados da cidade e da rede continuam fechados para essa sessão. A função `public.hook_mfa_verification_attempt`
continua no banco; se um dia o plano mudar, dá para ligar em **Authentication > Hooks**.

Conta da equipe que só tem telefone recebe um e-mail interno `<telefone>@painel.invalid` ao cadastrar o segundo fator
(`two_factor_prepare`), porque o Supabase não monta o QR code sem e-mail. Esse endereço não recebe mensagens.

Limite conhecido: a contagem dos 3 erros do código de login é avisada pelo app.
No segundo fator, quem chamar o Supabase direto e repetir o mesmo desafio várias vezes só esbarra no limite de tentativas
por endereço do Supabase (o banco conta um erro por desafio; o app sempre cria um desafio novo). Quem tentar adivinhar o código por fora do app
esbarra no limite de tentativas por endereço do próprio Supabase, e não nesta contagem. Para fechar isso de vez, o login precisa
passar por uma função do servidor, o que depende de publicar as funções sem apagar dados (lote 11).

Se a única conta da rede perder o celular com a exigência ligada, rode no SQL Editor do Supabase:
`update network_settings set require_two_factor = false; delete from auth.mfa_factors where user_id = '<id da conta>';`

## App instalado no celular e avisos de pedido

O que já está pronto no código:
- Os dois apps têm nome de pacote (`com.appdelivery.cliente` e `com.appdelivery.empresarial`) e o arquivo `eas.json`
  com três montagens: `development`, `preview` (um APK para instalar direto no Android) e `production` (lojas).
  **Troque o nome do pacote quando a marca for escolhida, antes de publicar na loja**: depois de publicado ele não muda.
- **Loja:** pedido novo chega como aviso do celular, com som, mesmo com a tela bloqueada ou o app fechado.
  Vai para o dono e para o funcionário que tem a tela Pedidos. Sem aceite, sai um lembrete com 1 minuto e outro com 2.
- **Entregador:** oferta de entrega chega como aviso, com a mesma validade da oferta (aviso vencido não aparece).
  Enquanto ele está online, a posição continua sendo enviada com a tela bloqueada ou com outro app aberto.
  No Android aparece o aviso fixo "Você está online"; no iPhone o app pede a permissão "Sempre".
  Ficou offline ou saiu da conta: o envio para.
- **Cliente:** avisos de cada etapa do pedido (já existiam, mas o registro do celular dava erro e nunca gravava).
- Os avisos de pedido e de oferta saem na hora, sem esperar o minuto da fila das campanhas (`push_outbox`).

O que falta do seu lado (uma vez só):
1. A conta em expo.dev já existe (`reinaldocharless-team`). O projeto de cada app é criado sozinho na primeira montagem (item 4).
2. Criar um projeto no Firebase (grátis), baixar o `google-services.json` de cada app Android e guardar no EAS
   como arquivo secreto `GOOGLE_SERVICES_JSON`. Enviar ao EAS a chave de serviço do Firebase (FCM V1) para o
   Expo conseguir mandar os avisos. Para iPhone, a conta de desenvolvedor da Apple.
3. No EAS, repetir as variáveis `EXPO_PUBLIC_SUPABASE_URL` e `EXPO_PUBLIC_SUPABASE_ANON_KEY`.
4. Montar o app de teste do Android: Actions > **App Android de teste** > Run workflow (precisa do segredo `EXPO_TOKEN` no GitHub).
   Ele cria o projeto no Expo, liga ao banco da demonstração (o item 3 já sai feito) e deixa o link de instalação no resumo.
   Nada vai para loja. No app instalado o GPS é o de verdade; fora da cidade (mais de 20 km), a demonstração usa o centro dela.
5. No cofre das funções do Supabase, `EXPO_ACCESS_TOKEN` (só se a segurança extra de push estiver ligada no Expo).
6. No cofre do **banco** (Vault), os segredos `project_url` e `cron_secret`: sem eles as tarefas automáticas
   (avisos, mensagens, estornos, Pix vencido) rodam e não fazem nada. O "Pronto para ligar" do painel da rede
   agora mostra isso, além de quantos celulares estão registrados e se algum aviso falhou nas últimas 24 horas.

Sem a conta Expo nada quebra: os apps continuam funcionando no navegador, só não há aviso com a tela bloqueada.

## Chuva, metas e avisos aos entregadores (painel da cidade)

- **Chuva** (Taxas e regras > Chuva): o franqueado define o bônus do entregador por entrega e o acréscimo na taxa do
  cliente. A central liga por 1 a 12 horas e desliga quando quiser; no fim do tempo desliga sozinha (tarefa `chuva-desliga`).
  A campanha automática "Chuva" do marketing passa a disparar quando a chuva é ligada.
- **Metas** (Horários de pico > Metas dos entregadores): "10 entregas no dia = + R$ 20". Só o franqueado cria.
  É só prêmio: o bônus cai na carteira de quem bate a meta, e quem não bate não perde nada.
- **Regras do despacho e do indique e ganhe** (Taxas e regras > Regras): tempo da oferta, crescimento do raio, bônus
  quando ninguém aceita, distância para juntar 2 pedidos e os valores da indicação.
- **Avisos** (Avisos > Entregadores): a central escreve, o entregador vê uma janela ao abrir o app (e recebe no celular,
  com o app instalado) e toca em "Entendi". O aviso só informa: não impede ninguém de receber pedidos.
- **Logo e foto de capa da loja**: Painel da loja > Horários e loja.
- Taxa de entrega **por km** segue sem tela de propósito: ela precisa do ponto do endereço no mapa, que o app do
  cliente ainda não marca. Entra junto com o mapa no celular.

## Registro de erros (Sentry)

Já está ligado nos painéis e nos dois apps, mas só funciona quando a chave (DSN) existe:
- Vercel: `NEXT_PUBLIC_SENTRY_DSN` (vale para os painéis e para as versões web dos apps na demonstração).
- App instalado (EAS): `EXPO_PUBLIC_SENTRY_DSN`.
Sem a chave, nada é enviado e o pacote do Sentry nem é baixado na web. Nenhum dado pessoal vai junto:
sem usuário, cabeçalhos, cookies ou corpo de requisição, e telefone, e-mail, CPF/CNPJ e código de entrega
são tirados do texto do erro (`packages/shared/src/monitoring.ts`). Erros da demonstração chegam
marcados como `demonstracao`, separados dos de verdade (`producao`).

## Pagamento (Asaas)

Como o dinheiro anda:
- O app nunca manda preço: o banco recalcula itens, taxa do bairro e cupom (`place_order`).
- Pix e cartão: o pedido fica "aguardando pagamento" e só vai para a loja quando o Asaas avisa que caiu (função `asaas-webhook`). Pix não pago em 10 minutos é cancelado.
- A loja tem o tempo da cidade para aceitar (padrão 3 min). Passou do dobro, o pedido é cancelado e o reembolso sai sozinho (função `pagamentos-pendentes`, chamada a cada minuto).
- Cancelou antes da loja aceitar: reembolso automático. Depois do aceite: o reembolso espera a aprovação da cidade.
- Sem divisão na hora: todo o valor pago no app entra na conta da operação (gestor da cidade). A loja recebe a parte dela (subtotal − comissão) só no repasse.

**No computador, sem chave do Asaas** (modo simulado):
```
printf 'PAGAMENTO_SIMULADO=1\nIA_SIMULADA=1\nASAAS_WEBHOOK_TOKEN=teste-local\nCRON_SECRET=teste-local\n' > supabase/functions/.env
npx supabase functions serve --env-file supabase/functions/.env
```
Na tela do pedido aparece o botão "Simular pagamento (só no teste)".

**Na nuvem (sandbox do Asaas):**
1. No Asaas sandbox, crie a chave de API e um webhook apontando para `https://<projeto>.supabase.co/functions/v1/asaas-webhook`, com um token que você inventa, e marque os eventos de cobrança.
2. `npx supabase secrets set ASAAS_API_KEY=... ASAAS_WEBHOOK_TOKEN=<o mesmo token> CRON_SECRET=<outra senha>`
3. `npx supabase functions deploy`
4. No SQL do Supabase: `select vault.create_secret('https://<projeto>.supabase.co', 'project_url'); select vault.create_secret('<mesmo CRON_SECRET>', 'cron_secret');`

## Pagamento (Mercado Pago, por cidade)

A rede escolhe o gateway de cada cidade no painel (Taxas e regras > Regras > "Gateway de pagamento"). O padrão é Asaas. A escolha vale para os pedidos novos; cada pagamento guarda o gateway em que nasceu.

- Pix: o app mostra o copia e cola e o QR Code do Mercado Pago. Cartão: abre a página de pagamento do Mercado Pago.
- O pedido só vai para a loja quando o Mercado Pago avisa (função `mercadopago-webhook`). O aviso é conferido pela assinatura e o pagamento é consultado direto no Mercado Pago antes de valer.
- O Mercado Pago não aceita Pix com prazo menor que 30 minutos. O pedido continua vencendo em 10 minutos pelo nosso relógio, que cancela a cobrança lá.
- Como no Asaas, não há divisão na hora: o valor entra na conta da operação e a parte da loja vai no repasse.
- O Pix do Mercado Pago exige o e-mail de quem paga. O login do app é por telefone, então isso ainda depende de decisão (pedir o e-mail no cadastro ou não).

**Na nuvem (credenciais de teste):**
1. No painel do Mercado Pago, crie a aplicação, copie o Access Token de teste e cadastre o aviso (webhook) para `https://<projeto>.supabase.co/functions/v1/mercadopago-webhook`, evento "Pagamentos". O painel mostra o segredo da assinatura.
2. `npx supabase secrets set MERCADOPAGO_ACCESS_TOKEN=... MERCADOPAGO_WEBHOOK_SECRET=...` (direto no terminal ou no cofre, nunca em conversa).
3. `npx supabase functions deploy`

Sem as chaves, com `PAGAMENTO_SIMULADO=1`, a cidade no Mercado Pago usa o mesmo botão "Simular pagamento".

## Cadastro de produtos com inteligência artificial

No painel da loja, em Cardápio, o botão **Cadastrar com IA** lê o cardápio da loja e deixa os produtos preenchidos.

- A loja envia fotos, PDF, texto colado ou o link do cardápio (pode misturar). A função `importar-cardapio` manda para a Claude API e devolve um rascunho.
- Nada é gravado na leitura. A loja confere, corrige nomes e preços, desmarca o que não quer e só então salva. As dúvidas da leitura aparecem em amarelo.
- Produto com o mesmo nome de um que já existe não é duplicado nem perde os complementos: só o preço é atualizado. Produto sem preço não entra.
- A chave é uma só, da operação (`ANTHROPIC_API_KEY` nos segredos das funções). Cada leitura fica na tabela `menu_imports` e cada loja tem um limite por dia (`MENU_AI_DAILY_LIMIT`, padrão 20).
- O modelo padrão é o econômico (`claude-haiku-5-5`, centavos por leitura). Se a leitura de fotos difíceis ficar ruim, definir `MENU_AI_MODEL=claude-opus-5-5` nos segredos das funções: lê melhor e custa mais.
- Sem a chave, com `IA_SIMULADA=1`, a leitura devolve um cardápio de exemplo. É assim no computador e na demonstração.

**Na nuvem:** `npx supabase secrets set ANTHROPIC_API_KEY=...` (direto no terminal ou no cofre, nunca em conversa) e `npx supabase functions deploy`.

### Assistente virtual do cliente (inteligência artificial no "Precisa de ajuda?")

- Faz o primeiro atendimento: vê os pedidos da própria pessoa, diz o que está aberto e tira dúvidas do app. **Não cancela pedido nem devolve dinheiro** (decisão do dono em 23/12): quando precisa de gente, abre um chamado no Suporte da cidade com o resumo, e a central lê a conversa inteira no chamado.
- Liga por cidade: painel da cidade > Taxas e regras > Regras > "Assistente virtual no app do cliente" (regra `ai_assistant_enabled`). Nasce desligada.
- Função do servidor `assistente` + funções do banco `assistant_*` (só o servidor chama). O que a IA enxerga é decidido no banco: só pedidos da pessoa, na cidade da conversa, sem endereço, telefone, CPF, e-mail nem código de entrega. CPF, telefone, e-mail e cartão que a pessoa digitar são trocados por `[CPF]` etc. antes de guardar e antes de ir para a IA.
- Limite: 30 mensagens por pessoa a cada 24 horas (regra `ai_assistant_daily_limit` da cidade).
- Usa a mesma `ANTHROPIC_API_KEY`. Modelo padrão econômico (`claude-haiku-5-5`); para trocar, `ASSISTANT_AI_MODEL`. `BRAND_NAME` é o nome que ela usa para se apresentar.
- Sem a chave, com `IA_SIMULADA=1`, ela responde com frases prontas (reconhece poucas perguntas). É assim no computador e na demonstração.

### Pedido em grupo

- Na tela da loja, "Pedir em grupo" abre um grupo e gera um link. Cada convidado (logado) escolhe os próprios itens na loja e toca "Mandar para o pedido em grupo". **Quem abriu paga tudo** (regra do dono em 23/12): ao fechar o grupo, os itens de todos vão para a sacola dele, com "Para Fulano" na observação de cada item, e o pagamento segue o caminho de sempre (taxa, cupom e formas de pagamento não mudam).
- Banco: `group_orders` e `group_order_items` (sem acesso direto), funções `group_order_create`, `group_order_view`, `group_order_add`, `group_order_remove`, `group_order_set`. Os participantes veem só o primeiro nome uns dos outros. Até 20 pessoas e 30 itens por pessoa; o grupo vale 6 horas.
- App do cliente: `app/grupo/[id].tsx`, `lib/group.ts`, botão na loja e na sacola.

### Pedido por WhatsApp com inteligência artificial

- O cliente escreve no WhatsApp da operação ("2 x-bacon e 1 coca"). A IA acha os produtos nas lojas da cidade dele, monta a sacola e manda um link. **O pedido é fechado no app** (decisão do dono em 23/12): endereço e pagamento nunca passam pela conversa, e a IA não tem ferramenta para fechar, cobrar nem cancelar.
- Só atende telefone que já tem cadastro no app com os termos aceitos. Quem não tem recebe o convite para se cadastrar, e nada dele fica guardado. O telefone nunca vai para a IA.
- Liga por cidade: painel da cidade > Taxas e regras > Regras > "Pedido por WhatsApp com inteligência artificial" (regra `ai_whatsapp_enabled`). Nasce desligado. Usa o mesmo limite de mensagens da assistente.
- Função do servidor `whatsapp-pedido` + funções do banco `wa_*` (só o servidor chama) e `cart_draft` (o app abre o link; só o dono, por 24 horas, com o preço de agora).
- Para funcionar de verdade, no cofre das funções: `WHATSAPP_TOKEN` e `WHATSAPP_PHONE_NUMBER_ID` (os mesmos das campanhas), `WHATSAPP_APP_SECRET` (segredo do aplicativo na Meta, confere a assinatura de cada aviso), `WHATSAPP_VERIFY_TOKEN` (senha inventada, repetida no cadastro do webhook), `PUBLIC_APP_URL` (endereço do app do cliente) e `ANTHROPIC_API_KEY`. Na Meta, o webhook do número aponta para `https://<projeto>.supabase.co/functions/v1/whatsapp-pedido`, campo `messages`.
- No computador, com `IA_SIMULADA=1` e `MENSAGENS_SIMULADAS=1`: `curl -X POST http://127.0.0.1:54321/functions/v1/whatsapp-pedido -H "x-cron-secret: teste-local" -H "content-type: application/json" -d '{"from":"5562900000006","id":"t1","text":"quero 2 cheeseburger"}'` devolve a resposta em vez de mandar pelo WhatsApp.

### Copiloto da central (inteligência artificial no Suporte da cidade)

- Em cada chamado, o botão "Sugerir resposta com IA" traz um resumo do caso e um rascunho de resposta no campo. **A IA não envia nada**: a pessoa da central confere, ajusta e responde.
- Liga por cidade: Taxas e regras > Regras > "Copiloto da central no Suporte" (regra `ai_copilot_enabled`). Limite de 300 usos por cidade a cada 24 horas (`ai_copilot_daily_limit`). O uso fica em `ai_usage`.
- Função do servidor `copiloto`. A permissão é conferida pelo banco com o login de quem chamou (`support_ai_context`, só equipe da cidade com segundo fator). Vai para a IA: texto do chamado, primeiro nome, pedido sem endereço nem código de entrega, conversa com a assistente.
- Função do servidor `resposta-avaliacao` (lote 3): rascunho de resposta da loja às avaliações. Liga por cidade (regra `ai_store_enabled`, cartão em Configurações da cidade), limite de 30 sugestões por pessoa por dia (`ai_store_daily_limit`). Permissão conferida pelo banco (`review_ai_context`, só equipe da loja). Vai para a IA: nota, comentário, nome da loja e itens. Não vai nome, telefone nem endereço do cliente. A IA nunca envia: a loja ajusta e responde.
- Assistente do entregador: a mesma função `assistente` com `audience: "parceiro"`. Liga por cidade (regra `ai_partner_assistant_enabled`). A IA lê só `assistant_partner_summary` e `assistant_partner_deliveries` (ganhos, entregas e dinheiro na mão do próprio entregador; sem endereço, chave Pix, placa nem dado do cliente) e abre chamado. Não paga, não corrige valor, não mexe em corrida nem em cadastro.
- Função do servidor `resumo-semana`: no Dashboard da cidade, escreve o resumo da semana com IA. Liga por cidade (regra `ai_report_enabled`, limite `ai_report_daily_limit`, padrão 20 por dia). A IA lê só `week_ai_context` (os mesmos números do Dashboard, sem dado de cliente nem de entregador) e não muda nada. Com `scope: "rede"` escreve o resumo da rede (Visão geral da rede): lê `network_week_ai_context` (números por cidade, sem nome de pessoa), só para a conta da rede, que liga ou desliga no próprio cartão (`network_settings.ai_report_enabled`).

## Conferir que está tudo certo

```
pnpm check
```
Roda a checagem de tipos, o lint e os testes de todas as partes. Com o banco ligado, rode também `pnpm db:test`.

Mudou alguma tabela? Crie uma migration nova em `supabase/migrations/` e depois rode `pnpm db:reset && pnpm db:types`.

## Caixa do dia (painel da cidade)

Em `/cidade/caixa` a central confere, pedido a pedido, o dinheiro que o entregador recebeu do cliente e devolveu para a loja
(Entregou, Parcial, Problema e Tudo entregue), manda a mensagem de cobrança pelo WhatsApp e anota a observação do dia.
Na aba "Vales e descontos" o franqueado lança vale, bonificação e desconto, à vista ou em parcelas semanais.

- O que o entregador devolveu deixa de ser descontado dele e conta como já recebido pela loja no repasse.
- Semana já paga não muda mais.
- Regras em `packages/shared/src/cash.ts` e em `supabase/migrations/20261220001000_caixa_do_dia.sql`; testes em `supabase/tests/database/17_caixa_do_dia.test.sql`.

## Notas do mês (painel da cidade)

Em `/cidade/notas` aparece a comissão do mês de cada loja (pedidos entregues no mês). O botão "Baixar arquivo para o emissor"
gera um `.txt` no mesmo formato do relatório de repasse que o Emissor de NFS-e já lê; a emissão, o certificado e os dados
fiscais das lojas continuam no computador da operação. O franqueado marca a loja como "já emitida" para ela não entrar de novo.
Formato em `packages/shared/src/invoice-export.ts` (o teste usa as mesmas expressões de leitura do emissor).

## Lei e confiança do cliente (lote C)

- **Para onde vai seu dinheiro**: na tela de cada pedido o cliente vê quanto fica com a loja, com o entregador e com a plataforma (Portaria Senacon 61/2026). Sai pela função `my_order_split`, que só o dono do pedido chama. A parte do entregador aparece como "A definir" até um entregador aceitar. Gorjeta não entra na conta.
- **Maquininha na entrega**: ao escolher maquininha no pagamento e enquanto o pedido está a caminho, o app mostra o valor exato que o entregador vai cobrar e orienta a conferir na tela da maquininha.
- **Meus dados** (Perfil > Meus dados): corrigir nome e e-mail, apagar o CPF, ligar e desligar cada aceite de propaganda e baixar uma cópia de tudo (`my_data_export`, que registra o pedido de cópia no histórico).
- **Endereços**: apelido livre ("Casa da vó"), ponto de referência obrigatório, editar e apagar.

Para testar: entre como cliente, abra um pedido já entregue e role até "Para onde vai seu dinheiro". Depois abra Perfil > Meus dados e Perfil > Meus endereços.

## Dia a dia da loja, da central e do entregador (lote D)

- **Limite de dinheiro na mão**: quando o entregador junta R$ 300,00 recebidos em dinheiro na semana, param de chegar pedidos pagos em dinheiro até ele acertar com a central (Pix, cartão e maquininha continuam). O franqueado muda o valor em Taxas e regras > Regras (`cash_limit_cents`; 0 desliga). O app do entregador avisa quando ele chega a 80% e quando trava.
- **Cozinha cheia**: no painel da loja e no celular, um toque soma 10, 20 ou 30 minutos ao prazo que o cliente vê, sem fechar a loja. Volta sozinho em 2 horas (tarefa `cozinha-cheia-desliga`).
- **Motoboy não chegou**: pedido pronto há 20 minutos sem entregador na loja (`courier_late_minutes`): a loja toca no botão e a central recebe o alerta com prioridade. Antes da coleta a loja já cancela sem a taxa Não atendido.
- **Saúde da operação**: três alertas novos (SOS de entregador, loja avisou que o motoboy não chegou, entregador parado).
- **SOS do entregador**: botão em Ocorrências e na tela da entrega, com dois toques. Leva a última localização e acende o aviso das entregas em andamento.
- **Respostas prontas** no Suporte da central.

Ficaram de fora, esperando regra: propor novo horário ao cliente, bloqueio de entregador com defesa e foto como prova quando o cliente não atende.

## Vender mais: ferramentas da loja (lote E)

- **Saúde da loja** (Painel da loja > Dashboard): nota de 0 a 100 dos últimos 30 dias, feita de cancelamentos pela loja, atrasos no preparo, itens faltando e nota dos clientes. Cada número vem com uma dica do que fazer. Só aparece nota com 5 pedidos ou mais.
- **De onde vêm os clientes** (Dashboard): bairros que mais compram e quantos clientes são novos ou voltaram.
- **Clientes sumidos** (Cupons): quem não pede há 30, 60 ou 90 dias. A loja manda um cupom de volta (5% a 50%, 7 dias, um uso, pago pela loja). Só recebe quem aceitou promoções; a loja vê apenas o primeiro nome.
- **Primeiros passos** (Pedidos): lista do que falta para a loja nova ficar pronta. Some quando tudo está feito.
- **Modo cozinha** (menu da loja): tela cheia e escura, com letras grandes, só com os pedidos para aceitar e preparar. Feita para tablet ou TV na cozinha. Aceitar por ali não imprime a comanda.

Teste: `supabase/tests/database/65_vender_mais.test.sql`.

## Endereço no mapa e localização ao vivo

- **Novo endereço** (app do cliente): começa por "Onde é a entrega?". O cliente usa a localização do celular ou arrasta o mapa até o pino ficar na porta; o app sugere a rua, o número e o bairro a partir do ponto. Quem não consegue usar o mapa pode preencher só o endereço (com o ponto de referência, que continua obrigatório).
- **O ponto precisa ser da cidade**: dentro da área da cidade, se ela foi desenhada; senão até 40 km do centro (lojas e bairros). O banco recusa ponto de outra cidade.
- **No pagamento**: o cartão "Entregar em" mostra o ponto no mapa e avisa quando o cliente está a mais de 500 m do endereço (só se ele já deu permissão de localização). Ao tocar em Fazer pedido, aparece "A entrega é aqui mesmo?" com o mapa, antes de enviar.
- **Localização ao vivo**: com o pedido a caminho, o cliente pode tocar em "Compartilhar onde estou". Só o entregador daquele pedido vê (loja e central não). Funciona com o app aberto, atualiza a cada 15 s, some sozinha na entrega ou no cancelamento e deixa de valer depois de 10 minutos sem atualizar.
- **Entregador**: vê se o endereço tem ponto no mapa e, quando o cliente compartilha, um cartão verde com a distância até o endereço e os botões para ir até o cliente.
- **Mapa da rota do entregador** (app empresarial, tela do pedido): mostra onde o entregador está e para onde vai agora (a loja até coletar, depois o cliente; se o cliente compartilha a localização, vale ela), com a distância em linha reta. Os botões do Google Maps e do Waze continuam para a navegação por voz.
- **Chaves**: na web o mapa usa `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` (a mesma dos painéis na demonstração). Nos apps instalados (cliente e empresarial), `EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_KEY` e `EXPO_PUBLIC_GOOGLE_MAPS_IOS_KEY` no cofre do EAS. Sem a chave do iPhone, o iPhone usa o mapa da Apple; sem a do Android, o mapa não abre no Android e as telas seguem sem ele.
