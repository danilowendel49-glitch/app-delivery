import { describe, expect, it } from "vitest";
import { WATCH_DEFAULTS, promisedAt, sortByAttention, storesToSlowDown, watchOrder, watchRules, type WatchOrder } from "./order-watch";

const NOW = new Date("2026-12-22T21:32:00-03:00").getTime();
const ago = (m: number) => new Date(NOW - m * 60000).toISOString();
const order = (p: Partial<WatchOrder>): WatchOrder => ({
  id: "o1", number: 1031, status: "em_preparo", type: "entrega", own_delivery: false, store_name: "Container", prep_minutes: 60,
  scheduled_for: null, sent_at: ago(90), accepted_at: ago(88), ready_at: null, picked_at: null,
  partner_id: null, partner_name: null, partner_accepted_at: null, partner_at_store_at: null, gps_at: null, ...p,
});
const r = WATCH_DEFAULTS;

describe("regras da cidade", () => {
  it("usa o padrão quando a cidade não definiu ou pôs zero", () => {
    expect(watchRules(null)).toEqual(WATCH_DEFAULTS);
    const x = watchRules({ watch_route_late: 50, watch_ready_warn: 0, accept_minutes: "4" });
    expect(x.watch_route_late).toBe(50);
    expect(x.watch_ready_warn).toBe(5);
    expect(x.accept_minutes).toBe(4);
  });
});

describe("loja aceitar", () => {
  it("fica amarelo um minuto antes do limite e vermelho no limite", () => {
    expect(watchOrder(order({ status: "enviado_loja", accepted_at: null, sent_at: ago(1) }), r, NOW).level).toBe("ok");
    expect(watchOrder(order({ status: "enviado_loja", accepted_at: null, sent_at: ago(2) }), r, NOW).level).toBe("risk");
    const w = watchOrder(order({ status: "enviado_loja", accepted_at: null, sent_at: ago(6) }), r, NOW);
    expect(w.level).toBe("late");
    expect(w.reason?.text).toBe("Loja ainda não aceitou (limite 3 min)");
  });
});

describe("preparo pelo prazo da loja", () => {
  it("pedido de 1h com 1h28 de preparo está atrasado e diz quanto passou", () => {
    const w = watchOrder(order({}), r, NOW);
    expect(w.level).toBe("late");
    expect(w.stage).toBe("preparo");
    expect(w.reason?.text).toBe("Preparo passou 28 min do prazo da loja (1h)");
    expect(w.promise_broken).toBe(true);
  });
  it("80% do prazo fica amarelo, antes disso fica verde", () => {
    expect(watchOrder(order({ prep_minutes: 30, accepted_at: ago(24) }), r, NOW).level).toBe("risk");
    expect(watchOrder(order({ prep_minutes: 30, accepted_at: ago(12) }), r, NOW).level).toBe("ok");
  });
  it("a cidade pode mudar a porcentagem do amarelo", () => {
    expect(watchOrder(order({ prep_minutes: 30, accepted_at: ago(18) }), { ...r, watch_prep_warn_pct: 50 }, NOW).level).toBe("risk");
  });
  it("agendado conta pela hora marcada, não pelo prazo", () => {
    const sched = new Date(NOW + 60 * 60000).toISOString();
    expect(watchOrder(order({ scheduled_for: sched, accepted_at: ago(120) }), r, NOW).level).toBe("ok");
    const soon = new Date(NOW + 20 * 60000).toISOString();
    expect(watchOrder(order({ scheduled_for: soon, accepted_at: ago(30) }), r, NOW).level).toBe("risk");
    const past = new Date(NOW + 5 * 60000).toISOString();
    expect(watchOrder(order({ scheduled_for: past, accepted_at: ago(30) }), r, NOW).reason?.text).toBe("Agendado: devia estar pronto há 10 min");
  });
});

describe("coleta", () => {
  const ready = (p: Partial<WatchOrder>) => order({ status: "pronto", prep_minutes: 30, accepted_at: ago(40), ready_at: ago(8), ...p });
  it("pronto sem entregador: 5 min amarelo, 10 vermelho", () => {
    expect(watchOrder(ready({ ready_at: ago(3) }), r, NOW).level).toBe("ok");
    expect(watchOrder(ready({}), r, NOW).reason?.text).toBe("Pronto há 8 min e sem entregador");
    expect(watchOrder(ready({ ready_at: ago(12) }), r, NOW).level).toBe("late");
  });
  it("entregador que aceitou há 14 min e não chegou fica amarelo; há 22 min com pedido pronto fica vermelho", () => {
    const p = { partner_id: "p1", partner_name: "Carlos", gps_at: ago(0) };
    const w = watchOrder(ready({ ...p, ready_at: ago(2), partner_accepted_at: ago(14) }), r, NOW);
    expect(w.level).toBe("risk");
    expect(w.reason?.text).toBe("Entregador Carlos aceitou há 14 min e não chegou na loja");
    expect(watchOrder(ready({ ...p, ready_at: ago(2), partner_accepted_at: ago(22) }), r, NOW).level).toBe("late");
  });
  it("enquanto a loja prepara, entregador demorando só fica amarelo", () => {
    const w = watchOrder(order({ prep_minutes: 40, accepted_at: ago(10), partner_id: "p1", partner_name: "Carlos", partner_accepted_at: ago(25), gps_at: ago(0) }), r, NOW);
    expect(w.level).toBe("risk");
  });
  it("entregador na loja com pedido pronto parado avisa a loja", () => {
    const w = watchOrder(ready({ partner_id: "p1", partner_name: "João", partner_accepted_at: ago(15), partner_at_store_at: ago(9), gps_at: ago(0) }), r, NOW);
    expect(w.reason?.text).toBe("Entregador João está na loja e o pedido pronto há 8 min ainda não saiu");
  });
  it("retirada e motoboy próprio não entram na coleta", () => {
    expect(watchOrder(ready({ type: "retirada", ready_at: ago(30) }), r, NOW).level).toBe("ok");
    expect(watchOrder(ready({ own_delivery: true, ready_at: ago(30) }), r, NOW).level).toBe("ok");
  });
});

describe("rota e GPS", () => {
  const route = (p: Partial<WatchOrder>) => order({ status: "coletado", prep_minutes: 30, accepted_at: ago(80), ready_at: ago(55), picked_at: ago(46),
    partner_id: "p1", partner_name: "Pedro", partner_accepted_at: ago(60), partner_at_store_at: ago(50), gps_at: ago(0), ...p });
  it("rota de 46 min está atrasada, 30 está quase", () => {
    expect(watchOrder(route({}), r, NOW).reason?.text).toBe("Entregador Pedro em rota há 46 min (costuma ser até 25 min)");
    expect(watchOrder(route({ picked_at: ago(30) }), r, NOW).level).toBe("risk");
    expect(watchOrder(route({ picked_at: ago(10), accepted_at: ago(40), ready_at: ago(15) }), r, NOW).level).toBe("ok");
  });
  it("sem sinal do GPS com o pedido na mão fica vermelho", () => {
    const w = watchOrder(route({ picked_at: ago(10), accepted_at: ago(40), ready_at: ago(15), gps_at: ago(12) }), r, NOW);
    expect(w.level).toBe("late");
    expect(w.reason?.text).toBe("Entregador Pedro está sem sinal do GPS há 12 min");
  });
  it("sem sinal do GPS indo buscar na loja também fica vermelho (igual ao Monitoramento)", () => {
    const w = watchOrder(order({ status: "pronto", prep_minutes: 30, accepted_at: ago(20), ready_at: ago(1), partner_id: "p1", partner_name: "João", partner_accepted_at: ago(4), gps_at: ago(12) }), r, NOW);
    expect(w.level).toBe("late");
    expect(w.reasons.some((x) => x.text.includes("sem sinal do GPS"))).toBe(true);
  });
  it("linha do tempo tem as 4 etapas com minutos", () => {
    const w = watchOrder(route({}), r, NOW);
    expect(w.segments.map((s) => s.stage)).toEqual(["loja", "preparo", "coleta", "rota"]);
    expect(w.segments.map((s) => Math.round(s.minutes))).toEqual([10, 25, 9, 46]);
    expect(w.segments[3]?.level).toBe("late");
  });
});

describe("previsão do cliente", () => {
  it("é aceito + preparo + 20 na entrega e + 5 na retirada", () => {
    expect(promisedAt({ accepted_at: "2026-12-22T20:00:00.000Z", prep_minutes: 30, type: "entrega", scheduled_for: null })).toBe("2026-12-22T20:50:00.000Z");
    expect(promisedAt({ accepted_at: "2026-12-22T20:00:00.000Z", prep_minutes: 30, type: "retirada", scheduled_for: null })).toBe("2026-12-22T20:35:00.000Z");
    expect(promisedAt({ accepted_at: null, prep_minutes: 30, type: "entrega", scheduled_for: null })).toBeNull();
  });
  it("passar da previsão sem outro motivo deixa amarelo", () => {
    const w = watchOrder(order({ status: "coletado", prep_minutes: 10, accepted_at: ago(32), ready_at: ago(20), picked_at: ago(15),
      partner_id: "p1", partner_name: "Ana", partner_accepted_at: ago(25), partner_at_store_at: ago(21), gps_at: ago(0) }), r, NOW);
    expect(w.level).toBe("risk");
    expect(w.reason?.text).toBe("Passou da previsão que o cliente viu");
  });
});

describe("ordem e lojas", () => {
  it("mais atrasado vem primeiro e loja com 2 atrasos no preparo é sugerida para cozinha cheia", () => {
    const a = { store_id: "s1", store_name: "Container", watch: watchOrder(order({ accepted_at: ago(70) }), r, NOW) };
    const b = { store_id: "s1", store_name: "Container", watch: watchOrder(order({ accepted_at: ago(100) }), r, NOW) };
    const c = { store_id: "s2", store_name: "Rústica", watch: watchOrder(order({ prep_minutes: 30, accepted_at: ago(5) }), r, NOW) };
    expect(sortByAttention([c, a, b]).map((x) => x.watch)).toEqual([b.watch, a.watch, c.watch]);
    expect(storesToSlowDown([a, b, c])).toEqual([{ store_id: "s1", store_name: "Container", late: 2 }]);
  });
});
