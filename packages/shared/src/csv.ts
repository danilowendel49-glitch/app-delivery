/**
 * Planilha CSV que abre certo no Excel em português: separador ";", vírgula decimal,
 * aspas quando precisa e marca BOM para os acentos.
 */
export type CsvColumn<T> = { header: string; value: (row: T) => string | number | null | undefined };

function cell(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return "";
  const s = typeof v === "number" ? String(v).replace(".", ",") : v;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCSV<T>(rows: readonly T[], columns: readonly CsvColumn<T>[]): string {
  const lines = [columns.map((c) => cell(c.header)).join(";"), ...rows.map((r) => columns.map((c) => cell(c.value(r))).join(";"))];
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

/** Centavos para a planilha: 4590 -> "45,90" (sem "R$", para o Excel somar). */
export const centsToCsv = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
