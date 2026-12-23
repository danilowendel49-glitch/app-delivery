import { describe, expect, it } from "vitest";
import { MENU_KITS, kitPlan, kitsForSegments, pickSuggestions, pizzaConfigProblems, pizzaKey, pizzaPriceCents, starterPizzaConfig, type PizzaConfig } from "./menu-kits";
import { PRODUCT_SEGMENTS, PRODUCT_TEMPLATES } from "./product-templates";

describe("modelo do ramo", () => {
  it("acha o modelo pelo nome do segmento da cidade, sem ligar para acento", () => {
    expect(kitsForSegments(["Pizza"]).map((k) => k.key)).toEqual(["pizzaria"]);
    expect(kitsForSegments(["Lanches"]).map((k) => k.key)).toEqual(["lanches"]);
    expect(kitsForSegments(["AÇAÍ"]).map((k) => k.key)).toEqual(["acai"]);
    expect(kitsForSegments(["Farmácia"]).map((k) => k.key)).toEqual(["farmacia"]);
    expect(kitsForSegments(["Gás e água"]).map((k) => k.key)).toEqual(["gas-agua"]);
    expect(kitsForSegments(["Celulares e acessórios"]).map((k) => k.key)).toEqual(["celulares"]);
  });

  it("loja com dois segmentos recebe os dois modelos, sem repetir", () => {
    expect(kitsForSegments(["Lanches", "Pizza", "Lanches"]).map((k) => k.key)).toEqual(["lanches", "pizzaria"]);
    expect(kitsForSegments(["Floricultura"])).toEqual([]);
  });

  it("todo modelo é válido: sem preço, com categorias e complementos coerentes", () => {
    expect(new Set(MENU_KITS.map((k) => k.key)).size).toBe(MENU_KITS.length);
    for (const kit of MENU_KITS) {
      expect(kit.categories.length, kit.key).toBeGreaterThan(0);
      expect(PRODUCT_SEGMENTS).toContain(kit.templateSegment);
      expect(PRODUCT_TEMPLATES.some((t) => t.segment === kit.templateSegment), kit.key).toBe(true);
      for (const s of kit.sets) {
        expect(s.max, s.name).toBeGreaterThanOrEqual(Math.max(1, s.min));
        expect(s.items.length, s.name).toBeGreaterThanOrEqual(Math.max(1, s.min));
      }
    }
  });

  it("não cria de novo o que a loja já tem", () => {
    const kit = MENU_KITS.find((k) => k.key === "lanches")!;
    const plan = kitPlan(kit, ["hamburgueres", "Bebidas"], ["ADICIONAIS"]);
    expect(plan.categories).not.toContain("Hambúrgueres");
    expect(plan.categories).not.toContain("Bebidas");
    expect(plan.categories).toContain("Porções");
    expect(plan.sets.map((s) => s.name)).not.toContain("Adicionais");
  });
});

describe("assistente de pizzaria", () => {
  const cfg: PizzaConfig = {
    pricing: "maior",
    sizes: [{ key: "broto", name: "Broto", slices: 4, max_flavors: 1 }, { key: "grande", name: "Grande", slices: 8, max_flavors: 2 }],
    flavors: [
      { key: "calabresa", name: "Calabresa", prices: { broto: 2990, grande: 4990 } },
      { key: "portuguesa", name: "Portuguesa", prices: { grande: 5490 } },
    ],
    crusts: [{ key: "catupiry", name: "Catupiry", prices: { grande: 800 } }],
    doughs: [{ key: "fina", name: "Fina", price_cents: 0 }],
  };

  it("pelo mais caro: meia calabresa e meia portuguesa + borda", () => {
    expect(pizzaPriceCents(cfg, "grande", ["calabresa", "portuguesa"], "catupiry", "fina")).toBe(5490 + 800);
  });

  it("pela média, em centavos inteiros", () => {
    expect(pizzaPriceCents({ ...cfg, pricing: "media" }, "grande", ["calabresa", "portuguesa"])).toBe(5240);
    const odd = { ...cfg, pricing: "media" as const, flavors: [{ key: "a", name: "A", prices: { grande: 4999 } }, { key: "b", name: "B", prices: { grande: 5000 } }] };
    expect(Number.isInteger(pizzaPriceCents(odd, "grande", ["a", "b"]))).toBe(true);
  });

  it("sabor sem preço no tamanho não conta", () => {
    expect(pizzaPriceCents(cfg, "broto", ["portuguesa"])).toBe(0);
    expect(pizzaPriceCents(cfg, "broto", ["calabresa", "portuguesa"])).toBe(2990);
  });

  it("aponta o que falta antes de salvar", () => {
    expect(pizzaConfigProblems(cfg)).toEqual([]);
    expect(pizzaConfigProblems(starterPizzaConfig())).toContain('"Broto": coloque o preço de pelo menos um sabor');
    expect(pizzaConfigProblems({ ...cfg, sizes: [{ key: "x", name: "Gigante", slices: 16, max_flavors: 5 }] })).toContain('"Gigante": de 1 a 4 sabores por pizza');
  });

  it("chave curta, sem acento e sem repetir", () => {
    expect(pizzaKey("Frango c/ Catupiry")).toBe("frango-c-catupir");
    expect(pizzaKey("Calabresa", ["calabresa"])).toBe("calabresa-2");
    expect(pizzaKey("  ")).toBe("item");
    for (const k of [pizzaKey("Média"), pizzaKey("Pão de alho de 3 queijos especiais")]) expect(k).toMatch(/^[a-z0-9-]{1,16}$/);
  });
});

describe("peça também", () => {
  const all = [{ id: "coca", available: true }, { id: "batata", available: true }, { id: "suco", available: false }, { id: "agua", available: true }, { id: "pudim", available: true }];

  it("usa as do produto; sem elas, as da categoria", () => {
    expect(pickSuggestions(["batata"], ["coca"], "smash", [], all)).toEqual(["batata"]);
    expect(pickSuggestions([], ["coca", "agua"], "smash", [], all)).toEqual(["coca", "agua"]);
  });

  it("tira o que já está na sacola, o indisponível e o próprio produto, até 3", () => {
    expect(pickSuggestions(["coca", "suco", "batata", "smash", "agua", "pudim"], [], "smash", ["batata"], all)).toEqual(["coca", "agua", "pudim"]);
  });
});
