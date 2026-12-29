import { describe, expect, it } from "vitest";
import { payoutDueTitle, payoutPeriodClosed, todayInSaoPaulo } from "./payout-period";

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
  it("título do total acompanha o dia de pagar", () => {
    const row = { due: "2026-12-28", open: 2, settled: 1 };
    expect(payoutDueTitle(row, new Date("2026-12-27T15:00:00Z"))).toEqual({ text: "A pagar na segunda, 28/12", late: false });
    // 01:30 UTC de terça ainda é segunda à noite em São Paulo
    expect(payoutDueTitle(row, new Date("2026-12-29T01:30:00Z"))).toEqual({ text: "A pagar hoje, segunda, 28/12", late: false });
    expect(payoutDueTitle(row, new Date("2026-12-29T15:00:00Z"))).toEqual({ text: "Atrasado, era para segunda, 28/12", late: true });
  });
  it("semana toda paga ou sem movimento não aparece como a pagar", () => {
    const late = new Date("2026-12-29T15:00:00Z");
    expect(payoutDueTitle({ due: "2026-12-28", open: 0, settled: 3 }, late)).toEqual({ text: "Tudo pago nesta semana", late: false });
    expect(payoutDueTitle({ due: "2026-12-28", open: 0, settled: 0 }, late)).toEqual({ text: "Nada a pagar nesta semana", late: false });
  });
});
