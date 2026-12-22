import type { OptionPricing } from "./menu";

/**
 * Cadastro de produtos com inteligência artificial.
 * A IA lê foto, PDF, texto ou link do cardápio e devolve um rascunho. Nada vai para o app sem a loja
 * revisar: aqui ficam a limpeza do rascunho, a comparação com o cardápio atual e as linhas a gravar.
 */
export type ImportedOption = { name: string; priceCents: number };
export type ImportedGroup = {
  name: string; min: number; max: number; required: boolean; pricing: OptionPricing; options: ImportedOption[];
};
export type ImportedProduct = {
  name: string; description: string; priceCents: number; isDrink: boolean; groups: ImportedGroup[];
  /** O que a loja precisa conferir neste produto (aparece em amarelo na revisão). */
  doubts: string[];
};
export type ImportedCategory = { name: string; products: ImportedProduct[] };
export type ImportedMenu = { categories: ImportedCategory[]; doubts: string[] };

/** Teto de segurança: nenhum item de cardápio custa mais que isso. Acima disso a leitura errou. */
export const IMPORT_MAX_PRICE_CENTS = 5_000_000;
export const IMPORT_MAX_PRODUCTS = 400;

const PRICINGS: OptionPricing[] = ["soma", "maior", "media"];

const text = (v: unknown, max: number): string =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";

/** Centavos inteiros e nunca negativos. Devolve null quando o valor não serve. */
function cents(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  const n = Math.round(v);
  return n >= 0 && n <= IMPORT_MAX_PRICE_CENTS ? n : null;
}

const int = (v: unknown, fallback: number): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(50, Math.trunc(v))) : fallback;

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** Compara nomes sem ligar para maiúsculas, acentos e espaços: "X-Bacon " = "x bacon", "300 ml" = "300ml". */
export function menuNameKey(name: string): string {
  return name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
    .replace(/(\d) (ml|l|g|kg|cm|un|pcs?|fatias?)\b/g, "$1$2");
}

function cleanGroup(raw: unknown, doubts: string[]): ImportedGroup | null {
  const g = obj(raw);
  const name = text(g.nome, 60);
  const seen = new Set<string>();
  const options: ImportedOption[] = [];
  for (const o of list(g.opcoes)) {
    const item = obj(o);
    const optionName = text(item.nome, 80);
    const key = menuNameKey(optionName);
    if (!optionName || seen.has(key)) continue;
    seen.add(key);
    const price = cents(item.preco_centavos);
    if (price == null) doubts.push(`Confira o preço de "${optionName}"`);
    options.push({ name: optionName, priceCents: price ?? 0 });
  }
  if (!name || options.length === 0) return null;

  const pricing = PRICINGS.includes(g.regra_preco as OptionPricing) ? (g.regra_preco as OptionPricing) : "soma";
  const max = Math.max(1, Math.min(int(g.max, 1), pricing === "soma" ? 50 : options.length));
  const min = Math.min(int(g.min, 0), max, options.length);
  return { name, min, max, required: min > 0, pricing, options };
}

function cleanProduct(raw: unknown): ImportedProduct | null {
  const p = obj(raw);
  const name = text(p.nome, 80);
  if (!name) return null;
  const doubts: string[] = [];
  const alert = text(p.duvida, 200);
  if (alert) doubts.push(alert);

  const groups: ImportedGroup[] = [];
  const names = new Set<string>();
  for (const g of list(p.grupos)) {
    const group = cleanGroup(g, doubts);
    if (!group || names.has(menuNameKey(group.name))) continue;
    names.add(menuNameKey(group.name));
    groups.push(group);
  }

  const price = cents(p.preco_centavos);
  if (price == null) doubts.push("O preço lido parece errado. Confira.");
  // Preço zero só é normal quando o valor vem de uma escolha obrigatória (ex.: sabor da pizza).
  const pricedByChoice = groups.some((g) => g.required && g.options.some((o) => o.priceCents > 0));
  if ((price ?? 0) === 0 && !pricedByChoice && !doubts.some((d) => /pre[cç]o/i.test(d))) doubts.push("Não achei o preço. Preencha antes de salvar.");

  return { name, description: text(p.descricao, 300), priceCents: price ?? 0, isDrink: p.bebida === true, groups, doubts };
}

/** Limpa a resposta da IA: tira o que veio vazio ou repetido e nunca deixa preço quebrado ou negativo. */
export function normalizeImportedMenu(raw: unknown): ImportedMenu {
  const root = obj(raw);
  const categories: ImportedCategory[] = [];
  const byKey = new Map<string, ImportedCategory>();
  let total = 0;

  for (const c of list(root.categorias)) {
    const cat = obj(c);
    const name = text(cat.nome, 60) || "Outros";
    const key = menuNameKey(name);
    let target = byKey.get(key);
    if (!target) {
      target = { name, products: [] };
      byKey.set(key, target);
      categories.push(target);
    }
    for (const p of list(cat.produtos)) {
      if (total >= IMPORT_MAX_PRODUCTS) break;
      const product = cleanProduct(p);
      if (!product) continue;
      if (target.products.some((x) => menuNameKey(x.name) === menuNameKey(product.name))) continue;
      target.products.push(product);
      total += 1;
    }
  }

  const doubts = list(root.duvidas).map((d) => text(d, 200)).filter(Boolean).slice(0, 20);
  if (total >= IMPORT_MAX_PRODUCTS) doubts.push(`Li só os primeiros ${IMPORT_MAX_PRODUCTS} produtos. Envie o resto em outra rodada.`);
  return { categories: categories.filter((c) => c.products.length > 0), doubts };
}

// ---------------------------------------------------------------------------
// Comparação com o cardápio que a loja já tem
// ---------------------------------------------------------------------------
export type ExistingCategory = { id: string; name: string };
export type ExistingProduct = { id: string; name: string; priceCents: number };

/** novo = cadastra; preco = já existe com outro preço (só o preço muda); igual = já existe, nada a fazer. */
export type ImportAction = "novo" | "preco" | "igual";
export type PlannedProduct = ImportedProduct & {
  categoryName: string; action: ImportAction; existingId: string | null; existingPriceCents: number | null;
};

/**
 * Decide o que fazer com cada produto lido. Produto com o mesmo nome de um que já existe nunca é
 * duplicado nem tem os complementos trocados: só o preço é atualizado, e só se a loja deixar marcado.
 */
export function planMenuImport(menu: ImportedMenu, existing: ExistingProduct[]): PlannedProduct[] {
  const byName = new Map(existing.map((p) => [menuNameKey(p.name), p]));
  const planned: PlannedProduct[] = [];
  const used = new Set<string>();
  for (const category of menu.categories) {
    for (const product of category.products) {
      const key = menuNameKey(product.name);
      if (used.has(key)) continue; // mesmo nome em duas categorias: fica só o primeiro
      used.add(key);
      const match = byName.get(key) ?? null;
      const action: ImportAction = !match ? "novo" : match.priceCents === product.priceCents || product.priceCents === 0 ? "igual" : "preco";
      planned.push({ ...product, categoryName: category.name, action, existingId: match?.id ?? null, existingPriceCents: match?.priceCents ?? null });
    }
  }
  return planned;
}

/** O que impede salvar um produto novo. Lista vazia = pode salvar. */
export function importBlockers(p: Pick<PlannedProduct, "name" | "priceCents" | "groups" | "action">): string[] {
  const problems: string[] = [];
  if (!p.name.trim()) problems.push("sem nome");
  if (!Number.isInteger(p.priceCents) || p.priceCents < 0) problems.push("preço inválido");
  const pricedByChoice = p.groups.some((g) => g.required && g.options.some((o) => o.priceCents > 0));
  if (p.priceCents === 0 && !pricedByChoice) problems.push("sem preço");
  return problems;
}

export type ImportRows = {
  categories: { id: string; store_id: string; name: string; position: number }[];
  products: {
    id: string; store_id: string; category_id: string | null; name: string; description: string | null;
    price_cents: number; is_drink: boolean; active: boolean; position: number;
  }[];
  groups: {
    id: string; product_id: string; name: string; min_choices: number; max_choices: number; required: boolean;
    pricing: OptionPricing; position: number;
  }[];
  options: { id: string; group_id: string; name: string; price_cents: number; active: boolean; position: number }[];
  priceUpdates: { id: string; price_cents: number }[];
  skipped: number;
};

/**
 * Monta as linhas a gravar a partir do que a loja deixou marcado na revisão.
 * Categoria com o mesmo nome é reaproveitada. Produto novo entra escondido do app quando `publish`
 * é falso, para a loja colocar foto e conferir com calma antes de aparecer para o cliente.
 */
export function buildImportRows(input: {
  storeId: string; selected: PlannedProduct[]; categories: ExistingCategory[]; publish: boolean; newId: () => string;
}): ImportRows {
  const { storeId, selected, categories, publish, newId } = input;
  const rows: ImportRows = { categories: [], products: [], groups: [], options: [], priceUpdates: [], skipped: 0 };
  const categoryIds = new Map(categories.map((c) => [menuNameKey(c.name), c.id]));
  const positions = new Map<string, number>();

  for (const p of selected) {
    if (p.action === "igual") { rows.skipped += 1; continue; }
    if (p.action === "preco") {
      if (p.existingId && Number.isInteger(p.priceCents) && p.priceCents > 0) rows.priceUpdates.push({ id: p.existingId, price_cents: p.priceCents });
      else rows.skipped += 1;
      continue;
    }
    if (importBlockers(p).length > 0) { rows.skipped += 1; continue; }

    const categoryName = p.categoryName.trim();
    let categoryId: string | null = null;
    if (categoryName) {
      const key = menuNameKey(categoryName);
      categoryId = categoryIds.get(key) ?? null;
      if (!categoryId) {
        categoryId = newId();
        categoryIds.set(key, categoryId);
        rows.categories.push({ id: categoryId, store_id: storeId, name: categoryName, position: categories.length + rows.categories.length });
      }
    }
    const position = positions.get(categoryId ?? "") ?? 0;
    positions.set(categoryId ?? "", position + 1);

    const productId = newId();
    rows.products.push({
      id: productId, store_id: storeId, category_id: categoryId, name: p.name.trim(), description: p.description.trim() || null,
      price_cents: p.priceCents, is_drink: p.isDrink, active: publish, position: 1000 + position,
    });
    p.groups.forEach((g, gi) => {
      const groupId = newId();
      rows.groups.push({
        id: groupId, product_id: productId, name: g.name, required: g.required, pricing: g.pricing, position: gi,
        min_choices: g.required ? Math.max(1, g.min) : g.min, max_choices: Math.max(g.max, g.required ? Math.max(1, g.min) : g.min, 1),
      });
      g.options.forEach((o, oi) => rows.options.push({ id: newId(), group_id: groupId, name: o.name, price_cents: o.priceCents, active: true, position: oi }));
    });
  }
  return rows;
}
