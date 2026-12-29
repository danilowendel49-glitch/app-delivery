// Hora de acabar de uma oferta (products.promo_ends_at). O relógio só aparece quando a loja marcou essa hora:
// quando ela chega, o banco devolve o preço de antes (app.end_promos). Goiás não tem horário de verão: UTC-3.
const TZ = "America/Sao_Paulo";
const dayKey = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const dm = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit" });

/** "Acaba em 45 min", "Até 22:00", "Até amanhã, 12:00", "Até 05/01". Sem hora marcada ou já acabou: null. */
export function promoEndText(endsAt: string | null | undefined, now: Date = new Date()): string | null {
  if (!endsAt) return null;
  const end = new Date(endsAt);
  const left = end.getTime() - now.getTime();
  if (Number.isNaN(left) || left <= 0) return null;
  if (left < 3_600_000) return `Acaba em ${Math.max(1, Math.ceil(left / 60_000))} min`;
  const day = dayKey(end);
  if (day === dayKey(now)) return `Até ${hm.format(end)}`;
  if (day === dayKey(new Date(now.getTime() + 86_400_000))) return `Até amanhã, ${hm.format(end)}`;
  return `Até ${dm.format(end)}`;
}

/** A oferta tinha hora e ela passou: some da vitrine sem esperar a tela recarregar. */
export const promoEnded = (endsAt: string | null | undefined, now: Date = new Date()): boolean =>
  !!endsAt && new Date(endsAt).getTime() <= now.getTime();

/** Fim do dia (23:59) de hoje + N dias, para as escolhas prontas da loja no celular. */
export function promoDayEnd(days: number, now: Date = new Date()): string {
  return new Date(`${dayKey(new Date(now.getTime() + days * 86_400_000))}T23:59:00-03:00`).toISOString();
}

/** Campo de data e hora do painel ("2026-12-30T22:00", hora de Brasília) para o banco, e a volta. */
export const promoInputToIso = (v: string): string | null => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) ? new Date(`${v.slice(0, 16)}:00-03:00`).toISOString() : null);
export const promoIsoToInput = (iso: string | null | undefined): string =>
  iso ? new Date(new Date(iso).getTime() - 3 * 3_600_000).toISOString().slice(0, 16) : "";
