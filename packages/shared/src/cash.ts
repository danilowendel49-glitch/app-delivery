// Caixa do dia: conferência do dinheiro que o entregador recebeu do cliente e devolve à loja,
// e as parcelas de vales, bonificações e descontos. As mesmas contas existem no banco
// (app.split_installments e city_check_cash); aqui servem para a tela mostrar antes de salvar.
import { formatBRL } from "./money";

export type CashStatus = "aguardando" | "entregou" | "parcial" | "problema";
export type CashOrder = {
  id: string;
  number: number | string | null;
  store_name: string | null;
  total_cents: number;
  change_for_cents: number | null;
  at: string;
  status: CashStatus;
  returned_cents: number;
  note: string | null;
};

export const CASH_STATUS_LABEL: Record<CashStatus, string> = {
  aguardando: "Aguardando",
  entregou: "Entregou",
  parcial: "Parcial",
  problema: "Problema",
};

/** Quanto ainda falta devolver de um pedido. */
export function cashOpenCents(o: Pick<CashOrder, "total_cents" | "returned_cents" | "status">): number {
  if (o.status === "entregou") return 0;
  return Math.max(0, o.total_cents - (o.status === "parcial" ? o.returned_cents : 0));
}

/** Somas do dia (ou de um entregador): recebido, devolvido, em aberto e com problema. */
export function cashTotals(orders: CashOrder[]) {
  let received = 0, returned = 0, open = 0, waiting = 0, problems = 0;
  for (const o of orders) {
    received += o.total_cents;
    returned += o.total_cents - cashOpenCents(o);
    open += cashOpenCents(o);
    if (o.status === "aguardando") waiting += 1;
    if (o.status === "problema") problems += 1;
  }
  return { received, returned, open, waiting, problems, orders: orders.length };
}

/** Valor devolvido no parcial: maior que zero e menor que o total do pedido. */
export function validPartial(returnedCents: number, totalCents: number): boolean {
  return Number.isInteger(returnedCents) && returnedCents > 0 && returnedCents < totalCents;
}

/** Troco que o entregador precisou levar (cliente pagou com uma nota maior). */
export function cashChangeCents(o: Pick<CashOrder, "total_cents" | "change_for_cents">): number {
  return o.change_for_cents && o.change_for_cents > o.total_cents ? o.change_for_cents - o.total_cents : 0;
}

/** Divide em parcelas iguais; os centavos que sobram vão nas primeiras. A soma é sempre o total. */
export function splitInstallments(totalCents: number, installments: number): number[] {
  if (!Number.isInteger(totalCents) || !Number.isInteger(installments) || installments < 1 || totalCents < installments) return [];
  const base = Math.floor(totalCents / installments);
  const rest = totalCents % installments;
  return Array.from({ length: installments }, (_, i) => base + (i < rest ? 1 : 0));
}

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Mensagem de cobrança para o WhatsApp do entregador, só com o que está em aberto. */
export function cashMessage(input: {
  partnerName: string;
  day: string;
  orders: CashOrder[];
  pixKey?: string | null;
  pixHolder?: string | null;
}): string | null {
  const open = input.orders.filter((o) => cashOpenCents(o) > 0);
  if (open.length === 0) return null;
  const first = input.partnerName.trim().split(/\s+/)[0] || "tudo bem";
  const lines = open.map((o) => {
    const missing = cashOpenCents(o);
    const part = o.status === "parcial" ? ` (falta ${formatBRL(missing)} de ${formatBRL(o.total_cents)})` : "";
    return `• Pedido #${o.number ?? "?"} · ${o.store_name ?? "loja"} · ${formatBRL(o.status === "parcial" ? missing : o.total_cents)}${part}`;
  });
  const total = open.reduce((a, o) => a + cashOpenCents(o), 0);
  const pix = input.pixKey
    ? `\nSe não der para passar na loja, pague por Pix para a central: ${input.pixKey}${input.pixHolder ? ` (${input.pixHolder})` : ""}.`
    : "";
  return [
    `Olá, ${first}! Conferência do dinheiro de ${ddmm(input.day)}.`,
    `Ainda não consta a devolução do dinheiro ${open.length === 1 ? "deste pedido" : "destes pedidos"} para a loja:`,
    ...lines,
    `Total em aberto: ${formatBRL(total)}`,
    `Devolva na loja e avise por aqui. O que ficar em aberto é descontado no repasse de segunda.${pix}`,
  ].join("\n");
}
