import { describe, expect, it } from "vitest";
import { STORE_ALERT_REPEAT_SECONDS, storeAlertLevel, storeAlertText } from "./store-alert";

describe("aviso de pedido novo para a loja", () => {
  it("repete a cada 15 segundos", () => {
    expect(STORE_ALERT_REPEAT_SECONDS).toBe(15);
  });
  it("sobe de nível em 1, 2 e 3 minutos", () => {
    expect([0, 59, 60, 119, 120, 179, 180, 600].map(storeAlertLevel)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
    expect(storeAlertLevel(Number.NaN)).toBe(0);
    expect(storeAlertLevel(-5)).toBe(0);
  });
  it("diz à loja o que está acontecendo", () => {
    expect(storeAlertText(10)).toBe("Pedido novo: aceite ou recuse");
    expect(storeAlertText(200)).toBe("Mais de 3 minutos: a central foi avisada");
  });
});
