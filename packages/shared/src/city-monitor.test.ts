import { describe, expect, it } from "vitest";
import {
  actionOutcome, buildMonitor, canUndoAction, groupMonitor, monitorScope, monitorTrend, pushMonitorSample, staleAdjusts,
  type MonitorAction, type MonitorData, type MonitorOrder, type MonitorRide,
} from "./city-monitor";

const NOW = new Date("2026-12-28T16:24:00-03:00").getTime();
const ago = (m: number) => new Date(NOW - m * 60000).toISOString();
const inMin = (m: number) => new Date(NOW + m * 60000).toISOString();
let seq = 1800;
const order = (p: Partial<MonitorOrder>): MonitorOrder => {
  seq += 1;
  return {
    id: `o${seq}`, number: seq, status: "em_preparo", type: "entrega", own_delivery: false, store_id: "s1", store_name: "Pizzaria Bella", prep_minutes: 30,
    scheduled_for: null, sent_at: ago(20), accepted_at: ago(19), ready_at: null, picked_at: null, partner_id: null, partner_name: null,
    partner_accepted_at: null, partner_at_store_at: null, gps_at: null, busy_extra_minutes: 0, busy_until: null, neighborhood: "Centro", dispatch_alert: false, ...p,
  };
};
const ride = (p: Partial<MonitorRide>): MonitorRide => ({
  id: "r1", number: 87, kind: "moto", status: "procurando", created_at: ago(2), accepted_at: null, picked_at: null, pickup: "Rodoviária", dropoff: "Centro",
  partner_id: null, partner_name: null, gps_at: null, dispatch_alert: false, sos_at: null, nearest: null, ...p,
});
const data = (p: Partial<MonitorData>): MonitorData => ({
  checked_at: new Date(NOW).toISOString(), rules: {}, orders: [], rides: [], swaps: [], partners: [], offline: { couriers: 0, pilots: 0 },
  capacity: { waiting: 0, waiting_ready: 0, free_partners: 0, online_partners: 0, mode: "auto", active: false, extra_minutes: 10 },
  limit: { now: 2, normal: 2, until: null }, services: { encomenda: { enabled: true, paused: false, paused_until: null } },
  call: null, late_pending: 0, peak_boost_until: null, peak_bonus_cents: 100, can_peak: true, actions: [], claims: [], ...p,
});
const lateKitchen = (store_id: string, store_name: string, p: Partial<MonitorOrder> = {}) => order({ store_id, store_name, accepted_at: ago(45), sent_at: ago(46), ...p });
const waiting = (p: Partial<MonitorOrder> = {}) => order({ status: "pronto", accepted_at: ago(40), sent_at: ago(41), ready_at: ago(16), ...p });

describe("cada atraso entra numa causa só", () => {
  it("as causas somam o total e vêm da maior para a menor", () => {
    const m = buildMonitor(data({
      orders: [lateKitchen("s1", "Pizzaria Bella"), lateKitchen("s1", "Pizzaria Bella"), lateKitchen("s2", "Mercadinho"), waiting(), order({})],
      rides: [ride({ created_at: ago(6) })],
    }), NOW);
    expect(m.total).toBe(5);
    expect(m.causes.map((c) => [c.kind, c.count])).toEqual([["cozinha", 3], ["sem_entregador", 1], ["corrida_sem_piloto", 1]]);
    expect(m.causes.reduce((n, c) => n + c.count, 0)).toBe(m.total);
    expect(m.causes[0]!.share).toBeCloseTo(0.6);
  });

  it("pedido no prazo e retirada pronta não contam", () => {
    const m = buildMonitor(data({ orders: [order({}), order({ type: "retirada", status: "pronto", ready_at: ago(30), accepted_at: ago(50) })] }), NOW);
    expect(m.total).toBe(0);
    expect(m.causes).toEqual([]);
  });

  it("causa sem solução de um clique diz o que fazer", () => {
    const m = buildMonitor(data({ orders: [order({ status: "enviado_loja", sent_at: ago(9), accepted_at: null })] }), NOW);
    expect(m.causes[0]).toMatchObject({ kind: "loja_nao_aceitou", steps: [], advice: "ligue para a Pizzaria Bella; sem aceite o pedido é cancelado sozinho" });
  });

  it("emergência do mototáxi fica sempre em cima", () => {
    const m = buildMonitor(data({ orders: [lateKitchen("s1", "A"), lateKitchen("s1", "A")], rides: [ride({ status: "em_viagem", accepted_at: ago(4), sos_at: ago(1), partner_id: "p9", partner_name: "Jonas P.", gps_at: ago(0) })] }), NOW);
    expect(m.causes[0]!.kind).toBe("emergencia");
    expect(m.causes[0]!.steps).toEqual([]);
  });
});

describe("cozinhas atrasadas", () => {
  const d = data({ orders: [lateKitchen("s1", "Pizzaria Bella"), lateKitchen("s1", "Pizzaria Bella"), lateKitchen("s2", "Rústica", { busy_extra_minutes: 20 })], late_pending: 3 });
  const c = buildMonitor(d, NOW).causes[0]!;
  it("lista as lojas e marca a que já está com cozinha cheia", () => {
    expect(c.title).toBe("Cozinhas atrasadas");
    expect(c.stores).toEqual([{ id: "s1", name: "Pizzaria Bella", late: 2, held: false }, { id: "s2", name: "Rústica", late: 1, held: true }]);
  });
  it("a solução pronta só mexe nas lojas que ainda não foram marcadas", () => {
    expect(c.subject).toEqual({ store_ids: ["s1"] });
    expect(c.steps.map((s) => [s.key, s.on])).toEqual([["cozinha_cheia", true], ["avisar_clientes", true], ["prazo_cidade", false]]);
    expect(c.steps[0]!.label).toBe("Marcar cozinha cheia na Pizzaria Bella, com + 20 min no prazo");
    expect(c.steps[1]!.label).toBe("Avisar 3 clientes do novo horário");
  });
  it("um pedido só, pouco além do preparo, ainda não marca cozinha cheia sozinho", () => {
    const one = buildMonitor(data({ orders: [lateKitchen("s1", "A", { accepted_at: ago(32) })] }), NOW).causes[0]!;
    expect(one.kind).toBe("cozinha");
    expect(one.steps[0]).toMatchObject({ key: "cozinha_cheia", on: false, hint: "só 1 pedido e pouco além: ligue para a loja antes" });
    const far = buildMonitor(data({ orders: [lateKitchen("s1", "A", { accepted_at: ago(40) })] }), NOW).causes[0]!;
    expect(far.steps[0]).toMatchObject({ key: "cozinha_cheia", on: true });
  });
  it("sem ninguém para avisar, o passo do aviso vem travado com o motivo", () => {
    const x = buildMonitor({ ...d, late_pending: 0 }, NOW).causes[0]!;
    expect(x.steps[1]).toMatchObject({ key: "avisar_clientes", on: false, blocked: "todos os atrasados já foram avisados" });
  });
});

describe("faltam entregadores", () => {
  const base = data({
    orders: [waiting(), waiting(), waiting()],
    partners: [{ id: "p1", name: "Gabriel M.", mode: "entregas", active: 2, free: false, gps_at: ago(0) }, { id: "p2", name: "Karoline S.", mode: "entregas", active: 1, free: true, gps_at: ago(0) }],
    capacity: { waiting: 5, waiting_ready: 5, free_partners: 1, online_partners: 2, mode: "auto", active: true, extra_minutes: 10 },
    offline: { couriers: 4, pilots: 0 },
  });
  it("propõe subir o limite, chamar os desligados e pausar encomendas; bônus fica desmarcado por custar dinheiro", () => {
    const c = buildMonitor(base, NOW).causes[0]!;
    expect(c.title).toBe("Faltam entregadores");
    expect(c.detail).toBe("5 prontos esperando e só 1 livre");
    expect(c.steps.map((s) => [s.key, s.on])).toEqual([["limite", true], ["chamar_desligados", true], ["pausar_encomendas", true], ["bonus_pico", false]]);
    expect(c.steps[0]!.label).toBe("Subir de 2 para 3 entregas por entregador");
    expect(c.steps[0]!.hint).toBe("abre 1 vaga agora e volta sozinho em 2 horas");
    expect(c.steps[3]!.hint).toBe("custa cerca de R$ 5,00");
    // O limite vai escrito: dois cliques ao mesmo tempo não sobem duas vezes
    expect(c.subject).toEqual({ limit: 3 });
  });
  it("trava o que não dá para fazer agora e diz por quê", () => {
    const c = buildMonitor({
      ...base, limit: { now: 5, normal: 2, until: inMin(60) }, call: { at: ago(10), called: 4, next_at: inMin(20), came: 1 },
      services: { encomenda: { enabled: true, paused: true, paused_until: inMin(15) } }, peak_boost_until: inMin(30),
    }, NOW).causes[0]!;
    expect(c.steps.map((s) => [s.key, s.on, Boolean(s.blocked)])).toEqual([["limite", false, true], ["chamar_desligados", false, true], ["pausar_encomendas", false, true], ["bonus_pico", false, true]]);
    expect(c.steps[0]!.blocked).toBe("já está no máximo de 5");
  });
  it("cidade sem encomendas e operador sem a tela de pico não veem esses passos", () => {
    const c = buildMonitor({ ...base, services: {}, can_peak: false }, NOW).causes[0]!;
    expect(c.steps.map((s) => s.key)).toEqual(["limite", "chamar_desligados"]);
  });
});

describe("entregador sem sinal", () => {
  const held = order({ status: "pronto", accepted_at: ago(20), ready_at: ago(3), partner_id: "p7", partner_name: "Diego R.", partner_accepted_at: ago(15), gps_at: ago(12) });
  const onRoad = order({ status: "coletado", accepted_at: ago(40), ready_at: ago(22), picked_at: ago(15), partner_id: "p7", partner_name: "Diego R.", partner_accepted_at: ago(30), partner_at_store_at: ago(20), gps_at: ago(12) });
  it("junta os pedidos dele numa causa e oferece passar a coleta para o livre mais perto", () => {
    const m = buildMonitor(data({ orders: [held, onRoad], swaps: [{ order_id: held.id, partner_id: "p1", name: "Gabriel M.", meters: 412 }], late_pending: 2 }), NOW);
    const c = m.causes[0]!;
    expect(c.key).toBe("sem_sinal:p7");
    expect(c.title).toBe("Diego R. sem sinal");
    expect(c.detail).toBe("há 12 min, com 2 pedidos parados");
    expect(c.subject).toEqual({ order_ids: [held.id], partner_id: "p7" });
    expect(c.steps[0]).toMatchObject({ key: "passar_pedido", on: true, label: `Passar a coleta #${held.number} para Gabriel M., a 410 m` });
  });
  it("sem ninguém livre, o passo aparece travado", () => {
    const c = buildMonitor(data({ orders: [held] }), NOW).causes[0]!;
    expect(c.steps[0]).toMatchObject({ key: "passar_pedido", on: false, blocked: "ninguém livre por perto agora" });
  });
});

describe("encomendas e mototáxi", () => {
  it("corrida procurando há 5 min vira causa, com o piloto livre mais perto", () => {
    const c = buildMonitor(data({ rides: [ride({ created_at: ago(6), nearest: { id: "p3", name: "Jonas P.", meters: 700 } })] }), NOW).causes[0]!;
    expect(c).toMatchObject({ kind: "corrida_sem_piloto", service: "moto", title: "Corrida sem piloto", detail: "#87, embarque em Rodoviária, há 6 min" });
    expect(c.steps).toEqual([{ key: "passar_corrida", label: "Passar para Jonas P., piloto livre a 700 m", on: true }]);
    expect(c.subject).toEqual({ ride_ids: ["r1"] });
  });
  it("encomenda sem ninguém livre mostra o passo travado", () => {
    const c = buildMonitor(data({ rides: [ride({ id: "r2", number: 214, kind: "encomenda", created_at: ago(12), pickup: "Centro" })] }), NOW).causes[0]!;
    expect(c).toMatchObject({ kind: "encomenda_sem_entregador", service: "encomenda", title: "Encomenda sem entregador" });
    expect(c.steps[0]).toMatchObject({ on: false, blocked: "nenhum entregador livre agora" });
  });
  it("corrida procurando há 2 min ainda não é atraso; em andamento há 45 min é", () => {
    expect(buildMonitor(data({ rides: [ride({})] }), NOW).total).toBe(0);
    const m = buildMonitor(data({ rides: [ride({ status: "em_viagem", created_at: ago(50), accepted_at: ago(45), partner_id: "p3", partner_name: "Jonas P.", gps_at: ago(0) })] }), NOW);
    expect(m.causes[0]!.kind).toBe("corrida_demorando");
  });
  it("os quadros dos três serviços contam andando e atrasados", () => {
    const m = buildMonitor(data({
      orders: [lateKitchen("s1", "A"), order({})],
      rides: [ride({ created_at: ago(6) }), ride({ id: "r3", kind: "encomenda", status: "coletado", accepted_at: ago(10), partner_id: "p2", partner_name: "K.", gps_at: ago(0) })],
    }), NOW);
    expect(m.services.comida).toMatchObject({ late: 1, active: 2 });
    expect(m.services.moto).toMatchObject({ late: 1, active: 1 });
    expect(m.services.encomenda).toMatchObject({ late: 0, active: 1 });
    expect(m.services.comida.stages[1]).toEqual({ label: "Na cozinha", count: 2, late: 1 });
  });
});

describe("quem mais está sentindo", () => {
  it("conta clientes além da previsão, e lojas e bairros com mais atrasos", () => {
    const m = buildMonitor(data({
      orders: [
        lateKitchen("s1", "Pizzaria Bella", { accepted_at: ago(90), sent_at: ago(91), neighborhood: "Centro" }),
        lateKitchen("s1", "Pizzaria Bella", { accepted_at: ago(60), sent_at: ago(61), neighborhood: "Centro" }),
        lateKitchen("s2", "Mercadinho", { accepted_at: ago(35), sent_at: ago(36), neighborhood: "Vila Nova" }),
      ],
    }), NOW);
    // previsão = aceite + 30 de preparo + 20: só os dois primeiros passaram dela
    expect(m.affected.customers).toBe(2);
    expect(m.affected.over30).toBe(1);
    expect(m.affected.stores).toEqual([{ name: "Pizzaria Bella", count: 2 }, { name: "Mercadinho", count: 1 }]);
    expect(m.affected.neighborhoods).toEqual([{ name: "Centro", count: 2 }, { name: "Vila Nova", count: 1 }]);
  });
});

describe("organizar por", () => {
  const m = buildMonitor(data({
    orders: [lateKitchen("s1", "Pizzaria Bella"), lateKitchen("s1", "Pizzaria Bella"), waiting({ store_id: "s1", store_name: "Pizzaria Bella", neighborhood: "Vila Nova" })],
    rides: [ride({ created_at: ago(6) })],
  }), NOW);
  it("serviço", () => {
    expect(groupMonitor(m, "servico").map((g) => [g.name, g.count])).toEqual([["Delivery", 3], ["Mototáxi", 1]]);
  });
  it("loja, dizendo o que pesa dentro dela", () => {
    const g = groupMonitor(m, "loja")[0]!;
    expect(g).toMatchObject({ name: "Pizzaria Bella", count: 3, store_id: "s1" });
    expect(g.parts).toEqual([{ title: "Cozinha atrasada", count: 2 }, { title: "Faltam entregadores", count: 1 }]);
  });
  it("bairro, com o mais atrasado na frente quando empata", () => {
    expect(groupMonitor(m, "bairro").map((g) => [g.name, g.count])).toEqual([["Centro", 2], ["Vila Nova", 1], ["Rodoviária", 1]]);
  });
});

describe("se a solução funcionou", () => {
  const action = (p: Partial<MonitorAction>): MonitorAction => ({
    id: "a1", cause: "sem_entregador", cause_key: "sem_entregador", title: "Faltam entregadores", steps: [{ key: "limite", ok: true, detail: "2 para 3" }],
    subject: {}, before_count: 3, source: "manual", created_at: ago(8), undone_at: null, by: "Reinaldo", ...p,
  });
  const three = buildMonitor(data({ orders: [waiting(), waiting(), waiting()] }), NOW);
  const one = buildMonitor(data({ orders: [waiting()] }), NOW);
  const none = buildMonitor(data({}), NOW);
  it("compara com quantos atrasos a causa tinha", () => {
    expect(actionOutcome(action({}), one, NOW)).toEqual({ tone: "ok", text: "funcionando: de 3 para 1" });
    expect(actionOutcome(action({}), none, NOW)).toEqual({ tone: "ok", text: "resolvido: eram 3, não sobrou nenhum" });
    expect(actionOutcome(action({}), three, NOW)).toEqual({ tone: "wait", text: "ainda não bastou: continuam 3" });
    expect(actionOutcome(action({ created_at: ago(2) }), three, NOW)).toEqual({ tone: "wait", text: "aplicado, esperando o efeito" });
  });
  it("passo que falhou e ação desfeita aparecem como são", () => {
    expect(actionOutcome(action({ steps: [{ key: "chamar_desligados", ok: false, detail: "Os entregadores já foram chamados às 16:10." }] }), three, NOW))
      .toEqual({ tone: "bad", text: "não foi aplicado: Os entregadores já foram chamados às 16:10." });
    expect(actionOutcome(action({ undone_at: ago(1) }), three, NOW)).toEqual({ tone: "muted", text: "desfeito" });
  });
  it("cozinha cheia mede só as lojas que foram marcadas", () => {
    const m = buildMonitor(data({ orders: [lateKitchen("s1", "A"), lateKitchen("s2", "B"), lateKitchen("s2", "B")] }), NOW);
    const a = action({ cause: "cozinha", cause_key: "cozinha", subject: { store_ids: ["s1"] }, before_count: 4, steps: [{ key: "cozinha_cheia", ok: true, detail: "1 loja" }] });
    expect(actionOutcome(a, m, NOW).text).toBe("funcionando: de 4 para 1");
  });
  it("entregador sem sinal: passar uma coleta não vira 'resolvido' se ele ainda tem pedido parado", () => {
    const gone = { status: "coletado" as const, accepted_at: ago(40), ready_at: ago(22), picked_at: ago(15), partner_id: "p7", partner_name: "Diego R.", partner_accepted_at: ago(30), partner_at_store_at: ago(20), gps_at: ago(12) };
    const still = buildMonitor(data({ orders: [order(gone)] }), NOW);
    const a = action({ cause: "sem_sinal", cause_key: "sem_sinal:p7", subject: { order_ids: ["o-passado"], partner_id: "p7" }, before_count: 2, steps: [{ key: "passar_pedido", ok: true, detail: "#1878 com Gabriel R." }] });
    expect(actionOutcome(a, still, NOW).text).toBe("funcionando: de 2 para 1");
    expect(actionOutcome(a, none, NOW).text).toBe("resolvido: eram 2, não sobrou nenhum");
  });
  it("encomenda passada: mede só as que foram passadas, não as que chegaram depois", () => {
    const fresh = buildMonitor(data({ rides: [ride({ id: "r9", kind: "encomenda", created_at: ago(7) })] }), NOW);
    const key = fresh.causes[0]!.key;
    const a = action({ cause: fresh.causes[0]!.kind, cause_key: key, subject: { ride_ids: ["r1"] }, before_count: 1, steps: [{ key: "passar_corrida", ok: true, detail: "1 passada" }] });
    expect(monitorScope(fresh.items, key, { ride_ids: ["r9"] })).toHaveLength(1);
    expect(actionOutcome(a, fresh, NOW).text).toBe("resolvido: eram 1, não sobrou nenhum");
  });
  it("só tem Desfazer o que tem volta", () => {
    expect(canUndoAction(action({}))).toBe(true);
    expect(canUndoAction(action({ steps: [{ key: "avisar_clientes", ok: true, detail: "3 avisados" }] }))).toBe(false);
    expect(canUndoAction(action({ steps: [{ key: "limite", ok: false, detail: "erro" }] }))).toBe(false);
    expect(canUndoAction(action({ undone_at: ago(1) }))).toBe(false);
    expect(canUndoAction(action({ steps: [{ key: "chuva", ok: true, detail: "Chuva ligada até 20:00" }] }))).toBe(true);
  });
  it("ajuste trocado por outro mais novo da mesma ferramenta perde o Desfazer", () => {
    const adj = (id: string, cause_key: string, min: number) => action({ id, cause: "ajuste", cause_key, created_at: ago(min) });
    const list = [adj("novo", "ajuste:limite", 2), adj("velho", "ajuste:limite", 9), adj("prazo", "ajuste:prazo", 5), action({ id: "causa", created_at: ago(30) })];
    expect([...staleAdjusts(list, NOW)]).toEqual(["velho"]);
    // a ordem da lista não importa: vale a hora
    expect([...staleAdjusts([...list].reverse(), NOW)]).toEqual(["velho"]);
    // solução de uma causa (não é ajuste solto) nunca entra
    expect(staleAdjusts([action({ id: "c1", created_at: ago(40) }), action({ id: "c2", created_at: ago(3) })], NOW).size).toBe(0);
  });
  it("os modos contam como uma ferramenta só, e modo vencido (2 horas) não tem mais o que desfazer", () => {
    const mode = (id: string, m: string, min: number) => action({ id, cause: "ajuste", cause_key: `modo:${m}`, created_at: ago(min) });
    expect([...staleAdjusts([mode("forte", "pico_forte", 4), mode("pico", "pico", 20)], NOW)]).toEqual(["pico"]);
    expect(staleAdjusts([mode("agora", "pico", 119)], NOW).size).toBe(0);
    expect([...staleAdjusts([mode("vencido", "pico", 121)], NOW)]).toEqual(["vencido"]);
  });
});

describe("subindo ou caindo", () => {
  it("guarda um ponto por minuto e joga fora o que passou de meia hora", () => {
    let h = pushMonitorSample([], 10, NOW - 40 * 60000);
    h = pushMonitorSample(h, 12, NOW - 10 * 60000);
    h = pushMonitorSample(h, 14, NOW - 10 * 60000 + 20_000);
    h = pushMonitorSample(h, 20, NOW);
    expect(h).toEqual([{ t: NOW - 10 * 60000, total: 14 }, { t: NOW, total: 20 }]);
  });
  it("com histórico compara com 10 min atrás; sem histórico, conta quem entrou em atraso agora", () => {
    const h = [{ t: NOW - 10 * 60000, total: 41 }, { t: NOW - 60000, total: 49 }];
    expect(monitorTrend(h, 50, 3, NOW)).toEqual({ tone: "up", text: "subindo: 9 a mais em 10 min" });
    expect(monitorTrend(h, 35, 0, NOW)).toEqual({ tone: "down", text: "caindo: 6 a menos em 10 min" });
    // sem histórico (tela recém-aberta) não afirma que subiu: só conta quem entrou em atraso
    expect(monitorTrend([], 50, 6, NOW)).toEqual({ tone: "up", text: "6 entraram em atraso nos últimos 10 min" });
    expect(monitorTrend([], 50, 1, NOW)).toEqual({ tone: "up", text: "1 entrou em atraso nos últimos 10 min" });
    expect(monitorTrend([], 0, 0, NOW)).toEqual({ tone: "flat", text: "tudo no prazo" });
  });
});
