// Repasses e extrato da loja: nomes e contas usados no painel (computador) e no app empresarial (celular).
import { todayInSaoPaulo } from "./payout-period";

export type StorePayout = {
  id: string; week: string; period_end: string; amount_cents: number; status: string; due_date: string | null;
  details: Record<string, number> | null;
};

export type StoreStatementData = {
  orders: {
    id: string; number: number; day: string; type: string; payment_method: string; source: string; subtotal_cents: number; delivery_fee_cents: number;
    discount_cents: number; total_cents: number; own_delivery: boolean; commission_cents: number; discount_store_cents: number; free_delivery_store_cents: number;
    store_cents: number; received_by: "operacao" | "loja" | "entregador" | "franqueado"; card_kind?: string | null;
  }[];
  issues: { id: string; number: number; resolution: "estorno" | "reenvio"; refund_cents: number; store_charge_cents: number; created_at: string }[];
  refunds: { id: string; number: number; amount_cents: number; reason: string; status: string; created_at: string; item_only: boolean }[];
  unattended: { number: number; fee_cents: number }[];
};

export const PAYOUT_STATUS_LABEL: Record<string, string> = {
  pago: "Pago", cobranca_enviada: "Cobrança enviada", recebido: "Recebido", aguardando_conferencia: "A conferir",
};
export const RECEIVED_BY_LABEL = { operacao: "App (online)", loja: "Loja", entregador: "Entregador (dinheiro)", franqueado: "Franqueado (na entrega)" } as const;
export const REFUND_STATUS_LABEL: Record<string, string> = {
  aguardando_aprovacao: "Esperando a cidade aprovar", pendente: "Em andamento", feito: "Devolvido", falhou: "Falhou",
};

/** Onde o cliente pagou (só informação), na ordem do resumo do fechamento. */
export const STATEMENT_PAID_LINES: [string, string][] = [
  ["online_cents", "Pago no app (Pix e cartão online)"],
  ["store_collected_cents", "Recebido direto pela loja (maquininha, Pix da loja, retirada)"],
  ["partner_collected_cents", "Recebido em dinheiro pelo entregador"],
  ["cash_returned_cents", "Dinheiro que o entregador devolveu à loja"],
  ["operation_card_cents", "Maquininha na entrega que ficou com o franqueado"],
  ["operation_cash_cents", "Dinheiro na entrega que ficou com o franqueado"],
];
/** O que sai da parte da loja. */
export const STATEMENT_CHARGE_LINES: [string, string][] = [
  ["commission_cents", "Comissão do app"],
  ["free_delivery_cents", "Frete grátis pago pela loja"],
  ["unattended_fee_cents", "Taxa de não atendido"],
  ["missing_item_cents", "Itens que faltaram"],
];

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Período em andamento: do dia seguinte ao último fechamento até hoje, no máximo 31 dias para trás.
 * Sem fechamento ainda, mostra os últimos 7 dias.
 */
export function runningStatementPeriod(payouts: Pick<StorePayout, "period_end">[], now = new Date()): { from: string; to: string } {
  const today = todayInSaoPaulo(now);
  const lastEnd = payouts.reduce<string | null>((a, r) => (a && a > r.period_end ? a : r.period_end), null);
  if (!lastEnd || lastEnd >= today) return { from: addDays(today, -6), to: today };
  const next = addDays(lastEnd, 1);
  const oldest = addDays(today, -31);
  return { from: next < oldest ? oldest : next, to: today };
}

/** Situação de uma cobrança em aberto (saldo negativo: a loja deve à cidade). null = não há o que avisar. */
export function payoutChargeNotice(p: Pick<StorePayout, "amount_cents" | "status" | "due_date">, now = new Date()): "vencida" | "vence_hoje" | "em_aberto" | null {
  if (p.amount_cents >= 0 || p.status === "recebido" || !p.due_date) return null;
  const today = todayInSaoPaulo(now);
  return p.due_date < today ? "vencida" : p.due_date === today ? "vence_hoje" : "em_aberto";
}

/** "2026-12-07" → "07/12" (curto) ou "07/12/2026". */
export function dayBR(isoDay: string, short = false): string {
  const [y, m, d] = isoDay.slice(0, 10).split("-");
  return short ? `${d}/${m}` : `${d}/${m}/${y}`;
}

/** Produto esgotado agora: marcado como esgotado até mais tarde, ou estoque zerado. */
export function isProductSoldOut(p: { sold_out_until: string | null; stock: number | null }, now = new Date()): boolean {
  return (p.sold_out_until != null && new Date(p.sold_out_until) > now) || p.stock === 0;
}

/**
 * A conta do fechamento em linhas que somam: parte da loja nos pedidos, menos o que ela já recebeu
 * direto e as taxas, igual ao saldo. Devolve null quando as linhas não fecham com o saldo gravado
 * (ex.: pagamento online já dividido na hora); aí o painel mostra só o resumo.
 */
export function payoutEquation(amountCents: number, details: Record<string, number>, shareCents: number):
  { label: string; cents: number }[] | null {
  const minus: [string, string][] = [
    ["store_collected_cents", "Já recebido direto pela loja"],
    ["cash_returned_cents", "Dinheiro que o entregador devolveu à loja"],
    ["unattended_fee_cents", "Taxa de não atendido"],
    ["missing_item_cents", "Itens que faltaram"],
  ];
  const lines = [{ label: "Parte da loja nos pedidos", cents: shareCents }];
  let rest = shareCents;
  for (const [k, label] of minus) {
    const v = details[k] ?? 0;
    if (v === 0) continue;
    lines.push({ label, cents: -v });
    rest -= v;
  }
  return rest === amountCents ? lines : null;
}
