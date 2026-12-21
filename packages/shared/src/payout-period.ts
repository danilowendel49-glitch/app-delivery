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
