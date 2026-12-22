// Relatórios detalhados (lote 8): contas pequenas usadas nas telas da cidade, da loja e da rede.

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** "2026-03-01" -> "mar/26" */
export function monthLabel(isoDay: string): string {
  const [y, m] = isoDay.split("-");
  return `${MONTHS[Number(m) - 1] ?? m}/${(y ?? "").slice(2)}`;
}

/** Variação em % entre o período anterior e o atual (null quando não dá para comparar). */
export function percentChange(prev: number, current: number): number | null {
  if (prev === 0) return current === 0 ? 0 : null;
  return Math.round(((current - prev) / prev) * 100);
}
/** Texto da variação: "+12%", "−5%", "igual" ou "novo". */
export function changeText(prev: number, current: number): string {
  const p = percentChange(prev, current);
  if (p === null) return "novo";
  if (p === 0) return "igual";
  return p > 0 ? `+${p}%` : `−${Math.abs(p)}%`;
}

export const WEEKDAYS_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

/** Matriz 7 × 24 (dia da semana × hora) com o número de pedidos, e o maior valor (para a cor). */
export function hourMatrix(rows: readonly { weekday: number; hour: number; orders: number }[]): { grid: number[][]; max: number } {
  const grid = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  let max = 0;
  for (const r of rows) {
    if (r.weekday < 0 || r.weekday > 6 || r.hour < 0 || r.hour > 23) continue;
    grid[r.weekday]![r.hour]! += r.orders;
    max = Math.max(max, grid[r.weekday]![r.hour]!);
  }
  return { grid, max };
}

/** Horas que tiveram algum pedido (para a tabela não ter 24 colunas vazias). */
export function usedHours(grid: number[][]): number[] {
  const hours: number[] = [];
  for (let h = 0; h < 24; h++) if (grid.some((row) => (row[h] ?? 0) > 0)) hours.push(h);
  return hours;
}

/** Nome do arquivo do PDF/planilha: "relatorio-cidade-orizona-2026-12-01-a-2026-12-22". */
export function reportFileName(parts: (string | null | undefined)[]): string {
  return parts.filter(Boolean).join("-").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
}
