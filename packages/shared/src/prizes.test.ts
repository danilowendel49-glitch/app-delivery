import { describe, expect, it } from "vitest";
import { wheelChancesBp, wheelPrizeText } from "./prizes";

describe("roleta", () => {
  it("escreve o prêmio do jeito que o cliente lê", () => {
    expect(wheelPrizeText("frete_gratis", 0)).toBe("Entrega grátis");
    expect(wheelPrizeText("valor", 500)).toBe("R$ 5,00 de desconto");
    expect(wheelPrizeText("percentual", 1000)).toBe("10% de desconto");
    expect(wheelPrizeText("percentual", 750)).toBe("7,5% de desconto");
    expect(wheelPrizeText("nada", 0)).toBe("Não foi dessa vez");
  });
  it("transforma o peso em chance", () => {
    expect(wheelChancesBp([{ id: "a", weight: 1 }, { id: "b", weight: 3 }])).toEqual({ a: 2500, b: 7500 });
  });
  it("a soma das chances dá sempre 100%", () => {
    const c = Object.values(wheelChancesBp([{ id: "a", weight: 1 }, { id: "b", weight: 1 }, { id: "c", weight: 1 }]));
    expect(c.reduce((x, y) => x + y, 0)).toBe(10000);
    expect(Math.max(...c) - Math.min(...c)).toBeLessThanOrEqual(1);
  });
  it("fatia pausada fica com chance zero e não tira a vez das outras", () => {
    expect(wheelChancesBp([{ id: "a", weight: 5, active: false }, { id: "b", weight: 2 }])).toEqual({ a: 0, b: 10000 });
    expect(wheelChancesBp([])).toEqual({});
  });
});
