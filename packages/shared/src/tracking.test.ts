import { describe, expect, it } from "vitest";
import { orderTracking, trackingStageKey } from "./tracking";

describe("acompanhamento em seis etapas", () => {
  it("entrega tem as seis etapas, na ordem do briefing", () => {
    expect(orderTracking({ status: "enviado_loja", type: "entrega" }).stages.map((s) => s.label)).toEqual(
      ["Recebido", "Preparando", "Pronto", "Saiu para entrega", "Entregador na porta", "Entregue"]);
  });

  it("cada status cai na etapa certa", () => {
    const at = (status: Parameters<typeof trackingStageKey>[0]["status"], arrived = false) =>
      orderTracking({ status, type: "entrega", partner_at_customer_at: arrived ? "2026-12-20T12:00:00Z" : null }).current;
    expect(at("enviado_loja")).toBe(0);
    expect(at("aceito")).toBe(1);
    expect(at("em_preparo")).toBe(1);
    expect(at("pronto")).toBe(2);
    expect(at("coletado")).toBe(3);
    expect(at("coletado", true)).toBe(4);
    expect(at("entregue", true)).toBe(5);
  });

  it("antes do pagamento e depois de cancelado não há etapa atual", () => {
    expect(orderTracking({ status: "aguardando_pagamento", type: "entrega" }).current).toBe(-1);
    expect(orderTracking({ status: "cancelado_loja", type: "entrega" }).current).toBe(-1);
    expect(orderTracking({ status: "recusado", type: "entrega" }).current).toBe(-1);
  });

  it("mostra o que acontece agora e o que vem depois", () => {
    const t = orderTracking({ status: "pronto", type: "entrega" });
    expect(t.now).toBe("O pedido está pronto e aguarda o entregador.");
    expect(t.next).toBe("Depois: saiu para entrega.");
    expect(orderTracking({ status: "entregue", type: "entrega" }).next).toBeNull();
  });

  it("retirada não tem as etapas do entregador", () => {
    const t = orderTracking({ status: "pronto", type: "retirada" });
    expect(t.stages.map((s) => s.label)).toEqual(["Recebido", "Preparando", "Pronto", "Retirado"]);
    expect(t.now).toBe("O pedido está pronto. Pode retirar na loja.");
    expect(orderTracking({ status: "entregue", type: "retirada" }).current).toBe(3);
  });
});
