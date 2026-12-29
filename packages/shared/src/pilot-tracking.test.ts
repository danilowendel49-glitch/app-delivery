import { describe, expect, it } from "vitest";
import { pilotMinutes, pilotText, type PilotLocation } from "./pilot-tracking";

const now = new Date("2026-12-29T18:00:00Z"); // 15:00 em Brasília
const on = (over: Partial<Extract<PilotLocation, { tracking: true }>> = {}): PilotLocation => ({
  tracking: true, heading: "embarque", lat: -17.03, lng: -48.29, updated_at: "2026-12-29T17:59:50Z",
  target_lat: -17.04, target_lng: -48.3, meters: 1200, stops_left: 0, arrived: false, ...over,
});

describe("piloto no mapa", () => {
  it("usa a mesma conta do preço (1,3 e 25 km/h) e nunca mostra zero", () => {
    expect(pilotMinutes(0)).toBe(1);
    expect(pilotMinutes(1200)).toBe(4);
    expect(pilotMinutes(1200, 2)).toBe(10);
  });
  it("indo buscar: minutos e distância", () => {
    expect(pilotText(on(), now)).toEqual({ title: "O piloto chega em uns 4 min", detail: "Está a 1,2 km de você.", updated: "Atualizado agora", stale: false });
    expect(pilotText(on({ meters: 90 }), now).title).toBe("O piloto está chegando");
    expect(pilotText(on({ arrived: true }), now)).toMatchObject({ title: "O piloto chegou", detail: "Confira a placa e mostre o PIN de embarque." });
  });
  it("em viagem: hora de chegada em Brasília e paradas que faltam", () => {
    expect(pilotText(on({ heading: "destino" }), now)).toMatchObject({ title: "Chegada por volta das 15:04", detail: "Faltam 1,2 km, uns 4 min." });
    expect(pilotText(on({ heading: "parada", stops_left: 1 }), now).detail).toBe("Faltam 1,2 km, uns 7 min, com 1 parada antes.");
    expect(pilotText(on({ heading: "destino", meters: 80 }), now).title).toBe("Você está chegando");
  });
  it("sinal velho ou sem sinal avisa", () => {
    expect(pilotText(on({ updated_at: "2026-12-29T17:55:00Z" }), now)).toMatchObject({ stale: true, updated: "Última posição às 14:55. Pode estar um pouco atrás." });
    expect(pilotText({ tracking: false, reason: "sem_sinal" }, now).title).toBe("Sem sinal do piloto agora");
    expect(pilotText({ tracking: false, reason: "sem_sinal", arrived: true }, now).title).toBe("O piloto chegou");
    expect(pilotText({ tracking: false, reason: "sem_corrida" }, now).title).toBe("");
  });
});
