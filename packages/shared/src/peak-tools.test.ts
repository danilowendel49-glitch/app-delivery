import { describe, expect, it } from "vitest";
import type { MonitorData, MonitorPartner, MonitorRide } from "./city-monitor";
import {
  autopilotRule, autopilotStatus, autopilotToggle, buildPeakTools, peakModeStatus, peakModeSummary,
  type AutopilotStep, type PeakAutopilot, type PeakOnRoute, type PeakToolsData,
} from "./peak-tools";

const NOW = new Date("2026-12-28T16:24:00-03:00").getTime();
const ago = (m: number) => new Date(NOW - m * 60000).toISOString();
const inMin = (m: number) => new Date(NOW + m * 60000).toISOString();
const courier = (active: number, free = false): MonitorPartner => ({ id: `p${Math.random()}`, name: "Gabriel M.", mode: "entregas", active, free, gps_at: ago(1) });
const pilot = (free: boolean): MonitorPartner => ({ id: `m${Math.random()}`, name: "Jonas P.", mode: "moto", active: free ? 0 : 99, free, gps_at: ago(1) });
const ride = (p: Partial<MonitorRide>): MonitorRide => ({
  id: `r${Math.random()}`, number: 87, kind: "moto", status: "procurando", created_at: ago(2), accepted_at: null, picked_at: null, pickup: "Rodoviária", dropoff: "Centro",
  partner_id: null, partner_name: null, gps_at: null, dispatch_alert: false, sos_at: null, nearest: null, ...p,
});
const monitor = (p: Partial<MonitorData>): MonitorData => ({
  checked_at: new Date(NOW).toISOString(), rules: {}, orders: [], rides: [], swaps: [], partners: [], offline: { couriers: 0, pilots: 0 },
  capacity: { waiting: 0, waiting_ready: 0, free_partners: 0, online_partners: 0, mode: "auto", active: false, extra_minutes: 10 },
  limit: { now: 2, normal: 2, until: null },
  services: { encomenda: { enabled: true, paused: false, paused_until: null }, moto: { enabled: true, paused: false, paused_until: null } },
  call: null, late_pending: 0, peak_boost_until: null, peak_bonus_cents: 100, can_peak: true, actions: [], claims: [], ...p,
});
const tools = (p: Partial<PeakToolsData>): PeakToolsData => ({
  mode: { key: "normal" },
  presets: { pico: { limit: 3, eta_minutes: 10 }, pico_forte: { limit: 4, eta_minutes: 20, pause_parcels: true }, chuva: { eta_minutes: 15, rain: true } },
  rain: { on: false, until: null, bonus_cents: 150, extra_cents: 200, can_switch: true, is_admin: true },
  short_radius: { auto: true, km: 3, active: false, off_until: null },
  pilot_call: null,
  can: { admin: true, network: false, rain: true, peak: true }, ...p,
});
const tool = (m: MonitorData, t: PeakToolsData, key: string) => buildPeakTools(m, t, NOW).flatMap((g) => g.tools).find((x) => x.key === key)!;

describe("modos da operação", () => {
  it("cada cartão diz o que o modo liga, com os números da cidade", () => {
    const m = monitor({});
    expect(peakModeSummary("normal", m, tools({}))).toBe("2 por entregador e prazo normal");
    expect(peakModeSummary("pico", m, tools({}))).toBe("3 por entregador e prazo + 10 min");
    expect(peakModeSummary("pico_forte", m, tools({}))).toBe("4 por entregador, prazo + 20 min e encomendas em pausa");
    expect(peakModeSummary("chuva", m, tools({}))).toBe("valores de chuva e prazo + 15 min");
  });
  it("não promete pausar encomendas numa cidade sem encomendas, nem chuva sem valores", () => {
    const m = monitor({ services: { encomenda: { enabled: false, paused: false, paused_until: null } } });
    expect(peakModeSummary("pico_forte", m, tools({}))).toBe("4 por entregador e prazo + 20 min");
    expect(peakModeSummary("chuva", m, tools({ rain: { on: false, until: null, bonus_cents: 0, extra_cents: 0, can_switch: true, is_admin: true } })))
      .toBe("chuva (sem valores definidos) e prazo + 15 min");
  });
  it("a linha do modo diz quem ligou, até quando e o que ficou de fora", () => {
    expect(peakModeStatus(tools({}), NOW).text).toContain("modo Normal");
    const st = peakModeStatus(tools({ mode: { key: "chuva", since: ago(20), until: inMin(100), by: "Reinaldo",
      steps: [{ key: "prazo_cidade", ok: true, detail: "Prazo do app com + 15 min por 2 horas" }, { key: "chuva", ok: false, detail: "O franqueado ainda não definiu os valores da chuva" }] } }), NOW);
    expect(st.text).toBe("Modo Chuva ligado às 16:04 por Reinaldo. Volta ao Normal sozinho às 18:04 (faltam 1 h 40 min).");
    const mode = (sinceMin: number, untilMin: number) => tools({ mode: { key: "pico", since: ago(sinceMin), until: inMin(untilMin), steps: [], by: null } });
    expect(peakModeStatus(mode(0, 120), NOW).text).toBe("Modo Pico ligado às 16:24. Volta ao Normal sozinho às 18:24 (faltam 2 h).");
    expect(peakModeStatus(mode(119, 1), NOW).text).toBe("Modo Pico ligado às 14:25. Volta ao Normal sozinho às 16:25 (falta 1 min).");
    expect(st.missed).toEqual(["O franqueado ainda não definiu os valores da chuva"]);
  });
});

describe("o que acontece se usar agora", () => {
  it("entregas por entregador: conta as vagas que 1 a mais abre", () => {
    const m = monitor({ partners: [courier(2), courier(2), courier(1, true), courier(0, true)], capacity: { waiting: 6, waiting_ready: 5, free_partners: 2, online_partners: 4, mode: "auto", active: false, extra_minutes: 10 } });
    const t = tool(m, tools({}), "limite");
    expect(t.now).toBe("2");
    expect(t.effect).toBe("Com 3, abre 2 vagas agora para os 5 prontos esperando.");
    expect(tool(monitor({ limit: { now: 5, normal: 2, until: inMin(60) } }), tools({}), "limite")).toMatchObject({ now: "5, até 17:24", effect: "Já está no máximo (5).", tone: "on" });
    expect(tool(monitor({ partners: [courier(1, true)], capacity: { waiting: 0, waiting_ready: 0, free_partners: 1, online_partners: 1, mode: "auto", active: false, extra_minutes: 10 } }), tools({}), "limite").effect)
      .toBe("Com 3 não muda nada agora: nenhum entregador está cheio (1 livre).");
  });
  it("bônus: mostra quanto custa com os pedidos que esperam, em centavos certos", () => {
    const m = monitor({ peak_bonus_cents: 150, capacity: { waiting: 21, waiting_ready: 15, free_partners: 0, online_partners: 9, mode: "auto", active: true, extra_minutes: 10 } });
    expect(tool(m, tools({}), "bonus").effect).toBe("Cerca de R$ 31,50 se os 21 que esperam saírem nessa hora.");
    expect(tool(monitor({ can_peak: false }), tools({}), "bonus").blocked).toBe("O franqueado não liberou esta ferramenta para você");
    expect(tool(monitor({ peak_boost_until: inMin(40) }), tools({}), "bonus")).toMatchObject({ now: "Ligado até 17:04", tone: "on" });
  });
  it("chamar desligados: respeita a espera de 30 min e diz quantos entraram", () => {
    expect(tool(monitor({ offline: { couriers: 4, pilots: 0 } }), tools({}), "chamar")).toMatchObject({ effect: "4 entregadores desligados recebem o aviso.", blocked: undefined });
    const called = tool(monitor({ offline: { couriers: 4, pilots: 0 }, call: { at: ago(12), called: 4, next_at: inMin(18), came: 2 } }), tools({}), "chamar");
    expect(called.effect).toBe("4 chamados, 2 entraram. Dá para chamar de novo às 16:42.");
    expect(called.blocked).toBe("De novo às 16:42");
    expect(tool(monitor({}), tools({}), "chamar").blocked).toBe("Ninguém desligado");
  });
  it("prazo do app e chuva dizem o efeito de verdade", () => {
    expect(tool(monitor({}), tools({}), "prazo").effect).toBe("Quem pedir agora já vê o prazo maior e só entrega até 3 km. Pedidos já feitos não mudam.");
    expect(tool(monitor({}), tools({ short_radius: { auto: false, km: 3, active: false, off_until: null } }), "prazo").effect).toBe("Quem pedir agora já vê o prazo maior. Pedidos já feitos não mudam.");
    expect(tool(monitor({ capacity: { waiting: 0, waiting_ready: 0, free_partners: 0, online_partners: 0, mode: "ligado", active: true, extra_minutes: 20 } }), tools({}), "prazo").now).toBe("+ 20 min");
    expect(tool(monitor({}), tools({}), "chuva").effect).toBe("Entregador ganha + R$ 1,50 por entrega e o cliente paga + R$ 2,00 na taxa.");
    expect(tool(monitor({}), tools({ can: { admin: false, network: false, rain: false, peak: true } }), "chuva").blocked).toBe("O franqueado não liberou esta ferramenta para você");
  });
  it("encomendas e mototáxi: ligado, em pausa com hora e desligado", () => {
    const paused = monitor({ services: { encomenda: { enabled: true, paused: true, paused_until: inMin(30) }, moto: { enabled: false, paused: false, paused_until: null } },
      rides: [ride({ kind: "encomenda", status: "a_caminho" }), ride({ kind: "encomenda", status: "procurando" })] });
    expect(tool(paused, tools({}), "encomendas")).toMatchObject({ now: "Em pausa até 16:54", tone: "warn", effect: "1 em andamento continua." });
    expect(tool(paused, tools({}), "mototaxi")).toMatchObject({ now: "Desligado", tone: "off", effect: "Só a rede liga o mototáxi numa cidade." });
    expect(tool(paused, tools({}), "pilotos").blocked).toBe("Mototáxi desligado");
    const franq = monitor({ services: { encomenda: { enabled: true, paused: true, paused_until: null } } });
    expect(tool(franq, tools({}), "encomendas").now).toBe("Em pausa pelo franqueado");
    const moto = monitor({ partners: [pilot(true), pilot(false), pilot(false)], rides: [ride({})], offline: { couriers: 0, pilots: 2 } });
    expect(tool(moto, tools({}), "mototaxi").effect).toBe("Pausando, 1 corrida que já existe continua. Agora há 1 piloto livre de 3 e 1 corrida esperando.");
    const motoPaused = monitor({ partners: [pilot(true)], services: { moto: { enabled: true, paused: true, paused_until: inMin(20) } } });
    expect(tool(motoPaused, tools({}), "mototaxi")).toMatchObject({ now: "Em pausa até 16:44", effect: "Agora há 1 piloto livre de 1." });
    expect(tool(monitor({ partners: [pilot(true)] }), tools({}), "mototaxi").effect).toBe("Pausando, ninguém novo pede corrida. Agora há 1 piloto livre de 1.");
    expect(tool(moto, tools({}), "pilotos").effect).toBe("2 pilotos desligados recebem o aviso.");
    expect(tool(moto, tools({ pilot_call: { at: ago(5), called: 2, next_at: inMin(25) } }), "pilotos")).toMatchObject({ now: "Chamados às 16:19", blocked: "De novo às 16:49" });
  });
  it("as três seções vêm na ordem dos serviços, com a situação de cada um", () => {
    const g = buildPeakTools(monitor({ capacity: { waiting: 21, waiting_ready: 15, free_partners: 2, online_partners: 14, mode: "auto", active: true, extra_minutes: 10 } }), tools({}), NOW);
    expect(g.map((x) => x.label)).toEqual(["Delivery", "Encomendas", "Mototáxi"]);
    expect(g[0]).toMatchObject({ headline: "21 esperando entregador", note: "2 livres de 14 na rua" });
    expect(g[0]!.tools.map((x) => x.key)).toEqual(["limite", "chamar", "bonus", "prazo", "chuva"]);
  });
});

describe("automático: quem decide cada ferramenta", () => {
  const why = "6 prontos esperando entregador há 4 min e nenhum com vaga";
  const step = (key: AutopilotStep["key"], due: boolean, reason: string | null = null): AutopilotStep => ({ key, due, reason });
  const ap = (p: Partial<PeakAutopilot>, steps: AutopilotStep[] = []): PeakAutopilot => ({
    enabled: true, tools: ["limite", "chamar"], min_waiting: 5, wait_minutes: 3, max_limit: 4, today: 0,
    plan: { tight: steps.some((x) => x.due), late: 6, free: 0, online: 4, steps }, ...p,
  });
  const who = (key: string, a?: PeakAutopilot) => tool(monitor({}), tools({ autopilot: a }), key).who;

  it("prazo já é do sistema; o que custa dinheiro ou segura passageiro é sempre de uma pessoa", () => {
    expect(who("prazo", ap({}))).toEqual({ kind: "fixed", label: "Sozinho", note: "já sobe sozinho quando o movimento aperta" });
    expect(who("bonus", ap({}))).toMatchObject({ kind: "fixed", label: "Você" });
    expect(who("chuva", ap({}))).toMatchObject({ kind: "fixed", label: "Você" });
    expect(who("mototaxi", ap({}))).toMatchObject({ kind: "fixed", label: "Você" });
  });
  it("as quatro ferramentas com escolha mostram o que o franqueado marcou", () => {
    const a = ap({ tools: ["limite", "pilotos"] });
    expect(who("limite", a)).toMatchObject({ kind: "choice", key: "limite", auto: true });
    expect(who("chamar", a)).toMatchObject({ kind: "choice", key: "chamar", auto: false, note: null });
    expect(who("encomendas", a)).toMatchObject({ kind: "choice", key: "encomendas", auto: false });
    expect(who("pilotos", a)).toMatchObject({ kind: "choice", key: "pilotos", auto: true });
    // página antiga, sem o bloco do automático: tudo com a pessoa, sem recado
    expect(who("limite")).toEqual({ kind: "choice", key: "limite", auto: false, note: null, tone: "idle" });
  });
  it("na hora do aperto diz se o sistema vai agir ou só o que ele faria", () => {
    const due = [step("limite", true, why), step("chamar", true, why)];
    expect(who("limite", ap({}, due))).toMatchObject({ tone: "due", note: `age no próximo minuto: ${why}` });
    // a ferramenta ficou com a pessoa: vira sugestão
    expect(who("chamar", ap({ tools: ["limite"] }, due))).toMatchObject({ auto: false, tone: "due", note: `o sistema faria agora: ${why}` });
    // automático desligado: mesmo marcada como Sozinho, é só sugestão
    expect(who("limite", ap({ enabled: false }, due))).toMatchObject({ auto: true, tone: "due", note: `o sistema faria agora: ${why}` });
  });
  it("fora da hora explica por que não age, ou lembra o teto", () => {
    expect(who("limite", ap({}, [step("limite", false, "já está no teto de 4")]))).toMatchObject({ tone: "wait", note: "agora não: já está no teto de 4" });
    expect(who("limite", ap({}, [step("limite", false)]))).toMatchObject({ tone: "idle", note: "sobe 1 por vez, até 4" });
    expect(who("chamar", ap({ enabled: false }))).toMatchObject({ tone: "idle", note: "vale quando o automático estiver ligado" });
    // com a pessoa e sem aperto: sem recado
    expect(who("encomendas", ap({}, [step("encomendas", false, "as encomendas já estão em pausa")]))).toMatchObject({ auto: false, note: null });
  });
  it("a regra e o estado em uma frase, com os números da cidade", () => {
    expect(autopilotRule(ap({ min_waiting: 3, wait_minutes: 5, max_limit: 3 })))
      .toBe('Quando 3 pedidos prontos esperam entregador há 5 min ou mais, o sistema usa sozinho as ferramentas marcadas como "Sozinho". As entregas por entregador sobem 1 por vez, até 3.');
    expect(autopilotStatus(ap({ enabled: false }))).toEqual({ tone: "off", text: "Desligado: o sistema só mostra o que faria, e quem age é você." });
    expect(autopilotStatus(ap({ enabled: false }, [step("limite", true, why)])))
      .toEqual({ tone: "tight", text: "Desligado: quem age é você. Aperto agora: 6 pedidos prontos esperando há 3 min ou mais." });
    expect(autopilotStatus(ap({}))).toEqual({ tone: "on", text: "Ligado, sem aperto agora. Ainda não precisou agir hoje." });
    expect(autopilotStatus(ap({ today: 1 }, [step("limite", true, why)])))
      .toEqual({ tone: "tight", text: "Ligado. Aperto agora: 6 pedidos prontos esperando há 3 min ou mais. Agiu 1 vez hoje." });
    expect(autopilotStatus(ap({ today: 3 })).text).toBe("Ligado, sem aperto agora. Agiu 3 vezes hoje.");
  });
  it("pedido no caminho: sem botão para a pessoa, o franqueado só liga e desliga", () => {
    const route = (p: Partial<PeakOnRoute>): PeakOnRoute => ({ auto_dispatch: true, max_detour_m: 800, late: 6, fit: 2, today_offered: 0, today_accepted: 0, ...p });
    const row = (a: PeakAutopilot | undefined, r: Partial<PeakOnRoute>, m: Partial<MonitorData> = {}) => tool(monitor(m), tools({ autopilot: a, on_route: route(r) }), "caminho");
    // página antiga (banco sem o bloco): a linha não aparece
    expect(tool(monitor({}), tools({ autopilot: ap({}) }), "caminho")).toBeUndefined();
    // vem logo depois das entregas por entregador
    expect(buildPeakTools(monitor({}), tools({ autopilot: ap({}), on_route: route({}) }), NOW)[0]!.tools.map((x) => x.key).slice(0, 3)).toEqual(["limite", "caminho", "chamar"]);

    const off = row(ap({}), {});
    expect(off.about).toBe('Pedido pronto que espera há 3 min ou mais vai para o entregador com vaga que passa perto (desvio de até 800 m). No celular dele aparece "No seu caminho".');
    expect(off).toMatchObject({ now: "Desligado", tone: "idle", effect: "2 dos 6 pedidos que esperam têm entregador com vaga passando perto." });
    expect(off.who).toEqual({ kind: "choice", key: "caminho", auto: false, manual: "Desligado", tone: "due", note: "o sistema encaixaria agora 2 pedidos em quem passa perto" });

    const on = row(ap({ tools: ["limite", "caminho"] }), { today_offered: 5, today_accepted: 1 });
    expect(on).toMatchObject({ now: "Ligado · hoje 5 ofertas, 1 aceita", tone: "on" });
    expect(on.who).toMatchObject({ auto: true, tone: "due", note: "encaixa na próxima oferta: 2 pedidos com entregador passando perto" });
    expect(row(ap({ tools: ["caminho"] }), { fit: 0 }).who).toMatchObject({ tone: "idle", note: "olha a rota de quem tem vaga a cada pedido pronto que espera" });
    // marcado, mas com o automático desligado, não vale: a linha diz Desligado e explica
    const waiting = row(ap({ enabled: false, tools: ["caminho"] }), {});
    expect(waiting).toMatchObject({ now: "Desligado", tone: "idle" });
    expect(waiting.who).toMatchObject({ auto: true, note: "vale quando o automático estiver ligado" });

    // o que aconteceria agora, caso a caso
    expect(row(ap({}), { late: 0, fit: 0 }).effect).toBe("Nenhum pedido pronto esperando entregador agora.");
    expect(row(ap({}), { late: 1, fit: 1 }).effect).toBe("O pedido que espera tem entregador com vaga passando perto.");
    expect(row(ap({}), { late: 3, fit: 3 }).effect).toBe("Os 3 pedidos que esperam têm entregador com vaga passando perto.");
    expect(row(ap({}), { late: 4, fit: 1 }).effect).toBe("1 dos 4 pedidos que esperam tem entregador com vaga passando perto.");
    expect(row(ap({}), { late: 4, fit: 0 }).effect).toBe("Nenhum entregador com vaga agora. Com mais entregas por entregador, o sistema encaixa os 4 que esperam em quem já passa perto.");
    expect(row(ap({}), { late: 4, fit: 0 }, { capacity: { waiting: 4, waiting_ready: 4, free_partners: 2, online_partners: 5, mode: "auto", active: false, extra_minutes: 10 } }).effect)
      .toBe("Nenhum dos 4 pedidos que esperam está no caminho de quem tem vaga.");
    // cidade em que a central passa o pedido na mão: a ferramenta não se aplica
    const manual = row(ap({ tools: ["caminho"] }), { auto_dispatch: false });
    expect(manual).toMatchObject({ effect: "Nesta cidade quem passa o pedido ao entregador é a central, então não se aplica.", blocked: "Despacho na mão" });
    expect(manual.who).toMatchObject({ note: "só vale em cidade com despacho automático" });
    expect(row(ap({}), { max_detour_m: 1500 }).about).toContain("desvio de até 1,5 km");
  });
  it("trocar uma ferramenta devolve a lista inteira, sempre na mesma ordem", () => {
    expect(autopilotToggle(ap({ tools: ["chamar"] }), "caminho", true)).toEqual(["caminho", "chamar"]);
    expect(autopilotToggle(ap({ tools: ["chamar"] }), "limite", true)).toEqual(["limite", "chamar"]);
    expect(autopilotToggle(ap({ tools: ["limite", "chamar"] }), "pilotos", true)).toEqual(["limite", "chamar", "pilotos"]);
    expect(autopilotToggle(ap({ tools: ["limite", "chamar"] }), "limite", false)).toEqual(["chamar"]);
    expect(autopilotToggle(ap({ tools: ["limite"] }), "limite", true)).toEqual(["limite"]);
  });
});

describe("avisar e trocar (29/12)", () => {
  const ap = (p: Partial<PeakAutopilot>): PeakAutopilot => ({
    enabled: true, tools: ["limite", "chamar"], min_waiting: 5, wait_minutes: 3, max_limit: 4, today: 0,
    plan: { tight: false, late: 0, free: 0, online: 4, steps: [] }, ...p,
  });
  const plan = (steps: AutopilotStep[]) => ({ tight: false, late: 0, free: 0, online: 0, steps });
  const withMore = (avisar: number, trocar: number, extra: Partial<PeakAutopilot> = {}) => ap({
    ...extra,
    plan: plan([
      { key: "avisar", due: avisar > 0, reason: avisar > 0 ? `${avisar} clientes passaram da previsão e ainda não foram avisados` : null, count: avisar },
      { key: "trocar", due: trocar > 0, reason: trocar > 0 ? `${trocar} pedidos com o entregador sem sinal antes da coleta` : null, count: trocar },
    ]),
  });
  const rowOf = (a: PeakAutopilot, k: string) => buildPeakTools(monitor({}), tools({ autopilot: a }), NOW)[0]!.tools.find((x) => x.key === k);
  it("só aparecem quando o banco manda o plano delas", () => {
    expect(rowOf(ap({}), "avisar")).toBeUndefined();
    expect(rowOf(withMore(0, 0), "avisar")).toBeDefined();
    expect(rowOf(withMore(0, 0), "trocar")).toBeDefined();
  });
  it("dizem quantos esperam e o que o sistema faria", () => {
    const a = rowOf(withMore(3, 0), "avisar")!;
    expect(a).toMatchObject({ now: "3 clientes sem aviso", effect: "3 clientes recebem a nova previsão no celular.", blocked: undefined });
    expect(a.who).toMatchObject({ kind: "choice", tone: "due", note: "o sistema faria agora: 3 clientes passaram da previsão e ainda não foram avisados" });
    expect(rowOf(withMore(0, 0), "avisar")).toMatchObject({ blocked: "Ninguém para avisar" });
    const t = rowOf(withMore(0, 2, { enabled: true, tools: ["trocar"] }), "trocar")!;
    expect(t.now).toBe("2 pedidos com entregador sem sinal");
    expect(t.who).toMatchObject({ auto: true, tone: "due", note: "age no próximo minuto: 2 pedidos com o entregador sem sinal antes da coleta" });
  });
  it("entram na lista na ordem de sempre", () => {
    expect(autopilotToggle(ap({ tools: ["limite", "chamar"] }), "avisar", true)).toEqual(["limite", "chamar", "avisar"]);
  });
});

describe("cozinha cheia e perguntar ao cliente (29/12)", () => {
  const ap = (p: Partial<PeakAutopilot>): PeakAutopilot => ({
    enabled: true, tools: [], min_waiting: 5, wait_minutes: 3, max_limit: 4, today: 0,
    plan: { tight: false, late: 0, free: 0, online: 4, steps: [
      { key: "cozinha", due: true, reason: "Burger da Praça com 3 pedidos passando do preparo", count: 1, subject: { store_ids: ["s1"] } },
      { key: "perguntar", due: false, reason: null, count: 2, minutes: 5 },
    ] }, ...p,
  });
  const rowOf = (a: PeakAutopilot, k: string) => buildPeakTools(monitor({}), tools({ autopilot: a }), NOW)[0]!.tools.find((x) => x.key === k)!;
  it("cozinha mostra a loja atrasando e o que o sistema faria", () => {
    const r = rowOf(ap({}), "cozinha");
    expect(r).toMatchObject({ now: "1 loja atrasando", blocked: undefined });
    expect(r.who).toMatchObject({ auto: false, tone: "due", note: "o sistema faria agora: Burger da Praça com 3 pedidos passando do preparo" });
  });
  it("perguntar usa o tempo da cidade", () => {
    const r = rowOf(ap({ tools: ["perguntar"] }), "perguntar");
    expect(r.about).toContain("em 5 min");
    expect(r.now).toBe("2 pedidos travados");
    expect(r.who).toMatchObject({ auto: true, tone: "due", note: "pergunta sozinho 5 min depois que o aceite trava" });
    expect(rowOf(ap({}), "perguntar").who).toMatchObject({ auto: false, note: "sem pergunta da loja, o pedido cancela" });
    expect(rowOf(ap({ enabled: false, tools: ["perguntar"] }), "perguntar").who).toMatchObject({ note: "vale quando o automático estiver ligado" });
  });
});
