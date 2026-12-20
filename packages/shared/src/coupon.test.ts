import { describe, expect, it } from "vitest";
import { couponCostPreview, couponDiscountCents, splitCouponDiscount } from "./coupon";

describe("cupom", () => {
  it("calcula o desconto por tipo", () => {
    expect(couponDiscountCents({ type: "valor", value: 500 }, 3000, 600)).toBe(500);
    expect(couponDiscountCents({ type: "valor", value: 500 }, 300, 600)).toBe(300);
    expect(couponDiscountCents({ type: "percentual", value: 1000 }, 4990, 600)).toBe(499);
    expect(couponDiscountCents({ type: "percentual", value: 2000, maxDiscountCents: 800 }, 10000, 600)).toBe(800);
    expect(couponDiscountCents({ type: "frete_gratis", value: 0 }, 3000, 600)).toBe(600);
  });

  it("cupom da loja: a loja paga tudo", () => {
    expect(splitCouponDiscount(750, 10000)).toEqual({ storeCents: 750, appCents: 0 });
  });

  it("cupom da operação: divide pelo percentual e a soma sempre fecha", () => {
    expect(splitCouponDiscount(1000, 4000)).toEqual({ storeCents: 400, appCents: 600 });
    expect(splitCouponDiscount(999, 5000)).toEqual({ storeCents: 500, appCents: 499 });
    expect(splitCouponDiscount(1, 3333)).toEqual({ storeCents: 0, appCents: 1 });
    expect(splitCouponDiscount(500, 0)).toEqual({ storeCents: 0, appCents: 500 });
    for (const d of [1, 7, 333, 4999]) for (const bp of [1, 2500, 3333, 9999]) {
      const s = splitCouponDiscount(d, bp);
      expect(s.storeCents + s.appCents).toBe(d);
      expect(s.storeCents).toBeGreaterThanOrEqual(0);
      expect(s.appCents).toBeGreaterThanOrEqual(0);
    }
  });

  it("não aceita divisão fora de 0% a 100% nem desconto negativo", () => {
    expect(splitCouponDiscount(1000, 15000)).toEqual({ storeCents: 1000, appCents: 0 });
    expect(splitCouponDiscount(1000, -5)).toEqual({ storeCents: 0, appCents: 1000 });
    expect(splitCouponDiscount(-100, 5000)).toEqual({ storeCents: 0, appCents: 0 });
  });

  it("prévia do custo: por pedido e no limite de usos", () => {
    const p = couponCostPreview({ type: "percentual", value: 1000, maxDiscountCents: null, storeShareBp: 3000 }, 5000, 600, 200);
    expect(p).toEqual({ discountCents: 500, storeCents: 150, appCents: 350, maxStoreCents: 30000, maxAppCents: 70000 });
    expect(couponCostPreview({ type: "valor", value: 500, storeShareBp: 5000 }, 5000, 600, null).maxAppCents).toBeNull();
  });
});
