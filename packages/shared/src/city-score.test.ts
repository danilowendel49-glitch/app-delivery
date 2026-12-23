import { describe, expect, it } from "vitest";
import { cancelPct, checklistProgress, cityHealth, cityPeriodRange, goalPace, growthPct, ordersPerThousand, type CityMetrics } from "./city-score";

const good: CityMetrics = {
  orders: 200, prev_orders: 180, sold_cents: 800000, prev_sold_cents: 700000,
  cancelled: 4, customers: 100, repeat_customers: 40, avg_delivery_min: 35, rating: 4.8,
};

describe("saúde da cidade", () => {
  it("cidade redonda tira 100 e não tem motivo", () => {
    expect(cityHealth(good)).toEqual({ score: 100, label: "Boa", tone: "ok", reasons: [] });
  });
  it("poucos pedidos ainda não tem nota", () => {
    expect(cityHealth({ ...good, orders: 9 }).score).toBeNull();
  });
  it("cancelamento de 15% ou mais perde os 25 pontos e diz o motivo", () => {
    const h = cityHealth({ ...good, cancelled: 40 }); // 40 / 240 = 16,7%
    expect(h.score).toBe(75);
    expect(h.reasons[0]).toContain("16,7%");
  });
  it("tudo ruim cai para precisa de cuidado", () => {
    const h = cityHealth({ ...good, cancelled: 50, avg_delivery_min: 80, rating: 3.2, repeat_customers: 0, sold_cents: 500000 }, { pace: 50 });
    expect(h.score).toBe(0);
    expect(h.tone).toBe("bad");
    expect(h.reasons).toHaveLength(6);
  });
  it("sem avaliação e sem tempo, a parte fica no meio", () => {
    expect(cityHealth({ ...good, rating: null, avg_delivery_min: null }).score).toBe(80);
  });
  it("meta atrasada tira ponto", () => {
    expect(cityHealth(good, { pace: 80 }).score).toBe(95);
  });
});

describe("números da cidade", () => {
  it("crescimento e cancelamento", () => {
    expect(growthPct(120, 100)).toBe(20);
    expect(growthPct(80, 100)).toBe(-20);
    expect(growthPct(10, 0)).toBeNull();
    expect(cancelPct({ orders: 95, cancelled: 5 })).toBe(5);
    expect(cancelPct({ orders: 0, cancelled: 0 })).toBe(0);
  });
  it("pedidos por mil habitantes em 30 dias", () => {
    expect(ordersPerThousand(140, 14000, 30)).toBe(10);
    expect(ordersPerThousand(70, 14000, 15)).toBe(10);
    expect(ordersPerThousand(70, null, 30)).toBeNull();
  });
  it("meta do mês: feito, ritmo e previsão (centavos inteiros)", () => {
    // dia 10 de um mês de 30 dias, meta R$ 30.000, vendeu R$ 8.000
    expect(goalPace(800000, 3000000, new Date(2026, 10, 10))).toEqual({ pct: 27, pace: 80, projected_cents: 2400000 });
    expect(goalPace(800000, null, new Date(2026, 10, 10))).toBeNull();
  });
  it("períodos prontos", () => {
    const d = new Date(2026, 11, 22);
    expect(cityPeriodRange("7d", d)).toEqual({ from: "2026-12-16", to: "2026-12-22" });
    expect(cityPeriodRange("mes", d)).toEqual({ from: "2026-12-01", to: "2026-12-22" });
    expect(cityPeriodRange("mes_passado", d)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(cityPeriodRange("ano", new Date(2027, 0, 3))).toEqual({ from: "2027-01-01", to: "2027-01-03" });
    expect(cityPeriodRange("mes_passado", new Date(2027, 0, 3))).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  });
  it("passos para abrir", () => {
    expect(checklistProgress([{ done: true }, { done: false }, { done: true }, { done: true }])).toBe(75);
    expect(checklistProgress([])).toBe(0);
  });
});
