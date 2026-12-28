"use client";

// Vender mais: saúde da loja, primeiros passos, de onde vêm os clientes e clientes sumidos.
import { firstStepsList, formatBRL, plural, storeHealthLevel, storeHealthLines, type FirstSteps, type HealthTone, type StoreHealth } from "@app/shared";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useStore } from "@/components/loja/store-context";
import { getSupabase } from "@/lib/supabase";
import { Ico } from "@/components/viz";

const SLA: Record<HealthTone, string> = { ok: "ok", warn: "warn", bad: "late" };
const TONE_TEXT: Record<HealthTone, string> = { ok: "bom", warn: "atenção", bad: "ruim" };

/** Nota da loja nos últimos 30 dias, com cada número e uma dica do que fazer. */
export function StoreHealthCard() {
  const { store } = useStore();
  const [h, setH] = useState<StoreHealth | null>(null);
  useEffect(() => {
    let active = true;
    getSupabase().rpc("store_health", { store: store.id }).then(({ data }) => { if (active && data) setH(data as unknown as StoreHealth); });
    return () => { active = false; };
  }, [store.id]);
  if (!h) return null;
  const level = storeHealthLevel(h.score);
  return (
    <section className="card" aria-label="Saúde da loja">
      <div className="row">
        <div>
          <h2 className="m-0">Saúde da loja</h2>
          <div className="muted small-up">Últimos 30 dias · {plural(h.orders, "pedido recebido", "pedidos recebidos")} (entregues e cancelados)</div>
        </div>
        {level ? (
          <div className="health-score">
            <strong>{h.score}</strong><span className="muted"> de 100</span>
            <div><span className={`sla ${SLA[level.tone]}`}>{level.label}</span></div>
          </div>
        ) : <span className="tag">Sem nota ainda</span>}
      </div>
      {!level ? <p className="muted">A nota aparece depois de 5 pedidos em 30 dias.</p> : (
        <ul className="health-lines">
          {storeHealthLines(h).map((l) => (
            <li key={l.key}>
              <div className="row">
                <span>{l.label}</span>
                <span className="nowrap"><strong>{l.value}</strong> <span className={`sla ${SLA[l.tone]}`}>{TONE_TEXT[l.tone]}</span></span>
              </div>
              <div className="muted small-up">{l.tip}</div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type Origin = { neighborhoods: { name: string; orders: number; cents: number; customers: number }[]; new_customers: number; returning_customers: number; repeat_orders: number };

/** Bairros que mais compram e quantos clientes são novos ou voltaram. */
export function CustomerOrigin({ days }: { days: number }) {
  const { store } = useStore();
  const [o, setO] = useState<Origin | null>(null);
  useEffect(() => {
    let active = true;
    getSupabase().rpc("store_customer_origin", { store: store.id, days }).then(({ data }) => { if (active && data) setO(data as unknown as Origin); });
    return () => { active = false; };
  }, [store.id, days]);
  if (!o) return null;
  const people = o.new_customers + o.returning_customers;
  return (
    <section className="card dz-card" aria-label="De onde vêm os clientes">
      <div className="dz-card-head"><h2>De onde vêm os clientes</h2></div>
      <p className="muted fs-sm m-0">
        {people === 0 ? "Nenhum pedido entregue no período." : `${plural(o.new_customers, "cliente novo", "clientes novos")} e ${plural(o.returning_customers, "cliente que voltou", "clientes que voltaram")} no período.`}
      </p>
      {o.neighborhoods.length ? (
        <table className="dz-rank">
          <thead><tr><th>Bairro</th><th className="r">Pedidos</th><th className="r">Vendido</th></tr></thead>
          <tbody>{o.neighborhoods.map((n) => (
            <tr key={n.name}><td><span className="dz-rank-name">{n.name}</span></td><td className="r">{n.orders}</td><td className="r"><strong>{formatBRL(n.cents)}</strong></td></tr>
          ))}</tbody>
        </table>
      ) : null}
    </section>
  );
}

type Bucket = { bucket: number; customers: number; reachable: number; with_coupon: number; top: { name: string; orders: number; last_at: string }[] };

/** Quem parou de pedir há 30, 60 ou 90 dias, com cupom de volta pago pela loja. */
export function LostCustomers({ onCreated }: { onCreated?: () => void }) {
  const { store } = useStore();
  const [rows, setRows] = useState<Bucket[] | null>(null);
  const [percent, setPercent] = useState(10);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    getSupabase().rpc("store_lost_customers", { store: store.id }).then(({ data }) => { if (active) setRows((data ?? []) as unknown as Bucket[]); });
    return () => { active = false; };
  }, [store.id, version]);
  if (!rows) return null;

  const send = async (b: Bucket) => {
    setBusy(b.bucket);
    setMsg(null);
    const { data, error } = await getSupabase().rpc("store_winback_coupon", { store: store.id, bucket: b.bucket, percent, valid_days: 7 });
    setBusy(null);
    if (error) return setMsg(error.message);
    const n = Number((data as { created?: number } | null)?.created ?? 0);
    setMsg(n > 0 ? `${plural(n, "cupom criado", "cupons criados")} de ${percent}%, válidos por 7 dias. Cada cliente vê o seu na carteira do app.` : "Nenhum cupom novo: esses clientes já têm um cupom valendo ou não aceitam promoções.");
    setVersion((v) => v + 1);
    onCreated?.();
  };

  const total = rows.reduce((a, b) => a + b.customers, 0);
  return (
    <section className="card" aria-label="Clientes sumidos">
      <div className="row">
        <div>
          <h2 className="m-0">Clientes sumidos</h2>
          <div className="muted small-up">Quem já comprou aqui e parou de pedir. O cupom de volta sai da parte da loja e vale um pedido.</div>
        </div>
        <label className="row-left">Desconto
          <select className="input" value={percent} onChange={(e) => setPercent(Number(e.target.value))} aria-label="Desconto do cupom de volta">
            {[5, 10, 15, 20, 30].map((p) => <option key={p} value={p}>{p}%</option>)}
          </select>
        </label>
      </div>
      {total === 0 ? <p className="muted">Ninguém sumiu: todos os seus clientes pediram nos últimos 30 dias.</p> : (
        <table className="table">
          <thead><tr><th>Sem pedir há</th><th>Clientes</th><th>Aceitam promoções</th><th>Quem mais comprava</th><th /></tr></thead>
          <tbody>
            {rows.map((b) => {
              const can = b.reachable - b.with_coupon;
              return (
                <tr key={b.bucket}>
                  <td><strong>{b.bucket === 90 ? "90 dias ou mais" : `${b.bucket} a ${b.bucket + 29} dias`}</strong></td>
                  <td>{b.customers}</td>
                  <td>{b.reachable}{b.with_coupon ? <span className="muted"> · {b.with_coupon} já com cupom</span> : null}</td>
                  <td className="muted">{b.top.slice(0, 4).map((t) => `${t.name} (${t.orders})`).join(", ") || "—"}</td>
                  <td className="num">{can > 0 ? <button className="btn sm primary" disabled={busy !== null} onClick={() => void send(b)}>{busy === b.bucket ? "Criando…" : `Mandar cupom para ${can}`}</button>
                    : <span className="muted small-up">{b.reachable === 0 ? "ninguém aceita promoções" : "todos já têm cupom"}</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {msg ? <p className="muted" role="status">{msg}</p> : null}
      <p className="muted small-up mb-0">Só recebe quem ligou “receber promoções” no app. A loja vê apenas o primeiro nome.</p>
    </section>
  );
}

const WHERE: Record<string, string> = { "Horários e loja": "/loja/dados", "Cardápio": "/loja/cardapio", "Pedidos": "/loja" };

/** Primeiros passos da loja nova. Some sozinho quando tudo está feito. */
/** compact: uma linha só (na tela de pedidos, para não empurrar o quadro para baixo), que abre a lista no clique. */
export function FirstStepsCard({ compact = false }: { compact?: boolean }) {
  const { store } = useStore();
  const [steps, setSteps] = useState<FirstSteps | null>(null);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    let active = true;
    getSupabase().rpc("store_first_steps", { store: store.id }).then(({ data }) => { if (active && data) setSteps(data as unknown as FirstSteps); });
    return () => { active = false; };
  }, [store.id]);
  if (!steps) return null;
  const list = firstStepsList(steps);
  const done = list.filter((s) => s.done).length;
  if (done === list.length) return null;
  if (compact && !expanded) {
    const next = list.find((s) => !s.done);
    return (
      <button className="steps-chip" onClick={() => setExpanded(true)} aria-label="Primeiros passos da loja">
        <span className="steps-ring" style={{ background: `conic-gradient(var(--accent) ${(done / list.length) * 360}deg, var(--line) 0)` }}><i /></span>
        <strong>Primeiros passos: {done} de {list.length}</strong>
        {next ? <span className="muted">· Próximo: {next.label}</span> : null}
        <span className="steps-more">ver todos</span>
      </button>
    );
  }
  return (
    <section className="card" aria-label="Primeiros passos da loja">
      <div className="row">
        <div><strong>Primeiros passos da loja</strong><div className="muted small-up">{done} de {list.length} feitos. Este quadro some quando tudo estiver pronto.</div></div>
        <span className="tag">{Math.round((done / list.length) * 100)}%</span>
      </div>
      <ul style={{ listStyle: "none", padding: 0, margin: "10px 0 0", display: "grid", gap: 6, gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))" }}>
        {list.map((s) => (
          <li key={s.key} style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
            <Ico name={s.done ? "pronto" : "circulo"} size={16} className={s.done ? "t-ok" : "t-warn"} />
            <span className={s.done ? "t-muted" : undefined} style={s.done ? { textDecoration: "line-through" } : undefined}>{s.label}</span>
            {!s.done ? <Link href={WHERE[s.where] ?? "/loja"} className="t-accent" style={{ fontSize: 13, fontWeight: 700, whiteSpace: "nowrap" }}>abrir {s.where}</Link> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
