import { describe, expect, it } from "vitest";
import {
  WHEEL_PRESET, wheelChanceTotal, wheelLabelPlacement, wheelColors, wheelCostPerSpinCents, wheelPrizeText, wheelShortText, wheelSlicePath, wheelStopRotation,
} from "./prizes";

describe("roleta", () => {
  it("escreve o prêmio do jeito que o cliente lê", () => {
    expect(wheelPrizeText("frete_gratis", 0)).toBe("Entrega grátis");
    expect(wheelPrizeText("valor", 500)).toBe("R$ 5,00 de desconto");
    expect(wheelPrizeText("percentual", 1000)).toBe("10% de desconto");
    expect(wheelPrizeText("percentual", 750)).toBe("7,5% de desconto");
    expect(wheelPrizeText("nada", 0)).toBe("Não foi dessa vez");
    expect(wheelShortText("valor", 300)).toBe("R$ 3 off");
    expect(wheelShortText("valor", 250)).toBe("R$ 2,50 off");
  });

  it("a roleta pronta soma 100%", () => {
    expect(wheelChanceTotal(WHEEL_PRESET)).toBe(10000);
  });

  it("fatia pausada não entra na soma", () => {
    expect(wheelChanceTotal([{ weight: 6000 }, { weight: 4000 }, { weight: 3000, active: false }])).toBe(10000);
  });

  it("calcula quanto um giro custa em média", () => {
    const avg = { subtotal_cents: 4000, delivery_fee_cents: 600 };
    // 30% entrega (600) + 30% R$ 3 + 15% R$ 5 + 5% de 10% de R$ 40 (400, teto 1000) + 20% nada
    // = 180 + 90 + 75 + 20 = 365
    expect(wheelCostPerSpinCents(WHEEL_PRESET, avg)).toBe(365);
    expect(wheelCostPerSpinCents([{ kind: "percentual", value: 5000, weight: 10000, max_discount_cents: 1000 }], avg)).toBe(1000);
    expect(wheelCostPerSpinCents([{ kind: "valor", value: 9000, weight: 10000, max_discount_cents: null }], avg)).toBe(4000);
    expect(wheelCostPerSpinCents([], avg)).toBe(0);
  });

  it("a roda para com o meio da fatia sorteada embaixo do ponteiro", () => {
    for (const count of [2, 5, 8, 12]) {
      for (let i = 0; i < count; i++) {
        const deg = wheelStopRotation(i, count, 0);
        // depois de girar, o ponteiro (alto, 0 grau) aponta para o ângulo (360 - giro) da roda
        const under = ((360 - (deg % 360)) % 360);
        const slice = 360 / count;
        expect(under).toBeGreaterThanOrEqual(i * slice);
        expect(under).toBeLessThan((i + 1) * slice);
        expect(deg).toBeGreaterThanOrEqual(5 * 360);
      }
    }
  });

  it("o próximo giro continua de onde a roda parou, sempre para a frente", () => {
    const first = wheelStopRotation(3, 5, 0);
    const second = wheelStopRotation(0, 5, first);
    expect(second).toBeGreaterThan(first + 4 * 360);
  });

  it("o nome da fatia nunca fica de cabeça para baixo", () => {
    expect(wheelLabelPlacement(0, 4, 100)).toEqual({ x: 142.43, y: 57.57, angle: -45 });
    for (let i = 0; i < 12; i++) {
      const { angle } = wheelLabelPlacement(i, 12, 100);
      expect(angle).toBeGreaterThanOrEqual(-90);
      expect(angle).toBeLessThanOrEqual(90);
    }
  });

  it("desenha as fatias e dá cor cinza para 'Não foi dessa vez'", () => {
    expect(wheelSlicePath(0, 4, 100)).toBe("M 100 100 L 100 0 A 100 100 0 0 1 200 100 Z");
    expect(wheelColors(["valor", "nada", "valor"])).toEqual(["#E8461A", "#D4D4D8", "#F59E0B"]);
  });
});
