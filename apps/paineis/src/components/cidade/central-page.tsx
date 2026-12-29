"use client";

// Central de pedidos da cidade, como mesa de operação (27/12): faixa de números que filtra, uma fila só
// (agir agora, de olho, no prazo), o mapa e as alavancas da cidade ao lado, e embaixo todos os pedidos do dia.
import { Loading } from "@/components/ui";
import { TrackLinkButton } from "@/components/pedidos/track-link";
import { CITY_CANCEL_REASONS, OTHER_CANCEL_REASON, cancelReasonText, scheduleText, plural, elapsedText, watchOrder, watchRules, sortByAttention, storesToSlowDown, listenLive, liveTopic, type LiveStatus, deskTones, personShortName, type DeskOwner } from "@app/shared";
import { CapacityBanner, type Capacity } from "./capacity-banner";
import { CityPulse } from "./pulse";
import { type CentralAlert, type WatchItem, type WatchRow, type StoreToday } from "./attention-view";
import { Count, OpsQueue, SlowStores, SoundLegend, StatusStrip, orderWithoutPartner, rideWithoutPartner, type DeskFocus, type StripTile } from "./ops-desk";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { ChangeSubtotal } from "./change-subtotal";
import { OrderChatLog } from "./order-chat-log";
import { DeliveryPhoto, useOrderDeliveryPhoto } from "./delivery-photo";
import { OPEN_RIDE, TowerMap, TowerStepper, rideLevel, type TowerRide, type TowerService } from "./control-tower";
import { RideDrawer, type Ride } from "./rides-page";
import { OrderBadges } from "@/components/pedidos/badges";
import { Ico } from "@/components/viz";
import { LaunchOrderForm } from "@/components/pedidos/launch-order";
import { OrderFullView, useOrderFull } from "@/components/pedidos/order-full";
import { statusInfo } from "@/components/pedidos/status";
import { useNewOrderAlarm } from "@/components/loja/orders-data";
import { brl, useCity } from "./city-context";
import { DutyStrip } from "./duty-strip";

type Order = {
  id: string; number: number; status: string; type: string; store_id: string; partner_id: string | null;
  total_cents: number; payment_method: string; created_at: string; updated_at: string; scheduled_for: string | null; dispatch_alert: boolean; rush_at: string | null;
  address_snapshot: { neighborhood?: string | null; street?: string | null; number?: string | null } | null;
  cancel_reason: string | null; stores: { name: string; logo_url?: string | null } | null; source: string; has_drink: boolean; own_delivery: boolean;
};
type Flags = Record<string, { has_drink: boolean; first_order: boolean }>;
type Alert = CentralAlert;
type Watch = { rules: Record<string, unknown>; orders: WatchRow[]; stores_today: StoreToday[] };
type Partner = { id: string; name: string; online: boolean; busy: boolean; status: string };
/** Resposta de city_central: tudo que a fila precisa numa chamada só. */
type Central = {
  orders: Order[]; alerts: Alert[]; watch: Watch | null; capacity: Capacity | null; rides: TowerRide[];
  flags: { id: string; has_drink: boolean; first_order: boolean }[];
};
type Dash = { today_sold_cents: number; today_commission_cents: number; today_avg_delivery_min: number | null; partners_online: number; partners_free: number; partners_total: number; stores_open: number };

const COLS = [
  { key: "loja", label: "Aguardando a loja", statuses: ["enviado_loja"] },
  { key: "preparo", label: "Em preparo", statuses: ["aceito", "em_preparo"] },
  { key: "pronto", label: "Pronto", statuses: ["pronto"] },
  { key: "rota", label: "Em rota", statuses: ["coletado"] },
  { key: "feito", label: "Entregues", statuses: ["entregue"] },
] as const;
const PAY: Record<string, [string, string]> = {
  pix_online: ["Pix pago", "paid"], cartao_online: ["Cartão pago", "paid"], dinheiro_entrega: ["Dinheiro", "due"], cartao_entrega: ["Maquininha", "due"],
};
const LEVEL_COLOR = { late: "var(--bad)", risk: "var(--warn)", ok: "var(--ok)" } as const;
/** Etapas em que o pedido ainda anda (lembrete de pedido encerrado não toca). */
const STEP_OPEN = ["enviado_loja", "aceito", "em_preparo", "pronto", "coletado"];
const mins = (iso: string, now: number) => Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
/** Lembretes guardados neste computador (some sozinho depois de 2 h). */
function readReminders(cityId: string): Record<string, number> {
  if (typeof window === "undefined") return {};
  try {
    const saved = JSON.parse(localStorage.getItem(`central-lembretes-${cityId}`) ?? "{}") as Record<string, number>;
    return Object.fromEntries(Object.entries(saved).filter(([, t]) => typeof t === "number" && t > Date.now() - 2 * 3600_000));
  } catch { return {}; }
}
function readIgnored(cityId: string): string[] {
  if (typeof window === "undefined") return [];
  try { return JSON.parse(localStorage.getItem(`alertas-ignorados-${cityId}`) ?? "[]"); } catch { return []; }
}

export function CentralPage() {
  const { city, isAdmin } = useCity();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [dash, setDash] = useState<Dash | null>(null);
  const [version, setVersion] = useState(0);
  const [view, setView] = useState<"kanban" | "lista">("lista");
  const [focus, setFocus] = useState<DeskFocus>("tudo");
  // Dois operadores dividindo a fila: "Meus" e "Ninguém assumiu"
  const [owner, setOwner] = useState<DeskOwner>("todos");
  // Pedido tocado no mapa: a linha fica destacada na fila
  const [spot, setSpot] = useState<string | null>(null);
  // Modo TV: a Central em tela cheia num telão, só com os números e a fila
  const rootRef = useRef<HTMLDivElement>(null);
  const [tv, setTv] = useState(false);
  const [canTv] = useState(() => typeof document !== "undefined" && document.fullscreenEnabled);
  const [watch, setWatch] = useState<Watch | null>(null);
  const [storeFilter, setStoreFilter] = useState("todas");
  // "?pedido=<id>" (vindo do Monitoramento) já abre o pedido aqui, onde dá para agir nele
  const [selected, setSelected] = useState<string | null>(() =>
    typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("pedido") : null);
  // Encomenda e mototáxi abrem aqui mesmo, sem trocar de tela
  const [rideSel, setRideSel] = useState<string | null>(null);
  // "Me lembra em 5 min": fica só neste computador (é um lembrete de quem está na tela, não muda o pedido)
  const [savedReminders, setSavedReminders] = useState<Record<string, Record<string, number>>>({});
  const [clock, setClock] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [ignored, setIgnored] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flags, setFlags] = useState<Flags>({});
  const [launching, setLaunching] = useState(false);
  const [launched, setLaunched] = useState<string | null>(null);
  const [allStores, setAllStores] = useState<{ id: string; name: string }[]>([]);
  // Avisar de uma vez os clientes que passaram da previsão (cada pedido recebe uma vez)
  const [latePending, setLatePending] = useState(0);
  const [lateSent, setLateSent] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void getSupabase().rpc("city_late_pending", { city: city.id }).then(({ data }) => { if (active) setLatePending(Number(data ?? 0)); });
    return () => { active = false; };
  }, [city.id, version]);
  const notifyLate = async () => {
    setBusy("late"); setError(null);
    const { data, error: err } = await getSupabase().rpc("city_notify_late", { city: city.id });
    setBusy(null);
    if (err) { setError(err.message); return; }
    const sent = Number((data as { sent?: number } | null)?.sent ?? 0);
    setLateSent(sent ? `${plural(sent, "cliente avisado", "clientes avisados")} com a nova previsão.` : "Todos os atrasados já tinham sido avisados.");
    setLatePending(0);
  };
  const [capacity, setCapacity] = useState<Capacity | null>(null);
  const [rides, setRides] = useState<TowerRide[]>([]);
  const [service, setService] = useState<TowerService>("tudo");
  // `version` recarrega tudo (ações da central e a conferência de 30 s). `liveVersion` recarrega só a fila
  // (city_central): no pico chegam dezenas de mudanças por minuto e o mapa, o painel de entregadores e os
  // números do dia não precisam ser buscados a cada uma.
  const [liveVersion, setLiveVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  // Junta as mudanças que vêm em 2 s numa recarga só
  const soon = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reloadSoon = useCallback(() => {
    if (soon.current) return;
    soon.current = setTimeout(() => { soon.current = null; setLiveVersion((v) => v + 1); }, 2000);
  }, []);
  useEffect(() => () => { if (soon.current) clearTimeout(soon.current); }, []);

  useEffect(() => {
    const db = getSupabase();
    let active = true;
    // Uma chamada só para a fila (city_central): pedidos de hoje, avisos, atenção, capacidade, encomendas e marcas.
    // Antes eram 7 pedidos ao servidor a cada mudança; no 4G fraco isso pesava.
    void db.rpc("city_central", { city: city.id }).then((c) => {
      // Sem internet (ou servidor fora) a resposta volta vazia: mantém o último dado na tela em vez de zerar
      if (!active || c.error || !c.data) return;
      const all = c.data as unknown as Central;
      setRides((all.rides ?? []).filter((x) => OPEN_RIDE.includes(x.status)));
      setNow(Date.now());
      if (all.capacity) setCapacity(all.capacity);
      if (all.watch) setWatch(all.watch);
      setOrders(all.orders ?? []);
      setAlerts(all.alerts ?? []);
      setFlags(Object.fromEntries((all.flags ?? []).map((x) => [x.id, x])));
    });
    return () => { active = false; };
  }, [city.id, version, liveVersion]);

  // Entregadores e números do dia: na abertura, nas ações da central e na conferência de 30 s
  useEffect(() => {
    const db = getSupabase();
    let active = true;
    Promise.all([db.rpc("city_people", { city: city.id }), db.rpc("city_dashboard", { city: city.id, period: "hoje" })]).then(([p, d]) => {
      if (!active) return;
      if (!p.error) setPartners(((p.data as { partners?: Partner[] } | null)?.partners ?? []));
      if (!d.error) setDash(d.data as unknown as Dash);
    });
    return () => { active = false; };
  }, [city.id, version]);

  useEffect(() => {
    getSupabase().from("stores").select("id, name").eq("city_id", city.id).eq("status", "ativa").order("name")
      .then(({ data }) => setAllStores(data ?? []));
  }, [city.id]);

  // Ao vivo (aviso do banco) + conferência: a fila a cada 20 s, o resto a cada 30 s com a aba à vista.
  // Com o aviso ao vivo desligado (internet oscilando), a fila é conferida a cada 10 s.
  useEffect(() => {
    const db = getSupabase();
    let live: LiveStatus = "desligado";
    let last = Date.now();
    const stop = listenLive(db, liveTopic.city(city.id), reloadSoon, (st) => { live = st; });
    const fast = setInterval(() => {
      setNow(Date.now());
      if (live === "ligado" && Date.now() - last < 19_000) return;
      last = Date.now();
      setLiveVersion((v) => v + 1);
    }, 10_000);
    const slow = setInterval(() => { if (document.visibilityState === "visible") reload(); }, 30_000);
    return () => { clearInterval(fast); clearInterval(slow); stop(); };
  }, [city.id, reload, reloadSoon]);

  const hidden = ignored[city.id] ?? readIgnored(city.id);
  const reminders = savedReminders[city.id] ?? readReminders(city.id);
  const hasReminders = Object.keys(reminders).length > 0;

  // Nome e inicial do sobrenome ("João S."): com dois "João" na cidade o operador sabe quem é quem
  const partnerName = useMemo(() => new Map(partners.map((p) => [p.id, personShortName(p.name)])), [partners]);
  const list = orders ?? [];
  const stores = Array.from(new Map(list.map((o) => [o.store_id, o.stores?.name ?? "Loja"])).entries()).sort((a, b) => a[1].localeCompare(b[1]));
  const shown = storeFilter === "todas" ? list : list.filter((o) => o.store_id === storeFilter);
  const active = list.filter((o) => ["enviado_loja", "aceito", "em_preparo", "pronto", "coletado"].includes(o.status));
  const visibleAlerts = alerts.filter((a) => !hidden.includes(`${a.kind}:${a.order_id}`));
  const current = list.find((o) => o.id === selected) ?? null;
  // Fechou o pedido que veio pelo endereço: tira o "?pedido=" para não abrir de novo ao recarregar
  useEffect(() => {
    if (selected || typeof window === "undefined" || !window.location.search.includes("pedido=")) return;
    window.history.replaceState(null, "", window.location.pathname);
  }, [selected]);
  const currentRide = (rides.find((r) => r.id === rideSel) ?? null) as unknown as Ride | null;
  const waitingStore = list.filter((o) => o.status === "enviado_loja");
  const rules = useMemo(() => watchRules(watch?.rules), [watch]);
  const watched: WatchItem[] = useMemo(
    () => sortByAttention((watch?.orders ?? []).map((w) => {
      // o motivo do atraso ("Entregador João S. em rota há…") usa o mesmo nome curto do resto da linha
      const short = w.partner_id ? partnerName.get(w.partner_id) : undefined;
      const row = short ? { ...w, partner_name: short } : w;
      return { ...row, watch: watchOrder(row, rules, now) };
    })),
    [watch, rules, now, partnerName]);
  const watchMap = useMemo(() => new Map(watched.map((w) => [w.id, w.watch])), [watched]);
  const lateCount = watched.filter((w) => w.watch.level === "late").length;
  const riskCount = watched.filter((w) => w.watch.level === "risk").length;
  const attentionAlerts = visibleAlerts.filter((a) => storeFilter === "todas" || list.find((o) => o.id === a.order_id)?.store_id === storeFilter);
  const slowStores = storesToSlowDown(watched);
  // Toca enquanto houver pedido esperando a loja ou pedido atrasado que ninguém marcou "Estou cuidando"
  // Quem foi guardado com "Me lembra em 5 min" não toca até a hora; quando a hora chega, toca até alguém marcar "Visto"
  const unclaimedLate = watched.filter((w) => w.watch.level === "late" && !w.claimed_at && !((reminders[w.id] ?? 0) > clock)).length;
  const openKeys = new Set([...list.filter((o) => STEP_OPEN.includes(o.status)).map((o) => o.id), ...rides.map((r) => `r${r.id}`)]);
  const remindersDue = Object.entries(reminders).filter(([k, t]) => t <= clock && openKeys.has(k)).length;
  // Cada motivo tem o seu som: sirene para emergência do mototáxi, dois bipes para pedido novo, dois toques graves para atraso sem dono.
  // A emergência guardada com "Me lembra em 5 min" fica quieta até a hora, como os atrasos.
  const emergencies = rides.filter((r) => r.sos_at && !((reminders[`r${r.id}`] ?? 0) > clock)).length;
  const tones = deskTones({ emergencies, waitingStore: waitingStore.length, lateUnowned: unclaimedLate, remindersDue });
  const alarm = useNewOrderAlarm(tones.length > 0, tones);

  // Modo TV acompanha a tela cheia: sair com Esc (ou pelo botão) volta à Central normal
  useEffect(() => {
    const on = () => setTv(document.fullscreenElement !== null && document.fullscreenElement === rootRef.current);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  const toggleTv = () => {
    if (document.fullscreenElement) { void document.exitFullscreen(); return; }
    // no telão aparece a fila inteira, sem filtro esquecido
    setFocus("tudo"); setOwner("todos"); setService("tudo"); setStoreFilter("todas");
    void rootRef.current?.requestFullscreen().catch(() => setError("Este navegador não abriu a tela cheia."));
  };

  // Esc fecha a encomenda/corrida aberta e o lançamento (o pedido de comida já fechava)
  useEffect(() => {
    if (!rideSel && !launching) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (rideSel) setRideSel(null); else setLaunching(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rideSel, launching]);

  // O destaque da linha tocada no mapa some sozinho 6 s depois de fechar o pedido
  useEffect(() => {
    if (!spot || selected || rideSel) return;
    const t = setTimeout(() => setSpot(null), 6000);
    return () => clearTimeout(t);
  }, [spot, selected, rideSel]);

  // Aba do navegador avisa quando tem pedido esperando a loja, como o "NOVO PEDIDO (1)" do painel antigo
  useEffect(() => {
    const base = "Central de pedidos";
    document.title = waitingStore.length ? `(${waitingStore.length}) Novo pedido · ${base}` : base;
    return () => { document.title = base; };
  }, [waitingStore.length]);

  // Lembretes: confere a hora a cada 10 s enquanto tiver algum
  useEffect(() => {
    if (!hasReminders) return;
    const t = setInterval(() => setClock(Date.now()), 10_000);
    return () => clearInterval(t);
  }, [hasReminders]);
  const remind = (key: string, minutes: number | null) => {
    setClock(Date.now());
    const next = { ...reminders };
    if (minutes === null) delete next[key];
    else next[key] = Date.now() + minutes * 60_000;
    setSavedReminders((cur) => ({ ...cur, [city.id]: next }));
    localStorage.setItem(`central-lembretes-${city.id}`, JSON.stringify(next));
  };

  const ignore = (a: Alert) => {
    const next = [...hidden, `${a.kind}:${a.order_id}`];
    setIgnored((cur) => ({ ...cur, [city.id]: next }));
    localStorage.setItem(`alertas-ignorados-${city.id}`, JSON.stringify(next.slice(-100)));
  };
  const act = async (id: string, fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(id);
    setError(null);
    const { error: err } = await fn();
    setBusy(null);
    if (err) setError(err.message);
    reload();
  };

  if (!orders) return <Loading kind="page" label="Carregando a central…" />;

  const partnerText = (o: Order) => {
    if (o.type === "retirada") return { text: "Retirada no balcão", cls: "muted" };
    const rush = o.rush_at && o.status === "pronto" ? " · loja pediu pressa" : "";
    if (o.partner_id) return { text: `Entregador: ${partnerName.get(o.partner_id) ?? "—"}${rush}`, cls: rush ? "error-text" : "" };
    if (["pronto"].includes(o.status) || o.dispatch_alert) return { text: `Sem entregador ainda${rush}`, cls: "error-text" };
    if (["aceito", "em_preparo"].includes(o.status)) {
      // Com o despacho chamando no pronto (ou antes), não está "procurando" ainda
      const when = capacity?.auto_dispatch ? capacity.dispatch_when : "aceite";
      if (when === "pronto") return { text: "Chama entregador quando ficar pronto", cls: "muted" };
      if (when === "antes") return { text: "Chama entregador perto de ficar pronto", cls: "muted" };
      return { text: "Procurando entregador", cls: "muted" };
    }
    return { text: "Despacho automático ao aceitar", cls: "muted" };
  };
  const sla = (o: Order) => {
    if (o.status === "agendado") return { text: o.scheduled_for ? scheduleText(o.scheduled_for, now) : "agendado", cls: "ok" };
    // Pedido agendado: a espera conta de quando ele chegou à loja e o atraso, da hora marcada
    const base = !o.scheduled_for ? o.created_at
      : o.status === "enviado_loja" ? o.updated_at : new Date(new Date(o.scheduled_for).getTime() - 45 * 60_000).toISOString();
    const m = mins(base, now);
    if (o.status === "entregue") return { text: "entregue", cls: "ok" };
    // Encerrado sem entrega não tem relógio correndo (antes aparecia "20 min" num pedido recusado)
    if (["cancelado_cliente", "cancelado_loja", "cancelado_sistema", "recusado"].includes(o.status)) return { text: "encerrado", cls: "muted" };
    if (o.status === "aguardando_pagamento" || o.status === "criado") return { text: "sem pagamento", cls: "muted" };
    const late = o.status === "enviado_loja" ? m >= 3 : m >= 45;
    const warn = !late && m >= 25;
    return { text: elapsedText(m), cls: late ? "late" : warn ? "warn" : "ok" };
  };

  const card = (o: Order) => {
    const w = watchMap.get(o.id);
    const base = sla(o);
    const s = w ? { text: base.text, cls: w.level === "late" ? "late" : w.level === "risk" ? "warn" : "ok" } : base;
    const p = partnerText(o);
    const pay = PAY[o.payment_method] ?? [o.payment_method, "due"];
    return (
      <button key={o.id} className={`kcard city-card${s.cls === "late" ? " late" : ""}`} onClick={() => setSelected(o.id)}
        style={{ borderLeft: `5px solid ${w ? LEVEL_COLOR[w.level] : statusInfo(o.status).fg}` }}>
        <div className="row"><strong>#{o.number}</strong><span className={`sla ${s.cls}`}>{s.text}</span></div>
        {flags[o.id]?.first_order || flags[o.id]?.has_drink || o.has_drink || o.own_delivery || o.source !== "app" ? (
          <div className="row-left wrap"><OrderBadges hasDrink={flags[o.id]?.has_drink ?? o.has_drink} firstOrder={flags[o.id]?.first_order} source={o.source} ownDelivery={o.own_delivery} /></div>
        ) : null}
        <div><strong>{o.stores?.name}</strong><div className="muted small-up">{o.type === "entrega" ? o.address_snapshot?.neighborhood ?? "—" : "Retirada"}</div></div>
        <div className="row"><span className={`tag pay-${pay[1]}`}>{pay[0]}</span><strong>{brl(o.total_cents)}</strong></div>
        <div className={`small-up ${p.cls}`}>{p.text}</div>
        {w && w.level !== "ok" && w.reason ? <div className={`small-up ${w.level === "late" ? "error-text" : "warn-text"}`}>{w.reason.text}</div> : null}
      </button>
    );
  };

  const queue = active.filter((o) => storeFilter === "todas" || o.store_id === storeFilter);
  const watchById = new Map(watched.map((w) => [w.id, w]));
  const ridesLate = rides.filter((r) => rideLevel(r, now).level === "late").length;
  const ridesRisk = rides.filter((r) => rideLevel(r, now).level === "risk").length;
  const noPartner = active.filter(orderWithoutPartner).length + rides.filter(rideWithoutPartner).length;
  const freeNow = capacity ? capacity.free_partners : dash?.partners_free ?? 0;
  const onlineNow = capacity ? capacity.online_partners : dash?.partners_online ?? 0;
  const tiles: StripTile[] = [
    { key: "late", label: "Atrasados", value: lateCount + ridesLate, sub: unclaimedLate ? `${unclaimedLate} ninguém assumiu` : lateCount + ridesLate ? "todos assumidos" : "nenhum agora", tone: lateCount + ridesLate ? "bad" : "ok" },
    { key: "risk", label: "Quase atrasando", value: riskCount + ridesRisk, sub: "perto do prazo", tone: riskCount + ridesRisk ? "warn" : "neutral" },
    { key: "loja", label: "Esperando a loja", value: waitingStore.length, sub: waitingStore.length ? "loja ainda não aceitou" : "todas aceitaram", tone: waitingStore.some((o) => mins(o.updated_at, now) >= 3) ? "bad" : waitingStore.length ? "warn" : "neutral" },
    { key: "sem", label: "Sem entregador", value: noPartner, sub: noPartner ? "esperando alguém" : "todos com alguém", tone: noPartner ? "bad" : "neutral" },
    // Mesma conta do aviso "Faltam entregadores" (capacidade), para os dois nunca mostrarem números diferentes
    { key: "livres", label: "Entregadores livres", value: `${freeNow} de ${onlineNow}`, sub: `${active.length + rides.length} em andamento`, tone: freeNow === 0 && active.length > 0 ? "bad" : "neutral" },
    { key: "media", label: "Entrega média hoje", value: dash?.today_avg_delivery_min != null ? `${dash.today_avg_delivery_min} min` : "—", sub: "meta até 40 min", tone: (dash?.today_avg_delivery_min ?? 0) > 40 ? "bad" : "neutral" },
  ];
  const storeName = storeFilter === "todas" ? null : stores.find(([id]) => id === storeFilter)?.[1] ?? allStores.find((s) => s.id === storeFilter)?.name ?? "Loja";
  const storePicker = (
    <select className="input cx-store-filter" value={storeFilter} aria-label="Filtrar por loja" onChange={(e) => setStoreFilter(e.target.value)}>
      <option value="todas">Todas as lojas ({stores.length})</option>
      {stores.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select>
  );

  return (
    <div className={`cx${tv ? " tv" : ""}`} ref={rootRef}>
      <div className="cx-head">
        <div className="cx-title">
          <h1 className="h1">Central de pedidos</h1>
          <p className="muted">{new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "numeric", month: "long" }).format(new Date())} · {city.name}
            {dash ? <> · vendido hoje <strong>{brl(dash.today_sold_cents)}</strong></> : null}</p>
        </div>
        <div className="cx-head-acts">
          {!alarm.enabled ? (
            <button className="btn" onClick={alarm.enable}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
              Ativar som
            </button>
          ) : <SoundLegend onPreview={alarm.preview} />}
          {canTv ? (
            <button className="btn cx-tv-btn" onClick={toggleTv} title={tv ? undefined : "Tela cheia só com os números e a fila, com letra maior, para um telão"}>
              {tv ? "Sair do modo TV" : "Modo TV"}
            </button>
          ) : null}
          {tv ? <strong className="cx-clock" aria-label="Hora agora">{new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(new Date(now))}</strong> : (
            <button className="btn primary" onClick={() => setLaunching(true)}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
              Lançar pedido
            </button>
          )}
        </div>
      </div>
      {launched && !tv ? <p className="ok-text" role="status">{launched}</p> : null}
      {tv ? null : <CapacityBanner cityId={city.id} capacity={capacity} now={now} onChanged={setCapacity} />}

      {tv ? null : <DutyStrip cityId={city.id} now={now} onMyPost={(p) => setService(p)} />}
      <StatusStrip tiles={tiles} focus={focus} onFocus={setFocus} />

      <div className="cx-desk">
        <OpsQueue partnerNames={partnerName} orders={queue} rides={storeFilter === "todas" ? rides : []} watched={watchById} alerts={attentionAlerts}
          service={service} onService={setService} focus={focus} onClearFocus={() => { setFocus("tudo"); setOwner("todos"); }}
          owner={owner} onOwner={setOwner} spot={spot} tv={tv}
          partnerText={partnerText} now={now} busy={busy} isAdmin={isAdmin}
          onOpen={setSelected} onOpenRide={setRideSel} onAct={(k, fn) => void act(k, fn)} onIgnore={ignore}
          reminders={reminders} clock={clock} onRemind={remind}
          toolbar={<>
            {storePicker}
            {latePending > 0 ? (
              <button className="btn sm primary" disabled={busy === "late"} onClick={() => void notifyLate()}
                title="Cada cliente recebe no celular a nova previsão do pedido. Um aviso por pedido.">
                Avisar atrasados ({latePending})
              </button>
            ) : lateSent ? <span className="ok-msg small-up">{lateSent}</span> : null}
            {error ? <span className="error-text small-up">{error}</span> : null}
          </>} />
        {tv ? null : <aside className="cx-side" aria-label="Cidade agora">
          <TowerMap bare cityId={city.id} cityName={city.name} version={version} service={service}
            onOpenOrder={(id) => { setSpot(id); setSelected(id); }} onOpenRide={(id) => { setSpot(`r${id}`); setRideSel(id); }} counts={{
            comida: active.length, encomenda: rides.filter((r) => r.kind === "encomenda").length, moto: rides.filter((r) => r.kind === "moto").length,
          }} stats={{
            active: active.length + rides.length, partnersOnline: dash?.partners_online ?? 0, partnersTotal: dash?.partners_total ?? 0, partnersFree: dash?.partners_free ?? 0,
            storesOpen: dash?.stores_open ?? 0, avgMin: dash?.today_avg_delivery_min ?? null, soldCents: dash?.today_sold_cents ?? 0, commissionCents: dash?.today_commission_cents ?? 0,
          }} />
          <SlowStores slowStores={slowStores} storesToday={watch?.stores_today ?? []} watched={watched} busy={busy} onAct={(k, fn) => void act(k, fn)} />
          <CityPulse cityId={city.id} capacity={capacity} now={now} version={version} />
        </aside>}
      </div>

      {tv ? null : <>
      <div className="cx-all-head">
        <h2 className="cx-all-title">Todos os pedidos de hoje{storeName ? <span className="muted"> · {storeName}</span> : null}</h2>
        <div className="seg">
          <button className={view === "kanban" ? "on" : ""} onClick={() => setView("kanban")}>Quadro</button>
          <button className={view === "lista" ? "on" : ""} onClick={() => setView("lista")}>Lista</button>
        </div>
      </div>
      {view === "kanban" ? (
        <div className="kanban">
          {COLS.map((c) => {
            const items = shown.filter((o) => (c.statuses as readonly string[]).includes(o.status));
            return (
              <div key={c.key} className="kcol">
                <div className="kcol-head"><span>{c.label}</span><Count n={items.length} /></div>
                {items.length === 0 ? <p className="muted small-up">Nada aqui.</p> : items.map(card)}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Pedido</th><th>Loja</th><th>Bairro</th><th>Pagamento</th><th>Status</th><th>Entregador</th><th>Total</th></tr></thead>
          <tbody>
            {shown.map((o) => {
              const s = sla(o);
              return (
                <tr key={o.id} onClick={() => setSelected(o.id)} className="clickable">
                  <td><strong>#{o.number}</strong> <span className={`sla ${s.cls}`}>{s.text}</span></td>
                  <td>{o.stores?.name}</td>
                  <td>{o.type === "entrega" ? o.address_snapshot?.neighborhood ?? "—" : "Retirada"}</td>
                  <td>{PAY[o.payment_method]?.[0] ?? o.payment_method}</td>
                  <td>{STATUS_LABEL[o.status] ?? o.status}</td>
                  <td className={partnerText(o).cls}>{partnerText(o).text.replace(/^Entregador: /, "")}</td>
                  <td className="price">{brl(o.total_cents)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      )}
      </>}

      {current ? (
        <OrderDrawer order={current} partners={partners} watchItem={watched.find((w) => w.id === current.id) ?? null} onClose={() => setSelected(null)} onChanged={reload} />
      ) : null}
      {currentRide ? (
        <RideDrawer ride={currentRide} partners={partners} onClose={() => setRideSel(null)} onChanged={() => { setRideSel(null); reload(); }} />
      ) : null}
      {launching ? (
        <div className="drawer-bg" onClick={() => setLaunching(false)}>
          <aside className="drawer" onClick={(e) => e.stopPropagation()} aria-label="Lançar pedido">
            <div className="row"><h2 className="h1">Lançar pedido</h2><button className="btn sm" onClick={() => setLaunching(false)}>Fechar</button></div>
            <p className="muted small-up">Para quando o cliente liga ou chama no WhatsApp. Se o telefone ainda não tem conta, criamos uma: quando ele entrar no app com esse número, vê o pedido.</p>
            <LaunchOrderForm cityId={city.id} stores={allStores} onCancel={() => setLaunching(false)}
              onDone={(r) => {
                setLaunching(false);
                setLaunched(`Pedido #${r.number} lançado. ${r.status === "enviado_loja" ? "Esperando a loja aceitar." : "Já está em preparo."}`);
                reload();
                setSelected(r.order_id);
              }} />
          </aside>
        </div>
      ) : null}
    </div>
  );
}

const STATUS_LABEL: Record<string, string> = {
  enviado_loja: "Aguardando loja", aceito: "Aceito", em_preparo: "Em preparo", pronto: "Pronto", coletado: "Em rota", entregue: "Entregue",
  cancelado_cliente: "Cancelado pelo cliente", cancelado_loja: "Cancelado pela loja", cancelado_sistema: "Cancelado", recusado: "Recusado",
  criado: "Criado", aguardando_pagamento: "Aguardando pagamento", agendado: "Agendado",
};

function OrderDrawer({ order, partners, watchItem, onClose, onChanged }: { order: Order; partners: Partner[]; watchItem: WatchItem | null; onClose: () => void; onChanged: () => void }) {
  const [pick, setPick] = useState("");
  const [reason, setReason] = useState("");
  const [reasonChoice, setReasonChoice] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false);
  const [byStore, setByStore] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmWhy, setConfirmWhy] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const full = useOrderFull(order.id, new Date(order.updated_at).getTime());
  const photo = useOrderDeliveryPhoto(order.id, new Date(order.updated_at).getTime());
  const photoMissing = order.type === "entrega" && Boolean(order.partner_id) && Boolean(photo.state?.required_if_absent) && !photo.state?.photo;

  const waiting = order.type === "entrega" && !order.partner_id && ["aceito", "em_preparo", "pronto"].includes(order.status);
  const open = !["entregue", "cancelado_cliente", "cancelado_loja", "cancelado_sistema", "recusado"].includes(order.status);
  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(true);
    setError(null);
    const { error: err } = await fn();
    setBusy(false);
    if (err) return setError(err.message);
    onChanged();
  };

  return (
    <div className="drawer-bg" onClick={onClose}>
      <aside className="drawer drawer-order" onClick={(e) => e.stopPropagation()} aria-label={`Pedido ${order.number}`}>
        <header className="dw-head">
          <div className="dw-title">
            <h2>Pedido #{order.number}</h2>
            <span className="muted small-up">{order.stores?.name ?? "Loja"}{order.type === "entrega" ? (order.address_snapshot?.neighborhood ? ` · ${order.address_snapshot.neighborhood}` : "") : " · retirada"}</span>
          </div>
          {open ? <TrackLinkButton orderId={order.id} number={order.number} small /> : null}
          <button className="btn icon dw-close" onClick={onClose} aria-label="Fechar" title="Fechar (Esc)"><Ico name="fechar" size={18} /></button>
        </header>
        <TowerStepper status={order.status} type={order.type} />
        {/* Quem abriu o pedido para resolver marca aqui mesmo (antes só dava na linha da fila, atrás da gaveta) */}
        {open && watchItem && watchItem.watch.level !== "ok" ? (
          <div className="dw-claim">
            <span className={watchItem.claimed_by_me ? "me" : undefined}>
              {watchItem.claimed_by_me ? "Você está cuidando deste pedido" : watchItem.claimed_at ? `${watchItem.claimed_by} está cuidando` : "Ninguém está cuidando deste pedido"}
            </span>
            <button className="btn sm" disabled={busy}
              onClick={() => run(() => getSupabase().rpc("city_watch_claim", { order_id: order.id, take: !watchItem.claimed_by_me }))}>
              {watchItem.claimed_by_me ? "Deixar de cuidar" : watchItem.claimed_at ? "Assumir" : "Estou cuidando"}
            </button>
          </div>
        ) : null}
        {waiting ? (
          <div className="card form">
            <h2>Passar para um entregador</h2>
            <select className="input" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Entregador">
              <option value="">Escolha…</option>
              {/* Livres primeiro; offline separado, porque não recebe o aviso no celular (no teste, quem pegou o 1º da lista passou para um offline) */}
              {([["Livres agora", (p: Partner) => p.online && !p.busy], ["Em entrega", (p: Partner) => p.online && p.busy], ["Offline: não recebe aviso no celular, ligue antes", (p: Partner) => !p.online]] as const).map(([label, test]) => {
                const group = partners.filter((p) => p.status === "aprovado" && test(p)).sort((a, b) => a.name.localeCompare(b.name));
                return group.length ? (
                  <optgroup key={label} label={label}>
                    {group.map((p) => <option key={p.id} value={p.id}>{p.name}{p.online ? (p.busy ? " · em entrega" : " · livre") : " · offline"}</option>)}
                  </optgroup>
                ) : null;
              })}
            </select>
            {pick && partners.find((p) => p.id === pick && !p.online) ? (
              <p className="error-text small-up">Este entregador está offline e não vai ver o pedido no celular. Passe só se já falou com ele.</p>
            ) : null}
            {!partners.some((p) => p.status === "aprovado" && p.online) ? (
              <p className="muted small-up">Nenhum entregador online agora. Quem está offline não recebe o aviso no celular: ligue antes ou use Chamar entregadores desligados, no lado direito.</p>
            ) : null}
            <div className="row">
              <button className="btn primary" disabled={!pick || busy} onClick={() => run(() => getSupabase().rpc("city_assign_partner", { order_id: order.id, partner_id: pick }))}>Passar o pedido</button>
              <button className="btn" disabled={busy} onClick={() => run(() => getSupabase().rpc("city_dispatch_bonus", { order_id: order.id, bonus_cents: 200 }))}>Oferecer + R$ 2,00</button>
            </div>
          </div>
        ) : null}

        {error ? <p className="error">{error}</p> : null}
        {!full ? <Loading label="Carregando o pedido…" /> : full.error ? <p className="error">{full.error}</p>
          : full.order ? <OrderFullView order={full.order} mode="cidade" /> : null}
        <DeliveryPhoto state={photo.state} url={photo.url} />
        <OrderChatLog orderId={order.id} />
        {open && full?.order && !["pix_online", "cartao_online"].includes(order.payment_method) && full.order.source !== "reenvio" ? (
          <ChangeSubtotal orderId={order.id} subtotalCents={full.order.subtotal_cents} totalCents={full.order.total_cents} onDone={onChanged} />
        ) : null}
        {(order.type === "entrega" && order.status === "coletado") || (order.type === "retirada" && order.status === "pronto") ? (
          confirmOpen ? (
            <div className="card form">
              <label className="field">Por que confirmar sem o código?
                <input value={confirmWhy} onChange={(e) => setConfirmWhy(e.target.value)} maxLength={200} autoFocus
                  placeholder="Ex.: cliente confirmou por telefone que recebeu" aria-label="Motivo de confirmar sem o código" />
              </label>
              <p className="muted small-up">Use só quando o pedido foi entregue e o cliente não tem o código à mão. O motivo fica no histórico com o seu nome.</p>
              {photoMissing ? <p className="error">O entregador ainda não mandou a foto do pedido no local. Peça para ele tocar em &quot;Cliente não atende?&quot; na entrega.</p> : null}
              <div className="row">
                <button className="btn primary" disabled={busy || photoMissing || confirmWhy.trim().length < 5}
                  onClick={() => run(() => getSupabase().rpc("city_confirm_delivery", { order_id: order.id, reason: confirmWhy }))}>Confirmar entrega</button>
                <button className="btn" onClick={() => setConfirmOpen(false)}>Voltar</button>
              </div>
            </div>
          ) : <button className="btn" onClick={() => setConfirmOpen(true)}>Confirmar entrega sem o código</button>
        ) : null}
        {open ? (
          cancelOpen ? (
            <div className="card form">
              <label className="field">Motivo do cancelamento
                <select className="input" value={reasonChoice} onChange={(e) => { setReasonChoice(e.target.value); setReason(cancelReasonText(e.target.value, "")); }} aria-label="Motivo do cancelamento">
                  <option value="">Escolha o motivo</option>
                  {CITY_CANCEL_REASONS.map((q) => <option key={q} value={q}>{q}</option>)}
                </select>
              </label>
              {reasonChoice === OTHER_CANCEL_REASON ? <label className="field">Qual motivo?<input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={140} placeholder="Escreva o motivo" aria-label="Outro motivo" /></label> : null}
              <label className="check"><input type="checkbox" checked={byStore} onChange={(e) => setByStore(e.target.checked)} />Foi a loja que pediu o cancelamento</label>
              {byStore && order.status === "coletado" ? <p className="muted small-up">O entregador já buscou este pedido: a loja paga a taxa “Não atendido” no próximo repasse.</p> : null}
              <div className="row">
                <button className="btn danger" disabled={busy || !reason.trim()} onClick={() => run(() => getSupabase().rpc("city_cancel_order", { order_id: order.id, reason, by_store: byStore }))}>Cancelar pedido</button>
                <button className="btn" onClick={() => setCancelOpen(false)}>Voltar</button>
              </div>
              <p className="muted small-up">Se foi pago pelo app, o reembolso segue a regra: antes do aceite volta sozinho; depois, espera sua aprovação.</p>
            </div>
          ) : <button className="btn danger" onClick={() => setCancelOpen(true)}>Cancelar este pedido</button>
        ) : null}
      </aside>
    </div>
  );
}
