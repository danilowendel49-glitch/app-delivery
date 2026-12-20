import type { OrderStatus, OrderType } from "./order-status";

/**
 * Acompanhamento do pedido em seis etapas (briefing, seção 20):
 * Recebido, Preparando, Pronto, Saiu para entrega, Entregador na porta e Entregue.
 * Retirada no balcão não tem as duas etapas do entregador.
 */
export type TrackingStageKey = "recebido" | "preparando" | "pronto" | "saiu" | "na_porta" | "entregue";

export type TrackingStage = { key: TrackingStageKey; label: string };

export type TrackingInput = {
  status: OrderStatus;
  type: OrderType;
  /** Quando o entregador avisou que chegou no endereço do cliente. */
  partner_at_customer_at?: string | null;
};

export type Tracking = {
  stages: TrackingStage[];
  /** Posição da etapa atual em `stages`. -1 antes de chegar à loja (falta pagar) ou se o pedido foi cancelado. */
  current: number;
  /** O que acontece agora. */
  now: string;
  /** O que vem depois. Nulo na última etapa. */
  next: string | null;
};

const LABEL: Record<TrackingStageKey, string> = {
  recebido: "Recebido",
  preparando: "Preparando",
  pronto: "Pronto",
  saiu: "Saiu para entrega",
  na_porta: "Entregador na porta",
  entregue: "Entregue",
};

const NOW: Record<TrackingStageKey, { entrega: string; retirada: string }> = {
  recebido: { entrega: "O pedido chegou à loja e espera o aceite.", retirada: "O pedido chegou à loja e espera o aceite." },
  preparando: { entrega: "A loja aceitou e está preparando o seu pedido.", retirada: "A loja aceitou e está preparando o seu pedido." },
  pronto: { entrega: "O pedido está pronto e aguarda o entregador.", retirada: "O pedido está pronto. Pode retirar na loja." },
  saiu: { entrega: "O entregador pegou o pedido e está a caminho.", retirada: "" },
  na_porta: { entrega: "O entregador chegou. Tenha o código de entrega em mãos.", retirada: "" },
  entregue: { entrega: "Pedido entregue. Bom apetite!", retirada: "Pedido retirado. Bom apetite!" },
};

export function trackingStageKey(o: TrackingInput): TrackingStageKey | null {
  switch (o.status) {
    case "enviado_loja": return "recebido";
    case "aceito":
    case "em_preparo": return "preparando";
    case "pronto": return "pronto";
    case "coletado": return o.partner_at_customer_at ? "na_porta" : "saiu";
    case "entregue": return "entregue";
    default: return null;
  }
}

export function orderTracking(o: TrackingInput): Tracking {
  const keys: TrackingStageKey[] = o.type === "entrega"
    ? ["recebido", "preparando", "pronto", "saiu", "na_porta", "entregue"]
    : ["recebido", "preparando", "pronto", "entregue"];
  const stages = keys.map((key) => ({ key, label: key === "entregue" && o.type === "retirada" ? "Retirado" : LABEL[key] }));
  const key = trackingStageKey(o);
  const current = key ? keys.indexOf(key) : -1;
  if (!key || current < 0) return { stages, current: -1, now: "", next: null };
  const following = stages[current + 1];
  return { stages, current, now: NOW[key][o.type], next: following ? `Depois: ${following.label.toLowerCase()}.` : null };
}
