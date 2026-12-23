import type { MenuOptionGroup, OptionPricing } from "@app/shared";

type DbGroup = {
  id: string; name: string; min_choices: number; max_choices: number; required: boolean; pricing: OptionPricing; position: number;
  options: { id: string; name: string; price_cents: number; active: boolean; position: number; stock?: number | null; photo_url?: string | null; description?: string | null }[];
};

/** Converte os grupos do banco para o formato das regras de preço do shared. */
export function toMenuGroups(groups: DbGroup[]): MenuOptionGroup[] {
  return [...groups]
    .sort((a, b) => a.position - b.position)
    .map((g) => ({
      id: g.id, name: g.name, min: g.min_choices, max: g.max_choices, required: g.required, pricing: g.pricing,
      options: [...g.options].sort((a, b) => a.position - b.position)
        // Variação com estoque zerado conta como indisponível
        .map((o) => ({ id: o.id, name: o.name, priceCents: o.price_cents, active: o.active && o.stock !== 0, photoUrl: o.photo_url ?? null, description: o.description ?? null })),
    }));
}

export const GROUPS_SELECT = "option_groups(id, name, min_choices, max_choices, required, pricing, position, options(id, name, price_cents, active, position, stock, photo_url, description))";
