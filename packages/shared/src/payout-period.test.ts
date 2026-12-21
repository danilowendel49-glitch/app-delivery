import { describe, expect, it } from "vitest";
import { payoutPeriodClosed, todayInSaoPaulo } from "./payout-period";

describe("período de repasse", () => {
  it("usa o dia de São Paulo, não o de Londres", () => {
    // 01:30 UTC de segunda ainda é domingo, 22:30, em São Paulo
    expect(todayInSaoPaulo(new Date("2026-12-21T01:30:00Z"))).toBe("2026-12-20");
  });
  it("no último dia do período ainda não dá para pagar", () => {
    expect(payoutPeriodClosed("2026-12-20", new Date("2026-12-20T15:00:00Z"))).toBe(false);
  });
  it("no dia seguinte ao fim do período já pode pagar", () => {
    expect(payoutPeriodClosed("2026-12-20", new Date("2026-12-21T15:00:00Z"))).toBe(true);
  });
  it("período que termina no futuro continua aberto", () => {
    expect(payoutPeriodClosed("2026-12-31", new Date("2026-12-21T15:00:00Z"))).toBe(false);
  });
});
