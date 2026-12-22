import { assertCents, type Cents } from "./money";
import { SALE_UNITS, type SaleUnit } from "./product-templates";

/**
 * Cadastro de produto completo (briefing, seção 16): venda por peso, campos próprios, avisos de estoque
 * e validade, combo com desconto sobre a soma, edição em massa e planilha.
 * As contas de dinheiro daqui são as mesmas do banco (app.weight_price, app.combo_price).
 */

// ------------------------------------------------------------------ Venda por peso
export const WEIGHT_STEPS = [50, 100, 250, 500, 1000] as const;
export const WEIGHT_MAX_GRAMS = 50_000;

/** Preço de um peso: preço do quilo vezes os gramas, arredondado para o centavo mais perto. */
export function weightPriceCents(pricePerKgCents: Cents, grams: number): Cents {
  assertCents(pricePerKgCents);
  if (!Number.isInteger(grams) || grams < 0) throw new Error("Peso inválido");
  return Math.floor((pricePerKgCents * grams + 500) / 1000);
}

/** "350 g", "1 kg", "1,25 kg". */
export function formatGrams(grams: number): string {
  if (grams < 1000) return `${grams} g`;
  return `${(grams / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 3 })} kg`;
}

/** O peso serve para este produto? Segue o mínimo e o passo que a loja definiu. */
export function isValidWeight(grams: number, stepGrams: number, minGrams?: number | null): boolean {
  return Number.isInteger(grams) && grams >= (minGrams ?? stepGrams) && grams <= WEIGHT_MAX_GRAMS && grams % stepGrams === 0;
}

/** "1,5" ou "1.5" (quilos digitados pela loja) para gramas. Vazio = sem controle. */
export function kgTextToGrams(text: string): number | null {
  const t = text.trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 1000) : null;
}
export const gramsToKgText = (grams: number | null | undefined): string =>
  grams == null ? "" : (grams / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 3, useGrouping: false });

// ------------------------------------------------------------------ Combo com desconto sobre a soma
/** Preço do combo: soma dos produtos menos o desconto (em centésimos de %), arredondado no centavo. */
export function comboPriceCents(sumCents: Cents, discountBp: number): Cents {
  assertCents(sumCents);
  if (!Number.isInteger(discountBp) || discountBp < 1 || discountBp > 9000) throw new Error("Desconto inválido");
  return Math.floor((sumCents * (10000 - discountBp) + 5000) / 10000);
}

// ------------------------------------------------------------------ Edição em massa
/** Preço depois de subir ou baixar uma porcentagem (10 = +10%, -5 = -5%). */
export function percentPriceCents(priceCents: Cents, percent: number): Cents {
  assertCents(priceCents);
  return Math.min(5_000_000, Math.floor((priceCents * (100 + percent) + 50) / 100));
}

// ------------------------------------------------------------------ Campos próprios
export const CUSTOM_FIELD_TYPES = ["text", "number", "list", "bool"] as const;
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];
export const CUSTOM_FIELD_TYPE_LABEL: Record<CustomFieldType, string> = { text: "Texto", number: "Número", list: "Lista", bool: "Sim ou não" };
export type CustomField = { label: string; type: CustomFieldType; value: string };
export const CUSTOM_FIELDS_MAX = 20;

/** Limpa o que veio do banco ou do formulário: só campos com nome, no máximo 20. */
export function cleanCustomFields(raw: unknown): CustomField[] {
  if (!Array.isArray(raw)) return [];
  const out: CustomField[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const f = item as Record<string, unknown>;
    const label = typeof f.label === "string" ? f.label.trim().slice(0, 40) : "";
    if (!label) continue;
    const type = (CUSTOM_FIELD_TYPES as readonly string[]).includes(f.type as string) ? (f.type as CustomFieldType) : "text";
    const value = typeof f.value === "string" ? f.value.trim().slice(0, 120) : typeof f.value === "number" || typeof f.value === "boolean" ? String(f.value) : "";
    out.push({ label, type, value });
    if (out.length >= CUSTOM_FIELDS_MAX) break;
  }
  return out;
}

/** Como o cliente lê o campo: "Voltagem: 220 V", "Vegano: Sim". Campo sem valor não aparece. */
export function customFieldLines(fields: unknown): string[] {
  return cleanCustomFields(fields).flatMap((f) => {
    if (f.type === "bool") return [`${f.label}: ${f.value === "true" ? "Sim" : "Não"}`];
    if (!f.value) return [];
    const value = f.type === "list" ? f.value.split(/[;\n]/).map((v) => v.trim()).filter(Boolean).join(", ") : f.value;
    return [`${f.label}: ${value}`];
  });
}

// ------------------------------------------------------------------ Avisos de estoque e validade
export type StockAlertProduct = {
  name: string; stock: number | null; stock_min: number | null; expires_on: string | null; weight_step_grams?: number | null;
  options?: { name: string; stock: number | null }[];
};
export type StockAlert = { kind: "estoque" | "validade"; text: string };
export const EXPIRY_WARN_DAYS = 7;

const dayOf = (now: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

/** Avisos para a loja: estoque no mínimo (produto ou variação) e validade vencida ou perto de vencer. */
export function stockAlerts(products: StockAlertProduct[], now = new Date(), timeZone = "America/Sao_Paulo"): StockAlert[] {
  const today = dayOf(now, timeZone);
  const soon = dayOf(new Date(now.getTime() + EXPIRY_WARN_DAYS * 86_400_000), timeZone);
  const out: StockAlert[] = [];
  for (const p of products) {
    const amount = (n: number) => (p.weight_step_grams ? formatGrams(n) : String(n));
    if (p.stock != null && p.stock_min != null && p.stock <= p.stock_min) {
      out.push({ kind: "estoque", text: p.stock === 0 ? `${p.name}: acabou` : `${p.name}: restam ${amount(p.stock)}` });
    }
    for (const o of p.options ?? []) {
      // Em produto por peso o mínimo é em gramas, então a variação só avisa quando zera
      if (o.stock != null && o.stock <= (p.weight_step_grams ? 0 : (p.stock_min ?? 0))) {
        out.push({ kind: "estoque", text: o.stock === 0 ? `${p.name} (${o.name}): acabou` : `${p.name} (${o.name}): restam ${o.stock}` });
      }
    }
    if (p.expires_on) {
      const [y, m, d] = p.expires_on.split("-");
      if (p.expires_on < today) out.push({ kind: "validade", text: `${p.name}: validade venceu em ${d}/${m}/${y}` });
      else if (p.expires_on <= soon) out.push({ kind: "validade", text: `${p.name}: vence em ${d}/${m}` });
    }
  }
  return out;
}

// ------------------------------------------------------------------ O que o item do pedido guarda
/** "350 g" ao lado do nome do item, quando a venda foi por peso. */
export const itemWeightText = (snap: { grams?: number | null } | null | undefined): string | null =>
  snap?.grams ? formatGrams(snap.grams) : null;

// ------------------------------------------------------------------ Planilha
export type SheetRow = {
  name: string; description: string; price_cents: number; category: string; unit: SaleUnit | ""; stock: string; barcode: string;
};
export type SheetResult = { rows: SheetRow[]; errors: string[] };
export const SHEET_MAX_ROWS = 500;
export const SHEET_COLUMNS = ["nome", "descricao", "preco", "categoria", "unidade", "estoque", "codigo_de_barras"] as const;
/** Modelo que a loja baixa, abre no Excel e preenche. Ponto e vírgula é o que o Excel em português usa. */
export const SHEET_TEMPLATE =
  `${SHEET_COLUMNS.join(";")}\nX-Salada;Pão, carne, queijo e salada;18,00;Lanches;unidade;;\nRefrigerante lata;;6,00;Bebidas;unidade;24;7891234567895\nTomate;;8,99;Hortifruti;kg;;\n`;

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const HEADER: Record<string, keyof SheetRow | "price"> = {
  nome: "name", produto: "name", descricao: "description", preco: "price", valor: "price", categoria: "category",
  unidade: "unit", estoque: "stock", "codigo de barras": "barcode", codigo: "barcode", ean: "barcode",
};
const UNIT_WORDS: Record<string, SaleUnit> = {
  unidade: "unidade", un: "unidade", und: "unidade", kg: "kg", quilo: "kg", kilo: "kg", litro: "litro", l: "litro", lt: "litro",
  metro: "metro", m: "metro", porcao: "porcao", caixa: "caixa", cx: "caixa",
};

/** "18,00", "R$ 1.250,90", "18.5" ou "18" para centavos. Devolve null quando não dá para entender. */
export function sheetPriceToCents(text: string): number | null {
  let t = text.replace(/[^\d.,]/g, "");
  if (!t) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) return null;
  const cents = Math.round(n * 100);
  return cents <= 5_000_000 ? cents : null;
}

/** Quebra uma linha respeitando aspas ("Pão, carne" não vira duas colunas). */
function splitLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

/**
 * Lê a planilha em texto: arquivo CSV ou linhas copiadas do Excel ou do Google Planilhas (separadas por tab).
 * A primeira linha é o cabeçalho. Só "nome" e "preco" são obrigatórios.
 */
export function parseProductSheet(text: string): SheetResult {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim() !== "");
  if (lines.length < 2) return { rows: [], errors: ["A planilha precisa do cabeçalho e de pelo menos um produto."] };
  const head = lines[0]!;
  const sep = head.includes("\t") ? "\t" : head.includes(";") ? ";" : ",";
  const cols = splitLine(head, sep).map((h) => HEADER[plain(h)] ?? null);
  if (!cols.includes("name") || !cols.includes("price")) {
    return { rows: [], errors: ['A primeira linha precisa ter as colunas "nome" e "preco".'] };
  }
  const rows: SheetRow[] = [];
  const errors: string[] = [];
  for (let i = 1; i < lines.length; i++) {
    if (rows.length >= SHEET_MAX_ROWS) {
      errors.push(`A planilha passa de ${SHEET_MAX_ROWS} produtos. Li só os primeiros ${SHEET_MAX_ROWS}.`);
      break;
    }
    const cells = splitLine(lines[i]!, sep);
    const get = (key: string) => { const idx = cols.indexOf(key as never); return idx >= 0 ? (cells[idx] ?? "") : ""; };
    const name = get("name").replace(/\s+/g, " ").slice(0, 120);
    const where = `Linha ${i + 1}${name ? ` (${name})` : ""}`;
    if (!name) { errors.push(`${where}: falta o nome.`); continue; }
    const price = sheetPriceToCents(get("price"));
    if (price == null) { errors.push(`${where}: confira o preço.`); continue; }
    const unitText = plain(get("unit"));
    const unit = unitText ? UNIT_WORDS[unitText] : "";
    if (unit === undefined || (unit && !SALE_UNITS.includes(unit))) { errors.push(`${where}: a unidade precisa ser unidade, kg, litro, metro, porção ou caixa.`); continue; }
    const stock = get("stock").replace(/\s/g, "");
    if (stock && !/^\d{1,7}$/.test(stock)) { errors.push(`${where}: o estoque precisa ser um número inteiro.`); continue; }
    const barcode = get("barcode").replace(/\D/g, "");
    if (get("barcode").trim() && !/^\d{8,14}$/.test(barcode)) { errors.push(`${where}: o código de barras tem de 8 a 14 números.`); continue; }
    rows.push({ name, description: get("description").slice(0, 500), price_cents: price, category: get("category").replace(/\s+/g, " ").slice(0, 60), unit, stock, barcode });
  }
  return { rows, errors };
}
