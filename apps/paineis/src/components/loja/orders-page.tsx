"use client";

import { FirstStepsCard } from "@/components/loja/growth";
import { formatBRL, scheduleText, storeAlertLevel, storeAlertText, elapsedText, visibleColumns } from "@app/shared";
import { useEffect, useState } from "react";
import { OrderDetail, primaryAction, runAction } from "@/components/loja/order-detail";
import {
  COLUMNS, columnOf, itemsSummary, minutesWaiting, paymentText, styleOf, useNewOrderAlarm, useStoreOrders,
  type ColumnKey, type StoreOrder,
} from "@/components/loja/orders-data";
import { useStore } from "@/components/loja/store-context";
import { OrderBadges } from "@/components/pedidos/badges";
import { LaunchOrderForm } from "@/components/pedidos/launch-order";
import { getSupabase } from "@/lib/supabase";
import { Live, Stat } from "@/components/viz";

const capitalize = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const today = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "numeric", month: "long" });

/** Pedidos da loja (protótipo 3-painel-loja/Main): lista + detalhe ou kanban, ao vivo e com alerta sonoro. */
const hhmm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

export function OrdersPage() {
  const { store, refreshStores } = useStore();
  const { orders, scheduled, reload } = useStoreOrders(store.id);
  const [view, setView] = useState<"lista" | "kanban">("lista");
  const [filter, setFilter] = useState<ColumnKey | "todos">("todos");
  const [selected, setSelected] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  const list = orders ?? [];
  const novos = list.filter((o) => o.status === "enviado_loja");
  const alarm = useNewOrderAlarm(novos.length > 0);

  if (!orders) return <p className="muted">Carregando pedidos…</p>;

  const delivered = list.filter((o) => o.status === "entregue");
  const valid = list.filter((o) => columnOf(o.status) !== null);
  const sales = valid.reduce((a, o) => a + o.subtotal_cents, 0);
  const prepTimes = list.flatMap((o) => {
    const a = o.order_events.find((e) => e.status === "aceito")?.at;
    const r = o.order_events.find((e) => e.status === "pronto")?.at;
    return a && r ? [(new Date(r).getTime() - new Date(a).getTime()) / 60_000] : [];
  });
  const prepAvg = prepTimes.length ? Math.round(prepTimes.reduce((a, b) => a + b, 0) / prepTimes.length) : null;

  const shown = filter === "todos" ? list : list.filter((o) => columnOf(o.status) === filter);
  const current = list.find((o) => o.id === selected) ?? shown[0] ?? null;
  const first = novos[novos.length - 1];
  const paused = store.paused_until && new Date(store.paused_until).getTime() > now;

  const quick = async (o: StoreOrder) => {
    const a = primaryAction(o);
    if (!a) return;
    if (a.kind === "complete") { setSelected(o.id); setView("lista"); return; }
    setBusyId(o.id);
    setError(null);
    try { await runAction(o, a.kind); reload(); } catch (e) { setError((e as Error).message); } finally { setBusyId(null); }
  };

  const setOpen = async (open: boolean, pause?: number) => {
    const { error: e } = await getSupabase().rpc("set_store_open", { store: store.id, open, pause_minutes: pause ?? 0 });
    if (e) setError(e.message); else refreshStores();
  };

  // Cozinha cheia: soma minutos ao prazo que o cliente vê, sem fechar a loja
  const busyExtra = store.busy_extra_minutes ?? 0;
  const setBusy = async (extra: number) => {
    const { error: e } = await getSupabase().rpc("store_set_busy", { store: store.id, extra_minutes: extra });
    if (e) setError(e.message); else refreshStores();
  };

  return (
    <>
      <div className="row">
        <div>
          <h1 className="h1">Pedidos</h1>
          <div className="muted">{capitalize(today.format(new Date(now)))}</div>
        </div>
        <div className="row-left">
          <button className="toggle" onClick={() => setOpen(!store.is_open)} aria-pressed={store.is_open}>
            Loja {store.is_open && !paused ? "aberta" : paused ? "pausada" : "fechada"}
            <span className={`track${store.is_open && !paused ? " on" : ""}`}><span className="knob" /></span>
          </button>
          {paused
            ? <button className="btn" onClick={() => setOpen(true, 0)}>▶ Voltar a receber</button>
            : <button className="btn" onClick={() => setOpen(store.is_open, 30)} disabled={!store.is_open}>⏸ Pausar 30 min</button>}
        </div>
      </div>

      <FirstStepsCard />
      <section className="card" aria-label="Cozinha cheia" style={busyExtra ? { background: "#fff7e6" } : undefined}>
        <div className="row">
          <div>
            <strong>{busyExtra ? `Cozinha cheia: +${busyExtra} min no prazo` : "Cozinha cheia?"}</strong>
            <div className="muted small-up">
              {busyExtra
                ? `O cliente vê ${store.prep_minutes ?? "—"} min de preparo${store.busy_until ? ` até ${hhmm.format(new Date(store.busy_until))}` : ""}. Depois volta sozinho.`
                : "Some minutos ao prazo dos pedidos novos sem fechar a loja. Vale por 2 horas ou até você desligar."}
            </div>
          </div>
          <div className="row-left">
            {[10, 20, 30].map((m) => (
              <button key={m} className={`btn${busyExtra === m ? " primary" : ""}`} onClick={() => void setBusy(m)} aria-pressed={busyExtra === m}>+{m} min</button>
            ))}
            {busyExtra ? <button className="btn" onClick={() => void setBusy(0)}>Voltar ao normal</button> : null}
          </div>
        </div>
      </section>

      <div className="stats">
        <Stat icon="dinheiro" tone="accent" label="Vendas hoje" value={sales} format={formatBRL} sub={<Live />} />
        <Stat icon="pedidos" label="Pedidos" value={valid.length} sub={valid.length ? `ticket médio ${formatBRL(Math.round(sales / valid.length))}` : "nenhum ainda hoje"} />
        <Stat icon="central" tone={prepAvg !== null && prepAvg > 30 ? "danger" : "plain"} label="Preparo médio" text={prepAvg !== null ? `${prepAvg} min` : "—"} sub="do aceite até pronto" />
        <Stat icon="pronto" tone="green" label="Entregues" value={delivered.length} sub={valid.length ? `${Math.round((delivered.length / valid.length) * 100)}% dos pedidos de hoje` : "—"} />
      </div>

      {scheduled.length > 0 && (
        <section className="card" aria-label="Pedidos agendados">
          <strong>Agendados · {scheduled.length}</strong>
          <p className="muted small-up">Já estão pagos ou confirmados pelo cliente. Cada um entra em “Novos” perto da hora, para você aceitar e preparar.</p>
          <table className="table">
            <thead><tr><th>Pedido</th><th>Para quando</th><th>Tipo</th><th>Itens</th><th>Pagamento</th><th>Total</th></tr></thead>
            <tbody>
              {scheduled.map((o) => (
                <tr key={o.id}>
                  <td><strong>#{o.number}</strong></td>
                  <td>{capitalize(scheduleText(o.scheduled_for!, now))}</td>
                  <td>{o.type === "entrega" ? `Entrega${o.address_snapshot?.neighborhood ? ` · ${o.address_snapshot.neighborhood}` : ""}` : "Retirada no balcão"}</td>
                  <td>{itemsSummary(o)}{o.notes ? ` · Obs.: ${o.notes}` : ""}</td>
                  <td>{paymentText(o).short}</td>
                  <td>{formatBRL(o.total_cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <div className="row">
        <span className="muted small-up">
          Atualiza sozinho · {alarm.enabled ? "som de alerta ligado" : "som desligado"} · impressão automática ao aceitar
        </span>
        <div className="row-left">
          {!alarm.enabled && <button className="btn sm" onClick={alarm.enable}>🔔 Ativar som</button>}
          <button className="btn sm primary" onClick={() => setLaunching(true)}>+ Lançar pedido</button>
          <div className="seg">
            {(["lista", "kanban"] as const).map((v) => (
              <button key={v} className={view === v ? "on" : ""} onClick={() => setView(v)}>{v === "lista" ? "Lista + detalhe" : "Kanban"}</button>
            ))}
          </div>
        </div>
      </div>

      {first && (
        <div className="new-banner" role="alert">
          <span className="bell">🔔</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <strong>Novo pedido #{first.number}</strong>
            <div className="small-up">{itemsSummary(first)} · {formatBRL(first.total_cents)} · {paymentText(first).short}</div>
          </div>
          <button className="btn" onClick={() => { setSelected(first.id); setView("lista"); setFilter("todos"); }}>Ver detalhes</button>
          <button className="btn primary" disabled={busyId === first.id} onClick={() => quick(first)}>Aceitar e imprimir</button>
        </div>
      )}
      {error ? <p className="error">{error}</p> : null}
      {launching ? (
        <div className="drawer-bg" onClick={() => setLaunching(false)}>
          <aside className="drawer" onClick={(e) => e.stopPropagation()} aria-label="Lançar pedido">
            <div className="row"><h2 className="h1">Lançar pedido</h2><button className="btn sm" onClick={() => setLaunching(false)}>Fechar</button></div>
            <p className="muted small-up">Cliente pediu por telefone ou WhatsApp? Lance aqui: entra em preparo, imprime e chama entregador como os pedidos do app.</p>
            <LaunchOrderForm cityId={store.city_id} fixedStoreId={store.id} onCancel={() => setLaunching(false)}
              onDone={(r) => { setLaunching(false); reload(); setSelected(r.order_id); setView("lista"); setFilter("todos"); }} />
          </aside>
        </div>
      ) : null}

      {view === "lista" ? (
        <>
          <div className="tabs">
            {[{ key: "todos" as const, label: "Todos", n: list.length }, ...COLUMNS.map((c) => ({ key: c.key, label: c.label, n: list.filter((o) => columnOf(o.status) === c.key).length }))].map((t) => (
              <button key={t.key} className={filter === t.key ? "on" : ""} onClick={() => setFilter(t.key)}>
                {t.label} <span className="count">{t.n}</span>
              </button>
            ))}
          </div>
          <div className="orders-split">
            <div className="orders-list">
              {shown.length === 0 ? <p className="muted">Nenhum pedido aqui agora.</p> : shown.map((o) => (
                <OrderCard key={o.id} o={o} now={now} selected={current?.id === o.id} onClick={() => setSelected(o.id)} />
              ))}
            </div>
            {current ? <OrderDetail order={current} onChanged={reload} /> : null}
          </div>
        </>
      ) : (
        <div className="kanban">
          {visibleColumns(COLUMNS, store.kanban_hidden).map((c) => {
            const col = list.filter((o) => columnOf(o.status) === c.key);
            return (
              <div key={c.key} className="kcol">
                <div className="kcol-head">{c.label} <span className="count">{col.length}</span></div>
                {col.map((o) => {
                  const a = primaryAction(o);
                  return (
                    <div key={o.id} className="kcard">
                      <OrderCard o={o} now={now} compact onClick={() => { setSelected(o.id); setView("lista"); }} />
                      {a && <button className="btn sm primary" disabled={busyId === o.id} onClick={() => quick(o)}>{a.short}</button>}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

function OrderCard({ o, now, selected, compact, onClick }: { o: StoreOrder; now: number; selected?: boolean; compact?: boolean; onClick: () => void }) {
  const st = styleOf(o.status);
  const col = columnOf(o.status);
  const mins = minutesWaiting(o, now);
  const open = col !== null && col !== "feito";
  const sla = !open ? null : mins >= 20 ? "late" : mins >= 10 ? "warn" : "ok";
  const pay = paymentText(o);
  const waiting = (now - new Date(o.order_events.find((e) => e.status === "enviado_loja")?.at ?? o.created_at).getTime()) / 1000;
  const waitLevel = storeAlertLevel(waiting);
  return (
    <button className={`ocard${selected ? " sel" : ""}${compact ? " compact" : ""}`} onClick={onClick}>
      <div className="ocard-top">
        <strong>#{o.number}</strong>
        {!compact && <span className="tag" style={{ color: st.fg, background: st.bg }}>{col ? st.label : "Cancelado"}</span>}
        {sla && <span className={`sla ${sla}`}>⏱ {elapsedText(mins)}</span>}
        {o.status === "enviado_loja" && waitLevel > 0 ? <span className={`sla ${waitLevel >= 3 ? "late" : "warn"}`}>{storeAlertText(waiting)}</span> : null}
        <span className="grow" />
        <strong>{formatBRL(o.total_cents)}</strong>
      </div>
      {o.has_drink || o.own_delivery || o.source !== "app" || o.order_items.some((i) => i.products?.is_drink) ? (
        <div className="row-left wrap"><OrderBadges hasDrink={o.has_drink || o.order_items.some((i) => i.products?.is_drink)} source={o.source} ownDelivery={o.own_delivery} /></div>
      ) : null}
      <div className="muted small-up">{o.type === "entrega" ? o.address_snapshot?.neighborhood ?? "Entrega" : "Retirada no balcão"}</div>
      <div className="small-up">{itemsSummary(o)}</div>
      <div className="ocard-foot">
        <span className={`pay ${pay.paid ? "paid" : "due"}`}>{pay.short}</span>
        {o.notes || o.order_items.some((i) => i.product_snapshot?.notes) ? <span className="muted small-up">✎ tem observação</span> : null}
      </div>
    </button>
  );
}
