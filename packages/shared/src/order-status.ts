/** Estados do pedido (docs/02-especificacao.md, seção 3). */
export const ORDER_STATUSES = [
  "criado",
  "aguardando_pagamento",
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
  criado: ["aguardando_pagamento", "enviado_loja", ...CANCEL],
  aguardando_pagamento: ["enviado_loja", ...CANCEL],
  enviado_loja: ["aceito", "recusado", ...CANCEL],
  aceito: ["em_preparo", ...CANCEL],
  em_preparo: ["pronto", ...CANCEL],
  pronto: ["coletado", "entregue", ...CANCEL],
  coletado: ["entregue", "cancelado_sistema"],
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
  enviado_loja: "Enviado para a loja",
  aceito: "Confirmado",
  em_preparo: "Preparando",
  pronto: "Pronto",
  coletado: "A caminho",
  entregue: "Entregue",
  cancelado_cliente: "Cancelado por você",
  cancelado_loja: "Cancelado pela loja",
  cancelado_sistema: "Cancelado",
  recusado: "Recusado pela loja",
};
