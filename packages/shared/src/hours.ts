/** Horários de funcionamento. Dia da semana: 0 = domingo ... 6 = sábado. Horas "HH:MM" ou "HH:MM:SS". */
export type StoreHour = { weekday: number; opens_at: string; closes_at: string };

const toMin = (t: string) => {
  const [h = "0", m = "0"] = t.split(":");
  return Number(h) * 60 + Number(m);
};

/** Dia da semana e minuto do dia no fuso da cidade. */
export function localClock(now = new Date(), timeZone = "America/Sao_Paulo") {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "0";
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return { weekday, minute: Number(get("hour")) * 60 + Number(get("minute")) };
}

/** Está dentro do horário? Aceita horário que passa da meia-noite (18:00 às 02:00). */
export function withinHours(from: string, to: string, minute: number): boolean {
  const a = toMin(from);
  const b = toMin(to);
  return a <= b ? minute >= a && minute < b : minute >= a || minute < b;
}

/** A loja está aberta agora? Considera o botão "aberta" da loja e a madrugada do dia anterior. */
export function isStoreOpenNow(hours: StoreHour[], isOpenSwitch: boolean, now = new Date(), timeZone?: string): boolean {
  if (!isOpenSwitch) return false;
  const { weekday, minute } = localClock(now, timeZone);
  const yesterday = (weekday + 6) % 7;
  return hours.some((h) => {
    const crosses = toMin(h.closes_at) <= toMin(h.opens_at);
    if (h.weekday === weekday) return withinHours(h.opens_at, crosses ? "24:00" : h.closes_at, minute);
    if (crosses && h.weekday === yesterday) return minute < toMin(h.closes_at);
    return false;
  });
}

/** Categoria com horário (ex.: café da manhã) está valendo agora? */
export function isCategoryAvailable(from: string | null, to: string | null, now = new Date(), timeZone?: string): boolean {
  if (!from || !to) return true;
  return withinHours(from, to, localClock(now, timeZone).minute);
}

/** Texto do próximo horário de hoje, ex.: "abre às 18:00". */
export function nextOpeningText(hours: StoreHour[], now = new Date(), timeZone?: string): string | null {
  const { weekday, minute } = localClock(now, timeZone);
  const today = hours.filter((h) => h.weekday === weekday && toMin(h.opens_at) > minute).sort((a, b) => toMin(a.opens_at) - toMin(b.opens_at));
  return today[0] ? `abre às ${today[0].opens_at.slice(0, 5)}` : null;
}
