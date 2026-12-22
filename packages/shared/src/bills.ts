// Contas a pagar da cidade (lote 10): nomes, agrupamentos e o calendário do mês.
// Só organiza; quem grava é public.city_save_bill / city_pay_bill / city_cancel_bill.

export const BILL_CATEGORIES = [
  ["aluguel", "Aluguel"], ["agua", "Água"], ["luz", "Luz"], ["internet", "Internet"], ["telefone", "Telefone"],
  ["salarios", "Salários"], ["impostos", "Impostos"], ["maquininhas", "Maquininhas"], ["marketing", "Marketing"],
  ["contador", "Contador"], ["outros", "Outros"],
] as const;
export const BILL_SOURCES = [
  ["mercado_pago", "Mercado Pago"], ["stone", "Stone"], ["asaas", "Asaas"], ["banco", "Banco"], ["dinheiro", "Dinheiro"], ["outro", "Outra conta"],
] as const;

export type Bill = {
  id: string; description: string; category: string; source: string; amount_cents: number;
  due_date: string; repeat_monthly: boolean; note: string | null; paid_at: string | null; canceled_at: string | null;
};

const label = (list: readonly (readonly [string, string])[], k: string) => list.find(([v]) => v === k)?.[1] ?? k;
export const billCategoryLabel = (k: string) => label(BILL_CATEGORIES, k);
export const billSourceLabel = (k: string) => label(BILL_SOURCES, k);

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export type BillState = "paga" | "vencida" | "hoje" | "semana" | "futura" | "cancelada";
export function billState(b: Pick<Bill, "due_date" | "paid_at" | "canceled_at">, today: string): BillState {
  if (b.canceled_at) return "cancelada";
  if (b.paid_at) return "paga";
  if (b.due_date < today) return "vencida";
  if (b.due_date === today) return "hoje";
  if (b.due_date <= addDays(today, 7)) return "semana";
  return "futura";
}

/** Cartões do topo: vencidas, vencem hoje, próximos 7 dias e o mês (pago e a pagar). month = "AAAA-MM". */
export function billSummary(bills: Bill[], today: string, month: string) {
  const s = { overdue: 0, overdueCents: 0, today: 0, todayCents: 0, next7: 0, next7Cents: 0, paidMonthCents: 0, openMonthCents: 0 };
  for (const b of bills) {
    const st = billState(b, today);
    if (st === "cancelada") continue;
    if (st === "vencida") { s.overdue++; s.overdueCents += b.amount_cents; }
    if (st === "hoje") { s.today++; s.todayCents += b.amount_cents; }
    if (st === "semana") { s.next7++; s.next7Cents += b.amount_cents; }
    if (b.due_date.startsWith(month)) {
      if (st === "paga") s.paidMonthCents += b.amount_cents;
      else s.openMonthCents += b.amount_cents;
    }
  }
  return s;
}

/** Soma do mês por tipo ou por conta de origem, maior primeiro (canceladas ficam de fora). */
export function billTotals(bills: Bill[], month: string, by: "category" | "source") {
  const m = new Map<string, { paid: number; open: number }>();
  for (const b of bills) {
    if (b.canceled_at || !b.due_date.startsWith(month)) continue;
    const k = b[by];
    const t = m.get(k) ?? { paid: 0, open: 0 };
    if (b.paid_at) t.paid += b.amount_cents;
    else t.open += b.amount_cents;
    m.set(k, t);
  }
  return [...m.entries()]
    .map(([key, t]) => ({ key, label: by === "category" ? billCategoryLabel(key) : billSourceLabel(key), ...t, total: t.paid + t.open }))
    .sort((a, b) => b.total - a.total);
}

/** Semanas do mês para o calendário (domingo a sábado); dias de fora do mês são null. */
export function monthGrid(month: string): (string | null)[][] {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const first = new Date(Date.UTC(y, m - 1, 1));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: (string | null)[] = Array(first.getUTCDay()).fill(null);
  for (let d = 1; d <= days; d++) cells.push(`${month}-${String(d).padStart(2, "0")}`);
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

/** Texto do aviso no topo do painel, ou null quando não há nada perto de vencer. */
export function billAlertText(a: { overdue: number; today: number; next7: number } | null): string | null {
  if (!a) return null;
  const parts: string[] = [];
  if (a.overdue) parts.push(`${a.overdue} ${a.overdue === 1 ? "conta vencida" : "contas vencidas"}`);
  if (a.today) parts.push(`${a.today} ${a.today === 1 ? "vence hoje" : "vencem hoje"}`);
  if (!parts.length && a.next7) parts.push(`${a.next7} ${a.next7 === 1 ? "conta vence" : "contas vencem"} nos próximos 7 dias`);
  return parts.length ? parts.join(" e ") : null;
}

/** Grupo de lojas pagas juntas (regra do Danilo, 22/12): a dívida de uma loja desconta do que as outras recebem. */
export function groupSettlement(rows: { amount_cents: number }[]) {
  const net = rows.reduce((a, r) => a + r.amount_cents, 0);
  return { net, pay: net > 0 ? net : 0, charge: net < 0 ? -net : 0 };
}
