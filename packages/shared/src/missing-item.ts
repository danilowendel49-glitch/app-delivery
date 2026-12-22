import { formatBRL } from "./money";
import type { OrderStatus, OrderType, PaymentMethod } from "./order-status";

/** Item que faltou no pedido: a loja escolhe devolver o valor ou mandar de novo, e a loja paga. */
export type MissingResolution = "estorno" | "reenvio";
export type OrderIssue = {
  id: string; resolution: MissingResolution; item_ids: string[];
  items: { id: string; name: string | null; quantity: number; total_cents: number }[];
  amount_cents: number; refund_cents: number; store_charge_cents: number; resend_order_id: string | null; created_at: string;
};
export const ORDER_ISSUES_SELECT =
  "order_issues!order_issues_order_id_fkey(id, resolution, item_ids, items, amount_cents, refund_cents, store_charge_cents, resend_order_id, created_at)";

type OrderLike = { status: OrderStatus; type: OrderType; source?: string | null; order_items: { id: string }[]; order_issues?: OrderIssue[] | null };

/** Itens do pedido que ainda não tiveram solução. */
export const openMissingItems = <T extends { id: string }>(o: { order_items: T[]; order_issues?: OrderIssue[] | null }): T[] => {
  const done = new Set((o.order_issues ?? []).flatMap((i) => i.item_ids));
  return o.order_items.filter((i) => !done.has(i.id));
};

/** O botão aparece depois que o pedido saiu da loja, e não em pedido que já é um reenvio. */
export const canReportMissingItem = (o: OrderLike) =>
  (o.status === "coletado" || o.status === "entregue") && o.source !== "reenvio" && openMissingItems(o).length > 0;

const online = (m: PaymentMethod) => m === "pix_online" || m === "cartao_online";

/** O que cada saída faz, dito para a loja antes de confirmar. */
export const missingOptionText = (r: MissingResolution, o: { type: OrderType; payment_method: PaymentMethod }, amountCents: number): string => {
  if (r === "reenvio") {
    return o.type === "entrega"
      ? "Abre um pedido novo só com o que faltou, sem cobrar o cliente. A entrega desse reenvio é descontada do seu repasse."
      : "Pedido para retirar não tem reenvio. Devolva o valor ou combine com o cliente.";
  }
  return online(o.payment_method)
    ? `${formatBRL(amountCents)} voltam para o cliente no Pix ou cartão que ele usou, e saem do seu repasse.`
    : `O cliente pagou fora do app. Devolva ${formatBRL(amountCents)} direto a ele (Pix ou dinheiro).`;
};

const names = (i: OrderIssue) => i.items.map((x) => `${x.quantity}× ${x.name ?? "Item"}`).join(", ");

/** Resumo de um item resolvido, para a loja e para a central. */
export const issueTextForStore = (i: OrderIssue): string => {
  if (i.resolution === "reenvio") return `Faltou ${names(i)}. Mandado de novo. A entrega de ${formatBRL(i.store_charge_cents)} sai do repasse da loja.`;
  return i.refund_cents > 0
    ? `Faltou ${names(i)}. ${formatBRL(i.refund_cents)} devolvidos ao cliente, por conta da loja.`
    : `Faltou ${names(i)}. A loja devolve ${formatBRL(i.amount_cents)} direto ao cliente.`;
};

/** O mesmo aviso, dito para o cliente. */
export const issueTextForCustomer = (i: OrderIssue): string => {
  if (i.resolution === "reenvio") return `Faltou ${names(i)}. A loja está mandando de novo, sem custo para você.`;
  return i.refund_cents > 0
    ? `Faltou ${names(i)}. ${formatBRL(i.refund_cents)} voltam para o Pix ou cartão que você usou.`
    : `Faltou ${names(i)}. A loja vai devolver ${formatBRL(i.amount_cents)} direto para você.`;
};

/** O que o item do pedido guarda além do nome: peso, descrição para a comanda, itens do combo e venda só para maiores de 18. */
export type ItemSnapshotExtras = {
  components?: { name: string; quantity: number }[] | null; adults_only?: boolean | null;
  /** Venda por peso: gramas de cada unidade do item. */
  grams?: number | null;
  /** Descrição do produto, quando a loja pediu para imprimir na comanda. */
  description?: string | null;
};

/** Linhas extras do item para a loja e para a comanda: o que o combo inclui e o aviso de maiores de 18. */
export const itemExtraLines = (snap: ItemSnapshotExtras | null | undefined): string[] => {
  const lines: string[] = [];
  if (snap?.grams) lines.push(`Peso: ${snap.grams < 1000 ? `${snap.grams} g` : `${(snap.grams / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 3 })} kg`}`);
  if (snap?.description) lines.push(snap.description);
  if (snap?.components?.length) lines.push(`Inclui: ${snap.components.map((c) => `${c.quantity}× ${c.name}`).join(", ")}`);
  if (snap?.adults_only) lines.push("Só para maiores de 18");
  return lines;
};
