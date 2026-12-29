// Ferramentas do pico: o modo da operação e, para cada ajuste, como está agora e o que aconteceria
// se fosse usado agora. Só contas e frases: quem aplica é o banco (city_set_mode e city_monitor_apply).
import type { MonitorActionStep, MonitorData } from "./city-monitor";
import { formatBRL } from "./money";
import { plural } from "./plural";

export type PeakModeKey = "normal" | "pico" | "pico_forte" | "chuva";
export type PeakPreset = { limit?: number; eta_minutes?: number; pause_parcels?: boolean; rain?: boolean };
export type PeakToolsData = {
  mode: { key: PeakModeKey; since?: string; until?: string; by?: string | null; steps?: MonitorActionStep[] };
  presets: Record<Exclude<PeakModeKey, "normal">, PeakPreset>;
  rain: { on: boolean; until: string | null; bonus_cents: number; extra_cents: number; can_switch: boolean; is_admin: boolean };
  short_radius: { auto: boolean; km: number; active: boolean; off_until: string | null };
  pilot_call: { at: string; called: number; next_at: string } | null;
  can: { admin: boolean; network: boolean; rain: boolean; peak: boolean };
  /** O automático do pico: o que o franqueado escolheu e o que o sistema faria agora. */
  autopilot?: PeakAutopilot;
  /** Pedido no caminho: quantos pedidos prontos esperam, em quantos há entregador com vaga passando perto e o dia. */
  on_route?: PeakOnRoute;
};
export type PeakOnRoute = { auto_dispatch: boolean; max_detour_m: number; late: number; fit: number; today_offered: number; today_accepted: number };

/** Ferramentas que o sistema pode usar sozinho (bônus e chuva custam dinheiro: ficam sempre com uma pessoa). */
export type AutopilotToolKey = "limite" | "chamar" | "encomendas" | "pilotos" | "caminho" | "avisar" | "trocar" | "cozinha" | "perguntar";
export type AutopilotStep = { key: Exclude<AutopilotToolKey, "caminho">; due: boolean; reason: string | null; subject?: Record<string, unknown>; count?: number; minutes?: number };
export type PeakAutopilot = {
  enabled: boolean; tools: AutopilotToolKey[]; min_waiting: number; wait_minutes: number; max_limit: number; today: number;
  plan: { tight: boolean; late: number; free: number; online: number; steps: AutopilotStep[] };
};
/** Faixas que o banco aceita (city_autopilot_save confere de novo). */
export const AUTOPILOT_RANGE = { min_waiting: [2, 30], wait_minutes: [1, 20], max_limit: [2, 5] } as const;

export const PEAK_MODE_LABEL: Record<PeakModeKey, string> = { normal: "Normal", pico: "Pico", pico_forte: "Pico forte", chuva: "Chuva" };
export const PEAK_MODES: PeakModeKey[] = ["normal", "pico", "pico_forte", "chuva"];

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const list = (parts: string[]) => (parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} e ${parts[parts.length - 1]}`);

/** A frase de baixo de cada cartão de modo: o que ele liga nesta cidade, com os números dela. */
export function peakModeSummary(key: PeakModeKey, m: MonitorData, t: PeakToolsData): string {
  if (key === "normal") return `${m.limit.normal} por entregador e prazo normal`;
  const p = t.presets[key];
  const parts: string[] = [];
  if (p.limit != null) parts.push(`${p.limit} por entregador`);
  if (p.rain) parts.push(t.rain.bonus_cents || t.rain.extra_cents ? "valores de chuva" : "chuva (sem valores definidos)");
  if (p.eta_minutes != null) parts.push(`prazo + ${p.eta_minutes} min`);
  if (p.pause_parcels && m.services.encomenda?.enabled) parts.push("encomendas em pausa");
  return list(parts);
}

/** A linha que explica o modo de agora: quem ligou, quando, até quando, e o que não entrou. */
export function peakModeStatus(t: PeakToolsData, now: number): { text: string; missed: string[] } {
  const md = t.mode;
  if (md.key === "normal" || !md.since || !md.until) return { text: "Operação no modo Normal. Escolha um modo para ligar vários ajustes de uma vez; todos voltam sozinhos em 2 horas.", missed: [] };
  const left = Math.max(0, Math.round((new Date(md.until).getTime() - now) / 60000));
  const missed = (md.steps ?? []).filter((s) => !s.ok && s.detail).map((s) => s.detail as string);
  const leftText = left >= 60 ? `${Math.floor(left / 60)} h${left % 60 ? ` ${left % 60} min` : ""}` : `${left} min`;
  return {
    text: `Modo ${PEAK_MODE_LABEL[md.key]} ligado às ${hhmm(md.since)}${md.by ? ` por ${md.by}` : ""}. Volta ao Normal sozinho às ${hhmm(md.until)}${left > 0 ? ` (${left === 1 ? "falta" : "faltam"} ${leftText})` : ""}.`,
    missed,
  };
}

export type PeakToolKey = "limite" | "caminho" | "chamar" | "bonus" | "prazo" | "chuva" | "encomendas" | "mototaxi" | "pilotos" | "avisar" | "trocar" | "cozinha" | "perguntar";
export type PeakTool = {
  key: PeakToolKey;
  service: "comida" | "encomenda" | "moto";
  title: string;
  about: string;
  /** como está agora, em poucas palavras */
  now: string;
  /** ligado, pausado etc. (para a cor do estado) */
  tone: "on" | "off" | "warn" | "idle";
  /** o que acontece se usar agora */
  effect: string;
  /** por que não dá para usar (sem permissão, espera do chamado). Vazio = dá. */
  blocked?: string;
  /** quem decide: a pessoa, ou o sistema sozinho (coluna "Quem decide") */
  who: PeakToolWho;
};
/**
 * choice: o franqueado escolhe entre "Você" e "Sozinho". fixed: não tem escolha (o prazo já é do sistema;
 * o que custa dinheiro ou tira um serviço do ar é sempre de uma pessoa). `manual` troca o nome do lado
 * "Você" quando não existe botão para uma pessoa usar (o pedido no caminho é "Desligado" ou "Sozinho").
 */
export type PeakToolWho =
  | { kind: "choice"; key: AutopilotToolKey; auto: boolean; note: string | null; tone: "due" | "wait" | "idle"; manual?: string }
  | { kind: "fixed"; label: "Você" | "Sozinho"; note: string };
export type PeakToolGroup = { service: PeakTool["service"]; label: string; headline: string; note: string | null; tools: PeakTool[] };

const active = (iso: string | null | undefined, now: number) => (iso != null && new Date(iso).getTime() > now ? iso : null);

/** Monta as três seções da tabela (delivery, encomendas, mototáxi). */
export function buildPeakTools(m: MonitorData, t: PeakToolsData, now: number): PeakToolGroup[] {
  const couriers = m.partners.filter((p) => p.mode === "entregas");
  const pilots = m.partners.filter((p) => p.mode === "moto");
  const free = m.capacity?.free_partners ?? couriers.filter((p) => p.free).length;
  const online = m.capacity?.online_partners ?? couriers.length;
  const waiting = m.capacity?.waiting ?? 0;
  const ready = m.capacity?.waiting_ready ?? 0;
  const lim = m.limit.now;
  const slots = couriers.filter((p) => p.active === lim).length;
  const call = m.call && new Date(m.call.next_at).getTime() > now ? m.call : null;
  const boost = active(m.peak_boost_until, now);
  const busyOn = m.capacity?.mode === "ligado";
  const extra = m.capacity?.extra_minutes ?? 10;
  const parcels = m.rides.filter((r) => r.kind === "encomenda");
  const rides = m.rides.filter((r) => r.kind === "moto");
  const parcelsWaiting = parcels.filter((r) => r.status === "procurando").length;
  const ridesWaiting = rides.filter((r) => r.status === "procurando");
  const sv = (k: "encomenda" | "moto") => m.services[k] ?? { enabled: false, paused: false, paused_until: null };
  const svNow = (k: "encomenda" | "moto"): Pick<PeakTool, "now" | "tone"> => {
    const s = sv(k);
    if (!s.enabled) return { now: "Desligado", tone: "off" };
    if (s.paused) return { now: s.paused_until ? `Em pausa até ${hhmm(s.paused_until)}` : "Em pausa pelo franqueado", tone: "warn" };
    return { now: "Ligado", tone: "on" };
  };

  const stepOf = (k: AutopilotToolKey) => t.autopilot?.plan.steps.find((x) => x.key === k);
  const late = stepOf("avisar")?.count ?? 0;
  const silent = stepOf("trocar")?.count ?? 0;
  const kitchens = stepOf("cozinha")?.count ?? 0;
  const locked = stepOf("perguntar")?.count ?? 0;
  const askMin = stepOf("perguntar")?.minutes ?? 2;
  // Avisar e trocar só aparecem quando o banco manda o plano delas (city_autopilot_more)
  const moreTools = ([
    {
      key: "avisar", service: "comida", title: "Avisar clientes atrasados",
      about: "Manda no celular do cliente cujo pedido passou da previsão a nova hora de chegada. Uma vez por pedido. Não custa nada.",
      now: late > 0 ? `${plural(late, "cliente sem aviso", "clientes sem aviso")}` : "Ninguém para avisar",
      tone: late > 0 ? "warn" : "idle",
      effect: late > 0 ? `${plural(late, "cliente recebe", "clientes recebem")} a nova previsão no celular.` : "Nenhum pedido passou da previsão sem aviso.",
      blocked: late === 0 ? "Ninguém para avisar" : undefined,
    },
    {
      key: "trocar", service: "comida", title: "Trocar entregador sem sinal",
      about: "Pedido que ainda não saiu da loja, com o entregador sem sinal há 5 min ou mais, passa para o livre mais perto da loja. O novo recebe igual ao Passar.",
      now: silent > 0 ? `${plural(silent, "pedido", "pedidos")} com entregador sem sinal` : "Todos com sinal",
      tone: silent > 0 ? "warn" : "idle",
      effect: silent === 0 ? "Nenhum entregador sem sinal antes da coleta."
        : free === 0 ? "Ninguém livre perto da loja agora: ligue para o entregador." : `${silent === 1 ? "O pedido passa" : `Os ${silent} pedidos passam`} para quem está livre mais perto da loja.`,
    },
    {
      key: "cozinha", service: "comida", title: "Cozinha cheia",
      about: "Loja com 2 ou mais pedidos passando do tempo de preparo ganha + 20 min no prazo que o cliente vê, por 30 min. Depois volta sozinha.",
      now: kitchens > 0 ? `${plural(kitchens, "loja atrasando", "lojas atrasando")}` : "Nenhuma loja atrasando",
      tone: kitchens > 0 ? "warn" : "idle",
      effect: kitchens > 0 ? `${kitchens === 1 ? "A loja passa" : `As ${kitchens} lojas passam`} a mostrar + 20 min para quem pedir agora. Pedidos já feitos não mudam.`
        : "Nenhuma loja com 2 ou mais pedidos passando do preparo.",
      blocked: kitchens === 0 ? "Nenhuma loja atrasando" : undefined,
    },
    {
      key: "perguntar", service: "comida", title: "Perguntar ao cliente",
      about: `Quando a loja não aceita a tempo e não pergunta ao cliente em ${askMin} min, o sistema manda "ainda deseja o pedido? Sim / Não" em vez de cancelar. O tempo muda em Taxas e regras.`,
      now: locked > 0 ? `${plural(locked, "pedido travado", "pedidos travados")}` : "Nenhum pedido travado",
      tone: locked > 0 ? "warn" : "idle",
      effect: locked > 0 ? `${locked === 1 ? "O cliente recebe" : `Os ${locked} clientes recebem`} a pergunta se a loja não perguntar até ${askMin} min depois do aceite travar.`
        : "Nenhum pedido esperando a loja perguntar.",
    },
  ] satisfies Omit<PeakTool, "who">[] as Omit<PeakTool, "who">[]).filter((x) => stepOf(x.key as AutopilotToolKey) !== undefined);
  const route = t.on_route;
  const routeOn = Boolean(t.autopilot?.enabled && t.autopilot.tools.includes("caminho"));
  const routeTool: Omit<PeakTool, "who"> | null = route ? {
    key: "caminho", service: "comida", title: "Pedido no caminho",
    about: `Pedido pronto que espera há ${t.autopilot?.wait_minutes ?? 3} min ou mais vai para o entregador com vaga que passa perto (desvio de até ${meters(route.max_detour_m)}). No celular dele aparece "No seu caminho".`,
    now: !routeOn ? "Desligado"
      : route.today_offered > 0 ? `Ligado · hoje ${plural(route.today_offered, "oferta", "ofertas")}, ${route.today_accepted === 1 ? "1 aceita" : `${route.today_accepted} aceitas`}`
        : "Ligado · nenhuma oferta hoje",
    tone: routeOn ? "on" : "idle",
    effect: !route.auto_dispatch ? "Nesta cidade quem passa o pedido ao entregador é a central, então não se aplica."
      : route.late === 0 ? "Nenhum pedido pronto esperando entregador agora."
        : route.fit > 0 ? `${route.fit === route.late ? (route.late === 1 ? "O pedido que espera tem" : `Os ${route.late} pedidos que esperam têm`) : `${route.fit} dos ${route.late} pedidos que esperam ${route.fit === 1 ? "tem" : "têm"}`} entregador com vaga passando perto.`
          : free === 0 ? `Nenhum entregador com vaga agora. Com mais entregas por entregador, o sistema encaixa ${route.late === 1 ? "o pedido que espera" : `os ${route.late} que esperam`} em quem já passa perto.`
            : `${route.late === 1 ? "O pedido que espera não está" : `Nenhum dos ${route.late} pedidos que esperam está`} no caminho de quem tem vaga.`,
    blocked: route.auto_dispatch ? undefined : "Despacho na mão",
  } : null;

  const delivery: Omit<PeakTool, "who">[] = [
    {
      key: "limite", service: "comida", title: "Entregas por entregador",
      about: `Quantos pedidos cada um leva de uma vez. O normal da cidade é ${m.limit.normal}.`,
      now: m.limit.until ? `${lim}, até ${hhmm(m.limit.until)}` : `${lim}`,
      tone: lim > m.limit.normal ? "on" : "idle",
      effect: lim >= 5 ? "Já está no máximo (5)."
        : slots > 0 ? `Com ${lim + 1}, abre ${plural(slots, "vaga", "vagas")} agora${ready > 0 ? ` para os ${ready} prontos esperando` : ""}.`
          : online === 0 ? "Nenhum entregador ligado agora."
            : `Com ${lim + 1} não muda nada agora: nenhum entregador está cheio${free > 0 ? ` (${plural(free, "livre", "livres")})` : ""}.`,
    },
    ...(routeTool ? [routeTool] : []),
    {
      key: "chamar", service: "comida", title: "Chamar quem está desligado",
      about: "Manda um aviso no celular dos entregadores desligados. Sem obrigação. Uma vez a cada 30 min.",
      now: call ? `Chamados às ${hhmm(call.at)}` : "Não chamados",
      tone: call ? "on" : "idle",
      effect: call ? `${plural(call.called, "chamado", "chamados")}, ${call.came === 1 ? "1 entrou" : `${call.came} entraram`}. Dá para chamar de novo às ${hhmm(call.next_at)}.`
        : m.offline.couriers > 0 ? `${plural(m.offline.couriers, "entregador desligado recebe", "entregadores desligados recebem")} o aviso.` : "Ninguém desligado para chamar.",
      blocked: call ? `De novo às ${hhmm(call.next_at)}` : m.offline.couriers === 0 ? "Ninguém desligado" : undefined,
    },
    ...moreTools,
    {
      key: "bonus", service: "comida", title: "Bônus por entrega",
      about: `+ ${formatBRL(m.peak_bonus_cents)} por entrega durante 1 hora. Custa dinheiro da operação.`,
      now: boost ? `Ligado até ${hhmm(boost)}` : "Desligado",
      tone: boost ? "on" : "idle",
      effect: m.peak_bonus_cents <= 0 ? "O valor do bônus está em R$ 0,00 nas regras do pico."
        : waiting > 0 ? `Cerca de ${formatBRL(m.peak_bonus_cents * waiting)} se ${waiting === 1 ? "o pedido que espera sair" : `os ${waiting} que esperam saírem`} nessa hora.`
          : "Nenhum pedido esperando entregador agora.",
      blocked: m.can_peak ? undefined : "O franqueado não liberou esta ferramenta para você",
    },
    {
      key: "prazo", service: "comida", title: "Prazo do app",
      about: "Minutos a mais que o cliente vê antes de pedir, em todas as lojas, por 2 horas.",
      now: busyOn ? `+ ${extra} min` : m.capacity?.active ? `+ ${extra} min (ligou sozinho)` : "Normal",
      tone: busyOn || m.capacity?.active ? "on" : "idle",
      effect: `Quem pedir agora já vê o prazo maior${t.short_radius.auto ? ` e só entrega até ${t.short_radius.km} km` : ""}. Pedidos já feitos não mudam.`,
    },
    {
      key: "chuva", service: "comida", title: "Chuva",
      about: "Liga por 2 horas os valores de chuva que o franqueado definiu.",
      now: t.rain.on && t.rain.until ? `Ligada até ${hhmm(t.rain.until)}` : "Desligada",
      tone: t.rain.on ? "on" : "idle",
      effect: t.rain.bonus_cents || t.rain.extra_cents
        ? `Entregador ganha + ${formatBRL(t.rain.bonus_cents)} por entrega e o cliente paga + ${formatBRL(t.rain.extra_cents)} na taxa.`
        : "O franqueado ainda não definiu os valores da chuva.",
      blocked: !t.can.rain ? "O franqueado não liberou esta ferramenta para você" : !t.rain.on && !t.rain.bonus_cents && !t.rain.extra_cents ? "Sem valores definidos" : undefined,
    },
  ];

  const parcelTool: Omit<PeakTool, "who"> = {
    key: "encomendas", service: "encomenda", title: "Receber encomendas",
    about: "Pausar segura só os pedidos novos, com hora para voltar. Desligar tira o serviço do app.",
    ...svNow("encomenda"),
    effect: !sv("encomenda").enabled ? "Só o franqueado liga de novo."
      : sv("encomenda").paused ? `${plural(parcels.length - parcelsWaiting, "em andamento continua", "em andamento continuam")}.`
        : parcels.length ? `Pausando, ${plural(parcels.length, "que já existe continua", "que já existem continuam")} e os entregadores ficam só com comida.`
          : "Pausando, os entregadores ficam só com comida.",
  };
  const motoTool: Omit<PeakTool, "who"> = {
    key: "mototaxi", service: "moto", title: "Receber corridas",
    about: "Pausar segura só os pedidos novos de corrida, com hora para voltar.",
    ...svNow("moto"),
    effect: !sv("moto").enabled ? "Só a rede liga o mototáxi numa cidade."
      : `${sv("moto").paused
        ? (rides.length ? `${plural(rides.length, "corrida que já existia continua", "corridas que já existiam continuam")}. ` : "")
        : rides.length ? `Pausando, ${plural(rides.length, "corrida que já existe continua", "corridas que já existem continuam")}. ` : "Pausando, ninguém novo pede corrida. "
      }Agora há ${plural(pilots.filter((p) => p.free).length, "piloto livre", "pilotos livres")} de ${pilots.length}${ridesWaiting.length ? ` e ${plural(ridesWaiting.length, "corrida esperando", "corridas esperando")}` : ""}.`,
  };
  const pilotCall = t.pilot_call && new Date(t.pilot_call.next_at).getTime() > now ? t.pilot_call : null;
  const pilotTool: Omit<PeakTool, "who"> = {
    key: "pilotos", service: "moto", title: "Chamar pilotos desligados",
    about: "Manda um aviso no celular dos mototaxistas desligados. Sem obrigação. Uma vez a cada 30 min.",
    now: pilotCall ? `Chamados às ${hhmm(pilotCall.at)}` : "Não chamados",
    tone: pilotCall ? "on" : "idle",
    effect: pilotCall ? `${plural(pilotCall.called, "chamado", "chamados")}. Dá para chamar de novo às ${hhmm(pilotCall.next_at)}.`
      : m.offline.pilots > 0 ? `${plural(m.offline.pilots, "piloto desligado recebe", "pilotos desligados recebem")} o aviso.` : "Nenhum piloto desligado para chamar.",
    blocked: !sv("moto").enabled ? "Mototáxi desligado" : pilotCall ? `De novo às ${hhmm(pilotCall.next_at)}` : m.offline.pilots === 0 ? "Ninguém desligado" : undefined,
  };

  const withWho = (list: Omit<PeakTool, "who">[]): PeakTool[] => list.map((x) => ({ ...x, who: peakToolWho(x.key, t) }));
  return [
    {
      service: "comida", label: "Delivery",
      headline: waiting > 0 ? `${waiting} esperando entregador` : "ninguém esperando entregador",
      note: `${plural(free, "livre", "livres")} de ${online} na rua`,
      tools: withWho(delivery),
    },
    {
      service: "encomenda", label: "Encomendas",
      headline: parcelsWaiting > 0 ? `${parcelsWaiting} esperando entregador` : "nenhuma esperando",
      note: `${parcels.length} andando · usam os mesmos entregadores do delivery`,
      tools: withWho([parcelTool]),
    },
    {
      service: "moto", label: "Mototáxi",
      headline: ridesWaiting.length > 0 ? `${ridesWaiting.length} esperando piloto` : "nenhuma corrida esperando",
      note: `${rides.length} andando · pilotos próprios, não dividem com o delivery`,
      tools: withWho([motoTool, pilotTool]),
    },
  ];
}

const AUTO_TOOL: Partial<Record<PeakToolKey, AutopilotToolKey>> = { limite: "limite", chamar: "chamar", encomendas: "encomendas", pilotos: "pilotos", caminho: "caminho", avisar: "avisar", trocar: "trocar", cozinha: "cozinha", perguntar: "perguntar" };
const meters = (m: number) => (m >= 1000 ? `${(m / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km` : `${m} m`);

/** Quem decide cada ferramenta, e o recado do sistema sobre ela agora ("o sistema faria agora: …"). */
export function peakToolWho(key: PeakToolKey, t: PeakToolsData): PeakToolWho {
  if (key === "prazo") return { kind: "fixed", label: "Sozinho", note: "já sobe sozinho quando o movimento aperta" };
  if (key === "bonus" || key === "chuva") return { kind: "fixed", label: "Você", note: "custa dinheiro: sempre uma pessoa decide" };
  if (key === "mototaxi") return { kind: "fixed", label: "Você", note: "pausar corrida de passageiro é sempre de uma pessoa" };
  const tool = AUTO_TOOL[key] as AutopilotToolKey;
  const ap = t.autopilot;
  const auto = ap?.tools.includes(tool) ?? false;
  if (tool === "caminho") {
    // Não tem botão para uma pessoa: é o despacho que escolhe o entregador. O franqueado só liga e desliga.
    const base = { kind: "choice", key: tool, auto, manual: "Desligado" } as const;
    const r = t.on_route;
    if (!ap || !r) return { ...base, note: null, tone: "idle" };
    if (!r.auto_dispatch) return { ...base, note: "só vale em cidade com despacho automático", tone: "idle" };
    if (auto && !ap.enabled) return { ...base, note: "vale quando o automático estiver ligado", tone: "idle" };
    if (r.fit > 0) {
      return auto
        ? { ...base, tone: "due", note: `encaixa na próxima oferta: ${plural(r.fit, "pedido", "pedidos")} com entregador passando perto` }
        : { ...base, tone: "due", note: `o sistema encaixaria agora ${plural(r.fit, "pedido", "pedidos")} em quem passa perto` };
    }
    return { ...base, tone: "idle", note: auto ? "olha a rota de quem tem vaga a cada pedido pronto que espera" : null };
  }
  const step = ap?.plan.steps.find((s) => s.key === tool);
  if (tool === "perguntar" && ap) {
    // Quem age é o relógio dos pedidos, na hora em que a janela da loja fecha: não tem "faria agora"
    if (auto && !ap.enabled) return { kind: "choice", key: tool, auto, tone: "idle", note: "vale quando o automático estiver ligado" };
    if (auto) return { kind: "choice", key: tool, auto, tone: step?.count ? "due" : "idle", note: `pergunta sozinho ${step?.minutes ?? 2} min depois que o aceite trava` };
    return { kind: "choice", key: tool, auto, tone: "idle", note: "sem pergunta da loja, o pedido cancela" };
  }
  if (!ap) return { kind: "choice", key: tool, auto, note: null, tone: "idle" };
  if (step?.due) {
    return auto && ap.enabled
      ? { kind: "choice", key: tool, auto, tone: "due", note: `age no próximo minuto: ${step.reason}` }
      : { kind: "choice", key: tool, auto, tone: "due", note: `o sistema faria agora: ${step.reason}` };
  }
  if (auto && !ap.enabled) return { kind: "choice", key: tool, auto, tone: "idle", note: "vale quando o automático estiver ligado" };
  if (auto && step?.reason) return { kind: "choice", key: tool, auto, tone: "wait", note: `agora não: ${step.reason}` };
  if (auto && tool === "limite") return { kind: "choice", key: tool, auto, tone: "idle", note: `sobe 1 por vez, até ${ap.max_limit}` };
  return { kind: "choice", key: tool, auto, note: null, tone: "idle" };
}

/** A regra do automático numa frase, com os números da cidade. */
export function autopilotRule(ap: PeakAutopilot): string {
  return `Quando ${ap.min_waiting} pedidos prontos esperam entregador há ${ap.wait_minutes} min ou mais, o sistema usa sozinho as ferramentas marcadas como "Sozinho". As entregas por entregador sobem 1 por vez, até ${ap.max_limit}.`;
}

/** A linha de estado do automático: ligado ou não, se há aperto agora e quantas vezes agiu hoje. */
export function autopilotStatus(ap: PeakAutopilot): { tone: "on" | "off" | "tight"; text: string } {
  const acted = ap.today === 0 ? "Ainda não precisou agir hoje." : `Agiu ${plural(ap.today, "vez", "vezes")} hoje.`;
  const tight = `Aperto agora: ${plural(ap.plan.late, "pedido pronto esperando", "pedidos prontos esperando")} há ${ap.wait_minutes} min ou mais`;
  if (!ap.enabled) {
    return ap.plan.tight
      ? { tone: "tight", text: `Desligado: quem age é você. ${tight}.` }
      : { tone: "off", text: "Desligado: o sistema só mostra o que faria, e quem age é você." };
  }
  return ap.plan.tight ? { tone: "tight", text: `Ligado. ${tight}. ${acted}` } : { tone: "on", text: `Ligado, sem aperto agora. ${acted}` };
}

/** O que salvar quando o franqueado troca uma ferramenta entre "Você" e "Sozinho". */
export function autopilotToggle(ap: PeakAutopilot, tool: AutopilotToolKey, auto: boolean): AutopilotToolKey[] {
  const order: AutopilotToolKey[] = ["limite", "caminho", "chamar", "encomendas", "pilotos", "avisar", "trocar", "cozinha", "perguntar"];
  const set = new Set(ap.tools);
  if (auto) set.add(tool); else set.delete(tool);
  return order.filter((k) => set.has(k));
}
