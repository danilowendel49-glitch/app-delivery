/**
 * Extrato do entregador (app do entregador > Carteira > Extrato) e ocorrências fora do pedido.
 * Os tipos de lançamento são os de wallet_entries; os de ocorrência, os de public.partner_occurrence.
 */
import { tipKeyLabel } from "./tip";

export type StatementLine = {
  id: string; kind: string; amount_cents: number; at: string;
  order_number: number | null; store_name: string | null; note: string | null; installment: string | null;
  /** Lançamento de corrida de passageiro ('moto') ou de encomenda, com o número dela */
  ride_kind?: "moto" | "encomenda" | null; ride_number?: number | null;
};
export type StatementWeek = { week: string; total_cents: number; status: string };
export type PartnerStatement = {
  week: string; week_end: string; payout_date: string; current: boolean; payout_status: string;
  paid_at: string | null; payout_cents: number | null; total_cents: number;
  lines: StatementLine[]; weeks: StatementWeek[];
};

const KIND_LABEL: Record<string, string> = {
  entrega: "Entrega",
  bonus: "Bônus",
  meta: "Meta batida",
  dinheiro_recebido: "Dinheiro recebido do cliente",
  taxa_cancelamento: "Taxa de cancelamento do cliente",
  dinheiro_entregue: "Dinheiro devolvido à loja",
  vale: "Vale",
  bonificacao: "Bonificação",
  desconto: "Desconto",
};

/** Nome do lançamento para o entregador, com pedido, loja, parcela e motivo quando houver. */
export function statementLineTitle(l: Pick<StatementLine, "kind" | "order_number" | "store_name" | "installment" | "ride_kind" | "ride_number">): string {
  // A carteira guarda corrida e encomenda com o mesmo tipo da entrega: o nome certo vem da corrida
  const trip = l.ride_kind === "moto" ? "Corrida de passageiro" : l.ride_kind === "encomenda" ? "Encomenda" : null;
  const base = trip && l.kind === "entrega" ? trip : KIND_LABEL[l.kind] ?? "Ajuste";
  const parts = [base];
  if (l.order_number != null) parts.push(`#${l.order_number}${l.store_name ? ` · ${l.store_name.replace(/\s*\(teste\)/i, "")}` : ""}`);
  if (l.ride_number != null) parts.push(trip && l.kind !== "entrega" ? `${trip.toLowerCase()} #${l.ride_number}` : `#${l.ride_number}`);
  if (l.installment) parts.push(`parcela ${l.installment}`);
  return parts.join(" · ");
}

/** Soma por grupo, na ordem em que aparece no extrato. */
export function statementGroups(lines: Pick<StatementLine, "kind" | "amount_cents">[]) {
  const g = { deliveries: 0, bonus: 0, cash: 0, adjustments: 0 };
  for (const l of lines) {
    if (l.kind === "entrega" || l.kind === "taxa_cancelamento") g.deliveries += l.amount_cents;
    else if (l.kind === "bonus" || l.kind === "meta") g.bonus += l.amount_cents;
    else if (l.kind === "dinheiro_recebido" || l.kind === "dinheiro_entregue") g.cash += l.amount_cents;
    else g.adjustments += l.amount_cents;
  }
  return g;
}

/** Situação do Pix da semana, em palavras. */
export function payoutStatusText(status: string, totalCents: number): string {
  if (status === "aberta") return totalCents < 0 ? "Semana em andamento. Você repassa na segunda." : "Semana em andamento. O Pix sai na segunda.";
  if (status === "pago") return "Pix enviado para a sua chave.";
  if (status === "recebido") return "Repasse recebido pela central.";
  if (status === "cobranca_enviada") return "A central enviou a cobrança do valor que você repassa.";
  return totalCents < 0 ? "Semana fechada. A central confere e envia a cobrança." : "Semana fechada. A central confere e envia o Pix.";
}

/** Ocorrências que o entregador registra fora de um pedido. */
export const PARTNER_OCCURRENCE_KINDS = [
  ["acidente", "Sofri um acidente"],
  ["veiculo", "Problema no veículo"],
  ["roubo", "Roubo ou assalto"],
  ["app", "Problema no app"],
  ["documentos", "Atualizar documentos ou veículo"],
  ["outro", "Outro assunto"],
] as const;
export type PartnerOccurrenceKind = (typeof PARTNER_OCCURRENCE_KINDS)[number][0];
/** Estes pedem o texto; os outros aceitam sem. */
export const occurrenceNeedsNote = (k: string) => k === "outro" || k === "documentos";
/** Estes avisam a central para passar as entregas em andamento para outro entregador. */
export const occurrenceStopsDeliveries = (k: string) => k === "acidente" || k === "veiculo" || k === "roubo";

/** Como mostrar a chave do repasse. Chaves antigas, de antes da conferência de formato, aparecem só como "Chave". */
export function payoutKeyLabel(key: string): string {
  const known = /^\+55[1-9]\d{9,10}$/.test(key) || /^\d{11}$/.test(key) || key.includes("@")
    || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(key);
  return known ? tipKeyLabel(key) : `Chave: ${key}`;
}

/** Vale, bonificação ou desconto que ainda tem parcelas para entrar no repasse (public.partner_open_adjustments). */
export type OpenAdjustment = {
  id: string; kind: string; note: string | null; total_cents: number; installments: number; created_at: string;
  remaining_cents: number; remaining_installments: number; next_week: string;
};

/** Nome do vale para o entregador: o motivo escrito pela central ou o tipo. */
export function adjustmentName(a: Pick<OpenAdjustment, "kind" | "note">): string {
  return a.note?.trim() || (KIND_LABEL[a.kind] ?? "Ajuste");
}

/** "Falta R$ 200,00 em 2 semanas" ou, para bonificação, "Ainda vai receber R$ 50,00 em 1 semana". */
export function adjustmentRemainingText(a: Pick<OpenAdjustment, "kind" | "remaining_cents" | "remaining_installments">, brl: (c: number) => string): string {
  const weeks = `${a.remaining_installments} ${a.remaining_installments === 1 ? "semana" : "semanas"}`;
  return a.kind === "bonificacao"
    ? `Ainda vai receber ${brl(a.remaining_cents)} em ${weeks}`
    : `Falta descontar ${brl(a.remaining_cents)} em ${weeks}`;
}
