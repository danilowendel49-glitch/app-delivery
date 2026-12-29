import { describe, expect, it } from "vitest";
import { promoDayEnd, promoEnded, promoEndText, promoInputToIso, promoIsoToInput } from "./promo-end";

const now = new Date("2026-12-29T18:00:00Z"); // 15:00 em Brasília

describe("hora de acabar da oferta", () => {
  it("sem hora marcada não há relógio", () => {
    expect(promoEndText(null, now)).toBeNull();
    expect(promoEndText("2026-12-29T17:59:00Z", now)).toBeNull();
    expect(promoEnded(null, now)).toBe(false);
    expect(promoEnded("2026-12-29T18:00:00Z", now)).toBe(true);
  });
  it("mostra a hora real, no fuso de Brasília", () => {
    expect(promoEndText("2026-12-29T18:44:10Z", now)).toBe("Acaba em 45 min");
    expect(promoEndText("2026-12-30T01:00:00Z", now)).toBe("Até 22:00");
    expect(promoEndText("2026-12-30T15:00:00Z", now)).toBe("Até amanhã, 12:00");
    expect(promoEndText("2027-01-05T15:00:00Z", now)).toBe("Até 05/01");
  });
  it("escolhas prontas e campo do painel", () => {
    expect(promoDayEnd(0, now)).toBe("2026-12-30T02:59:00.000Z");
    expect(promoDayEnd(1, new Date("2026-12-30T02:00:00Z"))).toBe("2026-12-31T02:59:00.000Z"); // 23h do dia 29 em Brasília
    expect(promoInputToIso("2026-12-30T22:00")).toBe("2026-12-31T01:00:00.000Z");
    expect(promoIsoToInput("2026-12-31T01:00:00.000Z")).toBe("2026-12-30T22:00");
    expect(promoInputToIso("")).toBeNull();
    expect(promoIsoToInput(null)).toBe("");
  });
});
