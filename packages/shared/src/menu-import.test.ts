import { describe, expect, it } from "vitest";
import { buildImportRows, importBlockers, menuNameKey, normalizeImportedMenu, planMenuImport } from "./menu-import";

const raw = {
  duvidas: ["A foto corta o fim da página"],
  categorias: [
    { nome: "Lanches", produtos: [
      { nome: "  X-Bacon ", descricao: "Pão, carne e bacon", preco_centavos: 2490, bebida: false, duvida: "", grupos: [
        { nome: "Adicionais", min: 0, max: 3, regra_preco: "soma", opcoes: [
          { nome: "Ovo", preco_centavos: 300 }, { nome: "ovo", preco_centavos: 300 }, { nome: "Queijo", preco_centavos: 450.4 },
        ] },
      ] },
      { nome: "X-Tudo", descricao: "", preco_centavos: 0, bebida: false, duvida: "", grupos: [] },
      { nome: "", preco_centavos: 100 },
    ] },
    { nome: "lanches", produtos: [{ nome: "x bacon", preco_centavos: 9999 }, { nome: "Misto", preco_centavos: 1200 }] },
    { nome: "Pizzas", produtos: [
      { nome: "Pizza grande", preco_centavos: 0, grupos: [
        { nome: "Sabores", min: 1, max: 2, regra_preco: "maior", opcoes: [
          { nome: "Calabresa", preco_centavos: 5500 }, { nome: "Portuguesa", preco_centavos: 6200 },
        ] },
        { nome: "Borda", min: 0, max: 5, regra_preco: "maior", opcoes: [{ nome: "Catupiry", preco_centavos: 800 }] },
      ] },
    ] },
    { nome: "Bebidas", produtos: [{ nome: "Coca lata", preco_centavos: 600, bebida: true }, { nome: "Suco", preco_centavos: -5 }] },
    { nome: "Vazia", produtos: [] },
  ],
};

describe("limpeza do cardápio lido pela IA", () => {
  const menu = normalizeImportedMenu(raw);

  it("junta categorias repetidas e tira as vazias", () => {
    expect(menu.categories.map((c) => c.name)).toEqual(["Lanches", "Pizzas", "Bebidas"]);
    expect(menu.categories[0]!.products.map((p) => p.name)).toEqual(["X-Bacon", "X-Tudo", "Misto"]);
  });

  it("guarda o dinheiro sempre em centavos inteiros", () => {
    const options = menu.categories[0]!.products[0]!.groups[0]!.options;
    expect(options).toEqual([{ name: "Ovo", priceCents: 300 }, { name: "Queijo", priceCents: 450 }]);
    for (const c of menu.categories) for (const p of c.products) expect(Number.isInteger(p.priceCents) && p.priceCents >= 0).toBe(true);
  });

  it("avisa quando não achou o preço", () => {
    expect(menu.categories[0]!.products[1]!.doubts).toEqual(["Não achei o preço. Preencha antes de salvar."]);
  });

  it("preço negativo vira dúvida, nunca vai para o cardápio", () => {
    const suco = menu.categories[2]!.products[1]!;
    expect(suco.priceCents).toBe(0);
    expect(suco.doubts).toContain("O preço lido parece errado. Confira.");
  });

  it("pizza com preço no sabor não gera aviso de preço", () => {
    const pizza = menu.categories[1]!.products[0]!;
    expect(pizza.doubts).toEqual([]);
    expect(pizza.groups[0]).toMatchObject({ min: 1, max: 2, required: true, pricing: "maior" });
    // Borda "até 5" com uma opção só e preço pelo maior: o máximo cai para 1.
    expect(pizza.groups[1]).toMatchObject({ min: 0, max: 1, required: false });
  });

  it("aguenta resposta torta sem quebrar", () => {
    expect(normalizeImportedMenu(null)).toEqual({ categories: [], doubts: [] });
    expect(normalizeImportedMenu({ categorias: "x", duvidas: [1, " ok "] })).toEqual({ categories: [], doubts: ["ok"] });
  });
});

describe("comparação com o cardápio da loja", () => {
  const menu = normalizeImportedMenu(raw);
  const plan = planMenuImport(menu, [
    { id: "p1", name: "x bacon", priceCents: 2290 },
    { id: "p2", name: "COCA LATA", priceCents: 600 },
    { id: "p3", name: "X Tudo", priceCents: 3000 },
  ]);
  const find = (name: string) => plan.find((p) => p.name === name)!;

  it("compara nomes sem ligar para acento, maiúscula e traço", () => {
    expect(menuNameKey("  Açaí  500ML ")).toBe("acai 500ml");
    expect(menuNameKey("Açaí 300 ml")).toBe(menuNameKey("Açaí 300ml"));
    expect(menuNameKey("Pizza 8 fatias")).toBe("pizza 8fatias");
    expect(find("X-Bacon")).toMatchObject({ action: "preco", existingId: "p1", existingPriceCents: 2290 });
  });

  it("produto igual não é tocado e produto lido sem preço não zera o preço atual", () => {
    expect(find("Coca lata").action).toBe("igual");
    expect(find("X-Tudo").action).toBe("igual");
  });

  it("o resto é novo", () => {
    expect(plan.filter((p) => p.action === "novo").map((p) => p.name)).toEqual(["Misto", "Pizza grande", "Suco"]);
  });

  it("monta as linhas sem duplicar produto nem categoria", () => {
    let n = 0;
    const rows = buildImportRows({
      storeId: "loja", selected: plan, categories: [{ id: "c1", name: "LANCHES" }], publish: false, newId: () => `id${++n}`,
    });
    expect(rows.priceUpdates).toEqual([{ id: "p1", price_cents: 2490 }]);
    expect(rows.categories.map((c) => c.name)).toEqual(["Pizzas"]);
    expect(rows.products.map((p) => [p.name, p.category_id, p.price_cents, p.active])).toEqual([
      ["Misto", "c1", 1200, false],
      ["Pizza grande", rows.categories[0]!.id, 0, false],
    ]);
    // Suco ficou sem preço: não entra. Coca e X-Tudo já existem iguais.
    expect(rows.skipped).toBe(3);
    expect(rows.groups.map((g) => [g.name, g.min_choices, g.max_choices, g.required, g.pricing])).toEqual([
      ["Sabores", 1, 2, true, "maior"], ["Borda", 0, 1, false, "maior"],
    ]);
    expect(rows.options).toHaveLength(3);
    expect(rows.options.every((o) => Number.isInteger(o.price_cents) && o.price_cents >= 0)).toBe(true);
    expect(rows.products.every((p) => p.store_id === "loja")).toBe(true);
  });

  it("só bloqueia produto novo sem nome ou sem preço", () => {
    expect(importBlockers(find("Suco"))).toEqual(["sem preço"]);
    expect(importBlockers(find("Pizza grande"))).toEqual([]);
    expect(importBlockers({ ...find("Misto"), name: " ", priceCents: 1.5 })).toEqual(["sem nome", "preço inválido"]);
  });
});
