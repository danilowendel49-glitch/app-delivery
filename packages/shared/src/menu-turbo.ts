// MenuGen "Atualizar" e "Turbinar" (lote 10). Regras puras; quem grava é o painel da loja.
import { menuNameKey, type ImportedMenu } from "./menu-import";

// ---------------------------------------------------------------------------
// Atualizar: o que sumiu do cardápio novo
// ---------------------------------------------------------------------------
/** Produtos ativos da loja que não apareceram na leitura nova (a loja decide se pausa). */
export function missingFromReading<T extends { name: string; active: boolean }>(menu: ImportedMenu, existing: T[]): T[] {
  const read = new Set(menu.categories.flatMap((c) => c.products.map((p) => menuNameKey(p.name))));
  return existing.filter((p) => p.active && !read.has(menuNameKey(p.name)));
}

// ---------------------------------------------------------------------------
// Turbinar: auditoria
// ---------------------------------------------------------------------------
export type AuditProduct = {
  id: string; name: string; description: string | null; photo_url: string | null; price_cents: number;
  category_id: string | null; active: boolean; has_choices: boolean;
};
export type AuditIssue = "sem_foto" | "sem_descricao" | "descricao_curta" | "maiusculas" | "sem_categoria" | "sem_preco" | "repetido";
export const AUDIT_LABEL: Record<AuditIssue, string> = {
  sem_foto: "Sem foto",
  sem_descricao: "Sem descrição",
  descricao_curta: "Descrição muito curta",
  maiusculas: "Nome todo em maiúsculas",
  sem_categoria: "Sem categoria",
  sem_preco: "Sem preço e sem escolhas",
  repetido: "Nome repetido",
};
/** Ordem de importância para o cliente decidir a compra */
export const AUDIT_ORDER: AuditIssue[] = ["sem_preco", "sem_foto", "sem_descricao", "repetido", "sem_categoria", "descricao_curta", "maiusculas"];

export function auditProduct(p: AuditProduct, repeated: boolean): AuditIssue[] {
  const out: AuditIssue[] = [];
  const desc = (p.description ?? "").trim();
  const letters = p.name.replace(/[^A-Za-zÀ-ÿ]/g, "");
  if (p.price_cents <= 0 && !p.has_choices) out.push("sem_preco");
  if (!p.photo_url) out.push("sem_foto");
  if (!desc) out.push("sem_descricao");
  else if (desc.length < 15) out.push("descricao_curta");
  if (repeated) out.push("repetido");
  if (!p.category_id) out.push("sem_categoria");
  if (letters.length >= 4 && letters === letters.toUpperCase()) out.push("maiusculas");
  return out.sort((a, b) => AUDIT_ORDER.indexOf(a) - AUDIT_ORDER.indexOf(b));
}

/** Auditoria dos produtos ativos: problemas por produto, contagem por tipo e nota de 0 a 100. */
export function auditMenu(products: AuditProduct[]) {
  const active = products.filter((p) => p.active);
  const count = new Map<string, number>();
  for (const p of active) count.set(menuNameKey(p.name), (count.get(menuNameKey(p.name)) ?? 0) + 1);
  const rows = active.map((p) => ({ product: p, issues: auditProduct(p, (count.get(menuNameKey(p.name)) ?? 0) > 1) }));
  const byIssue = Object.fromEntries(AUDIT_ORDER.map((k) => [k, rows.filter((r) => r.issues.includes(k)).length])) as Record<AuditIssue, number>;
  // Nota: foto, descrição e preço valem mais; cada produto vale o mesmo
  const weight: Record<AuditIssue, number> = { sem_preco: 4, sem_foto: 3, sem_descricao: 2, repetido: 1, sem_categoria: 1, descricao_curta: 1, maiusculas: 1 };
  const max = active.length * 13;
  const lost = rows.reduce((a, r) => a + r.issues.reduce((b, i) => b + weight[i], 0), 0);
  const score = max ? Math.round(100 * (max - lost) / max) : 100;
  return { rows: rows.filter((r) => r.issues.length), byIssue, score, total: active.length };
}

// ---------------------------------------------------------------------------
// Turbinar: reajuste de preço em lote (centavos inteiros)
// ---------------------------------------------------------------------------
export type PriceRounding = "nenhum" | "90" | "inteiro";
export const PRICE_ROUNDING: [PriceRounding, string][] = [
  ["nenhum", "Sem arredondar"], ["90", "Terminar em ,90"], ["inteiro", "Valor inteiro (,00)"],
];

/**
 * Novo preço com reajuste em décimos de por cento (pctTenths 105 = +10,5%; -50 = -5%).
 * Arredonda para o centavo mais próximo e, se pedido, para cima até ,90 ou ,00. Nunca fica abaixo de R$ 0,01.
 */
export function adjustPrice(cents: number, pctTenths: number, rounding: PriceRounding = "nenhum"): number {
  if (!Number.isInteger(cents) || !Number.isInteger(pctTenths)) throw new Error("Valores inteiros");
  if (cents <= 0) return cents;
  let v = Math.round((cents * (1000 + pctTenths)) / 1000);
  if (rounding === "90") v = Math.ceil((v - 90) / 100) * 100 + 90;
  if (rounding === "inteiro") v = Math.ceil(v / 100) * 100;
  return Math.max(1, v);
}

/** "10,5" ou "-5" (por cento) em décimos; null se inválido ou fora de -50% a +100%. */
export function parsePercentTenths(input: string): number | null {
  const m = /^\s*([+-]?)(\d{1,3})(?:[,.](\d))?\s*%?\s*$/.exec(input);
  if (!m) return null;
  const v = (Number(m[2]) * 10 + Number(m[3] ?? 0)) * (m[1] === "-" ? -1 : 1);
  return v >= -500 && v <= 1000 && v !== 0 ? v : null;
}
