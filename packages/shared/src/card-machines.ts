/**
 * Maquininhas da cidade e com quem fica o dinheiro recebido na entrega (aba Pagamentos do painel da cidade).
 * As taxas são só para o franqueado acompanhar quanto paga: não descontam da loja nem do entregador.
 */

/** Operadoras que o franqueado pode escolher. Mesma lista do banco (city_card_machines.operator). */
export const CARD_OPERATORS = [
  ["stone", "Stone"],
  ["ton", "Ton"],
  ["pagbank", "PagBank"],
  ["mercado_pago", "Mercado Pago (Point)"],
  ["cielo", "Cielo"],
  ["rede", "Rede"],
  ["getnet", "Getnet"],
  ["sumup", "SumUp"],
  ["infinitepay", "InfinitePay"],
  ["outra", "Outra"],
] as const;
export type CardOperator = (typeof CARD_OPERATORS)[number][0];
export const cardOperatorLabel = (k: string) => CARD_OPERATORS.find(([key]) => key === k)?.[1] ?? k;

/** Formas na maquininha. */
export const CARD_KINDS = [
  ["credito", "Crédito"],
  ["debito", "Débito"],
  ["pix", "Pix na maquininha"],
] as const;
export type CardKind = (typeof CARD_KINDS)[number][0];
export const cardKindLabel = (k: string | null | undefined) => (k ? CARD_KINDS.find(([key]) => key === k)?.[1] ?? k : null);

/** "Maquininha na entrega · Crédito". Sem forma escolhida, só o nome da forma de pagamento. */
export function paymentWithKind(methodLabel: string, kind: string | null | undefined): string {
  const k = cardKindLabel(kind);
  return k ? `${methodLabel} · ${k}` : methodLabel;
}

/** Com quem fica o dinheiro da entrega. */
export const HOLDER_LABEL = { loja: "Fica com a loja", operacao: "Fica com o franqueado" } as const;
export type Holder = keyof typeof HOLDER_LABEL;

export type CardMachine = {
  id: string; operator: string; label: string; serial: string | null;
  accepts_credit: boolean; accepts_debit: boolean; accepts_pix: boolean;
  credit_bp: number; debit_bp: number; pix_bp: number;
  is_default: boolean; active: boolean; notes: string | null;
};

/** Taxa da forma na maquininha, em centésimos de por cento (199 = 1,99%). null: a maquininha não aceita. */
export function machineRateBp(m: Pick<CardMachine, "accepts_credit" | "accepts_debit" | "accepts_pix" | "credit_bp" | "debit_bp" | "pix_bp">, kind: CardKind): number | null {
  if (kind === "credito") return m.accepts_credit ? m.credit_bp : null;
  if (kind === "debito") return m.accepts_debit ? m.debit_bp : null;
  return m.accepts_pix ? m.pix_bp : null;
}

/** Taxa em centavos sobre um valor (arredonda para o centavo mais perto). */
export function feeCents(amountCents: number, bp: number): number {
  if (!Number.isInteger(amountCents) || !Number.isInteger(bp)) throw new Error("Valores em centavos e taxa inteira");
  return Math.round((amountCents * bp) / 10_000);
}

/** "1,99%" a partir de 199. */
export const bpToPercent = (bp: number) => `${(bp / 100).toFixed(2).replace(".", ",")}%`;

/** "1,99" ou "1.99" digitado vira 199. Vazio vira 0. Inválido ou fora de 0 a 20%: null. */
export function percentToBp(text: string): number | null {
  const t = text.trim().replace("%", "").replace(",", ".");
  if (t === "") return 0;
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(t)) return null;
  const bp = Math.round(Number(t) * 100);
  return bp >= 0 && bp <= 2000 ? bp : null;
}

export type OnDeliveryRow = {
  payment_method: "dinheiro_entrega" | "cartao_entrega"; collector: "loja" | "operacao";
  card_kind: CardKind | null; orders: number; total_cents: number;
};

export type MachineSummary = {
  /** Passou na maquininha do franqueado no período */
  card_cents: number; card_orders: number;
  /** Taxa estimada com a maquininha padrão (sem forma escolhida, usa a taxa do crédito, a mais alta de costume) */
  fee_cents: number;
  /** Pedidos sem forma escolhida (pedidos antigos ou sem maquininha cadastrada na hora) */
  unknown_kind_orders: number;
  by_kind: { kind: CardKind | null; orders: number; total_cents: number; fee_cents: number }[];
  /** Dinheiro em espécie que ficou com o franqueado (o entregador devolve à central) */
  cash_cents: number; cash_orders: number;
  /** O que ficou com as lojas */
  store_card_cents: number; store_cash_cents: number;
};

/** Resumo do período para a aba Pagamentos. Taxa só do que passou na maquininha do franqueado. */
export function summarizeOnDelivery(rows: OnDeliveryRow[], machine: CardMachine | null): MachineSummary {
  const out: MachineSummary = { card_cents: 0, card_orders: 0, fee_cents: 0, unknown_kind_orders: 0, by_kind: [], cash_cents: 0, cash_orders: 0, store_card_cents: 0, store_cash_cents: 0 };
  for (const r of rows) {
    const total = Number(r.total_cents);
    const n = Number(r.orders);
    if (r.collector === "loja") {
      if (r.payment_method === "cartao_entrega") out.store_card_cents += total; else out.store_cash_cents += total;
      continue;
    }
    if (r.payment_method === "dinheiro_entrega") { out.cash_cents += total; out.cash_orders += n; continue; }
    out.card_cents += total; out.card_orders += n;
    if (!r.card_kind) out.unknown_kind_orders += n;
    const bp = machine ? machineRateBp(machine, r.card_kind ?? "credito") ?? (r.card_kind ? 0 : machine.credit_bp) : 0;
    const fee = feeCents(total, bp);
    out.fee_cents += fee;
    const cur = out.by_kind.find((k) => k.kind === r.card_kind);
    if (cur) { cur.orders += n; cur.total_cents += total; cur.fee_cents += fee; }
    else out.by_kind.push({ kind: r.card_kind, orders: n, total_cents: total, fee_cents: fee });
  }
  const order = (k: CardKind | null) => (k === null ? 9 : CARD_KINDS.findIndex(([key]) => key === k));
  out.by_kind.sort((a, b) => order(a.kind) - order(b.kind));
  return out;
}
