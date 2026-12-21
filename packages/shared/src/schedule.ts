import type { OrderType } from "./order-status";

/**
 * Pedido agendado: o cliente escolhe dia e hora, e o pedido só vai para a loja perto da hora.
 * As contas daqui são as mesmas do banco (app.schedule_error e app.order_release_at).
 * As cidades ficam em Goiás: UTC-3 o ano todo, sem horário de verão.
 */
export const SCHEDULE_MAX_DAYS = 7;
export const SCHEDULE_STEP_MINUTES = 30;
/** Minutos de caminho descontados na entrega (o meio da estimativa de 10 a 20 que o app mostra). */
export const SCHEDULE_DELIVERY_MINUTES = 15;

const OFFSET_MS = 3 * 3600_000;
const DAY_MS = 24 * 3600_000;

export type StoreHourRow = { weekday: number; opens_at: string; closes_at: string };

/** Quanto antes da hora marcada o pedido vai para a loja. */
export const scheduleReleaseMinutes = (prepMinutes: number, type: OrderType) =>
  prepMinutes + (type === "entrega" ? SCHEDULE_DELIVERY_MINUTES : 0);

/** Antecedência mínima para agendar. */
export const scheduleLeadMinutes = (prepMinutes: number, type: OrderType) =>
  Math.max(30, scheduleReleaseMinutes(prepMinutes, type) + 10);

const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** A loja atende neste minuto do dia? Horário que vira a noite (abre 18h, fecha 2h) conta nos dois dias. */
export function storeOpenAt(hours: readonly StoreHourRow[], weekday: number, minute: number): boolean {
  const yesterday = (weekday + 6) % 7;
  return hours.some((h) => {
    const open = toMinutes(h.opens_at);
    const close = toMinutes(h.closes_at);
    if (h.weekday === weekday) return open < close ? minute >= open && minute < close : minute >= open;
    return h.weekday === yesterday && open >= close && minute < close;
  });
}

export type ScheduleDay = { key: string; label: string; slots: { iso: string; label: string }[] };

const WEEKDAYS = ["dom.", "seg.", "ter.", "qua.", "qui.", "sex.", "sáb."];
const two = (n: number) => String(n).padStart(2, "0");

/** Dias e horários que o cliente pode escolher: de meia em meia hora, dentro do horário da loja, até 7 dias. */
export function scheduleDays(hours: readonly StoreHourRow[], prepMinutes: number, type: OrderType, now = Date.now()): ScheduleDay[] {
  const earliest = now + scheduleLeadMinutes(prepMinutes, type) * 60_000;
  const latest = now + SCHEDULE_MAX_DAYS * DAY_MS;
  // "local" é um relógio deslocado: seus campos UTC mostram a hora de Goiás.
  const localNow = new Date(now - OFFSET_MS);
  const dayStart = Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth(), localNow.getUTCDate());
  const days: ScheduleDay[] = [];
  for (let d = 0; d <= SCHEDULE_MAX_DAYS; d++) {
    const local = new Date(dayStart + d * DAY_MS);
    const weekday = local.getUTCDay();
    const slots: ScheduleDay["slots"] = [];
    for (let minute = 0; minute < 24 * 60; minute += SCHEDULE_STEP_MINUTES) {
      const at = local.getTime() + minute * 60_000 + OFFSET_MS;
      if (at < earliest || at > latest || !storeOpenAt(hours, weekday, minute)) continue;
      slots.push({ iso: new Date(at).toISOString(), label: `${two(Math.floor(minute / 60))}:${two(minute % 60)}` });
    }
    if (slots.length === 0) continue;
    const date = `${two(local.getUTCDate())}/${two(local.getUTCMonth() + 1)}`;
    days.push({
      key: local.toISOString().slice(0, 10),
      label: d === 0 ? "Hoje" : d === 1 ? "Amanhã" : `${WEEKDAYS[weekday]} ${date}`,
      slots,
    });
  }
  return days;
}

/** "hoje às 19:30", "amanhã às 12:00" ou "sáb. 27/12 às 12:00". */
export function scheduleText(iso: string, now = Date.now()): string {
  const local = new Date(new Date(iso).getTime() - OFFSET_MS);
  const localNow = new Date(now - OFFSET_MS);
  const day = (x: Date) => Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate());
  const diff = Math.round((day(local) - day(localNow)) / DAY_MS);
  const time = `${two(local.getUTCHours())}:${two(local.getUTCMinutes())}`;
  const when = diff === 0 ? "hoje" : diff === 1 ? "amanhã"
    : `${WEEKDAYS[local.getUTCDay()]} ${two(local.getUTCDate())}/${two(local.getUTCMonth() + 1)}`;
  return `${when} às ${time}`;
}

/** Hora em que o pedido chegou à loja: para o agendado é a hora em que saiu da espera, não a da compra. */
export function storeArrivedAt(o: { created_at: string; order_events?: readonly { status: string; at: string }[] | null }): string {
  return o.order_events?.find((e) => e.status === "enviado_loja")?.at ?? o.created_at;
}
