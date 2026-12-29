import { describe, expect, it } from "vitest";
import { autoCancelCountdown, storeAcceptStep, boardLaneOf, boardTabTitle, isClosedToday, itemsShort, orderUrgency, peakSuggestion, sortLane } from "./store-board";

const now = new Date("2026-12-22T21:00:00Z").getTime();
const ago = (min: number) => new Date(now - min * 60_000).toISOString();
const order = (status: string, events: Record<string, number>, extra: Record<string, unknown> = {}) => ({
  status, type: "entrega", created_at: ago(Math.max(...Object.values(events), 0)),
  order_events: Object.entries(events).map(([s, m]) => ({ status: s, at: ago(m) })), ...extra,
}) as Parameters<typeof orderUrgency>[0];

describe("quadro de pedidos da loja", () => {
  it("põe cada situação na raia certa e tira os encerrados do quadro", () => {
    expect(boardLaneOf("enviado_loja")).toBe("novos");
    expect(boardLaneOf("aceito")).toBe("prep");
    expect(boardLaneOf("em_preparo")).toBe("prep");
    expect(boardLaneOf("pronto")).toBe("pronto");
    expect(boardLaneOf("coletado")).toBe("rota");
    expect(boardLaneOf("entregue")).toBeNull();
    expect(isClosedToday("entregue")).toBe(true);
    expect(isClosedToday("cancelado_loja")).toBe(true);
    expect(isClosedToday("recusado")).toBe(true);
    expect(isClosedToday("agendado")).toBe(false);
    expect(isClosedToday("em_preparo")).toBe(false);
  });

  it("pedido novo fica amarelo com 1 minuto e vermelho com 3", () => {
    expect(orderUrgency(order("enviado_loja", { enviado_loja: 0 }), 25, now)).toMatchObject({ level: "ok", text: "Chegou agora" });
    expect(orderUrgency(order("enviado_loja", { enviado_loja: 2 }), 25, now)).toMatchObject({ level: "warn", text: "Esperando 2 min" });
    expect(orderUrgency(order("enviado_loja", { enviado_loja: 3 }), 25, now)?.level).toBe("late");
  });

  it("preparo conta contra o tempo da loja", () => {
    expect(orderUrgency(order("em_preparo", { aceito: 5 }), 25, now)).toMatchObject({ level: "ok", text: "Faltam 20 min" });
    expect(orderUrgency(order("em_preparo", { aceito: 21 }), 25, now)?.level).toBe("warn");
    expect(orderUrgency(order("em_preparo", { aceito: 25 }), 25, now)).toMatchObject({ level: "warn", text: "Vence agora" });
    expect(orderUrgency(order("em_preparo", { aceito: 32 }), 25, now)).toMatchObject({ level: "late", text: "Atrasado 7 min" });
  });

  it("pronto parado no balcão fica amarelo com 8 min e vermelho com 15", () => {
    expect(orderUrgency(order("pronto", { aceito: 20, pronto: 0 }), 25, now)).toMatchObject({ level: "ok", text: "Pronto agora" });
    expect(orderUrgency(order("pronto", { aceito: 30, pronto: 9 }), 25, now)?.level).toBe("warn");
    expect(orderUrgency(order("pronto", { aceito: 40, pronto: 16 }), 25, now)).toMatchObject({ level: "late", text: "Pronto há 16 min" });
    expect(orderUrgency(order("entregue", { entregue: 1 }), 25, now)).toBeNull();
  });

  it("atrasado sobe para o topo da raia, depois o mais antigo", () => {
    const a = { ...order("em_preparo", { aceito: 5 }), id: "a" };
    const b = { ...order("em_preparo", { aceito: 30 }), id: "b" };
    const c = { ...order("em_preparo", { aceito: 12 }), id: "c" };
    expect(sortLane([a, b, c], 25, now).map((o) => o.id)).toEqual(["b", "c", "a"]);
  });

  it("sugere cozinha cheia só no pico e não insiste se já ligou", () => {
    expect(peakSuggestion({ novos: 1, prep: 3, late: 0, busyExtra: 0 })).toBeNull();
    expect(peakSuggestion({ novos: 2, prep: 4, late: 0, busyExtra: 0 })?.extra).toBe(10);
    expect(peakSuggestion({ novos: 1, prep: 2, late: 2, busyExtra: 0 })?.text).toContain("2 pedidos atrasados");
    expect(peakSuggestion({ novos: 5, prep: 8, late: 0, busyExtra: 0 })?.extra).toBe(20);
    expect(peakSuggestion({ novos: 5, prep: 8, late: 3, busyExtra: 10 })).toBeNull();
  });

  it("resume os itens e mostra pedido novo na aba do navegador", () => {
    expect(itemsShort([{ quantity: 1, name: "Combo" }, { quantity: 2, name: "Cheese" }])).toBe("1× Combo · 2× Cheese");
    expect(itemsShort([{ quantity: 1, name: "A" }, { quantity: 1, name: "B" }, { quantity: 3, name: "C" }])).toBe("1× A · 1× B · +3 itens");
    expect(boardTabTitle(0)).toBe("Pedidos");
    expect(boardTabTitle(1)).toBe("(1) Pedido novo · Pedidos");
    expect(boardTabTitle(3)).toBe("(3) Pedidos novos · Pedidos");
  });
});

describe("contagem do cancelamento sem aceite", () => {
  const sent = "2026-12-23T19:00:00-03:00";
  const t = (mmss: string) => new Date(`2026-12-23T19:${mmss}-03:00`).getTime();
  it("conta do tempo da cidade e fica vermelha nos 2 últimos minutos", () => {
    expect(autoCancelCountdown(sent, 6, t("00:00"))).toEqual({ level: "ok", text: "Cancela sozinho em 6 min", secondsLeft: 360 });
    expect(autoCancelCountdown(sent, 6, t("03:20"))?.level).toBe("risk");
    expect(autoCancelCountdown(sent, 6, t("03:20"))?.text).toBe("Cancela sozinho em 2 min e meio");
    expect(autoCancelCountdown(sent, 6, t("05:15"))).toEqual({ level: "late", text: "Cancela sozinho em 45 s", secondsLeft: 45 });
    expect(autoCancelCountdown(sent, 6, t("06:10"))?.text).toBe("Cancelando por falta de aceite");
  });
  it("sem hora ou sem tempo não mostra", () => {
    expect(autoCancelCountdown(null, 6, t("00:00"))).toBeNull();
    expect(autoCancelCountdown(sent, 0, t("00:00"))).toBeNull();
  });
});

describe("tempo longo na etiqueta do cartão", () => {
  it("passa de 60 minutos em horas, para caber no cartão", () => {
    expect(orderUrgency(order("em_preparo", { aceito: 25 + 135 }), 25, now)).toMatchObject({ level: "late", text: "Atrasado 2h15" });
  });
});

describe("storeAcceptStep (pedido que passou do tempo de aceite)", () => {
  const sent = "2026-12-29T20:00:00Z";
  const t = (mmss: string) => new Date(`2026-12-29T20:${mmss}Z`).getTime();
  const mins = { cancel: 6, ask: 2 };
  it("dentro do tempo a loja aceita, com a contagem", () => {
    expect(storeAcceptStep({ source: "app" }, sent, mins, null, t("00:00"))).toEqual({ kind: "accept", level: "ok", text: "Aceite em até 6 min", secondsLeft: 360 });
    expect(storeAcceptStep({ source: "app" }, sent, mins, null, t("05:15"))?.text).toBe("Aceite em até 45 s");
  });
  it("passou do tempo: trava e oferece perguntar ao cliente por 2 min", () => {
    expect(storeAcceptStep({ source: "app" }, sent, mins, null, t("06:00"))).toEqual({ kind: "ask", level: "late", text: "Tempo de aceite acabou. Pergunte ao cliente em 2:00", secondsLeft: 120 });
    expect(storeAcceptStep({ source: "app" }, sent, mins, null, t("07:30"))?.text).toBe("Tempo de aceite acabou. Pergunte ao cliente em 30 s");
    expect(storeAcceptStep({ source: "app" }, sent, mins, null, t("08:00"))?.kind).toBe("closing");
  });
  it("pedido lançado pela loja não tem pergunta no app", () => {
    expect(storeAcceptStep({ source: "lancado" }, sent, mins, null, t("06:10"))?.kind).toBe("closing");
  });
  it("perguntado: espera a resposta até a hora (Brasília)", () => {
    const r = { asked_at: "2026-12-29T20:07:00Z", expires_at: "2026-12-29T20:12:00Z", answer: null };
    expect(storeAcceptStep({ source: "app" }, sent, mins, r, t("07:10"))).toEqual({ kind: "waiting", level: "risk", text: "Esperando o cliente responder até 17:12", until: r.expires_at });
    expect(storeAcceptStep({ source: "app" }, sent, mins, r, t("12:01"))?.kind).toBe("closing");
    expect(storeAcceptStep({ source: "app" }, sent, mins, { ...r, answer: "sim" }, t("08:00"))).toBeNull();
  });
});
