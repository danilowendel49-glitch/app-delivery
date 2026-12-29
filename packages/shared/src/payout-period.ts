import { TIME_ZONE } from "./locale";

/** Dia de hoje em São Paulo, no formato AAAA-MM-DD (o mesmo que o banco usa nos períodos). */
export function todayInSaoPaulo(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/**
 * O período de repasse só pode ser pago ou cobrado depois que termina.
 * Pagar antes deixa de fora os pedidos entregues nos dias que faltam.
 */
export function payoutPeriodClosed(periodEnd: string, now = new Date()): boolean {
  return periodEnd < todayInSaoPaulo(now);
}

/**
 * Título do total em Repasses, conforme o dia de pagar (`due`, a segunda depois da semana).
 * Só muda o texto da tela: não cobra, não bloqueia e não muda vencimento.
 */
export function payoutDueTitle({ due, open, settled }: { due: string; open: number; settled: number }, now = new Date()): { text: string; late: boolean } {
  const day = `${due.slice(8, 10)}/${due.slice(5, 7)}`;
  const today = todayInSaoPaulo(now);
  if (open === 0 && settled > 0) return { text: "Tudo pago nesta semana", late: false };
  if (open === 0) return { text: "Nada a pagar nesta semana", late: false };
  if (today < due) return { text: `A pagar na segunda, ${day}`, late: false };
  if (today === due) return { text: `A pagar hoje, segunda, ${day}`, late: false };
  return { text: `Atrasado, era para segunda, ${day}`, late: true };
}
