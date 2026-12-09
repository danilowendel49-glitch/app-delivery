"use client";

// Central de pedidos da cidade (protótipo 4-painel-cidade/Main): "precisa de você agora",
// números do dia e os pedidos ao vivo em kanban ou lista.
import { useCallback, useEffect, useMemo, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { formatPhoneBR } from "@app/shared";
import { brl, useCity } from "./city-context";

type Order = {
  id: string; number: number; status: string; type: string; store_id: string; partner_id: string | null;
  total_cents: number; payment_method: string; created_at: string; updated_at: string; dispatch_alert: boolean;
  address_snapshot: { neighborhood?: string | null; street?: string | null; number?: string | null } | null;
  cancel_reason: string | null; stores: { name: string } | null;
};
type Alert = {
  kind: "sem_entregador" | "loja_parada" | "reembolso" | "atraso"; order_id: string; refund_id: string | null; number: number;
  store_name: string; since: string; rounds: number | null; bonus_cents: number | null; phone: string | null; amount_cents: number | null;
};
type Partner = { id: string; name: string; online: boolean; busy: boolean; status: string };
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
const ALERT_TAG: Record<Alert["kind"], string> = { sem_entregador: "SEM ENTREGADOR", loja_parada: "LOJA PARADA", reembolso: "REEMBOLSO", atraso: "ATRASO" };
const startOfTodaySP = () => {
  const d = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  return new Date(`${d}T00:00:00-03:00`).toISOString();
};
const mins = (iso: string, now: number) => Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
function readIgnored(cityId: string): string[] {
  if (typeof window === "undefined") return [];
  try { return JSON.parse(localStorage.getItem(`alertas-ignorados-${cityId}`) ?? "[]"); } catch { return []; }
}
const telLink = (phone: string) => `tel:+${phone.replace(/\D/g, "")}`;

export function CentralPage() {
  const { city, isAdmin } = useCity();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [dash, setDash] = useState<Dash | null>(null);
  const [version, setVersion] = useState(0);
  const [view, setView] = useState<"kanban" | "lista">("kanban");
  const [storeFilter, setStoreFilter] = useState("todas");
  const [selected, setSelected] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [ignored, setIgnored] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    const db = getSupabase();
    let active = true;
    const since = startOfTodaySP();
    Promise.all([
      db.from("orders").select(`id, number, status, type, store_id, partner_id, total_cents, payment_method, created_at, updated_at,
        dispatch_alert, address_snapshot, cancel_reason, stores(name)`).eq("city_id", city.id)
        .or(`status.in.(enviado_loja,aceito,em_preparo,pronto,coletado),created_at.gte.${since}`)
        .order("created_at", { ascending: false }).limit(300),
      db.rpc("city_alerts", { city: city.id }),
      db.rpc("city_people", { city: city.id }),
      db.rpc("city_dashboard", { city: city.id, period: "hoje" }),
    ]).then(([o, a, p, d]) => {
      if (!active) return;
      setOrders((o.data ?? []) as unknown as Order[]);
      setAlerts((a.data ?? []) as unknown as Alert[]);
      setPartners(((p.data as { partners?: Partner[] } | null)?.partners ?? []));
      setDash(d.data as unknown as Dash);
    });
    return () => { active = false; };
  }, [city.id, version]);

  // Ao vivo + conferência a cada 20 s
  useEffect(() => {
    const db = getSupabase();
    const channel = db.channel(`central-${city.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `city_id=eq.${city.id}` }, reload)
      .subscribe();
    const t = setInterval(() => { reload(); setNow(Date.now()); }, 20_000);
    return () => { clearInterval(t); void db.removeChannel(channel); };
  }, [city.id, reload]);

  const hidden = ignored[city.id] ?? readIgnored(city.id);

  const partnerName = useMemo(() => new Map(partners.map((p) => [p.id, p.name.replace(/\s*\(teste\)/i, "").split(" ")[0]])), [partners]);
  const list = orders ?? [];
  const stores = Array.from(new Map(list.map((o) => [o.store_id, o.stores?.name ?? "Loja"])).entries()).sort((a, b) => a[1].localeCompare(b[1]));
  const shown = storeFilter === "todas" ? list : list.filter((o) => o.store_id === storeFilter);
  const active = list.filter((o) => ["enviado_loja", "aceito", "em_preparo", "pronto", "coletado"].includes(o.status));
  const visibleAlerts = alerts.filter((a) => !hidden.includes(`${a.kind}:${a.order_id}`));
  const current = list.find((o) => o.id === selected) ?? null;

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

  if (!orders) return <p className="muted">Carregando a central…</p>;

  const partnerText = (o: Order) => {
    if (o.type === "retirada") return { text: "Retirada no balcão", cls: "muted" };
    if (o.partner_id) return { text: `Entregador: ${partnerName.get(o.partner_id) ?? "—"}`, cls: "" };
    if (["pronto"].includes(o.status) || o.dispatch_alert) return { text: "Sem entregador ainda", cls: "error-text" };
    if (["aceito", "em_preparo"].includes(o.status)) return { text: "Procurando entregador", cls: "muted" };
    return { text: "Despacho automático ao aceitar", cls: "muted" };
  };
  const sla = (o: Order) => {
    const m = mins(o.created_at, now);
    if (o.status === "entregue") return { text: "entregue", cls: "ok" };
    const late = o.status === "enviado_loja" ? m >= 3 : m >= 45;
    const warn = !late && m >= 25;
    return { text: `${m} min`, cls: late ? "late" : warn ? "warn" : "ok" };
  };

  const card = (o: Order) => {
    const s = sla(o);
    const p = partnerText(o);
    const pay = PAY[o.payment_method] ?? [o.payment_method, "due"];
    return (
      <button key={o.id} className={`kcard city-card${s.cls === "late" ? " late" : ""}`} onClick={() => setSelected(o.id)}>
        <div className="row"><strong>#{o.number}</strong><span className={`sla ${s.cls}`}>{s.text}</span></div>
        <div><strong>{o.stores?.name}</strong><div className="muted small-up">{o.type === "entrega" ? o.address_snapshot?.neighborhood ?? "—" : "Retirada"}</div></div>
        <div className="row"><span className={`tag pay-${pay[1]}`}>{pay[0]}</span><strong>{brl(o.total_cents)}</strong></div>
        <div className={`small-up ${p.cls}`}>{p.text}</div>
      </button>
    );
  };

  return (
    <>
      <div className="row">
        <div>
          <p className="muted">{new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "numeric", month: "long" }).format(new Date())} · ao vivo</p>
          <h1 className="h1">Central de pedidos</h1>
        </div>
      </div>

      <div className="kpis">
        <div className="card kpi"><p>Em andamento</p><strong>{active.length} pedidos</strong><p>em {dash?.stores_open ?? 0} lojas abertas</p></div>
        <div className="card kpi"><p>Entregadores</p><strong>{dash?.partners_online ?? 0} de {dash?.partners_total ?? 0} online</strong><p>{dash?.partners_free ?? 0} livres agora</p></div>
        <div className="card kpi"><p>Entrega média hoje</p><strong>{dash?.today_avg_delivery_min != null ? `${dash.today_avg_delivery_min} min` : "—"}</strong><p>meta: até 40 min</p></div>
        <div className="card kpi"><p>Vendido hoje na cidade</p><strong>{brl(dash?.today_sold_cents ?? 0)}</strong><p>sua comissão {brl(dash?.today_commission_cents ?? 0)}</p></div>
      </div>

      <section className="card alerts">
        <div className="row"><h2>Precisa de você agora</h2><span className="muted">o resto o sistema está resolvendo sozinho</span></div>
        {error ? <p className="error">{error}</p> : null}
        {visibleAlerts.length === 0 ? <p className="ok-text">Tudo em ordem. Nenhum pedido precisa de você agora.</p> : null}
        {visibleAlerts.map((a) => (
          <div key={`${a.kind}:${a.order_id}`} className={`alert alert-${a.kind}`}>
            <span className="alert-tag">{ALERT_TAG[a.kind]}</span>
            <div className="grow">
              <strong>
                {a.kind === "sem_entregador" && `#${a.number} ${a.store_name} está esperando entregador há ${mins(a.since, now)} min.`}
                {a.kind === "loja_parada" && `${a.store_name} não aceitou o #${a.number} há ${mins(a.since, now)} min.`}
                {a.kind === "reembolso" && `Reembolso de ${brl(a.amount_cents ?? 0)} do #${a.number} (${a.store_name}) espera sua aprovação.`}
                {a.kind === "atraso" && `#${a.number} ${a.store_name} está em rota há ${mins(a.since, now)} min.`}
              </strong>
              <div className="muted small-up">
                {a.kind === "sem_entregador" && `Ninguém aceitou depois de ${Math.max(1, (a.rounds ?? 1) - 1)} rodada(s)${a.bonus_cents ? `, já com ${brl(a.bonus_cents)} de bônus` : ""}. Ofereça um bônus ou passe para alguém.`}
                {a.kind === "loja_parada" && "Ligue para a loja. Se passar do dobro do tempo, o sistema cancela e devolve o dinheiro sozinho."}
                {a.kind === "reembolso" && "O pedido foi cancelado depois que a loja aceitou. Aprove para devolver o dinheiro ao cliente."}
                {a.kind === "atraso" && "Fale com o entregador ou com o cliente."}
              </div>
            </div>
            {a.kind === "sem_entregador" ? (
              <button className="btn sm primary" disabled={busy === a.order_id}
                onClick={() => act(a.order_id, () => getSupabase().rpc("city_dispatch_bonus", { order_id: a.order_id, bonus_cents: 200 }))}>
                Oferecer + R$ 2,00
              </button>
            ) : null}
            {a.kind === "loja_parada" && a.phone ? <a className="btn sm primary" href={telLink(a.phone)}>Ligar para a loja</a> : null}
            {a.kind === "reembolso" && isAdmin && a.refund_id ? (
              <button className="btn sm primary" disabled={busy === a.order_id}
                onClick={() => act(a.order_id, () => getSupabase().rpc("approve_refund", { refund: a.refund_id! }))}>Aprovar reembolso</button>
            ) : null}
            <button className="btn sm" onClick={() => setSelected(a.order_id)}>Ver pedido</button>
            <button className="linkbtn small-up" onClick={() => ignore(a)}>Ignorar</button>
          </div>
        ))}
      </section>

      <div className="row">
        <div className="tabs">
          <button className={storeFilter === "todas" ? "on" : ""} onClick={() => setStoreFilter("todas")}>Todas as lojas</button>
          {stores.map(([id, name]) => (
            <button key={id} className={storeFilter === id ? "on" : ""} onClick={() => setStoreFilter(id)}>{name}</button>
          ))}
        </div>
        <div className="seg">
          <button className={view === "kanban" ? "on" : ""} onClick={() => setView("kanban")}>Kanban</button>
          <button className={view === "lista" ? "on" : ""} onClick={() => setView("lista")}>Lista</button>
        </div>
      </div>

      {view === "kanban" ? (
        <div className="kanban">
          {COLS.map((c) => {
            const items = shown.filter((o) => (c.statuses as readonly string[]).includes(o.status));
            return (
              <div key={c.key} className="kcol">
                <div className="kcol-head">{c.label}<span className="count">{items.length}</span></div>
                {items.length === 0 ? <p className="muted small-up">Nada aqui.</p> : items.map(card)}
              </div>
            );
          })}
        </div>
      ) : (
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
                  <td className={partnerText(o).cls}>{partnerText(o).text}</td>
                  <td className="price">{brl(o.total_cents)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {current ? (
        <OrderDrawer order={current} partners={partners} onClose={() => setSelected(null)} onChanged={reload} />
      ) : null}
    </>
  );
}

const STATUS_LABEL: Record<string, string> = {
  enviado_loja: "Aguardando loja", aceito: "Aceito", em_preparo: "Em preparo", pronto: "Pronto", coletado: "Em rota", entregue: "Entregue",
  cancelado_cliente: "Cancelado pelo cliente", cancelado_loja: "Cancelado pela loja", cancelado_sistema: "Cancelado", recusado: "Recusado",
  criado: "Criado", aguardando_pagamento: "Aguardando pagamento",
};

function OrderDrawer({ order, partners, onClose, onChanged }: { order: Order; partners: Partner[]; onClose: () => void; onChanged: () => void }) {
  const [customer, setCustomer] = useState<{ name: string; phone: string | null } | null>(null);
  const [events, setEvents] = useState<{ status: string; at: string; note: string | null }[]>([]);
  const [pick, setPick] = useState("");
  const [reason, setReason] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const db = getSupabase();
    let active = true;
    db.rpc("order_customer", { order_id: order.id }).then(({ data }) => { if (active) setCustomer(data as unknown as { name: string; phone: string | null }); });
    db.from("order_events").select("status, at, note").eq("order_id", order.id).order("at")
      .then(({ data }) => { if (active) setEvents(data ?? []); });
    return () => { active = false; };
  }, [order.id, order.status, order.partner_id]);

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
  const hm = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
  const a = order.address_snapshot;

  return (
    <div className="drawer-bg" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()} aria-label={`Pedido ${order.number}`}>
        <div className="row"><h2 className="h1">Pedido #{order.number}</h2><button className="btn sm" onClick={onClose}>Fechar</button></div>
        <div className="card">
          <p><strong>{order.stores?.name}</strong> · {STATUS_LABEL[order.status] ?? order.status} · {brl(order.total_cents)} · {PAY[order.payment_method]?.[0]}</p>
          <p>Cliente: {customer?.name ?? "…"}{customer?.phone ? ` · ${formatPhoneBR(customer.phone)}` : ""}</p>
          {order.type === "entrega" ? <p>{[a?.street, a?.number].filter(Boolean).join(", ")} · {a?.neighborhood}</p> : <p>Retirada no balcão</p>}
          {order.cancel_reason ? <p className="error">{order.cancel_reason}</p> : null}
        </div>

        {waiting ? (
          <div className="card form">
            <h2>Passar para um entregador</h2>
            <select className="input" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Entregador">
              <option value="">Escolha…</option>
              {partners.filter((p) => p.status === "aprovado").map((p) => (
                <option key={p.id} value={p.id}>{p.name}{p.online ? (p.busy ? " · em entrega" : " · livre") : " · offline"}</option>
              ))}
            </select>
            <div className="row">
              <button className="btn primary" disabled={!pick || busy} onClick={() => run(() => getSupabase().rpc("city_assign_partner", { order_id: order.id, partner_id: pick }))}>Passar o pedido</button>
              <button className="btn" disabled={busy} onClick={() => run(() => getSupabase().rpc("city_dispatch_bonus", { order_id: order.id, bonus_cents: 200 }))}>Oferecer + R$ 2,00</button>
            </div>
          </div>
        ) : null}

        <div className="card">
          <h2>Linha do tempo</h2>
          <ul className="timeline">
            {events.map((e, i) => <li key={i}><span className="muted">{hm(e.at)}</span> {e.note ?? STATUS_LABEL[e.status] ?? e.status}</li>)}
          </ul>
        </div>

        {open ? (
          cancelOpen ? (
            <div className="card form">
              <label className="field">Motivo do cancelamento<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: cliente ligou desistindo" /></label>
              <div className="row">
                <button className="btn danger" disabled={busy || !reason.trim()} onClick={() => run(() => getSupabase().rpc("city_cancel_order", { order_id: order.id, reason }))}>Cancelar pedido</button>
                <button className="btn" onClick={() => setCancelOpen(false)}>Voltar</button>
              </div>
              <p className="muted small-up">Se foi pago pelo app, o reembolso segue a regra: antes do aceite volta sozinho; depois, espera sua aprovação.</p>
            </div>
          ) : <button className="btn danger" onClick={() => setCancelOpen(true)}>Cancelar este pedido</button>
        ) : null}
        {error ? <p className="error">{error}</p> : null}
      </aside>
    </div>
  );
}
