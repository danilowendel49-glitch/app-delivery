/**
 * Monitoramento da cidade: junta o que está atrasado em delivery, encomendas e mototáxi pela causa,
 * ordena da maior para a menor, diz quem mais está sentindo e monta a "solução pronta" de cada causa.
 *
 * A conta de quem está atrasado no delivery é a mesma da Central (order-watch.ts). Aqui cada pedido ou
 * corrida com problema entra em UMA causa só, para as partes somarem o total.
 */
import { formatBRL } from "./money";
import { watchOrder, watchRules, type WatchOrder, type WatchResult, type WatchRules } from "./order-watch";
import { plural } from "./plural";
import { elapsedText } from "./store-prep";

export type MonitorService = "comida" | "encomenda" | "moto";
export type MonitorCauseKind =
  | "emergencia" | "cozinha" | "sem_entregador" | "loja_nao_aceitou" | "sem_sinal" | "coleta_parada" | "entrega_demorando"
  | "corrida_sem_piloto" | "encomenda_sem_entregador" | "corrida_demorando" | "encomenda_demorando";

export type MonitorOrder = WatchOrder & {
  store_id: string; busy_extra_minutes: number | null; busy_until: string | null; neighborhood: string | null; dispatch_alert: boolean;
};
export type MonitorNearest = { id: string; name: string; meters: number };
export type MonitorRide = {
  id: string; number: number; kind: "encomenda" | "moto"; status: string; created_at: string; accepted_at: string | null; picked_at: string | null;
  pickup: string | null; dropoff: string | null; partner_id: string | null; partner_name: string | null; gps_at: string | null;
  dispatch_alert: boolean; sos_at: string | null; nearest: MonitorNearest | null;
};
export type MonitorPartner = { id: string; name: string; mode: "entregas" | "moto"; active: number; free: boolean; gps_at: string | null };
export type MonitorSwap = { order_id: string; partner_id: string; name: string; meters: number };
export type MonitorActionStep = { key: string; ok: boolean; detail: string | null };
export type MonitorAction = {
  id: string; cause: MonitorCauseKind | "ajuste"; cause_key: string; title: string; steps: MonitorActionStep[];
  subject: { store_ids?: string[]; order_ids?: string[]; ride_ids?: string[] } & Record<string, unknown>;
  before_count: number; source: "manual" | "automatico"; created_at: string; undone_at: string | null; by: string | null;
};
export type MonitorClaim = { cause_key: string; by: string; by_me: boolean; claimed_at: string };
export type MonitorServiceState = { enabled: boolean; paused: boolean; paused_until: string | null };
export type MonitorData = {
  checked_at: string;
  rules: Record<string, unknown>;
  orders: MonitorOrder[];
  rides: MonitorRide[];
  swaps: MonitorSwap[];
  partners: MonitorPartner[];
  offline: { couriers: number; pilots: number };
  capacity: { waiting: number; waiting_ready: number; free_partners: number; online_partners: number; mode: string; active: boolean; extra_minutes: number } | null;
  limit: { now: number; normal: number; until: string | null };
  services: Partial<Record<"encomenda" | "moto", MonitorServiceState>>;
  call: { at: string; called: number; next_at: string; came: number } | null;
  late_pending: number;
  peak_boost_until: string | null;
  peak_bonus_cents: number;
  can_peak: boolean;
  actions: MonitorAction[];
  claims: MonitorClaim[];
};

/** Um pedido ou corrida com problema. `since` é quando o problema começou (para saber se está subindo). */
export type MonitorItem = {
  key: string; id: string; service: MonitorService; number: number; kind: MonitorCauseKind; cause_key: string;
  over: number; since: number; store_id: string | null; store: string | null; neighborhood: string | null; text: string;
  /** Passou da previsão que o cliente viu (no delivery). Corrida atrasada conta sempre. */
  customer_late: boolean; customer_over: number;
};
export type MonitorStep = { key: string; label: string; hint?: string; on: boolean; blocked?: string };
export type MonitorStore = { id: string; name: string; late: number; held: boolean };
export type MonitorCause = {
  key: string; kind: MonitorCauseKind; service: MonitorService; title: string; detail: string;
  count: number; share: number; worst: number; rising: number; unit: [string, string];
  items: MonitorItem[]; stores: MonitorStore[]; steps: MonitorStep[]; subject: Record<string, unknown>;
  /** Frase do bloco aberto, com os números da causa. */
  summary: string;
  /** Causa sem solução de um clique: o que a pessoa da central deve fazer. */
  advice?: string;
};
export type MonitorStage = { label: string; count: number; late: number };
export type MonitorTile = { late: number; active: number; stages: MonitorStage[] };
export type MonitorRank = { name: string; count: number };
export type Monitor = {
  total: number; rising: number; causes: MonitorCause[]; items: MonitorItem[];
  services: Record<MonitorService, MonitorTile>;
  affected: { customers: number; over30: number; stores: MonitorRank[]; neighborhoods: MonitorRank[] };
};

const RISING_MINUTES = 10;
const RIDE_SEARCH_LATE = 5;
const RIDE_LONG = 40;
const OPEN_RIDE = ["procurando", "a_caminho", "coletado", "em_viagem", "devolvendo"];
const minutesSince = (iso: string | null | undefined, now: number) => (iso ? Math.max(0, (now - new Date(iso).getTime()) / 60000) : 0);
const hhmm = (iso: string) => new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(iso));
const SERVICE_OF: Record<MonitorCauseKind, MonitorService> = {
  emergencia: "moto", cozinha: "comida", sem_entregador: "comida", loja_nao_aceitou: "comida", sem_sinal: "comida", coleta_parada: "comida",
  entrega_demorando: "comida", corrida_sem_piloto: "moto", encomenda_sem_entregador: "encomenda", corrida_demorando: "moto", encomenda_demorando: "encomenda",
};
const UNIT: Record<MonitorService, [string, string]> = { comida: ["pedido", "pedidos"], encomenda: ["encomenda", "encomendas"], moto: ["corrida", "corridas"] };
export const MONITOR_SERVICE_LABEL: Record<MonitorService, string> = { comida: "Delivery", encomenda: "Encomenda", moto: "Mototáxi" };
const meters = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1).replace(".", ",")} km` : `${Math.max(10, Math.round(m / 10) * 10)} m`);

function gpsSilent(gpsAt: string | null, rules: WatchRules, now: number): number | null {
  const m = gpsAt ? minutesSince(gpsAt, now) : Infinity;
  return m >= rules.watch_gps_minutes ? m : null;
}

/** Em qual causa o pedido entra. null = sem problema agora. */
function orderItem(o: MonitorOrder, w: WatchResult, rules: WatchRules, now: number): MonitorItem | null {
  const delivery = o.type === "entrega" && !o.own_delivery;
  const silent = delivery && o.partner_id ? gpsSilent(o.gps_at, rules, now) : null;
  const late = w.level === "late";
  const stage = w.reason?.stage ?? w.stage;
  let kind: MonitorCauseKind | null = null;
  if (late && stage === "loja") kind = "loja_nao_aceitou";
  else if (late && stage === "preparo") kind = "cozinha";
  else if (silent != null && o.partner_id && ["aceito", "em_preparo", "pronto", "coletado"].includes(o.status) && (late || o.status !== "coletado")) kind = "sem_sinal";
  else if (late && stage === "coleta") kind = o.partner_id ? "coleta_parada" : "sem_entregador";
  else if (late && stage === "rota") kind = "entrega_demorando";
  if (!kind) return null;
  const over = kind === "sem_sinal" && silent != null ? (Number.isFinite(silent) ? silent - rules.watch_gps_minutes : 0) : Math.max(0, w.reason?.over ?? 0);
  const promised = w.promised_at ? new Date(w.promised_at).getTime() : null;
  return {
    key: `o:${o.id}`, id: o.id, service: "comida", number: o.number, kind,
    cause_key: kind === "sem_sinal" ? `sem_sinal:${o.partner_id}` : kind,
    over, since: now - over * 60000, store_id: o.store_id, store: o.store_name, neighborhood: o.neighborhood?.trim() || null,
    text: w.reason?.text ?? "", customer_late: w.promise_broken, customer_over: promised != null ? Math.max(0, (now - promised) / 60000) : 0,
  };
}

function rideItem(r: MonitorRide, rules: WatchRules, now: number): MonitorItem | null {
  if (!OPEN_RIDE.includes(r.status)) return null;
  const who = r.kind === "moto" ? "piloto" : "entregador";
  const waited = minutesSince(r.created_at, now);
  const running = minutesSince(r.accepted_at ?? r.created_at, now);
  const silent = r.partner_id ? gpsSilent(r.gps_at, rules, now) : null;
  let kind: MonitorCauseKind | null = null;
  let over = 0;
  let text = "";
  if (r.sos_at) { kind = "emergencia"; over = minutesSince(r.sos_at, now); text = "Emergência acionada"; }
  else if (r.status === "procurando" && (r.dispatch_alert || waited >= RIDE_SEARCH_LATE)) {
    kind = r.kind === "moto" ? "corrida_sem_piloto" : "encomenda_sem_entregador";
    over = Math.max(0, waited - RIDE_SEARCH_LATE); text = `Procurando ${who} há ${elapsedText(waited)}`;
  } else if (r.partner_id && silent != null) {
    kind = "sem_sinal"; over = Number.isFinite(silent) ? silent - rules.watch_gps_minutes : 0; text = `${r.partner_name ?? "Parceiro"} sem sinal`;
  } else if (r.status !== "procurando" && running >= RIDE_LONG) {
    kind = r.kind === "moto" ? "corrida_demorando" : "encomenda_demorando";
    over = running - RIDE_LONG; text = `Há ${elapsedText(running)} em andamento`;
  }
  if (!kind) return null;
  const place = r.status === "procurando" || r.status === "a_caminho" ? r.pickup : r.dropoff;
  return {
    key: `r:${r.id}`, id: r.id, service: r.kind === "moto" ? "moto" : "encomenda", number: r.number, kind,
    cause_key: kind === "sem_sinal" ? `sem_sinal:${r.partner_id}` : kind === "emergencia" ? `emergencia:${r.id}` : kind,
    over, since: now - over * 60000, store_id: null, store: null, neighborhood: place?.trim() || null, text,
    customer_late: true, customer_over: over,
  };
}

const rank = (names: (string | null)[], top: number): MonitorRank[] => {
  const by = new Map<string, number>();
  for (const n of names) if (n) by.set(n, (by.get(n) ?? 0) + 1);
  return [...by.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, top);
};

function notifyStep(d: MonitorData, on: boolean): MonitorStep {
  const n = d.late_pending;
  return n > 0
    ? { key: "avisar_clientes", label: `Avisar ${plural(n, "cliente", "clientes")} do novo horário`, on }
    : { key: "avisar_clientes", label: "Avisar os clientes do novo horário", on: false, blocked: "todos os atrasados já foram avisados" };
}

function buildCause(key: string, items: MonitorItem[], d: MonitorData, total: number, now: number): MonitorCause {
  const first = items[0]!;
  const kind = first.kind;
  const n = items.length;
  const service = items.every((i) => i.service === first.service) ? first.service : SERVICE_OF[kind];
  const worst = Math.max(...items.map((i) => i.over));
  const rising = items.filter((i) => i.since >= now - RISING_MINUTES * 60000).length;
  const unit = UNIT[service];
  const base = { key, kind, service, count: n, share: total ? n / total : 0, worst, rising, unit, items: [...items].sort((a, b) => b.over - a.over), stores: [] as MonitorStore[], subject: {} as Record<string, unknown> };
  const orders = new Map(d.orders.map((o) => [o.id, o]));
  const rides = new Map(d.rides.map((r) => [r.id, r]));
  const up = rising > 0 ? ` ${rising} ${rising === 1 ? "entrou" : "entraram"} nos últimos ${RISING_MINUTES} min.` : "";

  if (kind === "cozinha") {
    const by = new Map<string, MonitorStore>();
    for (const i of items) {
      const o = orders.get(i.id);
      const cur = by.get(i.store_id!) ?? { id: i.store_id!, name: i.store ?? "Loja", late: 0, held: (o?.busy_extra_minutes ?? 0) > 0 };
      cur.late += 1;
      by.set(cur.id, cur);
    }
    const stores = [...by.values()].sort((a, b) => b.late - a.late || a.name.localeCompare(b.name));
    const open = stores.filter((s) => !s.held);
    const where = open.length === 1 ? `na ${open[0]!.name}` : `nas ${open.length} lojas`;
    const busy = d.capacity?.mode === "ligado";
    return {
      ...base, stores, subject: { store_ids: open.map((s) => s.id) },
      title: stores.length === 1 ? "Cozinha atrasada" : "Cozinhas atrasadas",
      detail: `${plural(n, "pedido", "pedidos")} além do preparo em ${plural(stores.length, "loja", "lojas")}`,
      summary: `${plural(n, "pedido passou", "pedidos passaram")} do tempo de preparo em ${plural(stores.length, "loja", "lojas")}. O pior está ${elapsedText(worst)} além.${up}`,
      steps: [
        open.length
          // Um pedido só e pouco além do prazo ainda não pede +20 min para todo cliente novo: fica sem marcar (a pessoa marca se quiser)
          ? { key: "cozinha_cheia", label: `Marcar cozinha cheia ${where}, com + 20 min no prazo`,
              hint: open.some((s) => s.late >= 2) || worst >= 5 ? "quem pedir agora já vê o prazo maior" : "só 1 pedido e pouco além: ligue para a loja antes",
              on: open.some((s) => s.late >= 2) || worst >= 5 }
          : { key: "cozinha_cheia", label: "Marcar cozinha cheia nas lojas", on: false, blocked: "as lojas já estão marcadas" },
        notifyStep(d, true),
        busy
          ? { key: "prazo_cidade", label: "Aumentar em 10 min o prazo de todas as lojas da cidade", on: false, blocked: "o prazo da cidade já está aumentado" }
          : { key: "prazo_cidade", label: "Aumentar em 10 min o prazo de todas as lojas da cidade", on: false },
      ],
    };
  }

  if (kind === "sem_entregador") {
    const couriers = d.partners.filter((p) => p.mode === "entregas");
    const free = d.capacity?.free_partners ?? couriers.filter((p) => p.free).length;
    const online = d.capacity?.online_partners ?? couriers.length;
    const waiting = Math.max(n, d.capacity?.waiting_ready ?? 0);
    const lim = d.limit.now;
    const slots = couriers.filter((p) => p.active === lim).length;
    const parcel = d.services.encomenda;
    const parcelsRunning = d.rides.filter((r) => r.kind === "encomenda" && r.status !== "procurando").length;
    const called = d.call && new Date(d.call.next_at).getTime() > now ? d.call : null;
    const boost = d.peak_boost_until && new Date(d.peak_boost_until).getTime() > now ? d.peak_boost_until : null;
    const steps: MonitorStep[] = [
      lim < 5
        ? { key: "limite", label: `Subir de ${lim} para ${lim + 1} entregas por entregador`, hint: slots > 0 ? `abre ${plural(slots, "vaga", "vagas")} agora e volta sozinho em 2 horas` : "volta sozinho em 2 horas", on: true }
        : { key: "limite", label: "Subir as entregas por entregador", on: false, blocked: "já está no máximo de 5" },
      called
        ? { key: "chamar_desligados", label: "Chamar os entregadores desligados", on: false, blocked: `já chamados às ${hhmm(called.at)}` }
        : d.offline.couriers > 0
          ? { key: "chamar_desligados", label: d.offline.couriers === 1 ? "Chamar o entregador desligado" : `Chamar os ${d.offline.couriers} entregadores desligados`, on: true }
          : { key: "chamar_desligados", label: "Chamar os entregadores desligados", on: false, blocked: "não há ninguém desligado" },
    ];
    if (parcel?.enabled) {
      steps.push(parcel.paused
        ? { key: "pausar_encomendas", label: "Pausar encomendas novas por 30 min", on: false, blocked: "as encomendas já estão em pausa" }
        : { key: "pausar_encomendas", label: "Pausar encomendas novas por 30 min", hint: parcelsRunning ? `${plural(parcelsRunning, "a que está em andamento continua", "as que estão em andamento continuam")}` : "os entregadores ficam para a comida", on: true });
    }
    if (d.can_peak && d.peak_bonus_cents > 0) {
      steps.push(boost
        ? { key: "bonus_pico", label: `Bônus de + ${formatBRL(d.peak_bonus_cents)} por entrega por 1 hora`, on: false, blocked: `já ligado até ${hhmm(boost)}` }
        : { key: "bonus_pico", label: `Bônus de + ${formatBRL(d.peak_bonus_cents)} por entrega por 1 hora`, hint: `custa cerca de ${formatBRL(d.peak_bonus_cents * waiting)}`, on: false });
    }
    return {
      ...base, subject: lim < 5 ? { limit: lim + 1 } : {}, title: "Faltam entregadores",
      detail: `${plural(waiting, "pronto esperando", "prontos esperando")} e ${free === 1 ? "só 1 livre" : `${free} livres`}`,
      summary: `${plural(waiting, "pedido pronto", "pedidos prontos")} esperando entregador e ${free === 0 ? "ninguém livre" : `só ${plural(free, "livre", "livres")}`} de ${online}. O mais antigo passou ${elapsedText(worst)} do limite.${up}`,
      steps,
    };
  }

  if (kind === "loja_nao_aceitou") {
    const stores = rank(items.map((i) => i.store), 99);
    return {
      ...base, title: stores.length === 1 ? "Loja sem aceitar" : "Lojas sem aceitar",
      detail: `${plural(n, "pedido esperando", "pedidos esperando")} ${stores.length === 1 ? `a ${stores[0]!.name}` : `${stores.length} lojas`} aceitar`,
      summary: `${plural(n, "pedido passou", "pedidos passaram")} do tempo de aceite: ${stores.map((s) => `${s.name} (${s.count})`).join(", ")}. Ligue para a loja; sem aceite o pedido é cancelado sozinho.`,
      advice: stores.length === 1 ? `ligue para a ${stores[0]!.name}; sem aceite o pedido é cancelado sozinho` : "ligue para as lojas; sem aceite o pedido é cancelado sozinho",
      steps: [],
    };
  }

  if (kind === "sem_sinal") {
    const pid = key.split(":")[1] ?? "";
    const held = [...d.orders.filter((o) => o.partner_id === pid), ...d.rides.filter((r) => r.partner_id === pid)];
    const name = held.find((x) => x.partner_name)?.partner_name ?? "Entregador";
    const gps = held.find((x) => x.gps_at)?.gps_at ?? null;
    const silent = gps ? minutesSince(gps, now) : null;
    const swaps = d.swaps.filter((s) => items.some((i) => i.id === s.order_id));
    const steps: MonitorStep[] = [];
    if (swaps.length === 1) {
      const o = orders.get(swaps[0]!.order_id);
      steps.push({ key: "passar_pedido", label: `Passar a coleta #${o?.number ?? ""} para ${swaps[0]!.name}, a ${meters(swaps[0]!.meters)}`, on: true });
    } else if (swaps.length > 1) {
      steps.push({ key: "passar_pedido", label: `Passar ${swaps.length} coletas para quem está livre mais perto`, hint: [...new Set(swaps.map((s) => s.name))].join(", "), on: true });
    } else if (items.some((i) => i.service === "comida" && orders.get(i.id)?.status !== "coletado")) {
      steps.push({ key: "passar_pedido", label: "Passar a coleta para outro entregador", on: false, blocked: "ninguém livre por perto agora" });
    }
    steps.push(notifyStep(d, true));
    const what = items.every((i) => i.service === "comida") ? plural(n, "pedido parado", "pedidos parados") : plural(n, "entrega parada", "entregas paradas");
    return {
      ...base, subject: { order_ids: swaps.map((s) => s.order_id), partner_id: pid },
      title: `${name} sem sinal`,
      detail: `${silent != null ? `há ${elapsedText(silent)}, ` : ""}com ${what}`,
      summary: `${name} está sem sinal${silent != null ? ` há ${elapsedText(silent)}` : ""}, com ${what}. Antes da coleta dá para passar o pedido para outro entregador.`,
      steps,
    };
  }

  if (kind === "coleta_parada" || kind === "entrega_demorando") {
    const worstItem = base.items[0]!;
    const who = orders.get(worstItem.id)?.partner_name;
    const street = kind === "entrega_demorando";
    return {
      ...base, title: street ? (n === 1 ? "Entrega demorando na rua" : "Entregas demorando na rua") : (n === 1 ? "Coleta parada" : "Coletas paradas"),
      detail: street ? [`a pior${who ? ` com ${who}` : ""}`, worstItem.neighborhood ? `em ${worstItem.neighborhood}` : null, `${elapsedText(worst)} além do limite`].filter(Boolean).join(", ")
        : `${plural(n, "pedido pronto", "pedidos prontos")} com entregador que ainda não saiu da loja`,
      summary: street
        ? `${plural(n, "entrega passou", "entregas passaram")} do tempo de rua. A pior está ${elapsedText(worst)} além${who ? `, com ${who}` : ""}.${up}`
        : `${plural(n, "pedido pronto espera", "pedidos prontos esperam")} o entregador que aceitou. O pior passou ${elapsedText(worst)} do limite.${up}`,
      steps: [notifyStep(d, true)],
    };
  }

  if (kind === "corrida_sem_piloto" || kind === "encomenda_sem_entregador") {
    const moto = kind === "corrida_sem_piloto";
    const who = moto ? "piloto" : "entregador";
    const list = items.map((i) => rides.get(i.id)!).filter(Boolean);
    const ready = list.filter((r) => r.nearest);
    const one = list[0]!;
    const waited = minutesSince(one.created_at, now);
    const steps: MonitorStep[] = ready.length === 1
      ? [{ key: "passar_corrida", label: `Passar para ${ready[0]!.nearest!.name}, ${who} livre a ${meters(ready[0]!.nearest!.meters)}${moto ? "" : " da coleta"}`, on: true }]
      : ready.length > 1
        ? [{ key: "passar_corrida", label: `Passar ${ready.length} para o ${who} livre mais perto de cada uma`, on: true }]
        : [{ key: "passar_corrida", label: `Passar para um ${who} livre`, on: false, blocked: `nenhum ${who} livre agora` }];
    return {
      ...base, subject: { ride_ids: ready.map((r) => r.id) },
      title: moto ? (n === 1 ? "Corrida sem piloto" : `${n} corridas sem piloto`) : (n === 1 ? "Encomenda sem entregador" : `${n} encomendas sem entregador`),
      detail: n === 1 ? `#${one.number}${one.pickup ? `, ${moto ? "embarque" : "coleta"} em ${one.pickup}` : ""}, há ${elapsedText(waited)}`
        : `a mais antiga, #${one.number}, espera há ${elapsedText(Math.max(...list.map((r) => minutesSince(r.created_at, now))))}`,
      summary: `${plural(n, moto ? "corrida" : "encomenda", moto ? "corridas" : "encomendas")} procurando ${who}. ${moto ? "O passageiro" : "O cliente"} da #${one.number} espera há ${elapsedText(waited)}.`,
      steps,
    };
  }

  if (kind === "emergencia") {
    const r = rides.get(first.id);
    return {
      ...base, title: `Emergência na corrida #${first.number}`,
      detail: `acionada há ${elapsedText(first.over)}${r?.partner_name ? `, piloto ${r.partner_name}` : ""}`,
      summary: `O botão de emergência foi acionado na corrida #${first.number}. Abra a corrida e ligue agora.`,
      advice: "abra a corrida e ligue agora para o piloto e para o passageiro",
      steps: [],
    };
  }

  const moto = kind === "corrida_demorando";
  return {
    ...base, title: moto ? (n === 1 ? "Corrida demorando" : "Corridas demorando") : (n === 1 ? "Encomenda demorando" : "Encomendas demorando"),
    detail: `#${first.number} ${first.text.toLowerCase()}`,
    summary: `${plural(n, moto ? "corrida está" : "encomenda está", moto ? "corridas estão" : "encomendas estão")} em andamento há mais de ${RIDE_LONG} min. Abra para ver onde parou.`,
    advice: `abra ${n === 1 ? (moto ? "a corrida" : "a encomenda") : (moto ? "as corridas" : "as encomendas")} para ver onde parou`,
    steps: [],
  };
}

export function buildMonitor(d: MonitorData, now: number): Monitor {
  const rules = watchRules(d.rules);
  const watched = d.orders.map((o) => ({ o, w: watchOrder(o, rules, now) }));
  const items: MonitorItem[] = [];
  for (const { o, w } of watched) { const i = orderItem(o, w, rules, now); if (i) items.push(i); }
  for (const r of d.rides) { const i = rideItem(r, rules, now); if (i) items.push(i); }

  const groups = new Map<string, MonitorItem[]>();
  for (const i of items) groups.set(i.cause_key, [...(groups.get(i.cause_key) ?? []), i]);
  const causes = [...groups.entries()].map(([key, list]) => buildCause(key, list, d, items.length, now))
    // Emergência sempre em cima; depois a que explica mais atrasos; empate: a mais atrasada
    .sort((a, b) => Number(b.kind === "emergencia") - Number(a.kind === "emergencia") || b.count - a.count || b.worst - a.worst);

  const lateOf = new Set(items.map((i) => i.key));
  const stage = (label: string, list: { key: string }[]): MonitorStage => ({ label, count: list.length, late: list.filter((x) => lateOf.has(x.key)).length });
  const ord = (statuses: string[]) => d.orders.filter((o) => statuses.includes(o.status)).map((o) => ({ key: `o:${o.id}` }));
  const ride = (kind: "encomenda" | "moto", statuses: string[]) => d.rides.filter((r) => r.kind === kind && statuses.includes(r.status)).map((r) => ({ key: `r:${r.id}` }));
  const tile = (service: MonitorService, active: number, stages: MonitorStage[]): MonitorTile => ({ late: items.filter((i) => i.service === service).length, active, stages });
  const openRides = (kind: "encomenda" | "moto") => d.rides.filter((r) => r.kind === kind && OPEN_RIDE.includes(r.status)).length;

  const customers = items.filter((i) => i.customer_late);
  return {
    total: items.length,
    rising: items.filter((i) => i.since >= now - RISING_MINUTES * 60000).length,
    causes, items,
    services: {
      comida: tile("comida", d.orders.length, [stage("Loja aceitar", ord(["enviado_loja"])), stage("Na cozinha", ord(["aceito", "em_preparo"])), stage("Pronto", ord(["pronto"])), stage("Na rua", ord(["coletado"]))]),
      encomenda: tile("encomenda", openRides("encomenda"), [stage("Procurando", ride("encomenda", ["procurando"])), stage("Indo buscar", ride("encomenda", ["a_caminho"])), stage("Levando", ride("encomenda", ["coletado", "em_viagem", "devolvendo"]))]),
      moto: tile("moto", openRides("moto"), [stage("Procurando", ride("moto", ["procurando"])), stage("Indo buscar", ride("moto", ["a_caminho"])), stage("Em viagem", ride("moto", ["coletado", "em_viagem", "devolvendo"]))]),
    },
    affected: {
      customers: customers.length,
      over30: customers.filter((i) => i.customer_over >= 30).length,
      stores: rank(items.map((i) => i.store), 4),
      neighborhoods: rank(items.map((i) => i.neighborhood), 4),
    },
  };
}

export type MonitorGroupBy = "servico" | "loja" | "bairro";
export type MonitorGroup = { key: string; name: string; count: number; share: number; worst: number; parts: { title: string; count: number }[]; items: MonitorItem[]; store_id: string | null; service: MonitorService | null };

/** "Organizar por" serviço, loja ou bairro: os mesmos itens, agrupados de outro jeito. */
export function groupMonitor(m: Monitor, by: MonitorGroupBy): MonitorGroup[] {
  const titleOf = new Map(m.causes.map((c) => [c.key, c.title]));
  const groups = new Map<string, MonitorItem[]>();
  for (const i of m.items) {
    const key = by === "servico" ? i.service : by === "loja" ? (i.store_id ?? `sem:${i.service}`) : (i.neighborhood ?? "sem");
    groups.set(key, [...(groups.get(key) ?? []), i]);
  }
  return [...groups.entries()].map(([key, list]) => {
    const first = list[0]!;
    const name = by === "servico" ? MONITOR_SERVICE_LABEL[first.service] + (first.service === "encomenda" ? "s" : "")
      : by === "loja" ? (first.store ?? (first.service === "moto" ? "Mototáxi (sem loja)" : "Encomendas (sem loja)"))
        : (first.neighborhood ?? "Sem bairro informado");
    const parts = new Map<string, number>();
    for (const i of list) { const t = titleOf.get(i.cause_key) ?? "Outros"; parts.set(t, (parts.get(t) ?? 0) + 1); }
    return {
      key, name, count: list.length, share: m.total ? list.length / m.total : 0, worst: Math.max(...list.map((i) => i.over)),
      parts: [...parts.entries()].map(([title, count]) => ({ title, count })).sort((a, b) => b.count - a.count),
      items: [...list].sort((a, b) => b.over - a.over),
      store_id: by === "loja" ? first.store_id : null, service: by === "servico" ? first.service : null,
    };
  }).sort((a, b) => b.count - a.count || b.worst - a.worst);
}

export type MonitorOutcome = { tone: "ok" | "wait" | "bad" | "muted"; text: string };

/** Depois de aplicar: funcionou? Compara quantos atrasos a causa tinha com quantos tem agora. */
/**
 * Os atrasos que uma solução cobre. O "antes" (na hora do clique) e o "agora" usam esta mesma conta,
 * para o registro não dizer "resolvido" enquanto a causa ainda mostra pedido parado.
 */
export function monitorScope(items: MonitorItem[], causeKey: string, subject: MonitorAction["subject"]): MonitorItem[] {
  const same = items.filter((i) => i.cause_key === causeKey);
  // causa de uma pessoa só (entregador sem sinal): vale tudo que continua parado com ela, não só o que foi passado
  if (causeKey.includes(":")) return same;
  const targets = new Set([...(Array.isArray(subject.order_ids) ? subject.order_ids : []), ...(Array.isArray(subject.ride_ids) ? subject.ride_ids : [])]);
  if (targets.size > 0) return same.filter((i) => targets.has(i.id));
  const stores = new Set(Array.isArray(subject.store_ids) ? subject.store_ids : []);
  if (stores.size > 0) return same.filter((i) => i.store_id != null && stores.has(i.store_id));
  return same;
}

export function actionOutcome(a: MonitorAction, m: Monitor, now: number): MonitorOutcome {
  if (a.undone_at) return { tone: "muted", text: "desfeito" };
  const done = a.steps.filter((s) => s.ok);
  if (done.length === 0) return { tone: "bad", text: `não foi aplicado: ${a.steps[0]?.detail ?? "sem passos"}` };
  if (a.cause === "ajuste") return { tone: "ok", text: "aplicado" };
  const nowCount = monitorScope(m.items, a.cause_key, a.subject).length;
  const before = a.before_count;
  const age = minutesSince(a.created_at, now);
  if (nowCount === 0) return { tone: "ok", text: before > 0 ? `resolvido: eram ${before}, não sobrou nenhum` : "resolvido" };
  if (nowCount < before) return { tone: "ok", text: `funcionando: de ${before} para ${nowCount}` };
  if (age < 5) return { tone: "wait", text: "aplicado, esperando o efeito" };
  return { tone: "wait", text: nowCount > before ? `ainda não bastou: eram ${before}, agora ${nowCount}` : `ainda não bastou: continuam ${nowCount}` };
}

/** Passos que têm volta pelo "Desfazer". */
export const MONITOR_UNDOABLE = ["limite", "pausar_encomendas", "pausar_mototaxi", "bonus_pico", "prazo_cidade", "cozinha_cheia", "chuva"];
export const canUndoAction = (a: MonitorAction) => !a.undone_at && a.steps.some((s) => s.ok && MONITOR_UNDOABLE.includes(s.key));

/** Um modo da operação vale por 2 horas (o banco usa o mesmo tempo). */
export const MONITOR_MODE_MINUTES = 120;
/**
 * Ajustes soltos que já não têm o que desfazer: os trocados por um ajuste mais novo da mesma ferramenta
 * (subiu para 3, depois para 4: só o último tem volta) e os modos que já venceram.
 * Todos os modos contam como uma ferramenta só.
 */
export function staleAdjusts(actions: readonly MonitorAction[], now: number): Set<string> {
  const tool = (a: MonitorAction) => (a.cause_key.startsWith("modo:") ? "modo" : a.cause_key);
  const newest = new Map<string, MonitorAction>();
  for (const a of actions) {
    if (a.cause !== "ajuste") continue;
    const cur = newest.get(tool(a));
    if (!cur || new Date(a.created_at).getTime() > new Date(cur.created_at).getTime()) newest.set(tool(a), a);
  }
  const stale = new Set<string>();
  for (const a of actions) {
    if (a.cause !== "ajuste") continue;
    const expired = tool(a) === "modo" && minutesSince(a.created_at, now) >= MONITOR_MODE_MINUTES;
    if (newest.get(tool(a))?.id !== a.id || expired) stale.add(a.id);
  }
  return stale;
}

export type MonitorSample = { t: number; total: number };
/** Guarda um ponto por minuto da última meia hora (a tela mostra a linha de subida ou queda). */
export function pushMonitorSample(history: MonitorSample[], total: number, now: number, keepMinutes = 30): MonitorSample[] {
  const kept = history.filter((h) => h.t > now - keepMinutes * 60000 && h.t <= now);
  const last = kept[kept.length - 1];
  if (last && now - last.t < 55_000) return [...kept.slice(0, -1), { t: last.t, total }];
  return [...kept, { t: now, total }];
}

export type MonitorTrend = { tone: "up" | "down" | "flat"; text: string };
/** "subindo: 9 a mais em 10 min". Com histórico, compara com 10 min atrás; sem, só diz quantos entraram em atraso (não dá para afirmar que subiu). */
export function monitorTrend(history: MonitorSample[], total: number, rising: number, now: number): MonitorTrend {
  const past = [...history].reverse().find((h) => h.t <= now - 8 * 60000);
  if (past) {
    const mins = Math.max(1, Math.round((now - past.t) / 60000));
    const diff = total - past.total;
    if (diff > 0) return { tone: "up", text: `subindo: ${diff} a mais em ${mins} min` };
    if (diff < 0) return { tone: "down", text: `caindo: ${-diff} a menos em ${mins} min` };
    return { tone: "flat", text: `igual há ${mins} min` };
  }
  if (rising > 0) return { tone: "up", text: `${rising} ${rising === 1 ? "entrou" : "entraram"} em atraso nos últimos ${RISING_MINUTES} min` };
  return { tone: "flat", text: total ? "sem atraso novo nos últimos 10 min" : "tudo no prazo" };
}
