import { describe, expect, it } from "vitest";
import { PRODUCT_SEGMENTS, PRODUCT_TEMPLATES, SALE_UNITS, productMissingFields, saleUnitSuffix } from "./product-templates";

describe("modelos de produto por segmento", () => {
  it("todo segmento do briefing tem pelo menos um modelo", () => {
    for (const segment of PRODUCT_SEGMENTS) expect(PRODUCT_TEMPLATES.some((t) => t.segment === segment), segment).toBe(true);
  });

  it("modelos são válidos e não trazem preço", () => {
    expect(new Set(PRODUCT_TEMPLATES.map((t) => t.key)).size).toBe(PRODUCT_TEMPLATES.length);
    for (const t of PRODUCT_TEMPLATES) {
      expect(SALE_UNITS).toContain(t.unit);
      for (const group of t.groups) {
        expect(group.max).toBeGreaterThanOrEqual(Math.max(1, group.min));
        expect(group.required).toBe(group.min > 0);
        expect(group.options.length).toBeGreaterThanOrEqual(Math.max(1, group.min));
      }
    }
  });

  it("pizza: um ou dois sabores, com a regra de preço no bloco de sabores", () => {
    const pizza = PRODUCT_TEMPLATES.find((t) => t.key === "pizza")!;
    expect(pizza.groups[0]).toMatchObject({ name: "Sabores", min: 1, max: 2, required: true });
    expect(["maior", "media"]).toContain(pizza.groups[0]!.pricing);
  });

  it("unidade de venda aparece junto do preço", () => {
    expect(saleUnitSuffix("kg")).toBe(" / kg");
    expect(saleUnitSuffix("unidade")).toBe("");
    expect(saleUnitSuffix(null)).toBe("");
  });

  it("publicar só com os campos obrigatórios preenchidos", () => {
    expect(productMissingFields({ name: "", priceCents: null, groups: [] })).toEqual(["nome do produto", "preço"]);
    expect(productMissingFields({ name: "Pizza grande", priceCents: 4500, groups: [] })).toEqual([]);
    expect(productMissingFields({ name: "Pizza", priceCents: 0, groups: [{ name: "Sabores", min: 1, max: 2, required: true, options: [] }] }))
      .toEqual(['pelo menos uma opção em "Sabores"']);
    expect(productMissingFields({ name: "Pizza", priceCents: 0, groups: [{ name: "Sabores", min: 2, max: 1, required: true, options: [{ name: "Calabresa" }] }] }))
      .toContain('máximo maior ou igual ao mínimo em "Sabores"');
    expect(productMissingFields({ name: "Pizza", priceCents: 0, groups: [{ name: "Sabores", min: 1, max: 2, required: true, options: [{ name: "Calabresa" }, { name: "Marguerita" }] }] }))
      .toEqual([]);
  });
});
