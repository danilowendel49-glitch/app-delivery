import { describe, expect, it } from "vitest";
import { couponDiscountCents } from "./coupon";
import { formatBRL } from "./money";
import { PROMO_TEMPLATES, blankStoreCoupon, couponDraftFromTemplate, isValidCouponCode, promoCode, promoValidTo, promoValueText, storeCouponError, storeCouponRow, storeCouponRules, storeCouponRulesText } from "./promo-templates";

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

describe("cupom da loja em edição (celular e computador)", () => {
  const now = new Date("2026-12-21T16:00:00Z");
  it("modelo pronto vira rascunho editável com o mesmo desconto", () => {
    const t = PROMO_TEMPLATES.find((x) => x.key === "primeiro")!;
    const d = couponDraftFromTemplate(t, "Burger da Praça", now);
    expect(d).toMatchObject({ code: "BURGERBEMVINDO", title: t.title, type: "percentual", value: 1000, usage_limit: null, active: true });
    expect(d.rules).toEqual(t.rules);
    expect(d.rules).not.toBe(t.rules); // editar o rascunho não muda o modelo
    expect(d.valid_to).toBe(promoValidTo("30_dias", now));
    expect(storeCouponError(d)).toBeNull();
  });
  it("confere código, valor e horário", () => {
    const ok = blankStoreCoupon();
    expect(storeCouponError({ ...ok, code: "AB" })).toMatch(/3 a 20/);
    expect(storeCouponError({ ...ok, code: "TESTE10", value: 0 })).toMatch(/valor/);
    expect(storeCouponError({ ...ok, code: "TESTE10", value: 10.5 })).toMatch(/valor/);
    expect(storeCouponError({ ...ok, code: "TESTE10", value: 10001 })).toMatch(/100%/);
    expect(storeCouponError({ ...ok, code: "FRETE", type: "frete_gratis", value: 0 })).toBeNull();
    expect(storeCouponError({ ...ok, code: "NOITE", rules: { from_time: "18:00" } })).toMatch(/horário/);
  });
  it("grava só as regras que valem e nunca segmento no cupom da loja", () => {
    const rules = storeCouponRules({ min_order_cents: 3000, max_discount_cents: 900, first_order_only: false, per_customer_limit: null, show_in_app: true,
      payment_methods: [], order_types: ["entrega", "retirada"], segment_ids: ["x"], weekdays: [5, 6], from_time: "18:00", to_time: "23:00" }, "valor");
    expect(rules).toEqual({ min_order_cents: 3000, show_in_app: true, weekdays: [5, 6], from_time: "18:00", to_time: "23:00" });
  });
  it("linha do banco: código em maiúsculas, frete grátis com valor zero, limite vazio vira sem limite", () => {
    const row = storeCouponRow({ ...blankStoreCoupon(), code: " frete ", type: "frete_gratis", value: 500, usage_limit: 0, title: "  " });
    expect(row).toMatchObject({ code: "FRETE", value: 0, usage_limit: null, title: null });
  });
  it("frases das regras iguais nos dois lados", () => {
    expect(storeCouponRulesText({ rules: { min_order_cents: 3000, first_order_only: true, per_customer_limit: 2, weekdays: [5, 6], show_in_app: true }, usage_limit: 50 }, formatBRL))
      .toEqual(["mínimo R$ 30,00", "só primeiro pedido", "2x por cliente", "50 usos no total", "sex e sáb"]);
    expect(storeCouponRulesText({ rules: {}, usage_limit: null }, formatBRL)).toEqual(["não aparece em Meus cupons"]);
  });
});
