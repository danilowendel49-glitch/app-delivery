import { describe, expect, it } from "vitest";
import { cashDestination, collectInstruction, formatKm, formatOnlineTime, goalPercent, routeMapView, routeStep, secondsLeft } from "./partner";

describe("app do entregador", () => {
  it("distância e tempo online", () => {
    expect(formatKm(1.8)).toBe("1,8 km");
    expect(formatKm("0.9")).toBe("0,9 km");
    expect(formatKm(12.34)).toBe("12,3 km");
    expect(formatKm(null)).toBe("—");
    expect(formatOnlineTime(45)).toBe("45 min");
    expect(formatOnlineTime(252)).toBe("4h12");
  });
  it("o que cobrar do cliente", () => {
    expect(collectInstruction("pix_online", 4490)).toBe("Pago pelo app: não cobre nada do cliente");
    expect(collectInstruction("cartao_entrega", 4490)).toBe("Cobre R$ 44,90 na maquininha");
    expect(collectInstruction("pix_loja", 4490)).toBe("Já pago à loja por Pix: não cobre nada do cliente");
    expect(collectInstruction("dinheiro_entrega", 4490, 5000)).toBe("Cobre R$ 44,90 em dinheiro. Troco para R$ 50,00: leve R$ 5,10");
    expect(collectInstruction("dinheiro_entrega", 4490, null)).toBe("Cobre R$ 44,90 em dinheiro");
  });
  it("passo da rota", () => {
    const base = { partner_at_store_at: null, partner_at_customer_at: null };
    expect(routeStep({ ...base, status: "em_preparo" })).toBe(0);
    expect(routeStep({ ...base, status: "pronto", partner_at_store_at: "x" })).toBe(1);
    expect(routeStep({ ...base, status: "coletado", partner_at_store_at: "x" })).toBe(2);
    expect(routeStep({ status: "coletado", partner_at_store_at: "x", partner_at_customer_at: "y" })).toBe(3);
    expect(routeStep({ ...base, status: "entregue" })).toBe(4);
  });
  it("meta e contagem da oferta", () => {
    expect(goalPercent(24, 30)).toBe(80);
    expect(goalPercent(40, 30)).toBe(100);
    expect(secondsLeft("2026-12-09T12:00:30Z", Date.parse("2026-12-09T12:00:00.500Z"))).toBe(30);
    expect(secondsLeft("2026-12-09T12:00:30Z", Date.parse("2026-12-09T12:01:00Z"))).toBe(0);
  });
});

describe("maquininha e destino do dinheiro", () => {
  it("diz a forma da maquininha quando o cliente escolheu", () => {
    expect(collectInstruction("cartao_entrega", 3100, null, "debito")).toMatch(/^Cobre R\$\s31,00 na maquininha no débito$/);
    expect(collectInstruction("cartao_entrega", 3100)).toMatch(/^Cobre R\$\s31,00 na maquininha$/);
  });
  it("diz com quem fica o dinheiro", () => {
    expect(cashDestination("dinheiro_entrega", "operacao")).toMatch(/franqueado/);
    expect(cashDestination("dinheiro_entrega", "loja")).toMatch(/loja/);
    expect(cashDestination("cartao_entrega", "operacao")).toBeNull();
  });
});

describe("mapa da rota do entregador", () => {
  const store = { lat: -17.03, lng: -48.3 }, dest = { lat: -17.04, lng: -48.3 }, here = { lat: -17.03, lng: -48.31 };
  it("até coletar mostra a loja; depois, o cliente", () => {
    expect(routeMapView(0, { here, store, dest }).targetKind).toBe("loja");
    expect(routeMapView(1, { here, store, dest }).target).toEqual(store);
    expect(routeMapView(2, { here, store, dest }).target).toEqual(dest);
  });
  it("localização ao vivo do cliente vale no lugar do endereço", () => {
    const live = { lat: -17.05, lng: -48.3 };
    expect(routeMapView(3, { here, store, dest, live }).target).toEqual(live);
    expect(routeMapView(0, { here, store, dest, live }).target).toEqual(store);
  });
  it("calcula a distância e aguenta ponto faltando", () => {
    const m = routeMapView(2, { here: store, dest }).meters!;
    expect(m).toBeGreaterThan(1050);
    expect(m).toBeLessThan(1170);
    expect(routeMapView(2, { here, store }).target).toBeNull();
    expect(routeMapView(2, { dest }).meters).toBeNull();
  });
});
