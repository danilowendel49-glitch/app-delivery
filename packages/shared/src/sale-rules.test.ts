import { describe, expect, it } from "vitest";
import { cleanCouponExtraRules, couponExtraRulesText, surchargeAt, weekdaysText, type Surcharge } from "./sale-rules";

describe("weekdaysText", () => {
  it("junta dias seguidos", () => expect(weekdaysText([1, 2, 3, 4])).toBe("seg a qui"));
  it("lista dias soltos", () => expect(weekdaysText([5, 0, 6])).toBe("dom, sex e sáb"));
  it("um dia só", () => expect(weekdaysText([2])).toBe("ter"));
  it("todos ou nenhum", () => {
    expect(weekdaysText([])).toBe("todos os dias");
    expect(weekdaysText([0, 1, 2, 3, 4, 5, 6])).toBe("todos os dias");
  });
});

describe("couponExtraRulesText", () => {
  it("cupom sem regra extra não mostra nada", () => expect(couponExtraRulesText({})).toEqual([]));
  it("mostra pagamento, tipo, segmento e horário", () => {
    expect(couponExtraRulesText(
      { payment_methods: ["pix_online"], order_types: ["retirada"], segment_ids: ["a"], weekdays: [1, 2, 3], from_time: "18:00", to_time: "23:00" },
      { a: "Pizza" },
    )).toEqual(["só Pix pelo app", "só retirada", "só Pizza", "seg a qua, 18:00 às 23:00"]);
  });
  it("todas as formas ou os dois tipos é o mesmo que sem regra", () => {
    expect(couponExtraRulesText({ payment_methods: ["pix_online", "cartao_online", "dinheiro_entrega", "cartao_entrega"], order_types: ["entrega", "retirada"] })).toEqual([]);
  });
});

describe("cleanCouponExtraRules", () => {
  it("guarda só o que restringe", () => {
    expect(cleanCouponExtraRules({ payment_methods: ["pix_online", "boleto"], order_types: ["entrega", "retirada"], weekdays: [3, 1, 1], from_time: "18:00", to_time: "" }))
      .toEqual({ payment_methods: ["pix_online"], weekdays: [1, 3] });
  });
  it("horário igual não vale", () => expect(cleanCouponExtraRules({ from_time: "10:00", to_time: "10:00" })).toEqual({}));
});

describe("surchargeAt", () => {
  const list: Surcharge[] = [
    { weekday: 1, starts_at: "18:00:00", ends_at: "23:00:00", extra_cents: 200, active: true },
    { weekday: 1, starts_at: "20:00:00", ends_at: "22:00:00", extra_cents: 300, active: true },
    { weekday: 5, starts_at: "22:00:00", ends_at: "02:00:00", extra_cents: 400, active: true },
    { weekday: 2, starts_at: "10:00:00", ends_at: "12:00:00", extra_cents: 500, active: false },
  ];
  it("dentro da faixa", () => expect(surchargeAt(list, 1, "19:00")).toBe(200));
  it("faixas cruzadas: vale a maior", () => expect(surchargeAt(list, 1, "21:00")).toBe(300));
  it("o fim não entra", () => expect(surchargeAt(list, 1, "23:00")).toBe(0));
  it("passa da meia-noite", () => {
    expect(surchargeAt(list, 5, "23:30")).toBe(400);
    expect(surchargeAt(list, 6, "01:30")).toBe(400);
    expect(surchargeAt(list, 6, "02:00")).toBe(0);
  });
  it("desligada não cobra", () => expect(surchargeAt(list, 2, "11:00")).toBe(0));
});
