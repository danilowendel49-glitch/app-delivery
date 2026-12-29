/** Estados do pedido (docs/02-especificacao.md, seção 3). */
export const ORDER_STATUSES = [
  "criado",
  "aguardando_pagamento",
  "agendado",
  "enviado_loja",
  "aceito",
  "em_preparo",
  "pronto",
  "coletado",
  "entregue",
  "cancelado_cliente",
  "cancelado_loja",
  "cancelado_sistema",
  "recusado",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

const CANCEL: OrderStatus[] = ["cancelado_cliente", "cancelado_loja", "cancelado_sistema"];

/** Para onde cada estado pode ir. Retirada no balcão vai de "pronto" direto para "entregue". */
export const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  criado: ["aguardando_pagamento", "agendado", "enviado_loja", ...CANCEL],
  aguardando_pagamento: ["agendado", "enviado_loja", ...CANCEL],
  // Pedido agendado fica guardado até a hora de ir para a loja (hora marcada menos o preparo).
  agendado: ["enviado_loja", ...CANCEL],
  enviado_loja: ["aceito", "recusado", ...CANCEL],
  aceito: ["em_preparo", ...CANCEL],
  em_preparo: ["pronto", ...CANCEL],
  pronto: ["coletado", "entregue", ...CANCEL],
  // Depois da coleta só a central cancela; "cancelado_loja" aqui é a central registrando a pedido da loja (taxa "Não atendido").
  coletado: ["entregue", "cancelado_loja", "cancelado_sistema"],
  entregue: [],
  cancelado_cliente: [],
  cancelado_loja: [],
  cancelado_sistema: [],
  recusado: [],
};

export type OrderType = "entrega" | "retirada";

export function canTransition(from: OrderStatus, to: OrderStatus, type: OrderType = "entrega"): boolean {
  if (!ORDER_TRANSITIONS[from].includes(to)) return false;
  if (type === "entrega" && from === "pronto" && to === "entregue") return false;
  if (type === "retirada" && to === "coletado") return false;
  return true;
}

export function isFinal(status: OrderStatus): boolean {
  return ORDER_TRANSITIONS[status].length === 0;
}

/** Texto que o cliente vê para cada estado. */
export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  criado: "Pedido criado",
  aguardando_pagamento: "Aguardando pagamento",
  agendado: "Agendado",
  enviado_loja: "Recebido pela loja",
  aceito: "Preparando",
  em_preparo: "Preparando",
  pronto: "Pronto",
  coletado: "Saiu para entrega",
  entregue: "Entregue",
  cancelado_cliente: "Cancelado por você",
  cancelado_loja: "Cancelado pela loja",
  cancelado_sistema: "Cancelado",
  recusado: "Recusado pela loja",
};

/** Pedido ainda em andamento (aparece em "Em andamento" e recebe atualização ao vivo). */
export function isActive(status: OrderStatus): boolean {
  return !isFinal(status);
}

/** O cliente só cancela sozinho antes da loja aceitar (depois, fala com o suporte). */
export function customerCanCancel(status: OrderStatus): boolean {
  return status === "criado" || status === "aguardando_pagamento" || status === "agendado" || status === "enviado_loja";
}

/** Passos mostrados na linha do tempo do cliente, conforme o tipo do pedido. */
export function timelineSteps(type: OrderType, online: boolean): OrderStatus[] {
  const start: OrderStatus[] = online ? ["aguardando_pagamento", "enviado_loja"] : ["enviado_loja"];
  return type === "entrega"
    ? [...start, "aceito", "em_preparo", "pronto", "coletado", "entregue"]
    : [...start, "aceito", "em_preparo", "pronto", "entregue"];
}

/** Formas de pagamento como o cliente vê. */
export const PAYMENT_METHOD_LABEL = {
  pix_online: "Pix",
  cartao_online: "Cartão de crédito (online)",
  dinheiro_entrega: "Dinheiro na entrega",
  cartao_entrega: "Maquininha na entrega",
  pix_loja: "Pix pago direto à loja",
} as const;
export type PaymentMethod = keyof typeof PAYMENT_METHOD_LABEL;
export const isOnlinePayment = (m: PaymentMethod) => m === "pix_online" || m === "cartao_online";

/**
 * Aviso de cada etapa para o cliente, na barra "pedido em andamento" do app.
 * Mesmo sentido do push que o banco põe na fila (app.order_customer_notice).
 */
export function orderStepNotice(status: OrderStatus, type: OrderType, storeName: string): string {
  switch (status) {
    case "agendado": return "Pedido agendado. A loja recebe na hora marcada.";
    case "aguardando_pagamento": return "Esperando o pagamento.";
    case "enviado_loja": return `Esperando ${storeName} aceitar.`;
    case "aceito": return `${storeName} aceitou seu pedido.`;
    case "em_preparo": return "Seu pedido está sendo preparado.";
    case "pronto": return type === "retirada" ? `Pronto! Pode retirar na ${storeName}.` : "Pronto, esperando o entregador.";
    case "coletado": return "Saiu para entrega. Tenha o código em mãos.";
    case "entregue": return type === "retirada" ? "Pedido retirado. Bom apetite!" : "Pedido entregue. Bom apetite!";
    case "recusado":
    case "cancelado_loja":
    case "cancelado_sistema": return "Seu pedido foi cancelado. Toque para ver o motivo.";
    case "cancelado_cliente": return "Você cancelou o pedido.";
    default: return ORDER_STATUS_LABEL[status];
  }
}

/**
 * Linha do tempo para mostrar ao cliente: um passo por mudança de status.
 * O banco grava um evento a cada ação (o entregador aceitar, chegar na loja...), e algumas
 * ações não mudam o status; sem isso o cliente via "Preparando" três vezes seguidas.
 * Mantém o primeiro horário de cada passo e os eventos com observação (ex.: motivo).
 */
export function dedupeOrderEvents<E extends { id: number; status: string; note?: string | null }>(events: readonly E[]): E[] {
  const sorted = [...events].sort((a, b) => a.id - b.id);
  return sorted.filter((e, i) => i === 0 || e.status !== sorted[i - 1]?.status || !!e.note);
}

/**
 * Texto de um passo da linha do tempo para o cliente. As observações do banco servem também à central
 * ("Central passou o pedido...", bônus oferecido): aqui o recado interno vira frase de cliente ou some (null).
 */
export function customerEventNote(note: string): string | null {
  if (note.startsWith("Central passou o pedido")) return "Entregador definido";
  if (note.startsWith("Central trocou o entregador")) return "Trocamos o entregador";
  if (note.startsWith("Central ofereceu bônus") || note.startsWith("Pediram pressa")) return null;
  if (note.startsWith("A loja não respondeu a tempo")) return "A loja demorou e perguntamos se você ainda quer o pedido";
  if (note.startsWith("Entrega confirmada pela central")) return "Entrega confirmada pela central";
  return note;
}
