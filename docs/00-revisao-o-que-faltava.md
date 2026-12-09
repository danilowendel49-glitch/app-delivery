# Revisão final: o que faltava no projeto

Revisei o planejamento, o inventário do Mais Delivery e os seis protótipos. As funções principais estão cobertas. Os itens abaixo não apareciam ou estavam só de passagem, e agora fazem parte da especificação (`02-especificacao.md`).

## Faltava no produto

| Item | Por que importa | Onde entra |
| --- | --- | --- |
| Login por telefone com código (SMS ou WhatsApp) | É o jeito mais simples para o público do interior, sem senha | MVP, todos os apps |
| Retirada no balcão | Muita loja vende para retirar; hoje o cliente liga | MVP, cliente e loja |
| Pedido agendado | Bolo, marmita, almoço de domingo | MVP, cliente e loja |
| Área de entrega desenhada no mapa e pedido mínimo por loja | Evita loja receber pedido longe demais | MVP, painel da cidade e loja |
| Política de cancelamento e reembolso automático | Quem paga Pix precisa receber o dinheiro de volta sem você mexer | MVP |
| Estorno e contestação de cartão (chargeback) | Acontece; precisa de tela e regra de quem paga | MVP, painel da cidade |
| Nota fiscal da comissão | A sua empresa cobra comissão das lojas e precisa emitir NFS-e | MVP, via gateway ou sistema emissor |
| Termos de uso, privacidade e exclusão de conta dentro do app | Apple e Google recusam o app sem isso | MVP |
| Central de ajuda do cliente | "Meu pedido veio errado" com foto, dentro do pedido | MVP |
| Taxa de serviço opcional ao cliente | Fonte de receita usada por iFood e 99 | Configurável, desligada no início |
| Impressão automática no Windows | Navegador não imprime sozinho em impressora térmica; precisa de um pequeno programa | MVP, painel da loja |
| Modo de teste (ambiente de homologação) | Testar sem mexer nos pedidos reais | Desde o primeiro dia |
| Registro de auditoria | Quem mudou taxa, comissão ou repasse | MVP |
| Importação do Mais Delivery | Trazer lojas, cardápios e clientes por planilha | Antes do lançamento |

## Faltava fora do produto

| Item | Ação |
| --- | --- |
| Contas de desenvolvedor | Apple Developer (US$ 99/ano, no CNPJ) e Google Play (US$ 25 uma vez) |
| CNPJ e conta no gateway | Conta Asaas (ou outro) em nome da empresa, com split e subcontas liberados |
| Domínio e e-mail da marca | Registrar no Registro.br assim que escolher o nome |
| WhatsApp oficial | Número dedicado e conta no WhatsApp Business Platform (Meta) |
| Contador | Como tributar comissão, taxa de entrega e repasse ao entregador |
| Advogado | Contrato com o Mais Delivery, termos de uso, contrato de lojas e entregadores, COF da franquia |
| Seguro | Acidentes pessoais para entregadores e, na fase 3, para passageiros |
| Regras de corrida por app | Lei municipal de cada cidade antes de lançar corridas |

## Diferenças entre protótipos e realidade

Os números dos protótipos são de exemplo. Exemplo: o painel da cidade mostra 42 lojas, mas Orizona tem 125. Na construção, os números vêm do banco de dados.
