"use client";

// Torre de controle da Central (direção escolhida pelo Danilo em 26/12): a fila dos pedidos em andamento,
// do que mais precisa de atenção para o que está no prazo, ao lado do mapa da cidade com os números do momento.
// Só mostra o que a Central já buscava; nada de regra nova aqui.
import { elapsedText } from "@app/shared";
import { useEffect, useMemo, useState } from "react";
import { PointsMap, type MapPoint, type MapRoute } from "@/components/points-map";
import { getSupabase } from "@/lib/supabase";
import { brl } from "./city-context";

export type TowerOrder = {
  id: string; number: number; status: string; type: string; store_id: string; created_at: string;
  stores: { name: string; logo_url?: string | null } | null;
  address_snapshot: { neighborhood?: string | null } | null;
};
export type TowerLevel = "late" | "risk" | "ok";

type CityMap = {
  stores: { id: string; name: string; lat: number; lng: number; open: boolean }[];
  partners: { id: string; name: string; lat: number; lng: number; active_orders: number; work_mode?: "entregas" | "moto" }[];
  orders: { id: string; number: number; status: string; store: string; lat: number; lng: number; waiting_partner: boolean }[];
  rides?: { id: string; number: number; kind: "encomenda" | "moto"; lat: number; lng: number; waiting_partner: boolean }[];
};

const STEPS = ["Loja", "Preparo", "Pronto", "Em rota"] as const;
const STEP_OF: Record<string, number> = { enviado_loja: 0, aceito: 1, em_preparo: 1, pronto: 2, coletado: 3 };
const STEP_TEXT: Record<string, string> = { enviado_loja: "esperando a loja aceitar", aceito: "aceito", em_preparo: "em preparo", pronto: "pronto na loja", coletado: "a caminho do cliente" };
const RANK: Record<TowerLevel, number> = { late: 0, risk: 1, ok: 2 };
/** Prazo de referência do anel: 3 min para a loja aceitar, 45 min para o pedido inteiro (o mesmo da Central). */
const limitOf = (status: string) => (status === "enviado_loja" ? 3 : 45);
const minsSince = (iso: string, now: number) => Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));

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
      <b>{value}&prime;</b>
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
export function TowerQueue<T extends TowerOrder>({ orders, levels, reasons, partnerText, now, onOpen }: {
  orders: T[]; levels: Map<string, TowerLevel>; reasons: Map<string, string>;
  partnerText: (o: T) => { text: string; cls: string }; now: number; onOpen: (id: string) => void;
}) {
  const sorted = [...orders].sort((a, b) => {
    const la = RANK[levels.get(a.id) ?? "ok"], lb = RANK[levels.get(b.id) ?? "ok"];
    return la - lb || new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
  });
  const late = sorted.filter((o) => levels.get(o.id) === "late").length;
  return (
    <section className="tw-queue" aria-label="Fila de pedidos em andamento">
      <header className="tw-queue-head">
        <div><h2>Fila agora</h2><p className="muted">{sorted.length ? `${sorted.length} em andamento${late ? ` · ${late} atrasado${late === 1 ? "" : "s"}` : ""}` : "nenhum pedido em andamento"}</p></div>
      </header>
      <div className="tw-queue-list">
        {sorted.length === 0 ? (
          <div className="tw-empty">
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="M5 12l5 5L20 7" /></svg>
            <p>Tudo em dia. Os pedidos novos aparecem aqui assim que o cliente paga.</p>
          </div>
        ) : sorted.map((o) => {
          const level = levels.get(o.id) ?? "ok";
          const step = STEP_OF[o.status] ?? 0;
          const m = minsSince(o.created_at, now);
          const p = partnerText(o);
          const reason = reasons.get(o.id);
          return (
            <button key={o.id} type="button" className={`tw-ticket ${level}`} onClick={() => onOpen(o.id)}>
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
            </button>
          );
        })}
      </div>
    </section>
  );
}

const MAP_COLORS = { store: "#E8461A", closed: "#8E8D93", free: "#3CCB7F", busy: "#5B8CFF", order: "", waiting: "#FF5F4A", ride: "#D69A00" };

/** Mapa da torre com os números do momento por cima. */
export function TowerMap({ cityId, cityName, stats, version }: {
  cityId: string; cityName: string; version: number;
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
    const pts: MapPoint[] = [
      ...data.stores.map((s) => ({ id: `s${s.id}`, lat: s.lat, lng: s.lng, color: s.open ? MAP_COLORS.store : MAP_COLORS.closed, label: s.name, detail: s.open ? "Loja aberta" : "Loja fechada", shape: "store" as const })),
      ...data.orders.map((o) => ({ id: `o${o.id}`, lat: o.lat, lng: o.lng, color: o.waiting_partner ? MAP_COLORS.waiting : MAP_COLORS.order, label: `#${o.number}`, detail: `${o.store}${o.waiting_partner ? " · sem entregador" : ""}`, shape: "order" as const })),
      ...(data.rides ?? []).map((r) => ({ id: `r${r.id}`, lat: r.lat, lng: r.lng, color: r.waiting_partner ? MAP_COLORS.waiting : MAP_COLORS.ride, label: `${r.kind === "moto" ? "Corrida" : "Encomenda"} #${r.number}`, shape: "order" as const })),
      ...data.partners.map((p) => ({ id: `p${p.id}`, lat: p.lat, lng: p.lng, color: p.active_orders > 0 ? MAP_COLORS.busy : MAP_COLORS.free, label: p.name.replace(/\s*\(teste\)/i, ""), detail: p.active_orders ? "em entrega" : "livre", shape: "partner" as const })),
    ];
    const rts: MapRoute[] = data.orders.flatMap((o) => {
      const s = storeBy.get(o.store);
      return s ? [{ id: `rt${o.id}`, from: { lat: s.lat, lng: s.lng }, to: { lat: o.lat, lng: o.lng }, alert: o.waiting_partner }] : [];
    });
    return { points: pts, routes: rts };
  }, [data]);

  const noFree = stats.partnersFree === 0 && stats.active > 0;
  return (
    <section className="tw-map" aria-label={`Mapa de ${cityName}`}>
      <PointsMap points={points} routes={routes} fill variant="torre" label={`Mapa de ${cityName}`} />
      <div className="tw-kpis">
        <div className="tw-kpi"><span>Em andamento</span><strong>{stats.active}</strong><small>{stats.storesOpen} {stats.storesOpen === 1 ? "loja aberta" : "lojas abertas"}</small></div>
        <div className={`tw-kpi${noFree ? " bad" : ""}`}><span>Entregadores livres</span><strong>{stats.partnersFree}<em> de {stats.partnersOnline}</em></strong><small>{stats.partnersTotal} cadastrados</small></div>
        <div className={`tw-kpi${(stats.avgMin ?? 0) > 40 ? " bad" : ""}`}><span>Entrega média hoje</span><strong>{stats.avgMin != null ? `${stats.avgMin} min` : "—"}</strong><small>meta até 40 min</small></div>
        <div className="tw-kpi"><span>Vendido hoje</span><strong>{brl(stats.soldCents)}</strong><small>comissão {brl(stats.commissionCents)}</small></div>
      </div>
      <div className="tw-legend" aria-hidden="true">
        <span><i className="sq lg-store" />Loja</span>
        <span><i className="lg-free" />Entregador livre</span>
        <span><i className="lg-busy" />Em entrega</span>
        <span><i className="ring" />Cliente</span>
        <span><i className="lg-wait" />Sem entregador</span>
      </div>
    </section>
  );
}
