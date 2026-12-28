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
};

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

export type PeakToolKey = "limite" | "chamar" | "bonus" | "prazo" | "chuva" | "encomendas" | "mototaxi" | "pilotos";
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
};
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

  const delivery: PeakTool[] = [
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
    {
      key: "chamar", service: "comida", title: "Chamar quem está desligado",
      about: "Manda um aviso no celular dos entregadores desligados. Sem obrigação. Uma vez a cada 30 min.",
      now: call ? `Chamados às ${hhmm(call.at)}` : "Não chamados",
      tone: call ? "on" : "idle",
      effect: call ? `${plural(call.called, "chamado", "chamados")}, ${call.came === 1 ? "1 entrou" : `${call.came} entraram`}. Dá para chamar de novo às ${hhmm(call.next_at)}.`
        : m.offline.couriers > 0 ? `${plural(m.offline.couriers, "entregador desligado recebe", "entregadores desligados recebem")} o aviso.` : "Ninguém desligado para chamar.",
      blocked: call ? `De novo às ${hhmm(call.next_at)}` : m.offline.couriers === 0 ? "Ninguém desligado" : undefined,
    },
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

  const parcelTool: PeakTool = {
    key: "encomendas", service: "encomenda", title: "Receber encomendas",
    about: "Pausar segura só os pedidos novos, com hora para voltar. Desligar tira o serviço do app.",
    ...svNow("encomenda"),
    effect: !sv("encomenda").enabled ? "Só o franqueado liga de novo."
      : sv("encomenda").paused ? `${plural(parcels.length - parcelsWaiting, "em andamento continua", "em andamento continuam")}.`
        : parcels.length ? `Pausando, ${plural(parcels.length, "que já existe continua", "que já existem continuam")} e os entregadores ficam só com comida.`
          : "Pausando, os entregadores ficam só com comida.",
  };
  const motoTool: PeakTool = {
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
  const pilotTool: PeakTool = {
    key: "pilotos", service: "moto", title: "Chamar pilotos desligados",
    about: "Manda um aviso no celular dos mototaxistas desligados. Sem obrigação. Uma vez a cada 30 min.",
    now: pilotCall ? `Chamados às ${hhmm(pilotCall.at)}` : "Não chamados",
    tone: pilotCall ? "on" : "idle",
    effect: pilotCall ? `${plural(pilotCall.called, "chamado", "chamados")}. Dá para chamar de novo às ${hhmm(pilotCall.next_at)}.`
      : m.offline.pilots > 0 ? `${plural(m.offline.pilots, "piloto desligado recebe", "pilotos desligados recebem")} o aviso.` : "Nenhum piloto desligado para chamar.",
    blocked: !sv("moto").enabled ? "Mototáxi desligado" : pilotCall ? `De novo às ${hhmm(pilotCall.next_at)}` : m.offline.pilots === 0 ? "Ninguém desligado" : undefined,
  };

  return [
    {
      service: "comida", label: "Delivery",
      headline: waiting > 0 ? `${waiting} esperando entregador` : "ninguém esperando entregador",
      note: `${plural(free, "livre", "livres")} de ${online} na rua`,
      tools: delivery,
    },
    {
      service: "encomenda", label: "Encomendas",
      headline: parcelsWaiting > 0 ? `${parcelsWaiting} esperando entregador` : "nenhuma esperando",
      note: `${parcels.length} andando · usam os mesmos entregadores do delivery`,
      tools: [parcelTool],
    },
    {
      service: "moto", label: "Mototáxi",
      headline: ridesWaiting.length > 0 ? `${ridesWaiting.length} esperando piloto` : "nenhuma corrida esperando",
      note: `${rides.length} andando · pilotos próprios, não dividem com o delivery`,
      tools: [motoTool, pilotTool],
    },
  ];
}
