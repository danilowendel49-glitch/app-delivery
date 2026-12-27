import { formatBRL } from "./money";
import type { OrderStatus, OrderType, PaymentMethod } from "./order-status";

/**
 * Pedidos do lado da loja: as mesmas colunas, textos de pagamento e botão principal
 * no painel do computador e no app empresarial do celular.
 */
export const STORE_COLUMNS = [
  { key: "novos", label: "Novos", statuses: ["enviado_loja"] },
  { key: "prep", label: "Em preparo", statuses: ["aceito", "em_preparo"] },
  { key: "pronto", label: "Prontos", statuses: ["pronto"] },
  { key: "rota", label: "Em rota", statuses: ["coletado"] },
  { key: "feito", label: "Entregues", statuses: ["entregue"] },
] as const satisfies readonly { key: string; label: string; statuses: readonly OrderStatus[] }[];
export type StoreColumnKey = (typeof STORE_COLUMNS)[number]["key"];

export const storeColumnOf = (s: OrderStatus): StoreColumnKey | null =>
  STORE_COLUMNS.find((c) => (c.statuses as readonly OrderStatus[]).includes(s))?.key ?? null;

/** O que a loja precisa saber do pagamento: cobrar ou não. */
export function storePaymentText(o: { payment_method: PaymentMethod; total_cents: number; change_for_cents: number | null }) {
  // Reenvio de item que faltou (ou pedido todo coberto por desconto): não há o que cobrar
  if (o.total_cents === 0) return { short: "✓ Nada a cobrar", long: "✓ Nada a cobrar do cliente", paid: true };
  switch (o.payment_method) {
    case "pix_online": return { short: "✓ Pix pago", long: "✓ Pix pago no app · nada a cobrar", paid: true };
    case "cartao_online": return { short: "✓ Cartão pago", long: "✓ Cartão pago no app · nada a cobrar", paid: true };
    case "cartao_entrega": return { short: "$ Maquininha", long: `Cobrar ${formatBRL(o.total_cents)} na maquininha`, paid: false };
    case "pix_loja": return { short: "✓ Pix na loja", long: "✓ Pix pago direto à loja · nada a cobrar", paid: true };
    default: return {
      short: "$ Dinheiro",
      long: `Cobrar ${formatBRL(o.total_cents)} em dinheiro` +
        (o.change_for_cents ? ` · troco para ${formatBRL(o.change_for_cents)} (${formatBRL(o.change_for_cents - o.total_cents)})` : " · sem troco"),
      paid: false,
    };
  }
}

export type StoreAction = { label: string; short: string; kind: "accept" | "advance" | "complete" };

/** Botão principal de cada etapa. "complete" pede o código de entrega do cliente. */
export function storePrimaryAction(o: { status: OrderStatus; type: OrderType; own_delivery?: boolean | null }, acceptLabel = "Aceitar pedido"): StoreAction | null {
  switch (o.status) {
    case "enviado_loja": return { label: acceptLabel, short: "Aceitar", kind: "accept" };
    case "aceito":
    case "em_preparo": return { label: "Pedido pronto", short: "Pronto", kind: "advance" };
    case "pronto": return o.type === "entrega"
      ? o.own_delivery
        ? { label: "Saiu com o motoboy da loja", short: "Saiu", kind: "advance" }
        : { label: "Entreguei ao entregador", short: "Saiu", kind: "advance" }
      : { label: "Cliente retirou (pedir código)", short: "Retirou", kind: "complete" };
    case "coletado": return { label: "Marcar como entregue (pedir código)", short: "Entregue", kind: "complete" };
    default: return null;
  }
}

/** "Pedir pressa" aparece só no pedido de entrega que já está pronto, esperando o entregador do app. */
export const canRushOrder = (o: { status: OrderStatus; type: OrderType; own_delivery?: boolean | null }) =>
  o.type === "entrega" && o.status === "pronto" && !o.own_delivery;
export const RUSH_DONE_TEXT: Record<string, string> = {
  sem_entregador: "Pressa pedida. A central foi avisada e a oferta saiu para mais entregadores.",
  com_entregador: "Pressa pedida. A central foi avisada para cobrar o entregador.",
};

/**
 * Linha do entregador no cartão do pedido da loja (como o gestor de pedidos do iFood):
 * quem vem buscar e se já chegou. Só para entrega feita pelo entregador do app.
 */
export function storeCourierLine(o: {
  status: OrderStatus; type: OrderType; own_delivery?: boolean | null;
  courier?: { name: string; atStoreAt: string | null } | null;
  /** Quando o despacho começou a chamar entregadores. Vazio = a cidade só chama perto de ficar pronto. */
  dispatch_started_at?: string | null;
}, now?: number): { text: string; tone: "ok" | "wait" | "info" } | null {
  if (o.type !== "entrega" || o.own_delivery) return null;
  const c = o.courier;
  if (o.status === "coletado") return c ? { text: `Saiu com ${c.name}`, tone: "info" } : null;
  if (!["aceito", "em_preparo", "pronto"].includes(o.status)) return null;
  // A cidade chama o entregador quando a comida fica pronta: antes disso não está "procurando"
  if (!c && o.dispatch_started_at === null && o.status !== "pronto") return { text: "Entregador é chamado quando ficar pronto", tone: "info" };
  if (!c) return { text: "Procurando entregador", tone: "wait" };
  if (c.atStoreAt) {
    // Com o relógio, mostra há quanto tempo ele espera no balcão (como nos apps grandes); 5 min ou mais pede atenção
    const min = now != null ? Math.floor((now - Date.parse(c.atStoreAt)) / 60000) : NaN;
    if (Number.isFinite(min) && min >= 1) return { text: `${c.name} espera na loja há ${min} min`, tone: min >= 5 ? "wait" : "ok" };
    return { text: `${c.name} está na loja`, tone: "ok" };
  }
  return { text: `${c.name} está indo para a loja`, tone: "info" };
}
