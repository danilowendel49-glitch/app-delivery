"use client";
import { elapsedText } from "@app/shared";

// Modo cozinha: tela cheia para o tablet ou a TV da cozinha, só com o que precisa ser preparado agora.
import { prepStartedAt, prepState } from "@app/shared";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { runAction } from "@/components/loja/order-detail";
import { minutesWaiting, useNewOrderAlarm, useStoreOrders, type StoreOrder } from "@/components/loja/orders-data";
import { useStore } from "@/components/loja/store-context";
import { Loading } from "@/components/ui";

const hhmm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

export function KitchenPage() {
  const { store } = useStore();
  const { orders, reload } = useStoreOrders(store.id);
  const [now, setNow] = useState(() => Date.now());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 10_000);
    const onFull = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFull);
    return () => { clearInterval(t); document.removeEventListener("fullscreenchange", onFull); };
  }, []);

  const list = orders ?? [];
  const novos = list.filter((o) => o.status === "enviado_loja");
  const preparo = list.filter((o) => o.status === "aceito" || o.status === "em_preparo")
    .sort((a, b) => ((prepStartedAt(a) ?? a.created_at) < (prepStartedAt(b) ?? b.created_at) ? -1 : 1));
  const prontos = list.filter((o) => o.status === "pronto");
  const alarm = useNewOrderAlarm(novos.length > 0);

  const target = (store.prep_minutes ?? 20);
  const act = async (o: StoreOrder, kind: "accept" | "advance") => {
    setBusyId(o.id);
    setError(null);
    try { await runAction(o, kind); reload(); } catch (e) { setError((e as Error).message); } finally { setBusyId(null); }
  };
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void box.current?.requestFullscreen?.().catch(() => undefined);
  };

  const card = (o: StoreOrder, kind: "accept" | "advance", label: string) => {
    const prep = prepState(o.status, prepStartedAt(o), target, now);
    const late = prep?.late ?? false;
    return (
      <article key={o.id} className={`kitchen-card${late ? " late" : ""}${kind === "accept" ? " new" : ""}`} aria-label={`Pedido ${o.number}`}>
        <header>
          <strong className="kitchen-num">#{o.number}</strong>
          <span className={`kitchen-time${late ? " late" : prep && prep.ratio >= 0.8 ? " warn" : ""}`}>{prep ? prep.text : `Chegou há ${elapsedText(minutesWaiting(o, now))}`}</span>
          <span className="kitchen-type">{o.type === "retirada" ? "Retirada" : "Entrega"}</span>
        </header>
        <ul>
          {o.order_items.map((i) => (
            <li key={i.id}>
              <span className="kitchen-qty">{i.quantity}×</span>
              <div>
                <strong>{i.product_snapshot?.name ?? "Item"}</strong>
                {i.options_snapshot?.length ? <div className="kitchen-opt">{i.options_snapshot.map((x) => x.name).join(" · ")}</div> : null}
                {i.product_snapshot?.notes ? <div className="kitchen-note">Obs.: {i.product_snapshot.notes}</div> : null}
              </div>
            </li>
          ))}
        </ul>
        {o.notes ? <div className="kitchen-note">Recado do cliente: {o.notes}</div> : null}
        <button className="kitchen-btn" disabled={busyId !== null} onClick={() => void act(o, kind)}>{busyId === o.id ? "Aguarde…" : label}</button>
      </article>
    );
  };

  // Fora do miolo do painel, para cobrir a tela inteira (menu incluído)
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="kitchen" ref={box}>
      <div className="kitchen-top">
        <strong>Cozinha · {store.name}</strong>
        <span>{hhmm.format(now)} · {novos.length} para aceitar · {preparo.length} em preparo · {prontos.length} {prontos.length === 1 ? "pronto" : "prontos"} esperando</span>
        <span className="kitchen-actions">
          {!alarm.enabled ? <button className="btn sm" onClick={alarm.enable}>Ativar som</button> : null}
          <button className="btn sm" onClick={toggleFull}>{full ? "Sair da tela cheia" : "Tela cheia"}</button>
          <Link className="btn sm" href="/loja">Voltar aos pedidos</Link>
        </span>
      </div>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {novos.length ? (
        <p className="kitchen-wait" role="status">{novos.length === 1 ? "1 pedido novo espera o caixa aceitar." : `${novos.length} pedidos novos esperam o caixa aceitar.`} Eles aparecem aqui quando forem aceitos.</p>
      ) : null}
      {orders === null ? <Loading kind="cards" label="Carregando a cozinha…" /> : preparo.length === 0 ? (
        <p className="kitchen-empty">Nenhum pedido para preparar agora.{prontos.length ? ` ${prontos.length === 1 ? "1 pedido pronto espera" : `${prontos.length} pedidos prontos esperam`} a retirada.` : ""}</p>
      ) : (
        <div className="kitchen-grid">
          {preparo.map((o) => card(o, "advance", "Pronto"))}
        </div>
      )}
    </div>,
    document.body,
  );
}
