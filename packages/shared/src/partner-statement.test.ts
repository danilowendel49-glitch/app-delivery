import { describe, expect, it } from "vitest";
import { adjustmentName, adjustmentRemainingText, occurrenceNeedsNote, payoutKeyLabel, occurrenceStopsDeliveries, payoutStatusText, statementGroups, statementLineTitle } from "./partner-statement";

describe("extrato do entregador", () => {
  it("dá nome a cada lançamento", () => {
    expect(statementLineTitle({ kind: "entrega", order_number: 12, store_name: "Burger (teste)", installment: null })).toBe("Entrega · #12 · Burger");
    expect(statementLineTitle({ kind: "vale", order_number: null, store_name: null, installment: "2 de 3" })).toBe("Vale · parcela 2 de 3");
    expect(statementLineTitle({ kind: "novo_tipo", order_number: null, store_name: null, installment: null })).toBe("Ajuste");
  });
  it("chama corrida de corrida e encomenda de encomenda", () => {
    const base = { order_number: null, store_name: null, installment: null };
    expect(statementLineTitle({ ...base, kind: "entrega", ride_kind: "moto", ride_number: 5003 })).toBe("Corrida de passageiro · #5003");
    expect(statementLineTitle({ ...base, kind: "entrega", ride_kind: "encomenda", ride_number: 5001 })).toBe("Encomenda · #5001");
    expect(statementLineTitle({ ...base, kind: "dinheiro_recebido", ride_kind: "moto", ride_number: 5003 })).toMatch(/corrida de passageiro #5003$/);
  });
  it("soma por grupo em centavos", () => {
    const g = statementGroups([
      { kind: "entrega", amount_cents: 700 }, { kind: "entrega", amount_cents: 900 }, { kind: "bonus", amount_cents: 100 },
      { kind: "meta", amount_cents: 1000 }, { kind: "dinheiro_recebido", amount_cents: -5000 }, { kind: "dinheiro_entregue", amount_cents: 5000 },
      { kind: "vale", amount_cents: -1000 }, { kind: "bonificacao", amount_cents: 300 },
    ]);
    expect(g).toEqual({ deliveries: 1600, bonus: 1100, cash: 0, adjustments: -700 });
  });
  it("explica a situação do Pix", () => {
    expect(payoutStatusText("aberta", 100)).toContain("O Pix sai na segunda");
    expect(payoutStatusText("aberta", -100)).toContain("Você repassa");
    expect(payoutStatusText("pago", 100)).toBe("Pix enviado para a sua chave.");
    expect(payoutStatusText("aguardando_conferencia", 100)).toContain("envia o Pix");
  });
});

describe("ocorrências", () => {
  it("pede texto só onde precisa e avisa a central nos casos graves", () => {
    expect(occurrenceNeedsNote("outro")).toBe(true);
    expect(occurrenceNeedsNote("acidente")).toBe(false);
    expect(occurrenceStopsDeliveries("acidente")).toBe(true);
    expect(occurrenceStopsDeliveries("app")).toBe(false);
  });
});

describe("chave do repasse", () => {
  it("não chama de aleatória uma chave fora do padrão", () => {
    expect(payoutKeyLabel("pix-08")).toBe("Chave: pix-08");
    expect(payoutKeyLabel("joao@exemplo.com")).toBe("E-mail: joao@exemplo.com");
  });
});

describe("vales em andamento", () => {
  const brl = (c: number) => `R$ ${(c / 100).toFixed(2).replace(".", ",")}`;
  it("usa o motivo escrito pela central como nome", () => {
    expect(adjustmentName({ kind: "vale", note: "Vale do pneu" })).toBe("Vale do pneu");
    expect(adjustmentName({ kind: "desconto", note: "  " })).toBe("Desconto");
  });
  it("diz quanto falta e em quantas semanas", () => {
    expect(adjustmentRemainingText({ kind: "vale", remaining_cents: 20000, remaining_installments: 2 }, brl)).toBe("Falta descontar R$ 200,00 em 2 semanas");
    expect(adjustmentRemainingText({ kind: "bonificacao", remaining_cents: 5000, remaining_installments: 1 }, brl)).toBe("Ainda vai receber R$ 50,00 em 1 semana");
  });
});
