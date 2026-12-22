import { describe, expect, it } from "vitest";
import {
  cleanCustomFields, comboPriceCents, customFieldLines, formatGrams, gramsToKgText, isValidWeight, itemWeightText, kgTextToGrams,
  parseProductSheet, percentPriceCents, sheetPriceToCents, stockAlerts, weightPriceCents, SHEET_TEMPLATE,
} from "./product-extra";

describe("venda por peso", () => {
  it("calcula o preço do peso igual ao banco, no centavo mais perto", () => {
    expect(weightPriceCents(899, 350)).toBe(315); // 3,1465
    expect(weightPriceCents(899, 1000)).toBe(899);
    expect(weightPriceCents(1000, 5)).toBe(5);
    expect(weightPriceCents(999, 500)).toBe(500); // 4,995 sobe
    expect(weightPriceCents(0, 500)).toBe(0);
  });
  it("não aceita peso quebrado nem preço que não seja centavo inteiro", () => {
    expect(() => weightPriceCents(899, 350.5)).toThrow();
    expect(() => weightPriceCents(8.99, 350)).toThrow();
  });
  it("mostra gramas e quilos", () => {
    expect(formatGrams(350)).toBe("350 g");
    expect(formatGrams(1000)).toBe("1 kg");
    expect(formatGrams(1250)).toBe("1,25 kg");
    expect(itemWeightText({ grams: 350 })).toBe("350 g");
    expect(itemWeightText({})).toBeNull();
  });
  it("confere mínimo e passo", () => {
    expect(isValidWeight(350, 50, 100)).toBe(true);
    expect(isValidWeight(330, 50, 100)).toBe(false);
    expect(isValidWeight(50, 50, 100)).toBe(false);
    expect(isValidWeight(50, 50)).toBe(true);
    expect(isValidWeight(60_000, 50)).toBe(false);
  });
  it("converte o estoque digitado em quilos", () => {
    expect(kgTextToGrams("1,5")).toBe(1500);
    expect(kgTextToGrams("0.25")).toBe(250);
    expect(kgTextToGrams("")).toBeNull();
    expect(kgTextToGrams("abc")).toBeNull();
    expect(gramsToKgText(1500)).toBe("1,5");
    expect(gramsToKgText(null)).toBe("");
  });
});

describe("combo com desconto e edição em massa", () => {
  it("dá o desconto sobre a soma igual ao banco", () => {
    expect(comboPriceCents(3790, 1000)).toBe(3411);
    expect(comboPriceCents(3990, 1000)).toBe(3591);
    expect(comboPriceCents(2000, 1000)).toBe(1800);
    expect(comboPriceCents(999, 5000)).toBe(500); // meio centavo sobe
    expect(() => comboPriceCents(1000, 0)).toThrow();
    expect(() => comboPriceCents(1000, 9500)).toThrow();
  });
  it("sobe e baixa o preço por porcentagem", () => {
    expect(percentPriceCents(995, 10)).toBe(1095); // 10,945
    expect(percentPriceCents(1800, 10)).toBe(1980);
    expect(percentPriceCents(1000, -15)).toBe(850);
    expect(percentPriceCents(4_900_000, 300)).toBe(5_000_000);
  });
});

describe("campos próprios", () => {
  it("limpa o que não serve e mostra em texto", () => {
    const fields = cleanCustomFields([
      { label: " Voltagem ", type: "list", value: "110 V; 220 V" }, { label: "", value: "x" }, { label: "Vegano", type: "bool", value: "true" },
      { label: "Peso", type: "number", value: "" }, { label: "Cor", type: "nada", value: "Azul" }, null, "texto",
    ]);
    expect(fields.map((f) => f.label)).toEqual(["Voltagem", "Vegano", "Peso", "Cor"]);
    expect(fields[3]!.type).toBe("text");
    expect(customFieldLines(fields)).toEqual(["Voltagem: 110 V, 220 V", "Vegano: Sim", "Cor: Azul"]);
    expect(cleanCustomFields("nada")).toEqual([]);
    expect(cleanCustomFields(Array.from({ length: 30 }, (_, i) => ({ label: `c${i}`, value: "1" })))).toHaveLength(20);
  });
});

describe("avisos de estoque e validade", () => {
  const now = new Date("2026-12-22T15:00:00Z");
  it("avisa estoque no mínimo, variação zerada e validade", () => {
    const alerts = stockAlerts([
      { name: "Camiseta", stock: 3, stock_min: 3, expires_on: null, options: [{ name: "P", stock: 0 }, { name: "M", stock: 9 }, { name: "G", stock: null }] },
      { name: "Tomate", stock: 400, stock_min: 500, expires_on: null, weight_step_grams: 50 },
      { name: "Iogurte", stock: 20, stock_min: 5, expires_on: "2026-12-25" },
      { name: "Leite", stock: null, stock_min: null, expires_on: "2026-12-20" },
      { name: "Arroz", stock: 50, stock_min: 5, expires_on: "2027-06-30" },
      { name: "Gás", stock: 0, stock_min: 0, expires_on: null },
    ], now);
    expect(alerts.map((a) => a.text)).toEqual([
      "Camiseta: restam 3", "Camiseta (P): acabou", "Tomate: restam 400 g", "Iogurte: vence em 25/12", "Leite: validade venceu em 20/12/2026", "Gás: acabou",
    ]);
  });
  it("sem mínimo definido não avisa estoque do produto", () => {
    expect(stockAlerts([{ name: "X", stock: 1, stock_min: null, expires_on: null }], now)).toEqual([]);
  });
});

describe("planilha de produtos", () => {
  it("entende preço do jeito que a loja escreve", () => {
    expect(sheetPriceToCents("18,00")).toBe(1800);
    expect(sheetPriceToCents("R$ 1.250,90")).toBe(125090);
    expect(sheetPriceToCents("18.5")).toBe(1850);
    expect(sheetPriceToCents("18")).toBe(1800);
    expect(sheetPriceToCents("1.250")).toBe(125000);
    expect(sheetPriceToCents("")).toBeNull();
    expect(sheetPriceToCents("grátis")).toBeNull();
    expect(sheetPriceToCents("999999,00")).toBeNull();
  });
  it("lê o modelo que a loja baixa", () => {
    const r = parseProductSheet(SHEET_TEMPLATE);
    expect(r.errors).toEqual([]);
    expect(r.rows).toEqual([
      { name: "X-Salada", description: "Pão, carne, queijo e salada", price_cents: 1800, category: "Lanches", unit: "unidade", stock: "", barcode: "" },
      { name: "Refrigerante lata", description: "", price_cents: 600, category: "Bebidas", unit: "unidade", stock: "24", barcode: "7891234567895" },
      { name: "Tomate", description: "", price_cents: 899, category: "Hortifruti", unit: "kg", stock: "", barcode: "" },
    ]);
  });
  it("lê linhas coladas do Excel (tab), vírgula com aspas e cabeçalho com acento", () => {
    expect(parseProductSheet("Nome\tPreço\tUnidade\nPão francês\t16,90\tQuilo").rows[0]).toMatchObject({ name: "Pão francês", price_cents: 1690, unit: "kg" });
    expect(parseProductSheet('produto,descrição,valor\n"Combo, família","Pão, carne",59.9').rows[0]).toMatchObject({ name: "Combo, família", description: "Pão, carne", price_cents: 5990 });
  });
  it("aponta a linha com erro e segue com as outras", () => {
    const r = parseProductSheet("nome;preco;estoque;unidade;codigo_de_barras\nBom;10,00;;;\n;5,00;;;\nSem preço;;;;\nEstoque ruim;1,00;dez;;\nUnidade ruim;1,00;;saco;\nCódigo ruim;1,00;;;123");
    expect(r.rows.map((x) => x.name)).toEqual(["Bom"]);
    expect(r.errors).toEqual([
      "Linha 3: falta o nome.", "Linha 4 (Sem preço): confira o preço.", "Linha 5 (Estoque ruim): o estoque precisa ser um número inteiro.",
      "Linha 6 (Unidade ruim): a unidade precisa ser unidade, kg, litro, metro, porção ou caixa.", "Linha 7 (Código ruim): o código de barras tem de 8 a 14 números.",
    ]);
  });
  it("pede cabeçalho com nome e preço", () => {
    expect(parseProductSheet("a;b\n1;2").errors[0]).toContain('"nome" e "preco"');
    expect(parseProductSheet("nome;preco").errors[0]).toContain("pelo menos um produto");
  });
});
