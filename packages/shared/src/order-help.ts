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
