import { describe, expect, it } from "vitest";
import { ORDER_STATUSES, ORDER_STATUS_LABEL, canTransition, isFinal } from "./order-status";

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
