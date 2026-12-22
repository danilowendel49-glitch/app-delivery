import { describe, expect, it } from "vitest";
import { ORDER_STATUSES, ORDER_STATUS_LABEL, canTransition, customerCanCancel, isActive, isFinal, orderStepNotice, timelineSteps } from "./order-status";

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
