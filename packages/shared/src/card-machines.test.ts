import { describe, expect, it } from "vitest";
import { bpToPercent, feeCents, machineRateBp, paymentWithKind, percentToBp, summarizeOnDelivery, type CardMachine } from "./card-machines";

const stone: CardMachine = {
  id: "m1", operator: "stone", label: "Stone 1", serial: null, accepts_credit: true, accepts_debit: true, accepts_pix: false,
  credit_bp: 319, debit_bp: 149, pix_bp: 0, is_default: true, active: true, notes: null,
};

describe("taxas da maquininha", () => {
  it("calcula a taxa em centavos, arredondando", () => {
    expect(feeCents(10_000, 319)).toBe(319);
    expect(feeCents(3_100, 149)).toBe(46); // 46,19 → 46
    expect(feeCents(3_100, 319)).toBe(99); // 98,89 → 99
    expect(feeCents(0, 319)).toBe(0);
  });
  it("recusa valor quebrado (dinheiro sempre em centavos)", () => {
    expect(() => feeCents(10.5, 100)).toThrow();
  });
  it("taxa por forma; forma que a maquininha não aceita é null", () => {
    expect(machineRateBp(stone, "credito")).toBe(319);
    expect(machineRateBp(stone, "debito")).toBe(149);
    expect(machineRateBp(stone, "pix")).toBeNull();
  });
  it("converte percentual digitado", () => {
    expect(percentToBp("1,99")).toBe(199);
    expect(percentToBp("3.19%")).toBe(319);
    expect(percentToBp("")).toBe(0);
    expect(percentToBp("25")).toBeNull();
    expect(percentToBp("abc")).toBeNull();
    expect(percentToBp("1,999")).toBeNull();
    expect(bpToPercent(199)).toBe("1,99%");
  });
  it("mostra a forma junto da forma de pagamento", () => {
    expect(paymentWithKind("Maquininha na entrega", "debito")).toBe("Maquininha na entrega · Débito");
    expect(paymentWithKind("Maquininha na entrega", null)).toBe("Maquininha na entrega");
  });
});

describe("resumo do período", () => {
  const rows = [
    { payment_method: "cartao_entrega" as const, collector: "operacao" as const, card_kind: "credito" as const, orders: 2, total_cents: 6_200 },
    { payment_method: "cartao_entrega" as const, collector: "operacao" as const, card_kind: "debito" as const, orders: 1, total_cents: 3_100 },
    { payment_method: "cartao_entrega" as const, collector: "operacao" as const, card_kind: null, orders: 1, total_cents: 1_000 },
    { payment_method: "cartao_entrega" as const, collector: "loja" as const, card_kind: "credito" as const, orders: 1, total_cents: 5_000 },
    { payment_method: "dinheiro_entrega" as const, collector: "operacao" as const, card_kind: null, orders: 3, total_cents: 9_000 },
    { payment_method: "dinheiro_entrega" as const, collector: "loja" as const, card_kind: null, orders: 1, total_cents: 2_000 },
  ];
  it("soma só o que ficou com o franqueado e estima a taxa com a maquininha padrão", () => {
    const s = summarizeOnDelivery(rows, stone);
    expect(s.card_cents).toBe(10_300);
    expect(s.card_orders).toBe(4);
    // crédito 6.200 × 3,19% = 197,78 → 198; débito 3.100 × 1,49% = 46; sem forma usa o crédito: 1.000 × 3,19% = 32
    expect(s.fee_cents).toBe(198 + 46 + 32);
    expect(s.unknown_kind_orders).toBe(1);
    expect(s.by_kind.map((k) => k.kind)).toEqual(["credito", "debito", null]);
    expect(s.cash_cents).toBe(9_000);
    expect(s.store_card_cents).toBe(5_000);
    expect(s.store_cash_cents).toBe(2_000);
  });
  it("Pix escolhido numa maquininha padrão que não aceita Pix não inventa taxa", () => {
    const s = summarizeOnDelivery([{ payment_method: "cartao_entrega", collector: "operacao", card_kind: "pix", orders: 1, total_cents: 1_000 }], stone);
    expect(s.fee_cents).toBe(0);
  });
  it("sem maquininha cadastrada, taxa zero", () => {
    expect(summarizeOnDelivery(rows, null).fee_cents).toBe(0);
  });
});
