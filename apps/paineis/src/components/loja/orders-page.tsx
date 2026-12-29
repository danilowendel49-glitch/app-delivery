"use client";

import { Loading } from "@/components/ui";
import { Ico } from "@/components/viz";
import {
  BOARD_LANES, ORDER_STATUS_LABEL, RUSH_DONE_TEXT, boardLaneOf, boardTabTitle, canRushOrder, formatBRL, isClosedToday, itemsShort, orderUrgency,
  peakSuggestion, scheduleText, sortLane, storeCourierLine, visibleColumns, type BoardLaneKey, type Urgency,
clockBR, storeAcceptStep, type AcceptStep, } from "@app/shared";
import Link from "next/link";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { FirstStepsCard } from "@/components/loja/growth";
import { OrderDetail, actionFor, runAction } from "@/components/loja/order-detail";
import { columnOf, paymentText, styleOf, useNewOrderAlarm, useStoreOrders, type StoreOrder } from "@/components/loja/orders-data";
import { outsideHoursText, useStore } from "@/components/loja/store-context";
import { OrderBadges } from "@/components/pedidos/badges";
import { LaunchOrderForm } from "@/components/pedidos/launch-order";
import { getSupabase } from "@/lib/supabase";
import { askConfirm, notify } from "@/lib/ask";

const capitalize = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
// Data curta ("Hoje, 24/12"): a frase inteira cabe numa linha ao lado dos botões do topo
const today = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
const hhmm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

type View = "quadro" | "lista" | "encerrados";
type Opened = { id: string; mode: "none" | "code" | "reject" };

/**
 * Pedidos da loja pensados para a hora do pico: um quadro com quatro raias (Aceitar, Preparando, Prontos, Saíram),
 * o pedido mais urgente sempre em cima, um botão por cartão e o detalhe abrindo de lado, sem perder o quadro de vista.
 * Entregues e cancelados saem do quadro e ficam em "Encerrados hoje".
 */
export function OrdersPage() {
  const { store, refreshStores, cityClosed } = useStore();
  // Com o app fechado na cidade, a faixa de cima já fala do horário da loja
  const outside = cityClosed ? null : outsideHoursText(store);
  const { orders, scheduled, reload } = useStoreOrders(store.id);
  const [view, setView] = useState<View>("quadro");
  const [lane, setLane] = useState<BoardLaneKey>("novos");
  const [opened, setOpened] = useState<Opened | null>(null);
  const [query, setQuery] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [busyId, setBusyId] = useState<string | null>(null);
  // Encerrados: entregues e cancelados separados (como as abas de cancelamento dos apps grandes)
  const [closedKind, setClosedKind] = useState<"todos" | "entregues" | "cancelados">("todos");
  // Aviso "feito"/erro: o mesmo de todo o painel (lib/ask.ts)
  const setToast = (t: { text: string; error?: boolean }) => notify(t.text, { error: t.error });
  const [launching, setLaunching] = useState(false);
  const [showScheduled, setShowScheduled] = useState(false);
  const [busyMenu, setBusyMenu] = useState(false);
  // Ritmo da cidade: em quantos minutos o pedido não aceito cai sozinho e se a cozinha cheia foi ligada pela cidade
  const [pace, setPace] = useState<StorePace | null>(null);

  useEffect(() => {
    let active = true;
    const load = () => getSupabase().rpc("store_pace", { store: store.id }).then(({ data }) => { if (active && data) setPace(data as unknown as StorePace); });
    load();
    const t = setInterval(load, 60_000);
    return () => { active = false; clearInterval(t); };
  }, [store.id, store.busy_extra_minutes, store.paused_until]);

  const list = useMemo(() => orders ?? [], [orders]);
  const novos = list.filter((o) => o.status === "enviado_loja");
  const alarm = useNewOrderAlarm(novos.length > 0);
  // Com pedido esperando aceite, o relógio anda de 5 em 5 s (contagem do cancelamento); senão, de 15 em 15
  const tick = novos.length > 0 ? 5_000 : 15_000;
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), tick);
    return () => clearInterval(t);
  }, [tick]);

  // Aba do navegador mostra quantos pedidos esperam aceite, mesmo com o painel em outra aba
  useEffect(() => {
    const before = document.title;
    document.title = boardTabTitle(novos.length);
    return () => { document.title = before; };
  }, [novos.length]);

  const target = store.prep_minutes ?? 20;
  const q = query.replace(/\D/g, "");
  const match = (o: StoreOrder) => !q || String(o.number).includes(q);
  const lanes = visibleColumns(BOARD_LANES, store.kanban_hidden);
  const byLane = useMemo(() => {
    const m = new Map<BoardLaneKey, StoreOrder[]>();
    for (const l of BOARD_LANES) m.set(l.key, sortLane(list.filter((o) => boardLaneOf(o.status) === l.key), target, now));
    return m;
  }, [list, target, now]);
  const open = BOARD_LANES.flatMap((l) => byLane.get(l.key) ?? []);
  const closed = list.filter((o) => isClosedToday(o.status));
  const late = open.filter((o) => orderUrgency(o, target, now)?.level === "late").length;
  const busyExtra = store.busy_extra_minutes ?? 0;
  const peak = peakSuggestion({ novos: novos.length, prep: byLane.get("prep")?.length ?? 0, late, busyExtra });
  // Movimento grande: cartão compacto e cada coluna rola sozinha, com o topo da tela parado
  const dense = open.length >= DENSE_TOTAL || lanes.some((l) => (byLane.get(l.key)?.length ?? 0) >= DENSE_LANE);
  const boardRef = useRef<HTMLDivElement>(null);
  const hasOrders = orders !== null;
  useEffect(() => {
    const el = boardRef.current;
    if (!el || !dense) return;
    const place = () => el.style.setProperty("--board-top", `${Math.round(el.getBoundingClientRect().top + window.scrollY)}px`);
    place();
    const ro = new ResizeObserver(place);
    ro.observe(document.body);
    window.addEventListener("resize", place);
    return () => { ro.disconnect(); window.removeEventListener("resize", place); };
  }, [dense, view, hasOrders]);

  if (!orders) return <Loading kind="cards" label="Carregando pedidos…" />;

  const valid = list.filter((o) => columnOf(o.status) !== null);
  const sales = valid.reduce((a, o) => a + o.subtotal_cents, 0);
  const paused = store.paused_until && new Date(store.paused_until).getTime() > now;
  const current = opened ? list.find((o) => o.id === opened.id) ?? null : null;
  // Tempo de aceite: dentro do prazo aceita; passou, trava e a loja pode perguntar ao cliente (29/12)
  const stepOf = (o: StoreOrder) => o.status === "enviado_loja" && !o.scheduled_for
    ? storeAcceptStep(o, sentAt(o), { cancel: pace?.auto_cancel_minutes ?? 6, ask: pace?.reconfirm_ask_minutes ?? 2 }, o.order_reconfirms, now) : null;

  const act = async (o: StoreOrder) => {
    const a = actionFor(o, stepOf(o));
    if (!a) return;
    if (a.kind === "complete") { setOpened({ id: o.id, mode: "code" }); return; }
    setBusyId(o.id);
    try {
      const until = await runAction(o, a.kind);
      setToast({ text: a.kind === "accept" ? `Pedido #${o.number} aceito. A comanda foi para a impressora.`
        : a.kind === "ask" ? `Pergunta enviada ao cliente do #${o.number}. Ele tem até ${until ?? "alguns minutos"} para responder.`
        : `Pedido #${o.number}: ${a.label.toLowerCase()}.` });
      reload();
    } catch (e) { setToast({ text: (e as Error).message, error: true }); } finally { setBusyId(null); }
  };
  const rush = async (o: StoreOrder) => {
    setBusyId(o.id);
    const { data, error } = await getSupabase().rpc("store_rush_order", { order_id: o.id });
    setBusyId(null);
    setToast(error ? { text: error.message, error: true } : { text: `#${o.number}: ${RUSH_DONE_TEXT[String(data)] ?? "Pressa pedida."}` });
    if (!error) reload();
  };
  // Fechar tira a loja do app na hora: no pico um clique sem querer custa vendas, então pergunta antes
  const toggleOpen = async () => {
    if (store.is_open) {
      const waiting = open.length;
      const ok = await askConfirm(`Os clientes deixam de ver a loja no app.${waiting ? ` Os ${waiting} pedidos em andamento continuam no quadro.` : ""} Para uma parada curta, use "Pausar 30 min".`,
        { title: "Fechar a loja agora?", ok: "Fechar a loja", cancel: "Continuar aberta", danger: true });
      if (!ok) return;
    }
    await setOpen(!store.is_open);
  };
  const setOpen = async (isOpen: boolean, pause?: number) => {
    const { error } = await getSupabase().rpc("set_store_open", { store: store.id, open: isOpen, pause_minutes: pause ?? 0 });
    if (error) setToast({ text: error.message, error: true }); else refreshStores();
  };
  // Cozinha cheia: soma minutos ao prazo que o cliente vê, sem fechar a loja
  const setBusy = async (extra: number) => {
    setBusyMenu(false);
    const { error } = await getSupabase().rpc("store_set_busy", { store: store.id, extra_minutes: extra });
    if (error) setToast({ text: error.message, error: true });
    else { refreshStores(); setToast({ text: extra ? `Cozinha cheia: +${extra} min no prazo dos próximos pedidos.` : "Prazo voltou ao normal." }); }
  };

  return (
    <div className="board-page">
      <header className="board-head">
        <div className="board-title">
          <h1 className="h1">Pedidos</h1>
          <span className="muted small-up board-sub" title="Pedidos de hoje e o valor dos produtos (sem entrega)">Hoje · {valid.length} {valid.length === 1 ? "pedido" : "pedidos"} · {formatBRL(sales).replace(" ", "\u00a0")}</span>
        </div>
        <div className="board-tools">
          <button className="toggle" onClick={() => void toggleOpen()} aria-pressed={store.is_open}>
            Loja {store.is_open ? "aberta" : "fechada"}
            <span className={`track${store.is_open ? " on" : ""}`}><span className="knob" /></span>
          </button>
          {paused
            ? <button className="btn sm pause-on" onClick={() => setOpen(true, 0)}><Ico name="pausa" size={14} className="ii" />Pausada até {hhmm.format(new Date(store.paused_until!))} · Voltar a receber</button>
            : <button className="btn sm" onClick={() => setOpen(store.is_open, 30)} disabled={!store.is_open}><Ico name="pausa" size={14} className="ii" />Pausar 30 min</button>}
          <div className="busy-pick">
            <button className={`btn sm${busyExtra ? " busy-on" : ""}`} onClick={() => setBusyMenu((v) => !v)} aria-expanded={busyMenu}>
              {busyExtra ? <><Ico name="fogo" size={14} className="ii" />Cozinha cheia +{busyExtra} min</> : "Prazo normal"}<Ico name="desce" size={14} />
            </button>
            {busyMenu ? (
              <div className="busy-menu" role="menu">
                <p className="muted small-up">Some minutos ao prazo que o cliente vê, sem fechar a loja. Vale por 2 horas{store.busy_until && busyExtra ? ` (até ${hhmm.format(new Date(store.busy_until))})` : ""}.</p>
                <div className="row-left">
                  {[10, 20, 30].map((m) => (
                    <button key={m} role="menuitem" className={`btn sm${busyExtra === m ? " primary" : ""}`} onClick={() => void setBusy(m)}>+{m} min</button>
                  ))}
                </div>
                {busyExtra ? <button role="menuitem" className="btn sm" onClick={() => void setBusy(0)}>Voltar ao normal</button> : null}
              </div>
            ) : null}
          </div>
          {!alarm.enabled
            ? <button className="btn sm sound-off" onClick={alarm.enable} title="O navegador só toca som depois de um clique"><Ico name="sino-off" size={14} className="ii" />Som desligado · Ativar</button>
            : <span className="sound-on small-up"><Ico name="sino" size={14} className="ii" />Som ligado</span>}
          <button className="btn sm primary" onClick={() => setLaunching(true)}>+ Lançar pedido</button>
        </div>
      </header>

      {open.length === 0 ? <FirstStepsCard compact /> : null}

      {outside ? (
        <div className="peak-bar" role="status">
          <span className="peak-ico" aria-hidden><Ico name="relogio" size={16} /></span>
          <span className="peak-text">A loja está ligada, mas fora do horário cadastrado: no app o cliente vê a loja fechada ({outside}). Para receber agora, ajuste em Horários e loja.</span>
          <a className="btn sm" href="/loja/dados">Ver horários</a>
        </div>
      ) : null}

      {pace?.kitchen_auto_kind ? (
        <div className="peak-bar city-hold" role="status">
          <span className="peak-ico" aria-hidden><Ico name="cidades" size={16} /></span>
          <span className="peak-text">
            {pace.kitchen_auto_kind === "pausa"
              ? `A cidade pausou a loja por alguns minutos: ${pace.kitchen_load} pedidos na cozinha (limite ${pace.kitchen_limit}). Volta sozinha quando a cozinha esvaziar.`
              : `A cidade somou +${busyExtra} min no prazo: ${pace.kitchen_load} pedidos na cozinha (limite ${pace.kitchen_limit}). Volta ao normal quando cair para a metade.`}
          </span>
        </div>
      ) : null}

      {peak ? (
        <div className="peak-bar" role="status">
          <span className="peak-ico" aria-hidden><Ico name="fogo" size={16} /></span>
          <span className="peak-text">{peak.text}</span>
          <button className="btn sm primary" onClick={() => void setBusy(peak.extra)}>Somar +{peak.extra} min no prazo</button>
        </div>
      ) : null}

      <div className="board-bar">
        <div className="seg" role="tablist" aria-label="Como ver os pedidos">
          {([["quadro", "Quadro"], ["lista", "Lista"], ["encerrados", `Encerrados hoje · ${closed.length}`]] as const).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={view === k} className={view === k ? "on" : ""} onClick={() => setView(k)}>{label}</button>
          ))}
        </div>
        <input className="board-search" value={query} onChange={(e) => setQuery(e.target.value)} inputMode="numeric"
          placeholder="Buscar nº do pedido" aria-label="Buscar número do pedido"
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            const hit = list.find((o) => String(o.number) === q) ?? list.find(match);
            if (hit) setOpened({ id: hit.id, mode: "none" });
          }} />
        <span className="grow" />
        {late ? <span className="sla late"><Ico name="alerta" size={14} className="ii" />{late} {late === 1 ? "atrasado" : "atrasados"}</span> : null}
        {scheduled.length ? <button className="btn sm" onClick={() => setShowScheduled(true)}><Ico name="agenda" size={14} className="ii" />{scheduled.length} {scheduled.length === 1 ? "agendado" : "agendados"}</button> : null}
        <Link className="btn sm" href="/loja/cozinha">Tela da cozinha</Link>
      </div>

      {view === "quadro" ? (
        <>
          <div className="lane-tabs" role="tablist" aria-label="Etapas">
            {lanes.map((l) => (
              <button key={l.key} role="tab" aria-selected={lane === l.key} className={`lane-tab lane-${l.key}${lane === l.key ? " on" : ""}${byLane.get(l.key)?.length ? " has" : ""}`} onClick={() => setLane(l.key)}>
                {TAB_SHORT[l.key] ?? l.label} <span className="count">{byLane.get(l.key)?.length ?? 0}</span>
              </button>
            ))}
          </div>
          <LayoutGroup>
            <div ref={boardRef} className={`board${dense ? " dense" : ""}`} style={{ gridTemplateColumns: `repeat(${lanes.length}, minmax(0, 1fr))` }}>
              {lanes.map((l) => {
                const items = (byLane.get(l.key) ?? []).filter(match);
                return (
                  <section key={l.key} className={`lane lane-${l.key}${lane === l.key ? " on" : ""}${l.key === "novos" && items.length ? " ringing" : ""}`} aria-label={l.label}>
                    <div className="lane-head">
                      <span className="lane-dot" aria-hidden />
                      <strong>{l.label}</strong>
                      {/* o número da etapa dá um pulinho quando muda: chegou ou saiu pedido */}
                      <motion.span key={items.length} className="lane-count" initial={{ scale: 1.35 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 600, damping: 18 }}>{items.length}</motion.span>
                    </div>
                    <p className="lane-hint">{l.hint}</p>
                    <div className="lane-body">
                      <AnimatePresence initial={false} mode="popLayout">
                        {items.map((o) => (
                          <BoardCard key={o.id} o={o} lane={l.key} now={now} dense={dense} u={orderUrgency(o, target, now)} busy={busyId === o.id}
                            countdown={l.key === "novos" ? stepOf(o) : null}
                            onOpen={(mode = "none") => setOpened({ id: o.id, mode })} onAct={() => void act(o)} onRush={() => void rush(o)} />
                        ))}
                      </AnimatePresence>
                      {items.length === 0 ? <p className="lane-empty">{q ? "Nenhum pedido com esse número aqui." : EMPTY[l.key]}</p> : null}
                    </div>
                  </section>
                );
              })}
            </div>
          </LayoutGroup>
        </>
      ) : (
        <>
        {view === "encerrados" && closed.length > 0 ? (
          <div className="row-left fw" role="group" aria-label="Quais encerrados mostrar">
            {([["todos", `Todos · ${closed.length}`], ["entregues", `Entregues · ${closed.filter((o) => !isCancelled(o)).length}`], ["cancelados", `Cancelados ou recusados · ${closed.filter(isCancelled).length}`]] as const).map(([k, label]) => (
              <button key={k} className={`chip${closedKind === k ? " on" : ""}`} aria-pressed={closedKind === k} onClick={() => setClosedKind(k)}>{label}</button>
            ))}
          </div>
        ) : null}
        <OrderRows orders={(view === "lista" ? open : closed.filter((o) => closedKind === "todos" || (closedKind === "cancelados") === isCancelled(o))).filter(match)} target={target} now={now} closed={view === "encerrados"}
          busyId={busyId} stepOf={stepOf} onOpen={(o) => setOpened({ id: o.id, mode: "none" })} onAct={(o) => void act(o)} />
        </>
      )}

      {current ? (
        <div className="drawer-bg" onClick={() => setOpened(null)}>
          <aside className="drawer order-drawer" onClick={(e) => e.stopPropagation()} aria-label={`Pedido ${current.number}`}>
            <div className="row drawer-close"><span /><button className="btn sm" onClick={() => setOpened(null)}>Fechar</button></div>
            <OrderDetail order={current} now={now} startMode={opened?.mode ?? "none"}
              countdown={stepOf(current)} onChanged={() => { reload(); if (opened?.mode !== "none") setOpened(null); }} />
          </aside>
        </div>
      ) : null}

      {launching ? (
        <div className="drawer-bg" onClick={() => setLaunching(false)}>
          <aside className="drawer" onClick={(e) => e.stopPropagation()} aria-label="Lançar pedido">
            <div className="row"><h2 className="h1">Lançar pedido</h2><button className="btn sm" onClick={() => setLaunching(false)}>Fechar</button></div>
            <p className="muted small-up">Cliente pediu por telefone ou WhatsApp? Lance aqui: entra em preparo, imprime e chama entregador como os pedidos do app.</p>
            <LaunchOrderForm cityId={store.city_id} fixedStoreId={store.id} onCancel={() => setLaunching(false)}
              onDone={(r) => { setLaunching(false); reload(); setOpened({ id: r.order_id, mode: "none" }); }} />
          </aside>
        </div>
      ) : null}

      {showScheduled ? (
        <div className="drawer-bg" onClick={() => setShowScheduled(false)}>
          <aside className="drawer" onClick={(e) => e.stopPropagation()} aria-label="Pedidos agendados">
            <div className="row"><h2 className="h1">Agendados · {scheduled.length}</h2><button className="btn sm" onClick={() => setShowScheduled(false)}>Fechar</button></div>
            <p className="muted small-up">Já estão pagos ou confirmados pelo cliente. Cada um entra em “Aceitar” perto da hora, para você aceitar e preparar.</p>
            {scheduled.map((o) => (
              <div key={o.id} className="card sched">
                <div className="row"><strong>#{o.number}</strong><strong>{capitalize(scheduleText(o.scheduled_for!, now))}</strong></div>
                <div className="small-up">{itemsShort(o.order_items.map((i) => ({ quantity: i.quantity, name: i.product_snapshot?.name })), 4)}</div>
                <div className="muted small-up">{o.type === "entrega" ? `Entrega${o.address_snapshot?.neighborhood ? ` · ${o.address_snapshot.neighborhood}` : ""}` : "Retirada no balcão"} · {paymentText(o).short} · {formatBRL(o.total_cents)}</div>
                {o.notes ? <div className="obs"><Ico name="lapis" size={14} className="ii" />{o.notes}</div> : null}
              </div>
            ))}
          </aside>
        </div>
      ) : null}

    </div>
  );
}

const EMPTY: Record<BoardLaneKey, string> = {
  novos: "Nenhum pedido esperando. Quando chegar, toca o som e ele aparece aqui.",
  prep: "Nada na cozinha agora.",
  pronto: "Nenhum pedido parado no balcão.",
  rota: "Nenhum pedido a caminho.",
};

/** Pronto para entrega do app, mas nenhum entregador aceitou ainda: não há a quem entregar. */
export const waitingCourier = (o: StoreOrder) => o.status === "pronto" && o.type === "entrega" && !o.own_delivery && !o.courier;
/** Pressa pedida há menos de 5 minutos (o servidor não aceita outra antes disso). */
const recentRush = (o: StoreOrder, now: number) => (o.rush_at && now - Date.parse(o.rush_at) < 5 * 60_000 ? new Date(o.rush_at) : null);

/** Pedido que terminou sem entrega (cancelado pela loja, pela central, pelo cliente ou recusado). */
const isCancelled = (o: StoreOrder) => o.status !== "entregue";

/** Texto curto do botão no cartão (o texto completo fica no detalhe do pedido). */
function CARD_LABEL(o: StoreOrder, lane: BoardLaneKey): string | null {
  if (lane === "novos") return "Aceitar";
  if (lane === "prep") return "Pedido pronto";
  if (lane === "pronto") return o.type === "retirada" ? "Cliente retirou" : o.own_delivery ? "Saiu com nosso motoboy" : "Entreguei ao entregador";
  if (lane === "rota") return "Entregue";
  return null;
}

/** O que a loja precisa cobrar na entrega. Pedido já pago não mostra nada (menos coisa para ler no pico). */
// nome curto da etapa nas abas do celular (as quatro cabem lado a lado)
const TAB_SHORT: Partial<Record<string, string>> = { prep: "Preparo" };
/** A partir daqui o quadro fica compacto: pedidos abertos no total, ou numa coluna só. */
const DENSE_TOTAL = 10;
const DENSE_LANE = 4;
const LIST_GROUP: Partial<Record<string, string>> = { novos: "Aceitar", prep: "Cozinha", pronto: "Prontos", rota: "Saíram" };

// valor em reais nunca quebra entre o "R$" e o número
const chargeText = (o: StoreOrder): string | null => chargeLine(o)?.replace(/R\$ /g, "R$\u00a0").replace(/p\/ /g, "p/\u00a0") ?? null;

function chargeLine(o: StoreOrder): string | null {
  const p = paymentText(o);
  if (p.paid) return null;
  // Pedido encerrado: não há mais nada a cobrar (o "Cobrar" em vermelho confundia na lista de encerrados)
  if (o.status === "entregue") return o.payment_method === "dinheiro_entrega" ? `Recebido em dinheiro` : `Recebido na maquininha`;
  if (!["enviado_loja", "aceito", "em_preparo", "pronto", "coletado", "agendado"].includes(o.status)) return null;
  if (o.payment_method === "dinheiro_entrega") {
    return o.change_for_cents ? `Cobrar ${formatBRL(o.total_cents)} · troco p/ ${formatBRL(o.change_for_cents)}` : `Cobrar ${formatBRL(o.total_cents)} · dinheiro`;
  }
  return `Cobrar ${formatBRL(o.total_cents)} · maquininha`;
}

const hasNotes = (o: StoreOrder) => Boolean(o.notes || o.order_items.some((i) => i.product_snapshot?.notes));
const shortItems = (o: StoreOrder) => itemsShort(o.order_items.map((i) => ({ quantity: i.quantity, name: i.product_snapshot?.name })));
const where = (o: StoreOrder) => (o.type === "entrega"
  ? <><Ico name="moto" size={14} className="ii" />{o.address_snapshot?.neighborhood ?? "Entrega"}</>
  : <><Ico name="sacola" size={14} className="ii" />Retirada no balcão</>);

type StorePace = { accept_minutes: number; auto_cancel_minutes: number; reconfirm_ask_minutes?: number; kitchen_mode: string; kitchen_limit: number; kitchen_load: number; kitchen_auto_kind: "prazo" | "pausa" | null; kitchen_auto_at: string | null };
/** Texto curto do tempo de aceite no cartão compacto e na lista. */
const mss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
function denseStep(s: AcceptStep): string {
  if (s.kind === "accept") return `Aceite em ${mss(s.secondsLeft)}`;
  if (s.kind === "ask") return `Perguntar ${mss(s.secondsLeft)}`;
  if (s.kind === "waiting") return `Resposta ${clockBR(s.until)}`;
  return "Cancelando";
}
/** Quando o pedido chegou à loja (o último "enviado_loja"; Pix pago depois chega mais tarde que a criação). */
const sentAt = (o: StoreOrder) => [...o.order_events].reverse().find((e) => e.status === "enviado_loja")?.at ?? o.created_at;

function BoardCard({ o, lane, now, dense, u, busy, countdown, onOpen, onAct, onRush }: {
  o: StoreOrder; lane: BoardLaneKey; now: number; dense: boolean; u: Urgency | null; busy: boolean; countdown?: AcceptStep | null;
  onOpen: (mode?: "none" | "code" | "reject") => void; onAct: () => void; onRush: () => void;
}) {
  const a = actionFor(o, countdown);
  // Na raia "Saíram" quem conclui é o entregador do app; a loja só conclui quando o motoboy é dela
  const showAction = a && !(lane === "rota" && !o.own_delivery) && !waitingCourier(o);
  const rushedAt = recentRush(o, now);
  const charge = chargeText(o);
  const courier = storeCourierLine(o, now);
  // No compacto, as etiquetas (bebida, lançado, motoboy da loja) ficam no detalhe; o entregador só aparece se está esperando
  const badges = !dense && (o.has_drink || o.own_delivery || o.source !== "app" || o.order_items.some((i) => i.products?.is_drink));
  const showCourier = courier && (!dense || courier.tone === "wait");
  return (
    <motion.article layout layoutId={o.id} className={`bcard ${u?.level ?? "ok"}`}
      initial={{ opacity: 0, y: -18, scale: 0.97, boxShadow: "0 0 0 4px rgba(232, 70, 26, 0.5)" }}
      animate={{ opacity: 1, y: 0, scale: 1, boxShadow: "0 0 0 0px rgba(232, 70, 26, 0)", transition: { type: "spring", stiffness: 420, damping: 30, boxShadow: { duration: 1.6, ease: "easeOut" } } }}
      exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.16 } }}
      transition={{ type: "spring", stiffness: 420, damping: 34 }} aria-label={`Pedido ${o.number}`}>
      <button className="bcard-main" onClick={() => onOpen()}>
        <div className="bcard-top">
          <strong className="bcard-num">#{o.number}</strong>
          <span className="grow" />
          {dense && countdown ? <span className={`sla ${countdown.level === "late" ? "late" : countdown.level === "risk" ? "warn" : "ok"}`} role="timer"><Ico name="ampulheta" size={14} className="ii" />{denseStep(countdown)}</span>
            : u ? <span className={`sla ${u.level}`}><Ico name="relogio" size={14} className="ii" />{u.text}</span> : null}
        </div>
        {lane === "prep" && u?.ratio !== undefined ? (
          <div className="bcard-bar" aria-hidden><i style={{ width: `${Math.round(u.ratio * 100)}%` }} /></div>
        ) : null}
        {countdown && !dense ? <div className={`bcard-countdown ${countdown.level}`} role="timer"><Ico name="ampulheta" size={14} className="ii" />{countdown.text}</div> : null}
        <div className="bcard-items">{shortItems(o)}</div>
        <div className="bcard-meta">
          <span>{where(o)}</span>
          {hasNotes(o) ? <span className="bcard-note"><Ico name="lapis" size={14} className="ii" />Observação</span> : null}
          <span className="grow" />
          <span className="bcard-total">{formatBRL(o.total_cents)}</span>
        </div>
        {showCourier && courier ? <div className={`bcard-courier ${courier.tone}`}><Ico name="moto" size={14} className="ii" />{courier.text}</div> : null}
        {charge || badges ? (
          <div className="bcard-flags">
            {charge ? <span className={`pay ${charge.startsWith("Recebido") ? "paid" : "due"}`}>{charge}</span> : null}
            {badges ? <OrderBadges hasDrink={o.has_drink || o.order_items.some((i) => i.products?.is_drink)} source={o.source} ownDelivery={o.own_delivery} /> : null}
          </div>
        ) : null}
      </button>
      {showAction || lane === "novos" || (lane === "pronto" && canRushOrder(o) && u?.level !== "ok") ? (
        <div className="bcard-actions">
          {lane === "novos" ? <button className="btn sm" onClick={() => onOpen("reject")}>Recusar</button> : null}
          {lane === "pronto" && canRushOrder(o) && u?.level !== "ok"
            ? rushedAt ? <span className="rush-done small-up">Pressa pedida às {hhmm.format(rushedAt)}</span>
            : <button className="btn sm" disabled={busy} onClick={onRush}>Pedir pressa</button> : null}
          {showAction ? (
            <button className="btn sm primary grow" disabled={busy} onClick={onAct}>
              {busy ? "Aguarde…" : a!.kind === "ask" ? <>{dense ? a!.short : "Perguntar ao cliente"}</> : <>{lane === "novos" || lane === "prep" ? <Ico name="pronto" size={15} /> : null}{CARD_LABEL(o, lane) ?? a!.label}</>}
            </button>
          ) : null}
        </div>
      ) : null}
    </motion.article>
  );
}

/** Lista compacta: uma linha por pedido, para quem prefere ler de cima a baixo (e para os encerrados do dia). */
function OrderRows({ orders, target, now, closed, busyId, stepOf, onOpen, onAct }: {
  orders: StoreOrder[]; target: number; now: number; closed: boolean; busyId: string | null; stepOf: (o: StoreOrder) => AcceptStep | null;
  onOpen: (o: StoreOrder) => void; onAct: (o: StoreOrder) => void;
}) {
  if (orders.length === 0) return <p className="muted lane-empty">{closed ? "Nenhum pedido encerrado hoje ainda." : "Nenhum pedido em andamento."}</p>;
  // Em andamento: um título por etapa (Aceitar 20 · Cozinha 31 · Prontos 6), na ordem do quadro
  const groups = closed ? [{ key: "all", title: "", rows: orders }]
    : BOARD_LANES.map((l) => ({ key: l.key, title: LIST_GROUP[l.key] ?? l.label, rows: orders.filter((o) => boardLaneOf(o.status) === l.key) })).filter((g) => g.rows.length);
  return (
    <div className="orows">
      {groups.map((g) => (
        <div key={g.key} className="orows-group" role="group" aria-label={g.title || undefined}>
          {g.title ? <div className="orows-title"><strong>{g.title}</strong><span className="count">{g.rows.length}</span></div> : null}
      {g.rows.map((o) => {
        const st = styleOf(o.status);
        const u = orderUrgency(o, target, now);
        const step = closed ? null : stepOf(o);
        const a = closed ? null : actionFor(o, step);
        const showAction = a && !(boardLaneOf(o.status) === "rota" && !o.own_delivery) && !waitingCourier(o);
        const charge = chargeText(o);
        return (
          <div key={o.id} className={`orow ${u?.level ?? ""}`}>
            <button className="orow-main" onClick={() => onOpen(o)}>
              <strong className="orow-num">#{o.number}</strong>
              <span className="tag st-tag" style={{ ["--st" as string]: st.fg }}>{columnOf(o.status) ? st.label : ORDER_STATUS_LABEL[o.status]}</span>
              {step && step.kind !== "accept" ? <span className={`sla ${step.level === "late" ? "late" : "warn"}`}>{denseStep(step)}</span>
                : u ? <span className={`sla ${u.level}`}>{u.text}</span> : <span className="muted small-up">{hhmm.format(new Date(o.created_at))}</span>}
              <span className="orow-items">{shortItems(o)}</span>
              <span className="muted small-up orow-where">{where(o)}</span>
              {charge ? <span className={`pay ${charge.startsWith("Recebido") ? "paid" : "due"}`}>{charge}</span> : null}
              <strong className="orow-total">{formatBRL(o.total_cents)}</strong>
            </button>
            {showAction ? <button className="btn sm primary" disabled={busyId === o.id} onClick={() => onAct(o)}>{a!.short}</button> : null}
          </div>
        );
      })}
        </div>
      ))}
    </div>
  );
}
