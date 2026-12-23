/**
 * Ajudas da loja no celular (lojas pequenas, que só usam o app).
 * Tudo aqui é regra pura, sem tela, para ser testado.
 */

/**
 * Campo de dinheiro "de maquininha": a pessoa só digita números e o valor anda da direita para a esquerda.
 * "1250" vira R$ 12,50. Não tem vírgula para errar. Devolve null quando o campo está vazio.
 */
export function typedCents(text: string, maxCents = 99_999_99): number | null {
  const digits = text.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  if (digits === "") return null;
  return Math.min(Number(digits.slice(-9)), maxCents);
}

/** Texto que o campo mostra para um valor em centavos ("12,50"). Vazio para null. */
export function typedCentsText(cents: number | null): string {
  if (cents == null) return "";
  const reais = Math.floor(cents / 100).toLocaleString("pt-BR");
  return `${reais},${String(cents % 100).padStart(2, "0")}`;
}

/**
 * Hora digitada só com números: "8" → "08:00", "830" → "08:30", "1830" → "18:30", "18:30" → "18:30".
 * Devolve null quando não é uma hora válida.
 */
export function typedHour(text: string): string | null {
  const d = text.replace(/\D/g, "");
  if (d === "" || d.length > 4) return null;
  let h: number;
  let m: number;
  if (d.length <= 2) { h = Number(d); m = 0; } else if (d.length === 3) { h = Number(d.slice(0, 1)); m = Number(d.slice(1)); } else { h = Number(d.slice(0, 2)); m = Number(d.slice(2)); }
  if (h > 24 || m > 59 || (h === 24 && m > 0)) return null;
  // 24:00 vira 00:00 (fechar à meia-noite)
  return `${String(h % 24).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export type DayPeriod = { opens_at: string; closes_at: string };
/** Semana da loja: índice 0 = domingo, igual a store_hours.weekday. */
export type WeekHours = DayPeriod[][];

/** Copia o horário de um dia para os outros dias abertos ("copiar para todos"). Dias fechados podem ser incluídos. */
export function copyDayToWeek(week: WeekHours, from: number, onlyOpenDays = false): WeekHours {
  const source = week[from] ?? [];
  return week.map((day, i) => (i === from || (onlyOpenDays && day.length === 0) ? day : source.map((p) => ({ ...p }))));
}

/** O que falta para salvar os horários (lista vazia = pode salvar). */
export function weekHoursProblems(week: WeekHours, names: readonly string[]): string[] {
  const out: string[] = [];
  week.forEach((day, i) => {
    for (const p of day) {
      if (!typedHour(p.opens_at) || !typedHour(p.closes_at)) { out.push(`Confira a hora de ${names[i] ?? "um dia"}.`); break; }
      if (typedHour(p.opens_at) === typedHour(p.closes_at) && typedHour(p.opens_at) !== "00:00") { out.push(`Em ${names[i] ?? "um dia"}, a hora de abrir e a de fechar são iguais.`); break; }
    }
  });
  return out;
}

/** Linhas para gravar em store_hours (horas já normalizadas). */
export function weekHoursRows(storeId: string, week: WeekHours) {
  return week.flatMap((day, weekday) =>
    day.map((p) => ({ store_id: storeId, weekday, opens_at: typedHour(p.opens_at)!, closes_at: typedHour(p.closes_at)! })));
}

/** Resumo curto da semana para o cartão ("Seg a Sex 08:00 às 18:00 · Sáb 08:00 às 12:00"). */
export function weekHoursSummary(week: WeekHours, short: readonly string[]): string {
  const text = (day: DayPeriod[]) => day.map((p) => `${typedHour(p.opens_at)} às ${typedHour(p.closes_at)}`).join(" e ");
  // Começa na segunda (1) e termina no domingo (0), como a pessoa fala
  const order = [1, 2, 3, 4, 5, 6, 0];
  const parts: string[] = [];
  let i = 0;
  while (i < order.length) {
    const t = text(week[order[i]!] ?? []);
    let j = i;
    while (j + 1 < order.length && text(week[order[j + 1]!] ?? []) === t) j++;
    if (t) parts.push(`${short[order[i]!]}${j > i ? ` a ${short[order[j]!]}` : ""} ${t}`);
    i = j + 1;
  }
  return parts.length ? parts.join(" · ") : "Sem horário";
}

/** Tamanho máximo da foto enviada pelo celular (lado maior), para o app abrir rápido no 4G fraco. */
export const MOBILE_PHOTO_MAX_SIDE = { product: 1000, logo: 400, cover: 1200 } as const;

/** Lado a redimensionar mantendo a proporção: só diminui, nunca aumenta. */
export function shrinkSize(width: number, height: number, maxSide: number): { width: number } | { height: number } | null {
  if (!(width > 0 && height > 0) || Math.max(width, height) <= maxSide) return null;
  return width >= height ? { width: maxSide } : { height: maxSide };
}
