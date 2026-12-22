import { describe, expect, it } from "vitest";
import { billAlertText, billState, billSummary, billTotals, groupSettlement, monthGrid, shiftMonth, type Bill } from "./bills";

const bill = (p: Partial<Bill>): Bill => ({
  id: "x", description: "Conta", category: "outros", source: "outro", amount_cents: 1000, due_date: "2026-12-22",
  repeat_monthly: false, note: null, paid_at: null, canceled_at: null, ...p,
});

describe("contas a pagar", () => {
  it("classifica cada conta pelo vencimento", () => {
    expect(billState(bill({ due_date: "2026-12-20" }), "2026-12-22")).toBe("vencida");
    expect(billState(bill({ due_date: "2026-12-22" }), "2026-12-22")).toBe("hoje");
    expect(billState(bill({ due_date: "2026-12-29" }), "2026-12-22")).toBe("semana");
    expect(billState(bill({ due_date: "2026-12-30" }), "2026-12-22")).toBe("futura");
    expect(billState(bill({ due_date: "2026-12-20", paid_at: "2026-12-20T10:00:00Z" }), "2026-12-22")).toBe("paga");
  });
  it("soma os cartões do topo em centavos, sem as canceladas", () => {
    const s = billSummary([
      bill({ due_date: "2026-12-20", amount_cents: 5000 }),
      bill({ due_date: "2026-12-22", amount_cents: 1500 }),
      bill({ due_date: "2026-12-05", amount_cents: 2000, paid_at: "2026-12-05T10:00:00Z" }),
      bill({ due_date: "2026-12-10", amount_cents: 9999, canceled_at: "2026-12-01T10:00:00Z" }),
    ], "2026-12-22", "2026-12");
    expect(s).toMatchObject({ overdue: 1, overdueCents: 5000, today: 1, todayCents: 1500, paidMonthCents: 2000, openMonthCents: 6500 });
  });
  it("soma por conta de origem", () => {
    const t = billTotals([
      bill({ source: "stone", amount_cents: 3000 }), bill({ source: "stone", amount_cents: 1000, paid_at: "x" }), bill({ source: "mercado_pago", amount_cents: 500 }),
    ], "2026-12", "source");
    expect(t[0]).toMatchObject({ label: "Stone", paid: 1000, open: 3000, total: 4000 });
    expect(t[1]?.label).toBe("Mercado Pago");
  });
  it("monta o calendário do mês de domingo a sábado", () => {
    const g = monthGrid("2027-02");
    expect(g[0]?.slice(0, 2)).toEqual([null, "2027-02-01"]);
    expect(g.flat().filter(Boolean)).toHaveLength(28);
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
  });
  it("avisa no topo só quando há conta perto de vencer", () => {
    expect(billAlertText(null)).toBeNull();
    expect(billAlertText({ overdue: 0, today: 0, next7: 0 })).toBeNull();
    expect(billAlertText({ overdue: 2, today: 1, next7: 3 })).toBe("2 contas vencidas e 1 vence hoje");
    expect(billAlertText({ overdue: 0, today: 0, next7: 1 })).toBe("1 conta vence nos próximos 7 dias");
  });
});

describe("lojas pagas juntas", () => {
  it("desconta a dívida de uma loja do que as outras recebem", () => {
    expect(groupSettlement([{ amount_cents: 50000 }, { amount_cents: -15000 }])).toEqual({ net: 35000, pay: 35000, charge: 0 });
    expect(groupSettlement([{ amount_cents: 5000 }, { amount_cents: -15000 }])).toEqual({ net: -10000, pay: 0, charge: 10000 });
  });
});
