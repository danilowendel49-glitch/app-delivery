import { assertCents, type Cents } from "./money";

/** Como as opções de um grupo entram no preço (igual ao tipo option_pricing do banco). */
export type OptionPricing = "soma" | "maior" | "media";

export type MenuOption = { id: string; name: string; priceCents: Cents; active?: boolean; photoUrl?: string | null; description?: string | null };
export type MenuOptionGroup = {
  id: string;
  name: string;
  min: number;
  max: number;
  required: boolean;
  pricing: OptionPricing;
  options: MenuOption[];
};
export type MenuProduct = { priceCents: Cents; groups: MenuOptionGroup[] };

/** Escolhas do cliente: id do grupo -> ids das opções (repetir o id = escolher 2 vezes). */
export type Selection = Record<string, string[]>;

export type PriceResult = { unitCents: Cents; totalCents: Cents; errors: string[] };

/** Valor que um grupo soma ao produto, conforme a regra de preço do grupo. */
export function groupPriceCents(group: MenuOptionGroup, chosen: MenuOption[]): Cents {
  if (chosen.length === 0) return 0;
  const prices = chosen.map((o) => assertCents(o.priceCents));
  switch (group.pricing) {
    case "maior":
      return Math.max(...prices);
    case "media":
      // Arredonda para cima: o centavo quebrado fica com a loja, nunca some.
      return Math.ceil(prices.reduce((a, b) => a + b, 0) / prices.length);
    default:
      return prices.reduce((a, b) => a + b, 0);
  }
}

/**
 * Preço de um item com complementos e a lista do que falta escolher.
 * Ex.: pizza meio a meio "pelo maior" = preço base + o sabor mais caro.
 */
export function priceItem(product: MenuProduct, selection: Selection, quantity = 1): PriceResult {
  const errors: string[] = [];
  let unit = assertCents(product.priceCents);

  for (const group of product.groups) {
    const ids = selection[group.id] ?? [];
    const chosen: MenuOption[] = [];
    for (const id of ids) {
      const option = group.options.find((o) => o.id === id);
      if (!option || option.active === false) errors.push(`Opção indisponível em "${group.name}"`);
      else chosen.push(option);
    }
    const min = Math.max(group.min, group.required ? 1 : 0);
    if (chosen.length < min) {
      errors.push(min === 1 ? `Escolha uma opção em "${group.name}"` : `Escolha pelo menos ${min} em "${group.name}"`);
    }
    if (chosen.length > group.max) errors.push(`Escolha no máximo ${group.max} em "${group.name}"`);
    unit += groupPriceCents(group, chosen);
  }

  if (!Number.isInteger(quantity) || quantity < 1) errors.push("Quantidade inválida");
  const q = Math.max(1, Math.trunc(quantity));
  return { unitCents: unit, totalCents: unit * q, errors };
}

/** Texto curto para o lojista: "Escolha 1" / "Até 3" / "De 2 a 4", e se é obrigatório. */
export function describeGroupRule(group: Pick<MenuOptionGroup, "min" | "max" | "required">): string {
  const min = Math.max(group.min, group.required ? 1 : 0);
  const rule = min === group.max ? `Escolha ${min}` : min === 0 ? `Até ${group.max}` : `De ${min} a ${group.max}`;
  return min > 0 ? `${rule} · obrigatório` : `${rule} · opcional`;
}

/** Fim do dia de hoje no fuso da cidade, para "esgotado hoje" voltar sozinho amanhã. */
export function endOfTodayISO(now = new Date(), timeZone = "America/Sao_Paulo"): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  // Goiás e o fuso padrão do Brasil não têm horário de verão: UTC-3.
  return new Date(`${parts}T23:59:59-03:00`).toISOString();
}

/** Menor preço possível do produto ("a partir de"), contando só o que é obrigatório escolher. */
export function startingPriceCents(product: MenuProduct): Cents {
  let total = assertCents(product.priceCents);
  for (const group of product.groups) {
    const min = Math.max(group.min, group.required ? 1 : 0);
    if (min === 0) continue;
    const prices = group.options.filter((o) => o.active !== false).map((o) => o.priceCents).sort((a, b) => a - b);
    if (prices.length === 0) continue;
    if (group.pricing === "soma") total += prices.slice(0, min).reduce((a, b) => a + b, 0) + (min > prices.length ? prices[0]! * (min - prices.length) : 0);
    else total += prices[0]!;
  }
  return total;
}
