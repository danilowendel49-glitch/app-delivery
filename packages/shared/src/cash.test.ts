import { describe, expect, it } from "vitest";
import { cashChangeCents, cashMessage, cashOpenCents, cashTotals, splitInstallments, validPartial, type CashOrder } from "./cash";

const order = (p: Partial<CashOrder>): CashOrder => ({
  id: "1", number: 101, store_name: "Loja A", total_cents: 4000, change_for_cents: null, at: "2026-12-20T15:00:00Z",
  status: "aguardando", returned_cents: 0, note: null, ...p,
});

describe("dinheiro em aberto", () => {
  it("aguardando e problema devem o pedido inteiro", () => {
    expect(cashOpenCents(order({}))).toBe(4000);
    expect(cashOpenCents(order({ status: "problema" }))).toBe(4000);
  });
  it("entregou zera e parcial deve só a diferença", () => {
    expect(cashOpenCents(order({ status: "entregou", returned_cents: 4000 }))).toBe(0);
    expect(cashOpenCents(order({ status: "parcial", returned_cents: 1500 }))).toBe(2500);
  });
  it("soma o dia sem perder centavo", () => {
    const t = cashTotals([
      order({}), order({ status: "entregou", returned_cents: 4000 }),
      order({ status: "parcial", returned_cents: 1001 }), order({ status: "problema" }),
    ]);
    expect(t).toEqual({ received: 16000, returned: 5001, open: 10999, waiting: 1, problems: 1, orders: 4 });
    expect(t.returned + t.open).toBe(t.received);
  });
  it("parcial precisa ficar entre zero e o total", () => {
    expect(validPartial(1, 4000)).toBe(true);
    expect(validPartial(0, 4000)).toBe(false);
    expect(validPartial(4000, 4000)).toBe(false);
    expect(validPartial(10.5, 4000)).toBe(false);
  });
  it("troco só quando o cliente pagou com nota maior", () => {
    expect(cashChangeCents(order({ change_for_cents: 5000 }))).toBe(1000);
    expect(cashChangeCents(order({ change_for_cents: 4000 }))).toBe(0);
    expect(cashChangeCents(order({}))).toBe(0);
  });
});

describe("parcelas de vale, bonificação e desconto", () => {
  it("parcelas iguais quando a conta fecha", () => {
    expect(splitInstallments(9000, 3)).toEqual([3000, 3000, 3000]);
  });
  it("centavos que sobram vão nas primeiras e a soma é o total", () => {
    expect(splitInstallments(10000, 3)).toEqual([3334, 3333, 3333]);
    expect(splitInstallments(10001, 4).reduce((a, b) => a + b, 0)).toBe(10001);
  });
  it("recusa parcelas inválidas", () => {
    expect(splitInstallments(2, 3)).toEqual([]);
    expect(splitInstallments(1000, 0)).toEqual([]);
    expect(splitInstallments(10.5, 2)).toEqual([]);
  });
});

describe("mensagem de cobrança", () => {
  it("lista só o que está em aberto e soma o total", () => {
    const msg = cashMessage({
      partnerName: "Entregador Teste", day: "2026-12-20",
      orders: [order({}), order({ id: "2", number: 102, status: "entregou", returned_cents: 4000 }),
               order({ id: "3", number: 103, status: "parcial", returned_cents: 1500 })],
    })!;
    expect(msg).toContain("Olá, Entregador!");
    expect(msg).toContain("20/12");
    expect(msg).toContain("#101");
    expect(msg).not.toContain("#102");
    expect(msg).toContain("#103");
    expect(msg.replace(/\u00a0/g, " ")).toContain("Total em aberto: R$ 65,00");
    expect(msg).not.toContain("Pix");
  });
  it("inclui o Pix da central quando existe", () => {
    expect(cashMessage({ partnerName: "Ana", day: "2026-12-20", orders: [order({})], pixKey: "chave-teste", pixHolder: "Central Teste" }))
      .toContain("chave-teste (Central Teste)");
  });
  it("sem nada em aberto não há mensagem", () => {
    expect(cashMessage({ partnerName: "Ana", day: "2026-12-20", orders: [order({ status: "entregou", returned_cents: 4000 })] })).toBeNull();
  });
});
