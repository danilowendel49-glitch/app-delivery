/**
 * Horário de funcionamento da cidade (o app na cidade) e como o horário da loja conversa com ele.
 * A conta de verdade é do banco (app.store_open_state); aqui ficam os textos e os avisos das telas.
 */
import type { StoreHour } from "./hours";

export const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"] as const;
const SHORT = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"] as const;
/** Ordem de exibição: segunda primeiro, domingo no fim (como o Danilo fala: "segunda a sábado"). */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

const toMin = (t: string) => {
  const [h = "0", m = "0"] = t.split(":");
  return Number(h) * 60 + Number(m);
};
const hhmm = (t: string) => t.slice(0, 5);

/** Situação da loja vinda do banco (app.store_open_state). */
export type StoreOpenState = "aberta" | "pausada" | "botao_desligado" | "fora_do_horario" | "cidade_fechada" | "fechada_central" | "inativa";

export const STORE_STATE_LABEL: Record<StoreOpenState, string> = {
  aberta: "Aberta",
  pausada: "Pausada",
  botao_desligado: "Fechada pela loja",
  fora_do_horario: "Fora do horário da loja",
  cidade_fechada: "App fechado na cidade",
  fechada_central: "Fechada pela central",
  inativa: "Inativa",
};

export function storeStateLabel(state: string | null | undefined): string {
  return STORE_STATE_LABEL[(state ?? "inativa") as StoreOpenState] ?? "Fechada";
}

/** Cor da etiqueta da situação (igual em todas as telas da cidade). */
export function storeStateTone(state: string | null | undefined): "ok" | "off" | "bad" | "warn" {
  if (state === "aberta") return "ok";
  if (state === "fechada_central") return "bad";
  if (state === "pausada") return "warn";
  return "off";
}

/** "08:00 às 23:00" ou "08:00 às 14:00 e 18:00 às 23:00". Vazio: "fechado". 00:00 às 00:00: "o dia todo". */
export function dayHoursText(rows: readonly StoreHour[]): string {
  if (rows.length === 0) return "fechado";
  const list = [...rows].sort((a, b) => toMin(a.opens_at) - toMin(b.opens_at));
  return list.map((r) => (toMin(r.opens_at) === toMin(r.closes_at) ? "o dia todo" : `${hhmm(r.opens_at)} às ${hhmm(r.closes_at)}`)).join(" e ");
}

/**
 * Texto curto do horário da semana, juntando dias seguidos iguais:
 * "Segunda a sábado: 08:00 às 23:00 · Domingo: 10:00 às 23:00". Sem nenhum horário: "Todos os dias, o dia todo".
 */
export function weekHoursText(rows: readonly StoreHour[]): string {
  if (rows.length === 0) return "Todos os dias, o dia todo";
  const texts = WEEK_ORDER.map((d) => dayHoursText(rows.filter((r) => r.weekday === d)));
  const parts: string[] = [];
  let start = 0;
  for (let i = 1; i <= 7; i++) {
    if (i < 7 && texts[i] === texts[start]) continue;
    const a = WEEK_ORDER[start]!;
    const b = WEEK_ORDER[i - 1]!;
    const days = i - 1 === start ? WEEKDAYS[a] : i - 1 === start + 1 ? `${WEEKDAYS[a]} e ${SHORT[b]}` : `${WEEKDAYS[a]} a ${SHORT[b]}`;
    parts.push(`${start === 0 && i === 7 ? "Todos os dias" : days}: ${texts[start]}`);
    start = i;
  }
  return parts.join(" · ");
}

/** Minutos da semana (0 = domingo 00:00) cobertos pelas janelas. A janela que passa da meia-noite segue no dia seguinte. */
function weekMask(rows: readonly StoreHour[], allDayWhenEmpty: boolean): Uint8Array {
  const mask = new Uint8Array(7 * 1440);
  if (rows.length === 0) {
    if (allDayWhenEmpty) mask.fill(1);
    return mask;
  }
  for (const r of rows) {
    const a = toMin(r.opens_at);
    let b = toMin(r.closes_at);
    if (b <= a) b += 1440;
    for (let m = a; m < b; m++) mask[(r.weekday * 1440 + m) % (7 * 1440)] = 1;
  }
  return mask;
}

export type OutsideCity = { weekday: number; from: string; to: string };

/**
 * Pedaços do horário da loja em que o app da cidade está fechado (o cliente não consegue pedir).
 * Cidade sem horário cadastrado = o dia todo, então nada fica de fora.
 */
export function outsideCityHours(store: readonly StoreHour[], city: readonly StoreHour[]): OutsideCity[] {
  if (city.length === 0) return [];
  const s = weekMask(store, false);
  const c = weekMask(city, true);
  const out: OutsideCity[] = [];
  const fmt = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  for (let d = 0; d < 7; d++) {
    let start = -1;
    for (let m = 0; m <= 1440; m++) {
      const i = d * 1440 + m;
      const off = m < 1440 && s[i] === 1 && c[i] === 0;
      if (off && start < 0) start = m;
      if (!off && start >= 0) {
        out.push({ weekday: d, from: fmt(start), to: fmt(m) });
        start = -1;
      }
    }
  }
  return out;
}

/**
 * "Todos os dias das 23:00 às 23:30" ou "Domingo das 08:00 às 10:00" para a lista de avisos.
 * Trechos iguais em dias diferentes viram uma linha só.
 */
export function outsideCityText(list: readonly OutsideCity[]): string[] {
  const groups = new Map<string, number[]>();
  for (const x of list) {
    const key = `${x.from}|${x.to === "00:00" ? "24:00" : x.to}`;
    groups.set(key, [...(groups.get(key) ?? []), x.weekday]);
  }
  return [...groups.entries()].map(([key, days]) => {
    const [from, to] = key.split("|");
    const names = WEEK_ORDER.filter((d) => days.includes(d)).map((d, i) => (i === 0 ? WEEKDAYS[d] : SHORT[d]));
    const who = names.length === 7 ? "Todos os dias" : names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;
    return `${who} das ${from} às ${to}`;
  });
}

/** Horário da loja cortado para caber no horário da cidade (cada período da loja, dentro da cidade). */
export function clipToCityHours(store: readonly StoreHour[], city: readonly StoreHour[]): StoreHour[] {
  if (city.length === 0) return [...store];
  const s = weekMask(store, false);
  const c = weekMask(city, true);
  const out: StoreHour[] = [];
  const fmt = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const total = 7 * 1440;
  const on = (i: number) => s[i % total] === 1 && c[i % total] === 1;
  // começa num minuto desligado para não partir um período que vira a semana
  let base = 0;
  while (base < total && on(base)) base++;
  if (base === total) return WEEK_ORDER.map((d) => ({ weekday: d, opens_at: "00:00", closes_at: "00:00" }));
  let start = -1;
  for (let k = 1; k <= total; k++) {
    const i = base + k;
    if (on(i) && start < 0) start = i;
    if (!on(i) && start >= 0) {
      const day = Math.floor((start % total) / 1440);
      out.push({ weekday: day, opens_at: fmt(start % 1440), closes_at: fmt(i % 1440) });
      start = -1;
    }
  }
  return out.sort((a, b) => a.weekday - b.weekday || toMin(a.opens_at) - toMin(b.opens_at));
}

/** Aviso que vai para as lojas quando a cidade muda o horário (aviso com "Li e concordo"). */
export function cityHoursNotice(cityName: string, rows: readonly StoreHour[]): { title: string; body: string } {
  return {
    title: `Horário de funcionamento do app em ${cityName}`,
    body: `O app funciona em ${cityName} neste horário:\n${weekHoursText(rows).split(" · ").join("\n")}\n\n`
      + "Fora dele nenhuma loja recebe pedido. Confira o horário da sua loja em Horários e loja: "
      + "o que estiver fora do horário do app não aparece para o cliente.",
  };
}

/** Opções de "Fechar pela central". minutes: null = até o fim do dia; 0 = até a central reabrir. */
export const CITY_CLOSE_OPTIONS: readonly { label: string; minutes: number | null }[] = [
  { label: "30 minutos", minutes: 30 },
  { label: "1 hora", minutes: 60 },
  { label: "2 horas", minutes: 120 },
  { label: "Até o fim do dia", minutes: null },
  { label: "Até a central reabrir", minutes: 0 },
];

/** Motivos prontos para a central (pode escrever outro). */
export const CITY_CLOSE_REASONS = [
  "Loja não está atendendo",
  "Não aceitou pedidos",
  "A loja pediu para fechar",
  "Problema no cardápio",
  "Falta de entregador",
] as const;

/** "até 14:30", "até amanhã 05:00" ou "até a central reabrir". */
export function closedUntilText(until: string | null | undefined, now = new Date(), timeZone = "America/Sao_Paulo"): string {
  if (!until) return "";
  if (until === "infinity" || new Date(until).getFullYear() > 9000) return "até a central reabrir";
  const d = new Date(until);
  const day = (x: Date) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(x);
  const time = new Intl.DateTimeFormat("pt-BR", { timeZone, hour: "2-digit", minute: "2-digit" }).format(d);
  if (day(d) === day(now)) return `até ${time}`;
  if (day(d) === day(new Date(now.getTime() + 86_400_000))) return `até amanhã ${time}`;
  return `até ${new Intl.DateTimeFormat("pt-BR", { timeZone, day: "2-digit", month: "2-digit" }).format(d)} ${time}`;
}

/** Valida o horário montado na tela antes de mandar ao banco. null = tudo certo. */
export function hoursError(rows: readonly StoreHour[]): string | null {
  for (const r of rows) {
    if (!r.opens_at || !r.closes_at) return "Preencha a hora de abrir e a de fechar em todos os dias marcados.";
    if (toMin(r.opens_at) === toMin(r.closes_at) && toMin(r.opens_at) !== 0) return `${WEEKDAYS[r.weekday]}: a hora de abrir e a de fechar não podem ser iguais.`;
  }
  return null;
}
