"use client";

// Torre de controle da Central (direção escolhida pelo Danilo em 26/12): a fila dos pedidos em andamento,
// do que mais precisa de atenção para o que está no prazo, ao lado do mapa da cidade com os números do momento.
// Só mostra o que a Central já buscava; nada de regra nova aqui.
import { elapsedText } from "@app/shared";
import { useEffect, useMemo, useState } from "react";
import { PointsMap, type MapPoint, type MapRoute } from "@/components/points-map";
import { useConnection } from "@/lib/connection";
import { getSupabase } from "@/lib/supabase";
import { brl } from "./city-context";
import { Ico } from "@/components/viz";
import { AnimatePresence, motion } from "motion/react";
import { Ticker } from "@/components/ui";

export type TowerOrder = {
  id: string; number: number; status: string; type: string; store_id: string; created_at: string;
  stores: { name: string; logo_url?: string | null } | null;
  address_snapshot: { neighborhood?: string | null } | null;
};
export type TowerLevel = "late" | "risk" | "ok";
export type TowerService = "tudo" | "comida" | "encomenda" | "moto";
/** Encomenda ou corrida de mototáxi, como a função city_rides já devolve para a Central. */
export type TowerRide = {
  id: string; number: number; kind: "encomenda" | "moto"; mode: string; status: string; created_at: string;
  pickup: string | null; dropoff: string | null; partner: string | null; description: string | null;
  dispatch_alert: boolean; sos_at?: string | null; women_only?: boolean;
};
export const OPEN_RIDE = ["procurando", "a_caminho", "coletado", "em_viagem", "devolvendo"];
const RIDE_STEPS = { encomenda: ["Procurando", "Indo buscar", "Levando"], moto: ["Procurando", "Indo buscar", "Em viagem"] } as const;
const RIDE_STEP_OF: Record<string, number> = { procurando: 0, a_caminho: 1, coletado: 2, em_viagem: 2, devolvendo: 2 };
const RIDE_TEXT: Record<string, string> = { procurando: "procurando", a_caminho: "indo buscar", coletado: "levando ao destino", em_viagem: "em viagem", devolvendo: "devolvendo ao remetente" };
const SERVICE_LABEL: Record<Exclude<TowerService, "tudo">, string> = { comida: "Comida", encomenda: "Encomendas", moto: "Mototáxi" };
const rideWho = (r: TowerRide) => (r.kind === "moto" ? "piloto" : "entregador");
/** Mesmos sinais que a tela de Encomendas já mostra: emergência, sem ninguém aceitar, procurando há muito tempo. */
function rideLevel(r: TowerRide, now: number): { level: TowerLevel; reason?: string } {
  const m = minsSince(r.created_at, now);
  if (r.sos_at) return { level: "late", reason: "Emergência acionada" };
  if (r.dispatch_alert) return { level: "late", reason: `Ninguém aceitou: chame um ${rideWho(r)}` };
  if (r.status === "procurando" && m >= 5) return { level: "risk", reason: `Procurando ${rideWho(r)} há ${elapsedText(m)}` };
  if (m >= 40) return { level: "late", reason: `Há ${elapsedText(m)} em andamento` };
  return { level: "ok" };
}

function ServiceMark({ kind }: { kind: "encomenda" | "moto" }) {
  return (
    <span className={`tw-logo tw-svc ${kind}`} aria-hidden="true">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d={kind === "moto" ? "M5 17a2.5 2.5 0 1 0 0-.01M19 17a2.5 2.5 0 1 0 0-.01M7.5 17h7l3-6h-4l-2-3H8M14 8h3l2 3" : "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10"} />
      </svg>
    </span>
  );
}

type CityMap = {
  stores: { id: string; name: string; lat: number; lng: number; open: boolean }[];
  partners: { id: string; name: string; lat: number; lng: number; active_orders: number; online?: boolean; work_mode?: "entregas" | "moto" }[];
  orders: { id: string; number: number; status: string; store: string; lat: number; lng: number; waiting_partner: boolean }[];
  rides?: { id: string; number: number; kind: "encomenda" | "moto"; status: string; lat: number; lng: number; waiting_partner: boolean }[];
};

const STEPS = ["Loja", "Preparo", "Pronto", "Em rota"] as const;
const STEP_OF: Record<string, number> = { enviado_loja: 0, aceito: 1, em_preparo: 1, pronto: 2, coletado: 3 };
const STEP_TEXT: Record<string, string> = { enviado_loja: "esperando a loja aceitar", aceito: "aceito", em_preparo: "em preparo", pronto: "pronto na loja", coletado: "a caminho do cliente" };
const RANK: Record<TowerLevel, number> = { late: 0, risk: 1, ok: 2 };
/** Prazo de referência do anel: 3 min para a loja aceitar, 45 min para o pedido inteiro (o mesmo da Central). */
const limitOf = (status: string) => (status === "enviado_loja" ? 3 : 45);
const minsSince = (iso: string, now: number) => Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));

/**
 * Pedido novo entra na fila descendo do topo, com um brilho laranja que some em pouco mais de 1 segundo;
 * quando a ordem muda, os cartões deslizam para o lugar novo (nada pula de repente).
 */
const TICKET_MOTION = {
  layout: "position" as const,
  initial: { opacity: 0, y: -14, boxShadow: "0 0 0 3px rgba(232, 70, 26, 0.55)" },
  animate: { opacity: 1, y: 0, boxShadow: "0 0 0 0px rgba(232, 70, 26, 0)", transition: { type: "spring" as const, stiffness: 420, damping: 32, boxShadow: { duration: 1.4, ease: "easeOut" as const } } },
  exit: { opacity: 0, x: 24, transition: { duration: 0.18 } },
};

function Ring({ value, max, level }: { value: number; max: number; level: TowerLevel }) {
  const r = 17;
  const c = 2 * Math.PI * r;
  const part = Math.min(1, value / max);
  return (
    <span className={`tw-ring ${level}`} title={`${elapsedText(value)} de ${max} min`}>
      <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true">
        <circle cx="22" cy="22" r={r} className="tw-ring-bg" />
        <circle cx="22" cy="22" r={r} className="tw-ring-fg" strokeDasharray={c} strokeDashoffset={c * (1 - part)} transform="rotate(-90 22 22)" />
      </svg>
      {/* até 99 minutos cabe no anel; daí para cima mostra em horas */}
      <b>{value < 100 ? <>{value}&prime;</> : `${Math.floor(value / 60)}h`}</b>
    </span>
  );
}

function StoreMark({ name, logo }: { name: string; logo?: string | null }) {
  // eslint-disable-next-line @next/next/no-img-element -- logo pequena da loja, já vem no tamanho certo
  if (logo) return <img className="tw-logo" src={logo} alt="" width={36} height={36} loading="lazy" />;
  return <span className="tw-logo tw-logo-text" aria-hidden="true">{name.trim().charAt(0).toUpperCase()}</span>;
}

/** As 4 etapas do pedido com nome, para a gaveta do pedido (a fila usa a versão curta, só os tracinhos). */
export function TowerStepper({ status, type }: { status: string; type: string }) {
  const step = STEP_OF[status];
  const labels = type === "entrega" ? STEPS : (["Loja", "Preparo", "Pronto", "Retirada"] as const);
  if (step == null) return null;
  return (
    <ol className="tw-stepper" aria-label={`Etapa: ${STEP_TEXT[status] ?? status}`}>
      {labels.map((s, i) => <li key={s} className={i < step ? "done" : i === step ? "now" : ""}><i />{s}</li>)}
    </ol>
  );
}

/** Fila da torre: um bilhete por pedido em andamento, com as 4 etapas e o anel do tempo. */
export function TowerQueue<T extends TowerOrder>({ orders, rides = [], service = "tudo", onService, levels, reasons, partnerText, now, onOpen, onOpenRide }: {
  orders: T[]; rides?: TowerRide[]; service?: TowerService; onService?: (s: TowerService) => void;
  levels: Map<string, TowerLevel>; reasons: Map<string, string>;
  partnerText: (o: T) => { text: string; cls: string }; now: number; onOpen: (id: string) => void; onOpenRide?: (id: string) => void;
}) {
  const { online } = useConnection();
  // Uma fila só para os três serviços: o que mais precisa de atenção primeiro, depois o mais antigo.
  type Entry = { key: string; level: TowerLevel; at: number; order?: T; ride?: TowerRide; reason?: string };
  const all: Entry[] = [
    ...orders.map((o) => ({ key: o.id, level: levels.get(o.id) ?? "ok", at: new Date(o.created_at).getTime(), order: o, reason: reasons.get(o.id) })),
    ...rides.map((r) => { const l = rideLevel(r, now); return { key: `r${r.id}`, level: l.level, at: new Date(r.created_at).getTime(), ride: r, reason: l.reason }; }),
  ];
  const count = { tudo: all.length, comida: orders.length, encomenda: rides.filter((r) => r.kind === "encomenda").length, moto: rides.filter((r) => r.kind === "moto").length };
  const lateOf = (k: TowerService) => all.filter((e) => e.level === "late" && (k === "tudo" || (k === "comida" ? !!e.order : e.ride?.kind === k))).length;
  const shown = all.filter((e) => service === "tudo" || (service === "comida" ? !!e.order : e.ride?.kind === service))
    .sort((a, b) => RANK[a.level] - RANK[b.level] || a.at - b.at);
  const late = lateOf(service);
  const what = service === "tudo" ? "em andamento" : SERVICE_LABEL[service].toLowerCase();
  return (
    <section className="tw-queue" aria-label="Fila da operação em andamento">
      <header className="tw-queue-head">
        <div><h2>Fila agora</h2><p className="muted">{shown.length ? `${shown.length} ${service === "tudo" ? "em andamento" : `de ${what}`}${late ? ` · ${late} atrasado${late === 1 ? "" : "s"}` : ""}` : `nada de ${service === "tudo" ? "pedido" : what} em andamento`}</p></div>
      </header>
      {onService && (count.encomenda || count.moto || service !== "tudo") ? (
        <div className="tw-svc-tabs" role="tablist" aria-label="Serviço">
          {(["tudo", "comida", "encomenda", "moto"] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={service === k} className={service === k ? "on" : ""} onClick={() => onService(k)}>
              {k !== "tudo" ? <i className={`svc-dot ${k}`} aria-hidden="true" /> : null}
              {k === "tudo" ? "Tudo" : SERVICE_LABEL[k]}<b className={lateOf(k) ? "late" : undefined} title={lateOf(k) ? `${lateOf(k)} atrasado${lateOf(k) === 1 ? "" : "s"}` : undefined}>{count[k]}</b>
            </button>
          ))}
        </div>
      ) : null}
      <div className="tw-queue-list">
        {shown.length === 0 ? (
          <div className="tw-empty">
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="M5 12l5 5L20 7" /></svg>
            <p>{online ? "Tudo em dia. Os pedidos novos aparecem aqui assim que o cliente paga." : "Sem conexão: não dá para saber se chegou pedido novo. A fila volta quando a internet voltar."}</p>
          </div>
        ) : <AnimatePresence initial={false} mode="popLayout">{shown.map((e) => {
          if (e.ride) {
            const r = e.ride;
            const steps = RIDE_STEPS[r.kind];
            const step = RIDE_STEP_OF[r.status] ?? 0;
            const m = minsSince(r.created_at, now);
            const who = r.partner ? `${r.kind === "moto" ? "Piloto" : "Entregador"}: ${r.partner.replace(/\s*\(teste\)/i, "")}` : `Procurando ${rideWho(r)}`;
            return (
              <motion.button {...TICKET_MOTION} key={e.key} type="button" className={`tw-ticket ${e.level} svc-${r.kind}`} onClick={() => onOpenRide?.(r.id)}>
                <ServiceMark kind={r.kind} />
                <span className="tw-ticket-main">
                  <span className="tw-ticket-top"><strong>#{r.number}</strong><span>{r.kind === "moto" ? "Mototáxi" : r.description ?? "Encomenda"}</span></span>
                  <span className="tw-steps" aria-label={`Etapa: ${RIDE_TEXT[r.status] ?? r.status}`}>
                    {steps.map((x, i) => <i key={x} className={i < step ? "done" : i === step ? "now" : ""} />)}
                  </span>
                  <span className="tw-ticket-sub">{RIDE_TEXT[r.status] ?? r.status} · {r.pickup ?? "—"} <Ico name="seta" size={11} className="ico-inline" /> {r.dropoff ?? "—"}</span>
                  {e.level !== "ok" && e.reason ? <span className={`tw-ticket-why ${e.level}`}>{e.reason}</span>
                    : <span className={`tw-ticket-who ${r.partner ? "" : "warn"}`}>{who}</span>}
                </span>
                <Ring value={m} max={r.status === "procurando" ? 5 : 40} level={e.level} />
              </motion.button>
            );
          }
          const o = e.order!;
          const level = e.level;
          const step = STEP_OF[o.status] ?? 0;
          const m = minsSince(o.created_at, now);
          const p = partnerText(o);
          const reason = e.reason;
          return (
            <motion.button {...TICKET_MOTION} key={o.id} type="button" className={`tw-ticket ${level}`} onClick={() => onOpen(o.id)}>
              <StoreMark name={o.stores?.name ?? "Loja"} logo={o.stores?.logo_url} />
              <span className="tw-ticket-main">
                <span className="tw-ticket-top"><strong>#{o.number}</strong><span>{o.stores?.name ?? "Loja"}</span></span>
                <span className="tw-steps" aria-label={`Etapa: ${STEP_TEXT[o.status] ?? o.status}`}>
                  {STEPS.map((s, i) => <i key={s} className={i < step ? "done" : i === step ? "now" : ""} />)}
                </span>
                <span className="tw-ticket-sub">
                  {STEP_TEXT[o.status] ?? o.status}{o.type === "entrega" && o.address_snapshot?.neighborhood ? ` · ${o.address_snapshot.neighborhood}` : o.type !== "entrega" ? " · retirada" : ""}
                </span>
                {level !== "ok" && reason ? <span className={`tw-ticket-why ${level}`}>{reason}</span>
                  : <span className={`tw-ticket-who ${p.cls}`}>{p.text}</span>}
              </span>
              <Ring value={m} max={limitOf(o.status)} level={level} />
            </motion.button>
          );
        })}</AnimatePresence>}
      </div>
    </section>
  );
}

const MAP_COLORS = { store: "#E8461A", closed: "#8E8D93", free: "#3CCB7F", busy: "#5B8CFF", order: "", waiting: "#FF5F4A", encomenda: "#13A3B4", moto: "#D69A00" };

/** Mapa da torre com os números do momento por cima. */
export function TowerMap({ cityId, cityName, stats, version, service = "tudo", counts }: {
  cityId: string; cityName: string; version: number; service?: TowerService; counts?: { comida: number; encomenda: number; moto: number };
  stats: { active: number; partnersOnline: number; partnersTotal: number; partnersFree: number; storesOpen: number; avgMin: number | null; soldCents: number; commissionCents: number };
}) {
  const [data, setData] = useState<CityMap | null>(null);
  useEffect(() => {
    let active = true;
    void getSupabase().rpc("city_map", { city: cityId }).then(({ data: d }) => { if (active && d) setData(d as unknown as CityMap); });
    return () => { active = false; };
  }, [cityId, version]);

  const { points, routes } = useMemo(() => {
    if (!data) return { points: [] as MapPoint[], routes: [] as MapRoute[] };
    const storeBy = new Map(data.stores.map((s) => [s.name, s]));
    const food = service === "tudo" || service === "comida";
    const rideOn = (k: "encomenda" | "moto") => service === "tudo" || service === k;
    const pts: MapPoint[] = [
      ...(!food ? [] : data.stores).map((s) => ({ id: `s${s.id}`, lat: s.lat, lng: s.lng, color: s.open ? MAP_COLORS.store : MAP_COLORS.closed, label: s.name, detail: s.open ? "Loja aberta" : "Loja fechada", shape: "store" as const })),
      ...(!food ? [] : data.orders).map((o) => ({ id: `o${o.id}`, lat: o.lat, lng: o.lng, color: o.waiting_partner ? MAP_COLORS.waiting : MAP_COLORS.order, label: `#${o.number}`, detail: `${o.store}${o.waiting_partner ? " · sem entregador" : ""}`, shape: "order" as const })),
      ...(data.rides ?? []).filter((r) => rideOn(r.kind)).map((r) => ({ id: `r${r.id}`, lat: r.lat, lng: r.lng, color: r.waiting_partner ? MAP_COLORS.waiting : MAP_COLORS[r.kind],
        label: `${r.kind === "moto" ? "Corrida" : "Encomenda"} #${r.number}`, detail: r.waiting_partner ? `procurando ${r.kind === "moto" ? "piloto" : "entregador"}` : r.status === "a_caminho" ? "ponto de coleta" : "destino",
        shape: "ride" as const, glyph: r.kind === "moto" ? "M" : "E" })),
      ...data.partners.map((p) => ({ id: `p${p.id}`, lat: p.lat, lng: p.lng, color: p.active_orders > 0 ? MAP_COLORS.busy : MAP_COLORS.free, label: p.name.replace(/\s*\(teste\)/i, ""), detail: p.active_orders ? "em entrega" : "livre", shape: "partner" as const })),
    ];
    const rts: MapRoute[] = (!food ? [] : data.orders).flatMap((o) => {
      const s = storeBy.get(o.store);
      return s ? [{ id: `rt${o.id}`, from: { lat: s.lat, lng: s.lng }, to: { lat: o.lat, lng: o.lng }, alert: o.waiting_partner }] : [];
    });
    return { points: pts, routes: rts };
  }, [data, service]);

  // Mototaxista não leva comida nem encomenda: conta à parte (os números de entregador vêm sem ele)
  const pilots = (data?.partners ?? []).filter((p) => p.work_mode === "moto" && p.online !== false);
  const pilotsFree = pilots.filter((p) => !p.active_orders).length;
  const motoTab = service === "moto";
  const noFree = motoTab ? pilotsFree === 0 && (counts?.moto ?? 0) > 0 : stats.partnersFree === 0 && stats.active > 0;
  return (
    <section className="tw-map" aria-label={`Mapa de ${cityName}`}>
      <PointsMap points={points} routes={routes} fill variant="torre" label={`Mapa de ${cityName}`} />
      <div className="tw-kpis">
        <div className="tw-kpi"><span>{service === "tudo" ? "Em andamento" : `${SERVICE_LABEL[service]} agora`}</span><strong><Ticker value={counts && service !== "tudo" ? counts[service] : stats.active} /></strong>
          <small className={counts && (counts.encomenda || counts.moto) ? "tw-mix" : undefined}>{counts && (counts.encomenda || counts.moto) ? `${counts.comida} comida · ${counts.encomenda} encom. · ${counts.moto} moto` : `${stats.storesOpen} ${stats.storesOpen === 1 ? "loja aberta" : "lojas abertas"}`}</small></div>
        {motoTab ? (
          <div className={`tw-kpi${noFree ? " bad" : ""}`}><span>Mototaxistas livres</span><strong><Ticker value={pilotsFree} /><em> de {pilots.length} online</em></strong><small>entregadores: {stats.partnersFree} de {stats.partnersOnline}</small></div>
        ) : (
          <div className={`tw-kpi${noFree ? " bad" : ""}`}><span>Entregadores livres</span><strong><Ticker value={stats.partnersFree} /><em> de {stats.partnersOnline}</em></strong>
            <small>{pilots.length ? `+ ${pilotsFree} ${pilotsFree === 1 ? "mototaxista livre" : "mototaxistas livres"}` : `${stats.partnersTotal} cadastrados`}</small></div>
        )}
        <div className={`tw-kpi${(stats.avgMin ?? 0) > 40 ? " bad" : ""}`}><span>Entrega média hoje</span><strong>{stats.avgMin != null ? `${stats.avgMin} min` : "—"}</strong><small>meta até 40 min</small></div>
        <div className="tw-kpi"><span>Vendido hoje</span><strong><Ticker value={brl(stats.soldCents)} /></strong><small>comissão {brl(stats.commissionCents)}</small></div>
      </div>
      <div className="tw-legend" aria-hidden="true">
        <span><i className="sq lg-store" />Loja</span>
        <span><i className="lg-free" />Entregador livre</span>
        <span><i className="lg-busy" />Em entrega</span>
        <span><i className="ring" />Cliente</span>
        {counts?.encomenda || service === "encomenda" ? <span><i className="dm lg-enc" />Encomenda</span> : null}
        {counts?.moto || service === "moto" ? <span><i className="dm lg-moto" />Mototáxi</span> : null}
        <span><i className="lg-wait" />Sem entregador</span>
      </div>
    </section>
  );
}
