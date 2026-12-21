"use client";

// Telas da loja trazidas do inventário: números, cupons, avaliações, repasses, dados/horários e equipe.
import { STORE_SCREENS, formatBRL, formatPhoneBR, storeScreensText } from "@app/shared";
import { useCallback, useEffect, useState } from "react";
import { MoneyInput } from "@/components/loja/money-input";
import { Drawer } from "@/components/loja/product-editor";
import { useStore } from "@/components/loja/store-context";
import { getSupabase } from "@/lib/supabase";

const dateBR = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
const cleanName = (n: string | null) => (n ?? "Cliente").replace(/\s*\(teste\)\s*/i, "").trim();
function delta(cur: number, prev: number) {
  if (!prev) return cur ? "novo" : "—";
  const p = Math.round(((cur - prev) / prev) * 100);
  return `${p >= 0 ? "▲" : "▼"} ${Math.abs(p)}%`;
}

// ---------------------------------------------------------------------------
// Dashboard da loja
// ---------------------------------------------------------------------------
type Dash = {
  sold_cents: number; sold_prev_cents: number; orders: number; orders_prev: number; cancelled: number; commission_cents: number;
  top_products: { name: string; qty: number; cents: number }[];
  top_customers: { name: string | null; orders: number; cents: number }[];
  by_day: { day: string; cents: number; orders: number }[];
  rating: number | null; reviews: number;
};

export function StoreNumbersPage() {
  const { store } = useStore();
  const [days, setDays] = useState(30);
  const [d, setD] = useState<Dash | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getSupabase().rpc("store_dashboard", { store: store.id, days }).then(({ data, error: err }) => {
      if (!active) return;
      if (err) setError(err.message); else setD(data as unknown as Dash);
    });
    return () => { active = false; };
  }, [store.id, days]);

  if (error) return <p className="error">{error}</p>;
  if (!d) return <p className="muted">Somando as vendas…</p>;
  const ticket = d.orders ? Math.round(d.sold_cents / d.orders) : 0;
  const max = Math.max(1, ...d.by_day.map((x) => x.cents));
  return (
    <>
      <div className="row">
        <div><p className="muted">{store.name} · pedidos entregues</p><h1 className="h1">Dashboard da loja</h1></div>
        <div className="seg">
          {[[7, "7 dias"], [30, "30 dias"], [365, "12 meses"]].map(([n, label]) => (
            <button key={n} className={days === n ? "on" : ""} onClick={() => setDays(n as number)}>{label}</button>
          ))}
        </div>
      </div>
      <div className="kpis">
        <div className="card kpi"><p>Vendido</p><strong>{formatBRL(d.sold_cents)}</strong><p>{delta(d.sold_cents, d.sold_prev_cents)} vs. período anterior</p></div>
        <div className="card kpi"><p>Pedidos</p><strong>{d.orders}</strong><p><span className="muted">{delta(d.orders, d.orders_prev)} vs. período anterior</span></p></div>
        <div className="card kpi"><p>Ticket médio</p><strong>{formatBRL(ticket)}</strong><p><span className="muted">{d.cancelled} cancelados no período</span></p></div>
        <div className="card kpi"><p>Nota da loja</p><strong>{d.rating != null ? String(d.rating).replace(".", ",") : "—"}</strong><p><span className="muted">{d.reviews} avaliações</span></p></div>
      </div>
      <section className="card">
        <h2>Vendas por dia</h2>
        <div className="bars" role="img" aria-label="Vendas por dia">
          {d.by_day.map((x, i) => (
            <div key={x.day} className="bar-group" title={`${dateBR(`${x.day.slice(0, 10)}T12:00:00Z`)}: ${formatBRL(x.cents)} · ${x.orders} pedidos`}>
              <div className="bar-pair"><span className="bar now" style={{ height: `${(x.cents / max) * 100}%` }} /></div>
              <span className="bar-label">{d.by_day.length <= 10 || i % 5 === 0 ? x.day.slice(8, 10) : ""}</span>
            </div>
          ))}
        </div>
      </section>
      <div className="two-col">
        <section className="card">
          <h2>10 produtos mais vendidos</h2>
          {d.top_products.length === 0 ? <p>Sem vendas no período.</p> : null}
          <ol className="rank">
            {d.top_products.map((p) => <li key={p.name}><span className="grow">{p.name}</span><strong>{p.qty} un.</strong><span className="muted">{formatBRL(p.cents)}</span></li>)}
          </ol>
        </section>
        <section className="card">
          <h2>10 clientes mais fiéis</h2>
          {d.top_customers.length === 0 ? <p>Sem vendas no período.</p> : null}
          <ol className="rank">
            {d.top_customers.map((c, i) => <li key={i}><span className="grow">{cleanName(c.name)}</span><strong>{c.orders} pedidos</strong><span className="muted">{formatBRL(c.cents)}</span></li>)}
          </ol>
        </section>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Cupons da loja (o desconto sai da parte da loja)
// ---------------------------------------------------------------------------
type Coupon = {
  id: string; code: string; title: string | null; type: "valor" | "percentual" | "frete_gratis"; value: number;
  rules: Record<string, unknown>; valid_from: string | null; valid_to: string | null; usage_limit: number | null; active: boolean;
};
const couponValue = (c: Pick<Coupon, "type" | "value">) =>
  c.type === "frete_gratis" ? "Frete grátis" : c.type === "percentual" ? `${(c.value / 100).toLocaleString("pt-BR")}%` : formatBRL(c.value);
const blankCoupon = (): Partial<Coupon> => ({ code: "", type: "percentual", value: 1000, rules: {}, active: true });

export function StoreCouponsPage() {
  const { store } = useStore();
  const [rows, setRows] = useState<Coupon[] | null>(null);
  const [editing, setEditing] = useState<Partial<Coupon> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    getSupabase().from("coupons").select("id, code, title, type, value, rules, valid_from, valid_to, usage_limit, active")
      .eq("store_id", store.id).order("created_at", { ascending: false })
      .then(({ data, error: err }) => { if (active) { if (err) setError(err.message); setRows((data ?? []) as unknown as Coupon[]); } });
    return () => { active = false; };
  }, [store.id, version]);

  const toggle = async (c: Coupon) => {
    const { error: err } = await getSupabase().from("coupons").update({ active: !c.active }).eq("id", c.id);
    if (err) setError(err.message);
    setVersion((v) => v + 1);
  };

  return (
    <>
      <div className="row">
        <div><p className="muted">O desconto destes cupons sai da parte da loja</p><h1 className="h1">Cupons da loja</h1></div>
        <button className="btn primary" onClick={() => setEditing(blankCoupon())}>Novo cupom</button>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {!rows ? <p className="muted">Carregando…</p> : (
        <table className="table">
          <thead><tr><th>Código</th><th>Desconto</th><th>Regras</th><th>Validade</th><th>Situação</th><th /></tr></thead>
          <tbody>
            {rows.length === 0 ? <tr><td colSpan={6} className="muted">Nenhum cupom ainda. Crie o primeiro para atrair clientes.</td></tr> : null}
            {rows.map((c) => (
              <tr key={c.id}>
                <td><strong>{c.code}</strong>{c.title ? <div className="muted">{c.title}</div> : null}</td>
                <td>{couponValue(c)}</td>
                <td className="muted">
                  {[c.rules.min_order_cents ? `mínimo ${formatBRL(Number(c.rules.min_order_cents))}` : null,
                    c.rules.first_order_only ? "só primeiro pedido" : null,
                    c.rules.per_customer_limit ? `${c.rules.per_customer_limit}x por cliente` : null,
                    c.usage_limit ? `${c.usage_limit} usos no total` : null].filter(Boolean).join(" · ") || "sem regras"}
                </td>
                <td>{c.valid_to ? `até ${dateBR(c.valid_to)}` : "sem prazo"}</td>
                <td><span className={`sla ${c.active ? "ok" : "late"}`}>{c.active ? "ativo" : "desligado"}</span></td>
                <td className="num">
                  <button className="btn sm" onClick={() => setEditing(c)}>Editar</button>{" "}
                  <button className="btn sm" onClick={() => toggle(c)}>{c.active ? "Desligar" : "Ligar"}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {editing ? <Drawer onClose={() => setEditing(null)}><CouponForm item={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); setVersion((v) => v + 1); }} /></Drawer> : null}
    </>
  );
}

function CouponForm({ item, onDone, onClose }: { item: Partial<Coupon>; onDone: () => void; onClose: () => void }) {
  const { store } = useStore();
  const [c, setC] = useState(item);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rules = (c.rules ?? {}) as Record<string, unknown>;
  const setRule = (k: string, v: unknown) => setC((x) => {
    const next = { ...(x.rules ?? {}) } as Record<string, unknown>;
    if (v == null || v === false || v === "") delete next[k]; else next[k] = v;
    return { ...x, rules: next };
  });

  const save = async () => {
    const code = (c.code ?? "").trim().toUpperCase();
    if (!/^[A-Z0-9]{3,20}$/.test(code)) return setError("O código precisa ter de 3 a 20 letras ou números, sem espaço.");
    if (c.type !== "frete_gratis" && !(c.value && c.value > 0)) return setError("Informe o valor do desconto.");
    if (c.type === "percentual" && (c.value ?? 0) > 10000) return setError("O desconto não pode passar de 100%.");
    setBusy(true);
    setError(null);
    const row = {
      city_id: store.city_id, store_id: store.id, code, title: c.title?.trim() || null, type: c.type!, value: c.type === "frete_gratis" ? 0 : c.value!,
      rules: rules as never, valid_to: c.valid_to || null, usage_limit: c.usage_limit || null, active: c.active ?? true,
    };
    const db = getSupabase();
    const { error: err } = c.id ? await db.from("coupons").update(row).eq("id", c.id) : await db.from("coupons").insert(row);
    setBusy(false);
    if (err) return setError(err.code === "23505" ? "Já existe um cupom com esse código na cidade. Escolha outro." : err.message);
    onDone();
  };

  return (
    <>
      <div className="row"><h2 className="h1">{c.id ? "Editar cupom" : "Novo cupom"}</h2><button className="btn sm" onClick={onClose}>Fechar</button></div>
      <label className="field">Código<input value={c.code ?? ""} placeholder="Ex.: BEMVINDO10" onChange={(e) => setC({ ...c, code: e.target.value.toUpperCase() })} /></label>
      <label className="field">Nome para o cliente (opcional)<input value={c.title ?? ""} placeholder="Ex.: 10% no primeiro pedido" onChange={(e) => setC({ ...c, title: e.target.value })} /></label>
      <div className="fields-2">
        <label className="field">Tipo
          <select value={c.type} onChange={(e) => setC({ ...c, type: e.target.value as Coupon["type"], value: e.target.value === "percentual" ? 1000 : e.target.value === "valor" ? 500 : 0 })}>
            <option value="percentual">Porcentagem</option><option value="valor">Valor em R$</option><option value="frete_gratis">Frete grátis</option>
          </select>
        </label>
        {c.type === "percentual" ? (
          <label className="field">Desconto (%)<input inputMode="decimal" value={String((c.value ?? 0) / 100)} onChange={(e) => setC({ ...c, value: Math.round(Number(e.target.value.replace(",", ".")) * 100) || 0 })} /></label>
        ) : c.type === "valor" ? (
          <div className="field">Desconto (R$)<MoneyInput value={c.value ?? null} onChange={(v) => setC({ ...c, value: v ?? 0 })} label="Desconto em reais" /></div>
        ) : <div />}
      </div>
      <div className="fields-2">
        <div className="field">Pedido mínimo (R$)<MoneyInput value={(rules.min_order_cents as number) ?? null} onChange={(v) => setRule("min_order_cents", v)} label="Pedido mínimo" /></div>
        {c.type === "percentual" ? <div className="field">Desconto máximo (R$)<MoneyInput value={(rules.max_discount_cents as number) ?? null} onChange={(v) => setRule("max_discount_cents", v)} label="Desconto máximo" /></div> : <div />}
      </div>
      <div className="fields-3">
        <label className="field">Usos no total<input inputMode="numeric" value={c.usage_limit ?? ""} placeholder="sem limite" onChange={(e) => setC({ ...c, usage_limit: Number(e.target.value) || null })} /></label>
        <label className="field">Usos por cliente<input inputMode="numeric" value={(rules.per_customer_limit as number) ?? ""} placeholder="sem limite" onChange={(e) => setRule("per_customer_limit", Number(e.target.value) || null)} /></label>
        <label className="field">Vale até<input type="date" value={c.valid_to ? c.valid_to.slice(0, 10) : ""} onChange={(e) => setC({ ...c, valid_to: e.target.value ? `${e.target.value}T23:59:59-03:00` : null })} /></label>
      </div>
      <label className="check"><input type="checkbox" checked={Boolean(rules.first_order_only)} onChange={(e) => setRule("first_order_only", e.target.checked)} />Só no primeiro pedido do cliente</label>
      <label className="check"><input type="checkbox" checked={Boolean(rules.show_in_app)} onChange={(e) => setRule("show_in_app", e.target.checked)} />Mostrar em “Meus cupons” no app</label>
      <label className="check"><input type="checkbox" checked={c.active ?? true} onChange={(e) => setC({ ...c, active: e.target.checked })} />Cupom ativo</label>
      {error ? <p className="error">{error}</p> : null}
      <button className="btn primary" disabled={busy} onClick={save}>{busy ? "Salvando…" : "Salvar cupom"}</button>
    </>
  );
}

// ---------------------------------------------------------------------------
// Avaliações com resposta da loja
// ---------------------------------------------------------------------------
type Review = { id: string; store_rating: number | null; comment: string | null; store_reply: string | null; hidden: boolean; created_at: string; orders: { number: number } | null };
export const Stars = ({ n }: { n: number | null }) => <span className="stars" aria-label={`${n ?? 0} de 5`}>{"★".repeat(n ?? 0)}{"☆".repeat(5 - (n ?? 0))}</span>;

export function StoreReviewsPage() {
  const { store } = useStore();
  const [rows, setRows] = useState<Review[] | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    getSupabase().from("reviews").select("id, store_rating, comment, store_reply, hidden, created_at, orders(number)")
      .eq("store_id", store.id).not("store_rating", "is", null).order("created_at", { ascending: false }).limit(100)
      .then(({ data, error: err }) => { if (active) { if (err) setError(err.message); setRows((data ?? []) as unknown as Review[]); } });
    return () => { active = false; };
  }, [store.id, version]);

  const reply = async (r: Review) => {
    const text = (draft[r.id] ?? "").trim();
    if (!text) return;
    const { error: err } = await getSupabase().from("reviews").update({ store_reply: text }).eq("id", r.id);
    if (err) return setError(err.message);
    setDraft((d) => ({ ...d, [r.id]: "" }));
    setVersion((v) => v + 1);
  };

  const rated = (rows ?? []).filter((r) => r.store_rating != null);
  const avg = rated.length ? rated.reduce((a, r) => a + (r.store_rating ?? 0), 0) / rated.length : null;
  return (
    <>
      <div className="row">
        <div><p className="muted">O que os clientes falaram dos pedidos</p><h1 className="h1">Avaliações</h1></div>
        {avg != null ? <div className="card hero"><strong style={{ fontSize: 28 }}>{avg.toFixed(1).replace(".", ",")}</strong> <span className="muted">média de {rated.length} avaliações</span></div> : null}
      </div>
      {error ? <p className="error">{error}</p> : null}
      {!rows ? <p className="muted">Carregando…</p> : (
        <section className="card">
          {rows.length === 0 ? <p>Ainda não há avaliações. Elas aparecem aqui depois que o cliente recebe o pedido.</p> : null}
          {rows.map((r) => (
            <div key={r.id} className="review">
              <div className="row-left"><Stars n={r.store_rating} /><strong>Pedido #{r.orders?.number ?? "—"}</strong><span className="muted">{dateBR(r.created_at)}</span>
                {r.hidden ? <span className="sla warn">escondida pela cidade</span> : null}</div>
              {r.comment ? <div>{r.comment}</div> : <div className="muted">Sem comentário.</div>}
              {r.store_reply ? <div className="reply"><strong>Resposta da loja:</strong> {r.store_reply}</div> : (
                <div className="row-left">
                  <input className="input grow" placeholder="Responder ao cliente…" value={draft[r.id] ?? ""} onChange={(e) => setDraft((d) => ({ ...d, [r.id]: e.target.value }))} />
                  <button className="btn sm primary" disabled={!(draft[r.id] ?? "").trim()} onClick={() => reply(r)}>Responder</button>
                </div>
              )}
            </div>
          ))}
        </section>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Repasses da loja
// ---------------------------------------------------------------------------
type Payout = { id: string; week: string; period_end: string; amount_cents: number; status: string; due_date: string | null };
const PAYOUT_STATUS: Record<string, string> = { pago: "Pago", cobranca_enviada: "Cobrança enviada", recebido: "Recebido", aguardando_conferencia: "A conferir" };

export function StorePayoutsPage() {
  const { store } = useStore();
  const [rows, setRows] = useState<Payout[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getSupabase().from("payouts").select("id, week, period_end, amount_cents, status, due_date").eq("owner_type", "loja").eq("owner_id", store.id)
      .order("week", { ascending: false }).limit(52)
      .then(({ data, error: err }) => { if (active) { if (err) setError(err.message); setRows((data ?? []) as Payout[]); } });
    return () => { active = false; };
  }, [store.id]);

  const open = (rows ?? []).filter((r) => r.status === "aguardando_conferencia").reduce((a, r) => a + r.amount_cents, 0);
  return (
    <>
      <div><p className="muted">O repasse fecha no prazo escolhido em Horários e loja: toda semana, a cada quinze dias ou uma vez por mês</p><h1 className="h1">Repasses</h1></div>
      {error ? <p className="error">{error}</p> : null}
      {!rows ? <p className="muted">Carregando…</p> : (
        <>
          <div className="kpis">
            <div className="card kpi"><p>{open >= 0 ? "A receber" : "A pagar"}</p><strong>{formatBRL(Math.abs(open))}</strong><p>fechamentos ainda não conferidos</p></div>
            <div className="card kpi"><p>Fechamentos</p><strong>{rows.length}</strong><p><span className="muted">no último ano</span></p></div>
          </div>
          {rows.filter((r) => r.amount_cents < 0 && r.status !== "recebido" && r.due_date).map((r) => {
            const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
            const late = r.due_date! < today;
            return (
              <p key={r.id} className={late ? "error" : "tip"} role="alert">
                <strong>{late ? "Cobrança vencida" : r.due_date === today ? "Cobrança vence hoje" : "Cobrança em aberto"}: {formatBRL(-r.amount_cents)}</strong>{" "}
                <span>{late ? "A loja fica bloqueada até a central confirmar o pagamento." : `Vence em ${r.due_date!.split("-").reverse().join("/")}. Sem pagamento, a loja é bloqueada no dia seguinte ao vencimento.`} Pague por Pix para a central da cidade. Não há multa nem juros.</span>
              </p>
            );
          })}
          <table className="table">
            <thead><tr><th>Período</th><th>Saldo</th><th>Situação</th></tr></thead>
            <tbody>
              {rows.length === 0 ? <tr><td colSpan={3} className="muted">Nenhum fechamento ainda. O primeiro aparece quando o período escolhido terminar.</td></tr> : null}
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{dateBR(`${r.week}T12:00:00Z`)} a {dateBR(`${r.period_end}T12:00:00Z`)}</td>
                  <td><strong>{formatBRL(Math.abs(r.amount_cents))}</strong> <span className="muted">{r.amount_cents >= 0 ? "a receber" : "a pagar para a cidade"}</span></td>
                  <td><span className={`sla ${r.status === "aguardando_conferencia" ? "warn" : "ok"}`}>{PAYOUT_STATUS[r.status] ?? r.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">Saldo positivo: a cidade paga à loja. Saldo negativo: a loja recebeu direto (dinheiro, maquininha, Pix dela) e deve a comissão e a entrega.</p>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Dados e horários da loja
// ---------------------------------------------------------------------------
type StoreData = { name: string; address: string | null; min_order_cents: number; prep_minutes: number; pix_key: string | null; free_delivery_above_cents: number | null; payout_frequency: string; free_delivery_paid_by?: string };
type Period = { opens_at: string; closes_at: string };
const WEEK = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

export function StoreDataPage() {
  const { store, refreshStores } = useStore();
  const [data, setData] = useState<StoreData | null>(null);
  const [hours, setHours] = useState<Period[][]>(WEEK.map(() => []));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [canEditPix, setCanEditPix] = useState(false);

  useEffect(() => {
    let active = true;
    const db = getSupabase();
    Promise.all([
      db.from("stores").select("name, address, min_order_cents, prep_minutes, free_delivery_above_cents, payout_frequency, free_delivery_paid_by").eq("id", store.id).single(),
      db.from("store_hours").select("weekday, opens_at, closes_at").eq("store_id", store.id).order("opens_at"),
      // A chave Pix é reservada: vem por uma função que confere se quem pede é da loja
      db.rpc("store_private", { store: store.id }),
    ]).then(([s, h, priv]) => {
      if (!active) return;
      const reserved = (priv.data ?? {}) as { pix_key?: string | null; can_edit_pix?: boolean };
      setCanEditPix(reserved.can_edit_pix === true);
      setData(s.data ? ({ ...s.data, pix_key: reserved.pix_key ?? null } as StoreData) : null);
      setHours(WEEK.map((_, d) => (h.data ?? []).filter((x) => x.weekday === d).map((x) => ({ opens_at: x.opens_at.slice(0, 5), closes_at: x.closes_at.slice(0, 5) }))));
    });
    return () => { active = false; };
  }, [store.id]);

  if (!data) return <p className="muted">Carregando…</p>;
  const setPeriod = (d: number, i: number, patch: Partial<Period>) => setHours((h) => h.map((day, x) => (x === d ? day.map((p, y) => (y === i ? { ...p, ...patch } : p)) : day)));

  const saveData = async () => {
    if (!data.name.trim()) return setMsg({ ok: false, text: "A loja precisa de um nome." });
    if (!(data.prep_minutes > 0)) return setMsg({ ok: false, text: "Informe o tempo de preparo em minutos." });
    setBusy(true);
    // Quem paga o frete grátis é escolha da cidade: a loja só lê
    const { pix_key, free_delivery_paid_by: _paidBy, ...rest } = data;
    void _paidBy;
    const { error } = await getSupabase().from("stores").update({ ...rest, name: data.name.trim(), ...(canEditPix ? { pix_key } : {}) }).eq("id", store.id);
    setBusy(false);
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: "Dados salvos." });
    if (!error) refreshStores();
  };

  const saveHours = async () => {
    const rows = hours.flatMap((day, weekday) => day.map((p) => ({ store_id: store.id, weekday, opens_at: p.opens_at, closes_at: p.closes_at })));
    if (rows.some((r) => !r.opens_at || !r.closes_at)) return setMsg({ ok: false, text: "Preencha a hora de abrir e de fechar em todos os períodos." });
    setBusy(true);
    const db = getSupabase();
    const del = await db.from("store_hours").delete().eq("store_id", store.id);
    const ins = del.error || rows.length === 0 ? { error: del.error } : await db.from("store_hours").insert(rows);
    setBusy(false);
    setMsg(ins.error ? { ok: false, text: ins.error.message } : { ok: true, text: "Horários salvos." });
  };

  return (
    <>
      <div><p className="muted">O que o cliente vê sobre a loja</p><h1 className="h1">Horários e loja</h1></div>
      {msg ? <p className={msg.ok ? "ok-msg" : "error"}>{msg.text}</p> : null}
      <div className="two-col">
        <section className="card stack">
          <h2>Dados da loja</h2>
          <label className="field">Nome<input value={data.name} onChange={(e) => setData({ ...data, name: e.target.value })} /></label>
          <label className="field">Endereço<input value={data.address ?? ""} onChange={(e) => setData({ ...data, address: e.target.value || null })} /></label>
          <div className="fields-2">
            <div className="field">Pedido mínimo (R$)<MoneyInput value={data.min_order_cents} onChange={(v) => setData({ ...data, min_order_cents: v ?? 0 })} label="Pedido mínimo" /></div>
            <label className="field">Tempo de preparo (min)<input inputMode="numeric" value={data.prep_minutes || ""} onChange={(e) => setData({ ...data, prep_minutes: Number(e.target.value) || 0 })} /></label>
          </div>
          <div className="fields-2">
            <div className="field">Frete grátis a partir de (R$)<MoneyInput value={data.free_delivery_above_cents} onChange={(v) => setData({ ...data, free_delivery_above_cents: v })} placeholder="não tem" label="Frete grátis a partir de" /><span className="muted small-up">{data.free_delivery_paid_by === "operacao" ? "Quem paga a entrega nesses pedidos é a operação." : "Nesses pedidos, o valor da entrega é descontado do seu repasse."}</span></div>
            <label className="field">Chave Pix da loja{canEditPix ? "" : " (só o dono altera)"}<input disabled={!canEditPix} value={data.pix_key ?? ""} onChange={(e) => setData({ ...data, pix_key: e.target.value || null })} /></label>
          </div>
          <label className="field">Quero receber o repasse
            <select value={data.payout_frequency} onChange={(e) => setData({ ...data, payout_frequency: e.target.value })}>
              <option value="semanal">Toda semana (segunda a domingo)</option>
              <option value="quinzenal">A cada quinze dias (dias 1 a 15 e 16 ao fim do mês)</option>
              <option value="mensal">Uma vez por mês (mês cheio)</option>
            </select>
          </label>
          <p className="muted">O frete grátis é pago pela loja. A chave Pix é usada no repasse e no “Pix direto na loja”.</p>
          <button className="btn primary" disabled={busy} onClick={saveData}>Salvar dados</button>
        </section>
        <section className="card stack">
          <h2>Horário de funcionamento</h2>
          <p className="muted">Pode ter mais de um período no dia (almoço e jantar). Se fecha depois da meia-noite, é só colocar a hora de fechar menor que a de abrir.</p>
          <div>
            {WEEK.map((name, d) => (
              <div key={name} className="hours-row">
                <strong>{name}</strong>
                <div>
                  {hours[d]!.length === 0 ? <span className="muted">Fechada</span> : null}
                  {hours[d]!.map((p, i) => (
                    <div key={i} className="period">
                      <input className="input" type="time" aria-label={`${name} abre`} value={p.opens_at} onChange={(e) => setPeriod(d, i, { opens_at: e.target.value })} />
                      <span className="muted">até</span>
                      <input className="input" type="time" aria-label={`${name} fecha`} value={p.closes_at} onChange={(e) => setPeriod(d, i, { closes_at: e.target.value })} />
                      <button className="linkbtn small-up" onClick={() => setHours((h) => h.map((day, x) => (x === d ? day.filter((_, y) => y !== i) : day)))}>tirar</button>
                    </div>
                  ))}
                </div>
                {hours[d]!.length < 3 ? <button className="btn sm" onClick={() => setHours((h) => h.map((day, x) => (x === d ? [...day, { opens_at: "18:00", closes_at: "23:00" }] : day)))}>+ período</button> : <span />}
              </div>
            ))}
          </div>
          <button className="btn primary" disabled={busy} onClick={saveHours}>Salvar horários</button>
        </section>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Equipe da loja
// ---------------------------------------------------------------------------
type Member = { role_id: string; name: string | null; phone: string | null; role: string; since: string; screens: string[] };

export function StoreTeamPage() {
  const { store } = useStore();
  const [rows, setRows] = useState<Member[] | null>(null);
  const [phone, setPhone] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    getSupabase().rpc("store_team", { store: store.id }).then(({ data, error }) => {
      if (error) { setMsg({ ok: false, text: error.message }); setRows([]); } else setRows(data as unknown as Member[]);
    });
  }, [store.id]);
  useEffect(() => { load(); }, [load]);

  const add = async () => {
    setBusy(true);
    const { data, error } = await getSupabase().rpc("store_add_staff", { store: store.id, phone });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: error.message });
    setMsg({ ok: true, text: `${cleanName((data as { name: string | null }).name)} entrou na equipe.` });
    setPhone("");
    load();
  };
  const remove = async (m: Member) => {
    const { error } = await getSupabase().rpc("store_remove_staff", { role_id: m.role_id });
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: `${cleanName(m.name)} saiu da equipe.` });
    load();
  };

  const toggle = async (m: Member, screen: string) => {
    const next = m.screens.includes(screen) ? m.screens.filter((x) => x !== screen) : [...m.screens, screen];
    setRows((list) => list?.map((x) => (x.role_id === m.role_id ? { ...x, screens: next } : x)) ?? list);
    const { error } = await getSupabase().rpc("store_set_staff_screens", { role_id: m.role_id, screens: next });
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: `Telas de ${cleanName(m.name)}: ${storeScreensText(next)}.` });
    if (error) load();
  };
  const staff = (rows ?? []).filter((m) => m.role === "loja_funcionario");

  return (
    <>
      <div><p className="muted">Quem pode entrar no painel desta loja</p><h1 className="h1">Equipe</h1></div>
      {msg ? <p className={msg.ok ? "ok-msg" : "error"}>{msg.text}</p> : null}
      <section className="card stack">
        <h2>Adicionar funcionário</h2>
        <p className="muted">A pessoa precisa ter entrado no app pelo menos uma vez com o telefone dela. O funcionário entra com Pedidos e Cardápio, e você escolhe as outras telas logo abaixo.</p>
        <div className="row-left">
          <input className="input" inputMode="tel" placeholder="(64) 99999-9999" value={phone} onChange={(e) => setPhone(e.target.value)} aria-label="Telefone do funcionário" />
          <button className="btn primary sm" disabled={busy || phone.replace(/\D/g, "").length < 10} onClick={add}>Adicionar</button>
        </div>
      </section>
      {!rows ? <p className="muted">Carregando…</p> : (
        <table className="table">
          <thead><tr><th>Nome</th><th>Telefone</th><th>Função</th><th>Desde</th><th /></tr></thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.role_id}>
                <td><strong>{cleanName(m.name)}</strong></td>
                <td>{m.phone ? formatPhoneBR(m.phone.startsWith("+") ? m.phone : `+${m.phone}`) : "—"}</td>
                <td>{m.role === "loja_dono" ? "Dono · todas as telas" : `Funcionário · ${storeScreensText(m.screens)}`}</td>
                <td>{dateBR(m.since)}</td>
                <td className="num">{m.role === "loja_funcionario" ? <button className="btn sm danger" onClick={() => remove(m)}>Remover</button> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {staff.map((m) => (
        <section className="card stack" key={m.role_id}>
          <h2>Telas de {cleanName(m.name)}</h2>
          <p className="muted">Marque o que esta pessoa pode usar. Equipe e chave Pix ficam sempre só com o dono, e Suporte é de todos.</p>
          <div className="stack" role="group" aria-label={`Telas de ${cleanName(m.name)}`}>
            {STORE_SCREENS.map(([key, label, hint]) => (
              <label key={key} className="check">
                <input type="checkbox" checked={m.screens.includes(key)} onChange={() => void toggle(m, key)} />
                <span><strong>{label}:</strong> <span className="muted">{hint}</span></span>
              </label>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
