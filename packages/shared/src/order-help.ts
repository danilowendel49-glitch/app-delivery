/** Motivos de "Ajuda com este pedido" (cliente) e "Tive um problema" (entregador). As chaves são as de public.order_help. */
export const CUSTOMER_HELP_KINDS = [
  ["atrasado", "Pedido atrasado"],
  ["item_errado", "Veio errado ou faltou item"],
  ["nao_recebi", "Não recebi o pedido"],
  ["pagamento", "Problema no pagamento"],
  ["outro", "Outro assunto"],
] as const;

export const PARTNER_HELP_KINDS = [
  ["cliente_ausente", "Cliente não atende"],
  ["endereco_errado", "Endereço errado"],
  ["loja_atrasada", "Loja atrasada"],
  ["outro", "Outro problema"],
] as const;

export type HelpTicket = { id: string; subject: string; body: string; status: string; reply: string | null; created_at: string };
export const HELP_TICKET_SELECT = "id, subject, body, status, reply, created_at";

/** Tira o prefixo "Cliente · pedido #12: " do assunto, que só interessa à central. */
export const helpSubjectShort = (subject: string) => subject.replace(/^[^:]*:\s*/, "");

/** O que dizer a quem abriu o chamado. */
export const helpStatusText = (t: Pick<HelpTicket, "status" | "reply">) =>
  t.reply ? `Resposta da central: ${t.reply}` : t.status === "fechado" ? "Chamado encerrado pela central." : "Recebido. A central vai responder aqui.";

/** "Precisa de ajuda?" (lote 9): perguntas rápidas que o cliente vê antes de chamar a central. */
export const CUSTOMER_FAQ: { q: string; a: string }[] = [
  { q: "Como acompanho meu pedido?", a: "Abra a aba Pedidos e toque no pedido. Você vê cada etapa, a previsão e pode conversar com a loja e com o entregador." },
  { q: "Posso cancelar o pedido?", a: "Sim, enquanto a loja ainda não aceitou: abra o pedido e toque em Cancelar. Depois que a loja começa a preparar, só a loja ou a central cancelam." },
  { q: "Quando recebo o dinheiro de volta?", a: "Se um pedido pago pelo app (Pix ou cartão) for cancelado antes de a loja aceitar, a devolução sai na hora. Depois do aceite, a central confere e libera. No cartão, o banco pode levar alguns dias para mostrar." },
  { q: "Para que serve o código de entrega?", a: "É a sua segurança: o entregador só finaliza a entrega quando você fala o código. Ele aparece na tela do pedido." },
  { q: "Meu cupom não funcionou", a: "Confira a validade, o valor mínimo do pedido e se o cupom vale para a loja escolhida. Cada cupom diz as regras na tela de pagamento." },
  { q: "Como excluo minha conta?", a: "Abra o Perfil e toque em Excluir minha conta. O app pede para confirmar antes de apagar." },
];

/** Assuntos de "Falar com a central" fora de um pedido. category é a de support_tickets. */
export const CUSTOMER_GENERAL_HELP = [
  ["duvida", "Tenho uma dúvida"],
  ["problema", "Tive um problema"],
  ["sugestao", "Quero dar uma sugestão"],
] as const;

/** Assunto do chamado geral do cliente (a central vê de onde veio). */
export const customerHelpSubject = (category: string, screen: string) =>
  `Cliente · ${CUSTOMER_GENERAL_HELP.find(([k]) => k === category)?.[1] ?? "Ajuda"}${screen ? ` (tela ${screen})` : ""}`.slice(0, 120);
