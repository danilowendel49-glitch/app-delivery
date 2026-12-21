import { describe, expect, it } from "vitest";
import { couponDiscountCents } from "./coupon";
import { formatBRL } from "./money";
import { PROMO_TEMPLATES, isValidCouponCode, promoCode, promoValidTo, promoValueText } from "./promo-templates";

describe("promoções prontas da loja", () => {
  it("cada modelo vira um cupom válido", () => {
    for (const t of PROMO_TEMPLATES) {
      expect(["valor", "percentual", "frete_gratis"]).toContain(t.type);
      if (t.type === "percentual") expect(t.value > 0 && t.value <= 10000).toBe(true);
      if (t.type === "valor") expect(Number.isInteger(t.value) && t.value > 0).toBe(true);
      if (t.type === "frete_gratis") expect(t.value).toBe(0);
      expect(isValidCouponCode(promoCode("Burger da Praça (teste)", t.codeSuffix))).toBe(true);
    }
    expect(new Set(PROMO_TEMPLATES.map((t) => t.key)).size).toBe(PROMO_TEMPLATES.length);
  });
  it("o desconto em reais nunca passa do pedido", () => {
    const fds = PROMO_TEMPLATES.find((t) => t.key === "fds15")!;
    expect(couponDiscountCents({ type: fds.type, value: fds.value, maxDiscountCents: fds.rules.max_discount_cents }, 20000, 600)).toBe(2000);
    expect(couponDiscountCents({ type: "valor", value: 1000 }, 800, 600)).toBe(800);
  });
  it("código sem acento e sem espaço", () => {
    expect(promoCode("Açaí do Cerrado (teste)", "HOJE")).toBe("ACAIHOJE");
    expect(promoCode("Burger da Praça", "BEMVINDO")).toBe("BURGERBEMVINDO");
    expect(promoCode("X", "FRETE")).toBe("LOJAFRETE");
    expect(promoCode("Pizzaria Muito Grande Nome Comprido", "FRETEHOJE").length).toBeLessThanOrEqual(20);
  });
  it("prazo no fuso de Brasília", () => {
    const seg = new Date("2026-12-21T16:00:00Z"); // segunda 13h
    expect(promoValidTo("hoje", seg)).toBe("2026-12-22T02:59:59.000Z");
    expect(promoValidTo("fim_de_semana", seg)).toBe("2026-12-28T02:59:59.000Z"); // domingo 27/12
    expect(promoValidTo("fim_de_semana", new Date("2026-12-27T15:00:00Z"))).toBe("2026-12-28T02:59:59.000Z"); // domingo é até hoje
    expect(promoValidTo("7_dias", seg)).toBe("2026-12-28T02:59:59.000Z");
    expect(promoValidTo("sem_prazo", seg)).toBeNull();
  });
  it("texto do valor", () => {
    expect(promoValueText({ type: "percentual", value: 1500 }, formatBRL)).toBe("15%");
    expect(promoValueText({ type: "frete_gratis", value: 0 }, formatBRL)).toBe("Frete grátis");
    expect(promoValueText({ type: "valor", value: 500 }, formatBRL)).toMatch(/5,00/);
  });
});
