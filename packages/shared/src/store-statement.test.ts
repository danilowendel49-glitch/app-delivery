import { describe, expect, it } from "vitest";
import { dayBR, isProductSoldOut, payoutChargeNotice, payoutEquation, runningStatementPeriod } from "./store-statement";

// 21/12/2026, 13h em Brasília
const now = new Date("2026-12-21T16:00:00Z");

describe("período em andamento do extrato", () => {
  it("começa no dia seguinte ao último fechamento", () => {
    expect(runningStatementPeriod([{ period_end: "2026-12-13" }, { period_end: "2026-12-20" }], now)).toEqual({ from: "2026-12-21", to: "2026-12-21" });
    expect(runningStatementPeriod([{ period_end: "2026-12-15" }], now)).toEqual({ from: "2026-12-16", to: "2026-12-21" });
  });
  it("sem fechamento, mostra os últimos 7 dias", () => {
    expect(runningStatementPeriod([], now)).toEqual({ from: "2026-12-15", to: "2026-12-21" });
  });
  it("não volta mais de 31 dias (o extrato aceita até 62)", () => {
    expect(runningStatementPeriod([{ period_end: "2026-09-30" }], now)).toEqual({ from: "2026-11-20", to: "2026-12-21" });
  });
  it("usa o dia de Brasília, não o de Londres", () => {
    // 21/12 às 23h30 em Brasília já é 22/12 em UTC
    expect(runningStatementPeriod([], new Date("2026-12-22T02:30:00Z")).to).toBe("2026-12-21");
  });
});

describe("aviso de cobrança", () => {
  it("só avisa quando a loja deve e ainda não pagou", () => {
    expect(payoutChargeNotice({ amount_cents: 500, status: "aguardando_conferencia", due_date: "2026-12-22" }, now)).toBeNull();
    expect(payoutChargeNotice({ amount_cents: -500, status: "recebido", due_date: "2026-12-20" }, now)).toBeNull();
    expect(payoutChargeNotice({ amount_cents: -500, status: "cobranca_enviada", due_date: "2026-12-20" }, now)).toBe("vencida");
    expect(payoutChargeNotice({ amount_cents: -500, status: "cobranca_enviada", due_date: "2026-12-21" }, now)).toBe("vence_hoje");
    expect(payoutChargeNotice({ amount_cents: -500, status: "cobranca_enviada", due_date: "2026-12-28" }, now)).toBe("em_aberto");
  });
});

describe("produto esgotado", () => {
  it("esgotado até mais tarde ou estoque zero", () => {
    expect(isProductSoldOut({ sold_out_until: "2026-12-22T02:59:59Z", stock: null }, now)).toBe(true);
    expect(isProductSoldOut({ sold_out_until: "2026-12-20T02:59:59Z", stock: null }, now)).toBe(false);
    expect(isProductSoldOut({ sold_out_until: null, stock: 0 }, now)).toBe(true);
    expect(isProductSoldOut({ sold_out_until: null, stock: 3 }, now)).toBe(false);
  });
});

it("data curta", () => {
  expect(dayBR("2026-12-07")).toBe("07/12/2026");
  expect(dayBR("2026-12-07", true)).toBe("07/12");
});

describe("payoutEquation", () => {
  it("monta a conta quando fecha com o saldo", () => {
    const d = { store_collected_cents: 10_000, unattended_fee_cents: 50, commission_cents: 3_000 };
    expect(payoutEquation(43_606, d, 53_656)).toEqual([
      { label: "Parte da loja nos pedidos", cents: 53_656 },
      { label: "Já recebido direto pela loja", cents: -10_000 },
      { label: "Taxa de não atendido", cents: -50 },
    ]);
  });
  it("devolve null quando as linhas não fecham", () => {
    expect(payoutEquation(100, { store_collected_cents: 50 }, 100)).toBeNull();
  });
  it("saldo negativo também fecha", () => {
    expect(payoutEquation(-2_000, { store_collected_cents: 5_000 }, 3_000)?.length).toBe(2);
  });
});
