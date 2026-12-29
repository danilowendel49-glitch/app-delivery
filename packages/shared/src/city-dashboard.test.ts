import { describe, expect, it } from "vitest";
import { cityInsights, dashPointLabel, dashTrend, heatPeak, type InsightInput } from "./city-dashboard";

const brl = (c: number) => `R$ ${(c / 100).toFixed(2).replace(".", ",")}`;
const zeroHeat = () => Array.from({ length: 7 }, () => Array<number>(24).fill(0));
const base = (o: Partial<InsightInput> = {}): InsightInput => ({
  soldCents: 100000, prevSoldCents: 100000, cancelled: 0, orders: 40, topCanceller: null,
  avgAcceptMin: 2, avgDeliveryMin: 30, partnersOnline: 3, partnersFree: 2, partnersTotal: 5,
  storesOpen: 6, storesTotal: 7, liveOpen: 0, oldestOpenMin: null, ratingLow: 0,
  customersTotal: 20, customersNew: 2, heat: zeroHeat(), nowHour: 15, nowDay: 0, brl, ...o,
});

describe("dashTrend", () => {
  it("compara com o período anterior em % inteiro", () => {
    expect(dashTrend(150, 100)).toEqual({ pct: 50, dir: "up", text: "+50%" });
    expect(dashTrend(75, 100)).toEqual({ pct: -25, dir: "down", text: "−25%" });
    expect(dashTrend(100, 100).dir).toBe("flat");
    expect(dashTrend(33890, 2990).text).toBe("11x");
  });
  it("sem base anterior não inventa porcentagem", () => {
    expect(dashTrend(10, 0)).toEqual({ pct: null, dir: "new", text: "novo" });
    expect(dashTrend(0, 0).dir).toBe("none");
  });
});

describe("dashPointLabel", () => {
  it("nomeia hora, dia da semana, dia do mês e mês", () => {
    expect(dashPointLabel("2026-12-22T19:00", "hoje")).toEqual({ axis: "19h", tip: "19h às 20h" });
    expect(dashPointLabel("2026-12-22T00:00", "7d")).toEqual({ axis: "Ter", tip: "Ter, 22/12" });
    expect(dashPointLabel("2026-12-05T00:00", "mes")).toEqual({ axis: "5", tip: "Sáb, 05/12" });
    expect(dashPointLabel("2026-03-01T00:00", "ano")).toEqual({ axis: "Mar", tip: "Mar de 2026" });
  });
});

describe("heatPeak", () => {
  it("acha o dia e a hora com mais pedidos", () => {
    const h = zeroHeat(); h[4]![20] = 9; h[5]![21] = 7;
    expect(heatPeak(h)).toEqual({ day: 4, hour: 20, orders: 9 });
    expect(heatPeak(zeroHeat())).toBeNull();
  });
});

describe("cityInsights", () => {
  it("sem nada fora do normal, diz que está tudo em dia", () => {
    const r = cityInsights(base());
    expect(r).toHaveLength(1);
    expect(r[0]!.id).toBe("tudo-certo");
  });
  it("pedido aberto há muito tempo aparece em horas, não em minutos", () => {
    expect(cityInsights(base({ liveOpen: 1, oldestOpenMin: 1010 })).find((x) => x.id === "pedido-antigo")!.title).toBe("Tem pedido aberto há 16h50");
    expect(cityInsights(base({ liveOpen: 1, oldestOpenMin: 55 })).find((x) => x.id === "pedido-antigo")!.title).toBe("Tem pedido aberto há 55 min");
  });
  it("pedido aberto sem entregador vem primeiro", () => {
    const r = cityInsights(base({ liveOpen: 2, partnersOnline: 0, avgAcceptMin: 5, ratingLow: 1 }));
    expect(r[0]!.id).toBe("sem-entregador");
    expect(r[0]!.tone).toBe("bad");
    expect(r.map((x) => x.id)).toContain("aceite-lento");
  });
  it("cancelamento acima de 5% cita a loja que mais cancelou", () => {
    const r = cityInsights(base({ orders: 18, cancelled: 2, topCanceller: { name: "Açaí do Cerrado", cents: 3990 } }));
    const c = r.find((x) => x.id === "cancelamento")!;
    expect(c.title).toBe("10% dos pedidos cancelados");
    expect(c.text).toContain("Açaí do Cerrado");
    expect(c.text).toContain("R$ 39,90");
  });
  it("avisa do pico que chega nas próximas 3 horas com poucos entregadores", () => {
    const heat = zeroHeat(); heat[0]![19] = 12; heat[0]![20] = 8;
    const r = cityInsights(base({ heat, nowHour: 17, nowDay: 0, partnersOnline: 1 }));
    const p = r.find((x) => x.id === "pico-chegando")!;
    expect(p.title).toBe("Pico às 19h e 1 entregador online");
    expect(p.href).toBe("/cidade/pico");
    // com gente suficiente, não avisa
    expect(cityInsights(base({ heat, nowHour: 17, partnersOnline: 4 })).some((x) => x.id === "pico-chegando")).toBe(false);
  });
  it("vendas caindo pedem promoção e subindo viram boa notícia", () => {
    expect(cityInsights(base({ soldCents: 70000 })).find((x) => x.id === "vendas-caindo")?.href).toBe("/cidade/marketing");
    expect(cityInsights(base({ soldCents: 130000 })).find((x) => x.id === "vendas-subindo")?.tone).toBe("good");
  });
  it("mostra no máximo 4, do mais urgente para o mais tranquilo", () => {
    const r = cityInsights(base({ liveOpen: 1, partnersOnline: 0, oldestOpenMin: 60, avgAcceptMin: 6, avgDeliveryMin: 55,
      ratingLow: 3, orders: 10, cancelled: 3, soldCents: 130000 }));
    expect(r).toHaveLength(4);
    expect(r.map((x) => x.id)).toEqual(["sem-entregador", "pedido-antigo", "cancelamento", "aceite-lento"]);
  });
});
