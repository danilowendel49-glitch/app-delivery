import { describe, expect, it } from "vitest";
import { courierMinutes, courierText, formatDistance, type CourierLocation } from "./courier-tracking";

const now = new Date("2026-12-27T23:00:00Z"); // 20:00 em Brasília
const on = (over: Partial<Extract<CourierLocation, { tracking: true }>> = {}): CourierLocation => ({
  tracking: true, lat: -17.03, lng: -48.29, updated_at: "2026-12-27T22:59:50Z",
  meters_to_address: 1200, dest_lat: -17.04, dest_lng: -48.3, other_deliveries: 0, arrived: false, ...over,
});

describe("acompanhar o entregador", () => {
  it("previsão em minutos pela distância, nunca zero", () => {
    expect(courierMinutes(0)).toBe(1);
    expect(courierMinutes(1200)).toBe(6); // 1,2 km em linha reta ≈ 1,7 km na rua a 20 km/h
    expect(courierMinutes(3000)).toBe(13);
  });

  it("distância em metros ou km com vírgula", () => {
    expect(formatDistance(4)).toBe("10 m");
    expect(formatDistance(437)).toBe("440 m");
    expect(formatDistance(1234)).toBe("1,2 km");
  });

  it("a caminho: distância e minutos, atualizado agora", () => {
    expect(courierText(on(), now)).toEqual({ title: "A 1,2 km de você, uns 6 min", detail: null, updated: "Atualizado agora", stale: false });
  });

  it("perto: chegando", () => {
    expect(courierText(on({ meters_to_address: 90 }), now).title).toBe("O entregador está chegando");
  });

  it("chegou: pede o código", () => {
    expect(courierText(on({ arrived: true }), now)).toMatchObject({ title: "O entregador chegou no seu endereço", detail: "Tenha o código de entrega em mãos." });
  });

  it("com outras entregas junto avisa sem dizer onde", () => {
    expect(courierText(on({ other_deliveries: 1 }), now).detail).toBe("Ele leva mais 1 pedido no caminho.");
    expect(courierText(on({ other_deliveries: 2 }), now).detail).toBe("Ele leva mais 2 pedidos no caminho.");
  });

  it("posição de mais de 1 minuto: mostra a hora em Brasília e avisa", () => {
    const t = courierText(on({ updated_at: "2026-12-27T22:56:00Z" }), now);
    expect(t.stale).toBe(true);
    expect(t.updated).toBe("Última posição às 19:56. Pode estar um pouco atrás.");
  });

  it("sem sinal", () => {
    expect(courierText({ tracking: false, reason: "sem_sinal" }, now).title).toBe("Sem sinal do entregador agora");
  });

  it("endereço sem ponto no mapa: só diz que está a caminho", () => {
    expect(courierText(on({ meters_to_address: null }), now).title).toBe("O entregador está a caminho");
  });
});
