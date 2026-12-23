import { describe, expect, it } from "vitest";
import { orderEtaWindow, orderTracking, storeEtaText, trackingStageKey } from "./tracking";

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

describe("orderEtaWindow", () => {
  const at = (hhmm: string) => `2026-12-23T${hhmm}:00-03:00`;
  const hm = (n: number) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(n);
  const base = { type: "entrega" as const, status: "em_preparo", prepMinutes: 30, acceptedAt: at("19:00"), readyAt: null, pickedUpAt: null };
  it("antes de ficar pronto conta preparo + caminho desde a aceitação", () => {
    const w = orderEtaWindow(base);
    expect([hm(w.from), hm(w.to)]).toEqual(["19:40", "19:50"]);
  });
  it("pronto atrasado empurra a janela", () => {
    const w = orderEtaWindow({ ...base, status: "pronto", readyAt: at("19:45") });
    expect([hm(w.from), hm(w.to)]).toEqual(["19:55", "20:05"]);
  });
  it("depois da coleta só falta o caminho", () => {
    const w = orderEtaWindow({ ...base, status: "coletado", readyAt: at("19:30"), pickedUpAt: at("19:35") });
    expect([hm(w.from), hm(w.to)]).toEqual(["19:40", "19:50"]);
  });
  it("retirada fica pronta para buscar na hora", () => {
    const w = orderEtaWindow({ ...base, type: "retirada", status: "pronto", readyAt: at("19:20") });
    expect([hm(w.from), hm(w.to)]).toEqual(["19:20", "19:25"]);
  });
});

describe("movimento alto no prazo do cliente", () => {
  const at = (hhmm: string) => `2026-12-23T${hhmm}:00-03:00`;
  const hm = (n: number) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(n);
  const base = { type: "entrega" as const, status: "em_preparo", prepMinutes: 30, acceptedAt: at("19:00"), readyAt: null, pickedUpAt: null };
  it("soma os minutos enquanto o entregador não pegou", () => {
    const w = orderEtaWindow({ ...base, busyExtraMinutes: 10 });
    expect([hm(w.from), hm(w.to)]).toEqual(["19:50", "20:00"]);
    const p = orderEtaWindow({ ...base, status: "pronto", readyAt: at("19:30"), busyExtraMinutes: 10 });
    expect([hm(p.from), hm(p.to)]).toEqual(["19:50", "20:00"]);
  });
  it("depois da coleta e na retirada não soma", () => {
    const c = orderEtaWindow({ ...base, status: "coletado", readyAt: at("19:30"), pickedUpAt: at("19:35"), busyExtraMinutes: 10 });
    expect([hm(c.from), hm(c.to)]).toEqual(["19:40", "19:50"]);
    const r = orderEtaWindow({ ...base, type: "retirada", busyExtraMinutes: 10 });
    expect([hm(r.from), hm(r.to)]).toEqual(["19:30", "19:35"]);
  });
  it("vitrine mostra o prazo da loja com o movimento", () => {
    expect(storeEtaText(30)).toBe("30–40 min");
    expect(storeEtaText(30, 10)).toBe("40–50 min");
    expect(storeEtaText(30, -5)).toBe("30–40 min");
  });
});
