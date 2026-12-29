import { describe, expect, it } from "vitest";
import { ORDER_STATUSES, ORDER_STATUS_LABEL, canTransition, customerCanCancel, isActive, isFinal, orderStepNotice, timelineSteps, dedupeOrderEvents, customerEventNote } from "./order-status";

describe("ciclo do pedido", () => {
  it("segue o caminho normal de entrega", () => {
    const path = ["criado", "aguardando_pagamento", "enviado_loja", "aceito", "em_preparo", "pronto", "coletado", "entregue"] as const;
    for (let i = 0; i < path.length - 1; i++) {
      expect(canTransition(path[i]!, path[i + 1]!)).toBe(true);
    }
  });

  it("entrega não pula o entregador; retirada pula", () => {
    expect(canTransition("pronto", "entregue", "entrega")).toBe(false);
    expect(canTransition("pronto", "entregue", "retirada")).toBe(true);
    expect(canTransition("coletado", "cancelado_loja")).toBe(true);
    expect(canTransition("coletado", "cancelado_cliente")).toBe(false);
    expect(canTransition("pronto", "coletado", "retirada")).toBe(false);
  });

  it("não volta de estado final", () => {
    expect(isFinal("entregue")).toBe(true);
    expect(canTransition("entregue", "criado")).toBe(false);
    expect(canTransition("cancelado_loja", "aceito")).toBe(false);
  });

  it("todo estado tem texto em português", () => {
    for (const s of ORDER_STATUSES) expect(ORDER_STATUS_LABEL[s]).toBeTruthy();
  });
});

describe("cliente e linha do tempo", () => {
  it("cliente cancela só antes da loja aceitar", () => {
    expect(customerCanCancel("aguardando_pagamento")).toBe(true);
    expect(customerCanCancel("enviado_loja")).toBe(true);
    expect(customerCanCancel("aceito")).toBe(false);
    expect(customerCanCancel("entregue")).toBe(false);
  });
  it("retirada não tem 'a caminho'; Pix começa aguardando pagamento", () => {
    expect(timelineSteps("retirada", false)).not.toContain("coletado");
    expect(timelineSteps("entrega", true)[0]).toBe("aguardando_pagamento");
    expect(isActive("pronto")).toBe(true);
    expect(isActive("cancelado_loja")).toBe(false);
  });
});

describe("orderStepNotice", () => {
  it("tem aviso para toda etapa", () => {
    for (const st of ORDER_STATUSES) {
      expect(orderStepNotice(st, "entrega", "Burger")).toBeTruthy();
      expect(orderStepNotice(st, "retirada", "Burger")).toBeTruthy();
    }
  });
  it("retirada pronta manda retirar na loja; entrega pronta espera entregador", () => {
    expect(orderStepNotice("pronto", "retirada", "Burger")).toContain("retirar na Burger");
    expect(orderStepNotice("pronto", "entrega", "Burger")).toContain("entregador");
  });
  it("aceito traz o nome da loja", () => {
    expect(orderStepNotice("aceito", "entrega", "Rústica")).toBe("Rústica aceitou seu pedido.");
  });
});

describe("dedupeOrderEvents", () => {
  it("junta eventos repetidos do mesmo status, mantendo o primeiro horário", () => {
    const ev = [
      { id: 3, status: "em_preparo", at: "14:11" }, { id: 1, status: "criado", at: "14:09" },
      { id: 4, status: "em_preparo", at: "14:15" }, { id: 2, status: "enviado_loja", at: "14:09" },
      { id: 5, status: "pronto", at: "14:16" }, { id: 6, status: "pronto", at: "14:16" }, { id: 7, status: "entregue", at: "14:17" },
    ];
    expect(dedupeOrderEvents(ev).map((e) => `${e.status} ${e.at}`)).toEqual([
      "criado 14:09", "enviado_loja 14:09", "em_preparo 14:11", "pronto 14:16", "entregue 14:17",
    ]);
  });
  it("mantém o evento repetido quando ele traz uma observação", () => {
    const ev = [{ id: 1, status: "em_preparo", note: null }, { id: 2, status: "em_preparo", note: "Atraso na cozinha" }];
    expect(dedupeOrderEvents(ev)).toHaveLength(2);
  });
});

describe("linha do tempo para o cliente", () => {
  it("troca o recado interno da central por uma frase de cliente", () => {
    expect(customerEventNote("Central passou o pedido para Gabriel")).toBe("Entregador definido");
    expect(customerEventNote("Central trocou o entregador: atraso")).toBe("Trocamos o entregador");
    expect(customerEventNote("Entrega confirmada pela central: cliente sem celular")).toBe("Entrega confirmada pela central");
  });
  it("esconde bônus e pedido de pressa", () => {
    expect(customerEventNote("Central ofereceu bônus de R$ 2,00")).toBeNull();
    expect(customerEventNote("Pediram pressa")).toBeNull();
  });
  it("mantém as outras observações", () => {
    expect(customerEventNote("Pagamento confirmado")).toBe("Pagamento confirmado");
  });
});
