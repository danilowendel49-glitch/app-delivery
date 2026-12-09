import { describe, expect, it } from "vitest";
import { describeGroupRule, endOfTodayISO, priceItem, startingPriceCents, type MenuOptionGroup } from "./menu";

const bebida: MenuOptionGroup = {
  id: "g1", name: "Bebida", min: 1, max: 1, required: true, pricing: "soma",
  options: [{ id: "coca", name: "Coca lata", priceCents: 0 }, { id: "suco", name: "Suco", priceCents: 300 }],
};
const adicionais: MenuOptionGroup = {
  id: "g2", name: "Adicionais", min: 0, max: 3, required: false, pricing: "soma",
  options: [{ id: "bacon", name: "Bacon", priceCents: 400 }, { id: "ovo", name: "Ovo", priceCents: 250, active: false }],
};
const sabores = (pricing: "maior" | "media"): MenuOptionGroup => ({
  id: "g3", name: "Sabores", min: 1, max: 2, required: true, pricing,
  options: [{ id: "mussa", name: "Muçarela", priceCents: 4000 }, { id: "camarao", name: "Camarão", priceCents: 6500 }],
});

describe("preço do item com complementos", () => {
  it("soma o preço base e os adicionais", () => {
    const r = priceItem({ priceCents: 3490, groups: [bebida, adicionais] }, { g1: ["suco"], g2: ["bacon", "bacon"] }, 2);
    expect(r.errors).toEqual([]);
    expect(r.unitCents).toBe(3490 + 300 + 800);
    expect(r.totalCents).toBe((3490 + 1100) * 2);
  });

  it("cobra o obrigatório que faltou", () => {
    const r = priceItem({ priceCents: 3490, groups: [bebida] }, {});
    expect(r.errors).toEqual(['Escolha uma opção em "Bebida"']);
  });

  it("não deixa passar do máximo nem escolher opção desligada", () => {
    const r = priceItem({ priceCents: 0, groups: [adicionais] }, { g2: ["bacon", "bacon", "bacon", "bacon", "ovo"] });
    expect(r.errors).toContain('Escolha no máximo 3 em "Adicionais"');
    expect(r.errors).toContain('Opção indisponível em "Adicionais"');
  });

  it("pizza meio a meio pelo maior preço", () => {
    const r = priceItem({ priceCents: 0, groups: [sabores("maior")] }, { g3: ["mussa", "camarao"] });
    expect(r.unitCents).toBe(6500);
  });

  it("pizza meio a meio pela média, arredondando o centavo para cima", () => {
    expect(priceItem({ priceCents: 0, groups: [sabores("media")] }, { g3: ["mussa", "camarao"] }).unitCents).toBe(5250);
    const g = { ...sabores("media"), options: [{ id: "a", name: "A", priceCents: 1000 }, { id: "b", name: "B", priceCents: 1001 }] };
    expect(priceItem({ priceCents: 0, groups: [g] }, { g3: ["a", "b"] }).unitCents).toBe(1001);
  });

  it("explica a regra do grupo para o lojista", () => {
    expect(describeGroupRule({ min: 1, max: 1, required: true })).toBe("Escolha 1 · obrigatório");
    expect(describeGroupRule({ min: 0, max: 3, required: false })).toBe("Até 3 · opcional");
    expect(describeGroupRule({ min: 2, max: 4, required: true })).toBe("De 2 a 4 · obrigatório");
  });
});

describe("esgotado hoje", () => {
  it("volta à meia-noite de Brasília", () => {
    expect(endOfTodayISO(new Date("2026-12-09T02:30:00Z"))).toBe("2026-12-09T02:59:59.000Z"); // 23:30 do dia 8
    expect(endOfTodayISO(new Date("2026-12-09T15:00:00Z"))).toBe("2026-12-10T02:59:59.000Z");
  });
});

describe("preço a partir de", () => {
  it("pizza com preço só nos sabores mostra o sabor mais barato", () => {
    expect(startingPriceCents({ priceCents: 0, groups: [sabores("maior")] })).toBe(4000);
  });
  it("adicional opcional não entra; bebida obrigatória entra pela mais barata", () => {
    expect(startingPriceCents({ priceCents: 3490, groups: [bebida, adicionais] })).toBe(3490);
    const bebidaPaga = { ...bebida, options: [{ id: "a", name: "A", priceCents: 500 }, { id: "b", name: "B", priceCents: 300 }] };
    expect(startingPriceCents({ priceCents: 1000, groups: [bebidaPaga] })).toBe(1300);
  });
});
