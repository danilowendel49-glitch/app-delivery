// Tempo de preparo na loja: quando começou, quanto já passou e se passou do tempo combinado.
import type { OrderStatus } from "./order-status";

type Ev = { status: string; at: string };

/** Quando o preparo começou: hora em que a loja aceitou (ou pôs em preparo). */
export function prepStartedAt(o: { order_events?: readonly Ev[] | null }): string | null {
  const ev = o.order_events ?? [];
  return ev.find((e) => e.status === "aceito")?.at ?? ev.find((e) => e.status === "em_preparo")?.at ?? null;
}

export type PrepState = { minutes: number; target: number; ratio: number; late: boolean; text: string };

/** Minutos de preparo até agora contra o tempo de preparo da loja. Só vale para pedido aceito ou em preparo. */
export function prepState(status: OrderStatus, startedAt: string | null, targetMinutes: number, now: number): PrepState | null {
  if (status !== "aceito" && status !== "em_preparo") return null;
  if (!startedAt) return null;
  const target = Math.max(1, Math.round(targetMinutes));
  const minutes = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 60_000));
  const late = minutes > target;
  const ratio = Math.min(1, minutes / target);
  const text = late ? `Atrasado ${elapsedText(minutes - target)}` : minutes === 0 ? `Começou agora · ${target} min` : `${minutes} de ${target} min`;
  return { minutes, target, ratio, late, text };
}

/** Tempo decorrido curto para etiqueta: "8 min", "3h15", "2 dias". */
export function elapsedText(minutes: number): string {
  const m = Math.max(0, Math.floor(minutes));
  if (m < 60) return `${m} min`;
  if (m < 1440) { const h = Math.floor(m / 60), r = m % 60; return r ? `${h}h${String(r).padStart(2, "0")}` : `${h}h`; }
  const d = Math.floor(m / 1440);
  return d === 1 ? "1 dia" : `${d} dias`;
}
