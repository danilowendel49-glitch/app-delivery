import { describe, expect, it } from "vitest";
import { peakActionsText, peakLatePercent, peakTips, type PeakSummary } from "./peak-report";

const base: PeakSummary = {
  orders: 40, delivered: 36, late: 0, cancelled: 1, avg_minutes: 31, sales_cents: 180000, partners: 9,
  parcels: 4, rides: 3, rides_cancelled: 0, late_stores: [], cancel_reasons: [], actions: {},
};

describe("resumo do pico", () => {
  it("calcula a parte atrasada sem dividir por zero", () => {
    expect(peakLatePercent({ delivered: 0, late: 0 })).toBe(0);
    expect(peakLatePercent({ delivered: 36, late: 9 })).toBe(25);
  });

  it("descreve o que o gestor fez", () => {
    expect(peakActionsText({ bonus_pico_ligado: 1, chamar_entregadores: 2 })).toEqual([
      "Ligou o bônus na hora 1 vez", "Chamou os entregadores desligados 2 vezes",
    ]);
    expect(peakActionsText({})).toEqual([]);
  });

  it("pico tranquilo e com horário cadastrado não traz dica", () => {
    expect(peakTips(base, { hadWindow: true })).toEqual([]);
  });

  it("com muitos atrasos sugere bônus, chamar entregadores e falar com a loja", () => {
    const tips = peakTips({ ...base, late: 12, late_stores: [{ name: "Burger da Praça", late: 7 }] }, { hadWindow: false });
    expect(tips).toHaveLength(4);
    expect(tips[0]).toMatch(/horário cadastrado/);
    expect(tips[3]).toMatch(/Burger da Praça teve 7 atrasos/);
  });

  it("não repete a dica do bônus se ele já foi ligado", () => {
    const tips = peakTips({ ...base, late: 12, actions: { bonus_pico_ligado: 1, chamar_entregadores: 1 } }, { hadWindow: true });
    expect(tips).toEqual([]);
  });
});
