import { describe, expect, it } from "vitest";
import { adjustPrice, auditMenu, missingFromReading, parsePercentTenths, type AuditProduct } from "./menu-turbo";

const p = (over: Partial<AuditProduct>): AuditProduct => ({
  id: "1", name: "X-Burger", description: "Pão, carne e queijo derretido", photo_url: "f.jpg", price_cents: 2500,
  category_id: "c", active: true, has_choices: false, ...over,
});

describe("reajuste de preço em lote", () => {
  it("aplica o percentual em centavos inteiros", () => {
    expect(adjustPrice(2500, 100)).toBe(2750);
    expect(adjustPrice(1999, 55)).toBe(2109);
    expect(adjustPrice(2000, -50)).toBe(1900);
  });
  it("arredonda para cima até ,90 ou ,00", () => {
    expect(adjustPrice(2500, 100, "90")).toBe(2790);
    expect(adjustPrice(2790, 0, "90")).toBe(2790);
    expect(adjustPrice(2791, 0, "90")).toBe(2890);
    expect(adjustPrice(2701, 0, "inteiro")).toBe(2800);
    expect(adjustPrice(2800, 0, "inteiro")).toBe(2800);
  });
  it("produto de preço zero (preço pela escolha) não muda", () => {
    expect(adjustPrice(0, 100, "90")).toBe(0);
  });
  it("lê o percentual digitado", () => {
    expect(parsePercentTenths("10")).toBe(100);
    expect(parsePercentTenths("10,5%")).toBe(105);
    expect(parsePercentTenths("-5")).toBe(-50);
    expect(parsePercentTenths("0")).toBeNull();
    expect(parsePercentTenths("-60")).toBeNull();
    expect(parsePercentTenths("abc")).toBeNull();
  });
});

describe("auditoria do cardápio", () => {
  it("aponta o que falta em cada produto", () => {
    const a = auditMenu([
      p({ id: "1" }),
      p({ id: "2", name: "COCA LATA", photo_url: null, description: null }),
      p({ id: "3", name: "Coca lata", description: "Gelada" }),
      p({ id: "4", name: "Pizza", price_cents: 0, has_choices: true }),
      p({ id: "5", name: "Inativo", active: false, photo_url: null }),
    ]);
    expect(a.total).toBe(4);
    expect(a.rows.map((r) => r.product.id)).toEqual(["2", "3"]);
    expect(a.rows[0]?.issues).toEqual(["sem_foto", "sem_descricao", "repetido", "maiusculas"]);
    expect(a.rows[1]?.issues).toEqual(["repetido", "descricao_curta"]);
    expect(a.byIssue.sem_foto).toBe(1);
    expect(a.score).toBeGreaterThan(0);
    expect(a.score).toBeLessThan(100);
  });
  it("cardápio completo tira 100", () => {
    expect(auditMenu([p({})]).score).toBe(100);
  });
});

describe("atualizar cardápio", () => {
  it("lista o que estava ativo e não veio na leitura nova", () => {
    const menu = { categories: [{ name: "Lanches", products: [{ name: "x-burger", description: "", priceCents: 1, isDrink: false, groups: [], doubts: [] }] }], doubts: [] };
    const gone = missingFromReading(menu, [
      { name: "X-Burger", active: true }, { name: "X-Bacon", active: true }, { name: "X-Velho", active: false },
    ]);
    expect(gone.map((g) => g.name)).toEqual(["X-Bacon"]);
  });
});
