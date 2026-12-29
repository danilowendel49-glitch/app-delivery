"use client";

// Roleta e pedido premiado. A roleta dá cupom a quem gira (giros por pedido entregue) e a cidade escolhe quando ela
// fica aberta, os prêmios, a chance de cada um em porcentagem e o limite por dia. No pedido premiado, cada pedido entregue no período vale um número
// e o sistema sorteia sozinho no fim. Só o franqueado altera; o operador acompanha.
import { Loading } from "@/components/ui";
import { useEffect, useState } from "react";
import {
  RAFFLE_DRAW_STATUS, RAFFLE_STATUS, WHEEL_MAX_SLICES, WHEEL_PRESET, WHEEL_PRIZE_KIND, bpToInput, formatBp, parsePercentBp,
  wheelChanceTotal, wheelColors, wheelCostPerSpinCents, wheelLabelPlacement, wheelShortText, wheelSlicePath,
  type RaffleDrawStatus, type RaffleStatus, type WheelPrizeKind, type WheelSliceDraft,
} from "@app/shared";
import { getSupabase } from "@/lib/supabase";
import { brl, useCity } from "./city-context";
import { GamificationTab } from "./gamification-tab";

type Prize = {
  id: string; label: string; kind: WheelPrizeKind; value: number; weight: number; min_order_cents: number;
  max_discount_cents: number | null; daily_limit: number | null; active: boolean; won: number; today: number;
};
type Draw = {
  id: string; position: number; number: number; customer_name: string | null; order_number: number; status: RaffleDrawStatus;
  drawn_at: string; claim_until: string; tickets_count: number;
};
type Raffle = {
  id: string; title: string; prize: string; starts_at: string; ends_at: string; draw_at: string; min_order_cents: number;
  claim_days: number; status: RaffleStatus; drawn_at: string | null; tickets: number; participants: number; draws: Draw[];
};
type Data = {
  is_admin: boolean;
  wheel: {
    active: boolean; open: boolean; starts_at: string | null; ends_at: string | null; min_order_cents: number; prize_valid_days: number;
    spins_per_order: number;
  };
  prizes: Prize[];
  averages: { subtotal_cents: number; delivery_fee_cents: number; orders: number };
  wheel_stats: { earned: number; spun: number; coupons: number; coupons_used: number; discount_cents: number };
  raffles: Raffle[];
};
type Tab = "roleta" | "missoes" | "sorteios";
type Rpc = "city_save_wheel";

const toCents = (s: string) => {
  const n = Number(s.replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
const fromCents = (c: number | undefined | null) => (c ? (c / 100).toFixed(2).replace(".", ",") : "");
const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function PrizesPage() {
  const { city } = useCity();
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState<Tab>("roleta");
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [wheelSaved, setWheelSaved] = useState(false);
  const [editing, setEditing] = useState<{ kind: "sorteio"; item: Partial<Raffle> } | null>(null);

  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_prizes", { city: city.id }).then(({ data: d, error: err }) => {
      if (!active) return;
      if (err) setError(err.message);
      else setData(d as unknown as Data);
    });
    return () => { active = false; };
  }, [city.id, version]);

  if (!data) return error ? <p className="error">{error}</p> : <Loading kind="page" />;
  const reload = () => setVersion((v) => v + 1);
  const admin = data.is_admin;
  const running = data.raffles.filter((r) => r.status === "ativo").length;
  const waiting = data.raffles.filter((r) => r.status === "sorteado").length;

  return (
    <div className="mkt">
      <div className="row">
        <div>
          <p className="muted">{city.name} · brincadeiras para o cliente pedir mais</p>
          <h1 className="h1">Roleta e sorteios</h1>
        </div>
        {admin && tab === "sorteios" ? (
          <button className="btn primary" onClick={() => setEditing({ kind: "sorteio", item: {} })}>Novo sorteio</button>
        ) : null}
      </div>

      <div className="tip">
        <strong>Antes de ligar para os clientes</strong>
        <span>Promoção com sorteio ou prêmio pode precisar de autorização do governo. Confirme com o contador ou o advogado. Tudo aqui começa desligado.</span>
      </div>

      <div className="kpis">
        <div className="card kpi"><p>Roleta</p><strong>{data.wheel.open ? "Aberta" : data.wheel.active ? "Ligada, fora do período" : "Desligada"}</strong>
          <p>{plural(data.prizes.filter((p) => p.active).length, "fatia ativa", "fatias ativas")}</p></div>
        <div className="card kpi"><p>Giros em 30 dias</p><strong>{data.wheel_stats.spun} de {data.wheel_stats.earned}</strong>
          <p>{plural(data.wheel_stats.coupons, "cupom saiu", "cupons saíram")} na roleta</p></div>
        <div className="card kpi"><p>Custo da roleta (30 dias)</p><strong>{brl(data.wheel_stats.discount_cents)}</strong>
          <p>{plural(data.wheel_stats.coupons_used, "cupom usado", "cupons usados")} em pedidos</p></div>
        <div className="card kpi"><p>Pedido premiado</p><strong>{plural(running, "sorteio ativo", "sorteios ativos")}</strong>
          <p>{waiting ? `${plural(waiting, "prêmio", "prêmios")} para entregar` : "nenhum prêmio pendente"}</p></div>
      </div>

      <div className="seg js-start">
        <button className={tab === "roleta" ? "on" : ""} onClick={() => setTab("roleta")}>Roleta ({data.prizes.length})</button>
        <button className={tab === "missoes" ? "on" : ""} onClick={() => setTab("missoes")}>Missões, selos e níveis</button>
        <button className={tab === "sorteios" ? "on" : ""} onClick={() => setTab("sorteios")}>Pedido premiado ({data.raffles.length})</button>
      </div>
      {!admin ? <p className="muted small-up">Só o franqueado cria e altera. Você pode acompanhar os resultados.</p> : null}

      {tab === "roleta"
        ? <WheelTab key={String(data.wheel.active)} data={data} admin={admin} onChange={reload} saved={wheelSaved} setSaved={setWheelSaved} />
        : tab === "missoes" ? <GamificationTab />
        : <RafflesTab raffles={data.raffles} admin={admin} onChange={reload} onEdit={(r) => setEditing({ kind: "sorteio", item: r })} />}

      {editing ? (
        <div className="drawer-bg" onClick={() => setEditing(null)}>
          <aside className="drawer" onClick={(e) => e.stopPropagation()}>
            <RaffleForm item={editing.item} onDone={() => { setEditing(null); reload(); }} onClose={() => setEditing(null)} />
          </aside>
        </div>
      ) : null}
    </div>
  );
}

function useSave(rpc: string, onDone: () => void) {
  const { city } = useCity();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (payload: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    const { error: err } = await getSupabase().rpc(rpc as Rpc, { city: city.id, data: payload as never });
    setBusy(false);
    if (err) setError(err.message);
    else onDone();
  };
  return { save, busy, error };
}

// ---------------------------------------------------------------------------
// Roleta
// ---------------------------------------------------------------------------
function WheelTab({ data, admin, onChange, saved, setSaved }: {
  data: Data; admin: boolean; onChange: () => void; saved: boolean; setSaved: (v: boolean) => void;
}) {
  const w = data.wheel;
  const { save, busy, error } = useSave("city_save_wheel", () => { setSaved(true); onChange(); });
  const [active, setActive] = useState(w.active);
  const [from, setFrom] = useState(toLocalInput(w.starts_at));
  const [to, setTo] = useState(toLocalInput(w.ends_at));
  const [minOrder, setMinOrder] = useState(fromCents(w.min_order_cents));
  const [days, setDays] = useState(String(w.prize_valid_days));
  const [perOrder, setPerOrder] = useState(String(w.spins_per_order));

  return (
    <>
      <section className="card form-card">
        <h2 className="h2">Quem ganha o giro e quando a roleta fica aberta</h2>
        <p className="muted small-up">
          Com a roleta aberta, cada pedido do app entregue a partir do valor mínimo dá giros ao cliente. Na próxima vez que ele abrir o app,
          a roleta aparece sozinha para ele girar. Fora do período ela some do app e ninguém ganha giro.
        </p>
        <label className="check"><input type="checkbox" checked={active} disabled={!admin} onChange={(e) => { setActive(e.target.checked); setSaved(false); }} /> Roleta ligada</label>
        <div className="fields-2">
          <label className="field">Pedido mínimo para ganhar o giro (R$)<input value={minOrder} inputMode="decimal" disabled={!admin} placeholder="sem mínimo"
            onChange={(e) => { setMinOrder(e.target.value); setSaved(false); }} aria-label="Pedido mínimo para ganhar o giro" /></label>
          <label className="field">Giros por pedido
            <select value={perOrder} disabled={!admin} onChange={(e) => { setPerOrder(e.target.value); setSaved(false); }} aria-label="Giros por pedido">
              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{plural(n, "giro", "giros")}</option>)}
            </select>
          </label>
        </div>
        <div className="fields-2">
          <label className="field">Abre em<input type="datetime-local" value={from} disabled={!admin} onChange={(e) => { setFrom(e.target.value); setSaved(false); }} aria-label="Roleta abre em" /></label>
          <label className="field">Fecha em<input type="datetime-local" value={to} disabled={!admin} onChange={(e) => { setTo(e.target.value); setSaved(false); }} aria-label="Roleta fecha em" /></label>
        </div>
        <p className="muted small-up">Deixe as duas datas em branco para a roleta ficar aberta enquanto estiver ligada.</p>
        <label className="field" style={{ maxWidth: 320 }}>Validade do prêmio (dias)<input value={days} inputMode="numeric" disabled={!admin}
          onChange={(e) => { setDays(e.target.value.replace(/\D/g, "")); setSaved(false); }} aria-label="Validade do prêmio em dias" /></label>
        {error ? <p className="error">{error}</p> : null}
        {saved ? <p className="muted small-up" role="status">Roleta salva.</p> : null}
        {admin ? (
          <button className="btn primary js-start" disabled={busy}
            onClick={() => save({ active, starts_at: fromLocalInput(from), ends_at: fromLocalInput(to), min_order_cents: toCents(minOrder),
              prize_valid_days: Number(days) || 7, spins_per_order: Number(perOrder) || 1 })}>
            {busy ? "Salvando…" : "Salvar roleta"}
          </button>
        ) : null}
      </section>

      <SlicesEditor key={data.prizes.map((p) => `${p.id}:${p.weight}:${p.active}`).join("|")} data={data} admin={admin} onChange={onChange} />
    </>
  );
}

// Uma linha do editor: os números ficam como texto enquanto a pessoa digita.
type Row = {
  key: string; id?: string; label: string; kind: WheelPrizeKind; value: string; chance: string; minOrder: string; maxDiscount: string;
  limit: string; active: boolean; won: number; today: number;
};
let rowSeq = 0;
const toRow = (p: WheelSliceDraft & { won?: number; today?: number }): Row => ({
  key: p.id ?? `novo-${rowSeq++}`, id: p.id, label: p.label, kind: p.kind,
  value: p.kind === "percentual" ? bpToInput(p.value) : p.kind === "valor" ? fromCents(p.value) : "",
  chance: bpToInput(p.weight), minOrder: fromCents(p.min_order_cents), maxDiscount: fromCents(p.max_discount_cents),
  limit: p.daily_limit ? String(p.daily_limit) : "", active: p.active, won: p.won ?? 0, today: p.today ?? 0,
});
const rowValue = (r: Row) => (r.kind === "percentual" ? parsePercentBp(r.value) ?? 0 : r.kind === "valor" ? toCents(r.value) : 0);
const rowWeight = (r: Row) => parsePercentBp(r.chance) ?? 0;
const toDraft = (r: Row): WheelSliceDraft => ({
  id: r.id, label: r.label.trim(), kind: r.kind, value: rowValue(r), weight: rowWeight(r), active: r.active,
  min_order_cents: r.kind === "nada" ? 0 : toCents(r.minOrder),
  max_discount_cents: r.kind === "percentual" && r.maxDiscount ? toCents(r.maxDiscount) : null,
  daily_limit: r.kind === "nada" ? null : Number(r.limit) || null,
});
const defaultLabel = (kind: WheelPrizeKind, value: number) =>
  kind === "frete_gratis" ? "Entrega grátis" : kind === "nada" ? "Não foi dessa vez"
    : kind === "valor" ? `R$ ${value % 100 === 0 ? value / 100 : (value / 100).toFixed(2).replace(".", ",")} de desconto`
      : `${bpToInput(value)}% de desconto`;

function SlicesEditor({ data, admin, onChange }: { data: Data; admin: boolean; onChange: () => void }) {
  const { city } = useCity();
  const [rows, setRows] = useState<Row[]>(() => data.prizes.map(toRow));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [done, setDone] = useState(false);

  const drafts = rows.map(toDraft);
  const total = wheelChanceTotal(drafts);
  const cost = wheelCostPerSpinCents(drafts, data.averages);
  const live = drafts.filter((d) => d.active);
  const change = (key: string, patch: Partial<Row>) => {
    setRows((rs) => rs.map((r) => {
      if (r.key !== key) return r;
      const next = { ...r, ...patch };
      // o nome acompanha o prêmio enquanto a pessoa não escreveu um nome próprio
      if ((patch.kind || patch.value !== undefined) && r.label === defaultLabel(r.kind, rowValue(r))) {
        next.label = defaultLabel(next.kind, rowValue(next));
      }
      return next;
    }));
    setDirty(true); setDone(false);
  };
  const add = () => {
    setRows((rs) => [...rs, toRow({ label: "Entrega grátis", kind: "frete_gratis", value: 0, weight: 0, min_order_cents: 0, max_discount_cents: null, daily_limit: null, active: true })]);
    setDirty(true); setDone(false);
  };
  const remove = (key: string) => { setRows((rs) => rs.filter((r) => r.key !== key)); setDirty(true); setDone(false); };
  const preset = () => {
    // as fatias que já existem são reaproveitadas, para o histórico de "já saiu" continuar
    setRows(WHEEL_PRESET.map((p, i) => toRow({ ...p, id: data.prizes[i]?.id })));
    setDirty(true); setDone(false);
  };
  const reset = () => { setRows(data.prizes.map(toRow)); setDirty(false); setError(null); };
  const submit = async () => {
    setBusy(true); setError(null);
    const { error: err } = await getSupabase().rpc("city_save_wheel_slices", { city: city.id, slices: drafts as never });
    setBusy(false);
    if (err) { setError(err.message); return; }
    setDirty(false); setDone(true); onChange();
  };

  return (
    <section className="card">
      <div className="row">
        <div>
          <h2 className="h2">Prêmios da roleta</h2>
          <p className="muted small-up">
            Cada prêmio vira um cupom só do cliente, pago pela operação. Escolha a chance de cada um em porcentagem: a soma precisa dar 100%.
            O limite por dia segura o gasto: quando ele acaba, a chance daquele prêmio passa para &quot;Não foi dessa vez&quot; até o dia seguinte.
          </p>
        </div>
        {admin ? (
          <div className="actions">
            <button className="btn sm" onClick={preset}>Usar roleta pronta</button>
            <button className="btn sm" disabled={rows.length >= WHEEL_MAX_SLICES} onClick={add}>Adicionar prêmio</button>
          </div>
        ) : null}
      </div>

      <div className="wheel-summary">
        <WheelPreview slices={live} />
        <div>
          <span className={`tag ${total === 10000 ? "pay-paid" : "pay-due"}`} role="status">
            {total === 10000 ? "As chances somam 100%" : `As chances somam ${formatBp(total)}. Precisam dar 100%.`}
          </span>
          <div><span className="muted small-up">Cada giro custa em média</span><div className="h1">{brl(cost)}</div></div>
          <p className="muted small-up">
            Se todo cliente usar o cupom. Conta feita com o pedido médio de {brl(data.averages.subtotal_cents)}
            {data.averages.delivery_fee_cents ? ` e a entrega média de ${brl(data.averages.delivery_fee_cents)}` : " (ainda sem entrega paga para tirar a média da entrega grátis)"}
            {data.averages.orders ? ` dos últimos 30 dias, ${plural(data.averages.orders, "pedido entregue", "pedidos entregues")}.` : ". Ainda não há pedidos entregues para tirar a média."}
          </p>
          <p className="muted small-up">A roda mostra todos os prêmios do mesmo tamanho, como nos apps grandes. A chance de verdade é a da tabela.</p>
        </div>
      </div>
      <div className="wheel-table">
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Nome na roleta</th><th>Prêmio</th><th>Chance (%)</th><th>Limite por dia</th><th>Para usar</th><th>Saiu</th><th /></tr></thead>
            <tbody>
              {rows.length === 0 ? <tr><td colSpan={7} className="muted td-empty">Nenhum prêmio ainda. Toque em &quot;Usar roleta pronta&quot; para começar com um modelo.</td></tr> : null}
              {rows.map((r) => (
                <tr key={r.key} className={r.active ? "" : "faded"}>
                  <td>
                    <input value={r.label} maxLength={40} disabled={!admin} onChange={(e) => change(r.key, { label: e.target.value })} aria-label="Nome do prêmio na roleta" style={{ minWidth: 150 }} />
                    <label className="check small-up"><input type="checkbox" checked={r.active} disabled={!admin} onChange={(e) => change(r.key, { active: e.target.checked })} /> Ativo</label>
                  </td>
                  <td>
                    <select value={r.kind} disabled={!admin} onChange={(e) => change(r.key, { kind: e.target.value as WheelPrizeKind })} aria-label={`Tipo do prêmio ${r.label}`}>
                      {Object.entries(WHEEL_PRIZE_KIND).map(([k, v]) => <option key={k} value={k}>{k === "nada" ? "Não foi dessa vez" : v}</option>)}
                    </select>
                    {r.kind === "valor" || r.kind === "percentual" ? (
                      <input value={r.value} inputMode="decimal" disabled={!admin} placeholder={r.kind === "valor" ? "R$ 5,00" : "10"}
                        onChange={(e) => change(r.key, { value: e.target.value })} aria-label={r.kind === "valor" ? "Desconto em reais" : "Desconto em porcentagem"} style={{ width: 90, marginTop: 6 }} />
                    ) : null}
                    {r.kind === "percentual" ? (
                      <input value={r.maxDiscount} inputMode="decimal" disabled={!admin} placeholder="teto R$"
                        onChange={(e) => change(r.key, { maxDiscount: e.target.value })} aria-label="Desconto máximo em reais" style={{ width: 90, marginTop: 6, marginLeft: 6 }} />
                    ) : null}
                  </td>
                  <td><input value={r.chance} inputMode="decimal" disabled={!admin} onChange={(e) => change(r.key, { chance: e.target.value })}
                    aria-label={`Chance de ${r.label} em porcentagem`} style={{ width: 70 }} /></td>
                  <td>{r.kind === "nada" ? <span className="muted small-up">não se aplica</span> : (
                    <input value={r.limit} inputMode="numeric" disabled={!admin} placeholder="sem limite"
                      onChange={(e) => change(r.key, { limit: e.target.value.replace(/\D/g, "") })} aria-label={`Limite por dia de ${r.label}`} style={{ width: 90 }} />
                  )}</td>
                  <td>{r.kind === "nada" ? <span className="muted small-up">não se aplica</span> : (
                    <input value={r.minOrder} inputMode="decimal" disabled={!admin} placeholder="qualquer valor"
                      onChange={(e) => change(r.key, { minOrder: e.target.value })} aria-label={`Pedido mínimo para usar ${r.label}`} style={{ width: 132 }} />
                  )}</td>
                  <td className="small-up prize-out">{r.id ? <>{r.today} hoje<small>{r.won} no total</small></> : <span className="muted">novo</span>}</td>
                  <td>{admin ? <button className="btn sm" onClick={() => remove(r.key)} aria-label={`Tirar ${r.label} da roleta`}>Tirar</button> : null}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
      </div>


      {error ? <p className="error">{error}</p> : null}
      {done ? <p className="muted small-up" role="status">Prêmios salvos. O cliente já vê a roleta nova.</p> : null}
      {admin ? (
        <div className="actions">
          <button className="btn primary" disabled={busy || !dirty || total !== 10000} onClick={submit}>{busy ? "Salvando…" : "Salvar prêmios"}</button>
          {dirty ? <button className="btn" disabled={busy} onClick={reset}>Desfazer</button> : null}
        </div>
      ) : null}
    </section>
  );
}

// A roda como o cliente vê no app: fatias do mesmo tamanho, com o nome curto do prêmio.
function WheelPreview({ slices }: { slices: WheelSliceDraft[] }) {
  const size = 240;
  const r = size / 2;
  if (slices.length < 2) {
    return <div className="muted small-up" style={{ width: size, height: size, borderRadius: "50%", border: "2px dashed var(--line)", display: "grid", placeItems: "center", textAlign: "center", padding: 24 }}>
      A roda aparece aqui com pelo menos 2 prêmios ativos.</div>;
  }
  const colors = wheelColors(slices.map((x) => x.kind));
  return (
    <svg width={size} height={size + 14} viewBox={`0 -14 ${size} ${size + 14}`} role="img" aria-label={`Prévia da roleta: ${slices.map((x) => x.label).join(", ")}`}>
      <g>
        {slices.map((x, i) => {
          const at = wheelLabelPlacement(i, slices.length, r);
          const text = wheelShortText(x.kind, x.value);
          return (
            <g key={`${x.id ?? i}-${i}`}>
              <path d={wheelSlicePath(i, slices.length, r)} fill={colors[i]} stroke="#fff" strokeWidth={2} />
              <text x={at.x} y={at.y} transform={`rotate(${at.angle} ${at.x} ${at.y})`} textAnchor="middle" dominantBaseline="central"
                fontSize={slices.length > 8 ? 9 : 11} fontWeight={700} fill={x.kind === "nada" ? "#1B1B1F" : "#fff"} fontFamily="Plus Jakarta Sans, sans-serif">
                {text}
              </text>
            </g>
          );
        })}
        <circle cx={r} cy={r} r={22} fill="#fff" stroke="#1B1B1F" strokeWidth={2} />
        <text x={r} y={r + 4} textAnchor="middle" fontSize={10} fontWeight={800} fill="#1B1B1F">GIRAR</text>
      </g>
      <path d={`M ${r - 10} -12 L ${r + 10} -12 L ${r} 10 Z`} fill="#1B1B1F" />
    </svg>
  );
}

function FormHead({ title, onClose }: { title: string; onClose: () => void }) {
  return <div className="row"><h2 className="h1">{title}</h2><button className="btn sm" onClick={onClose}>Fechar</button></div>;
}

// ---------------------------------------------------------------------------
// Pedido premiado
// ---------------------------------------------------------------------------
function RafflesTab({ raffles, admin, onChange, onEdit }: { raffles: Raffle[]; admin: boolean; onChange: () => void; onEdit: (r: Raffle) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const act = async (r: Raffle, action: "ativar" | "cancelar" | "sortear" | "entregue") => {
    setBusy(r.id);
    setError(null);
    const { error: err } = await getSupabase().rpc("city_raffle_action", { raffle: r.id, action });
    setBusy(null);
    if (err) setError(err.message);
    else onChange();
  };

  if (!raffles.length) {
    return <div className="card"><p className="muted empty-note">Nenhum sorteio ainda. Crie um, escolha o prêmio e o período, e ative quando quiser que comece a valer.</p></div>;
  }
  return (
    <section className="card">
      <p className="muted small-up">Cada pedido do app entregue no período vale um número. O sistema sorteia sozinho na hora marcada e guarda o registro.</p>
      {error ? <p className="error">{error}</p> : null}
      <table className="table">
        <thead><tr><th>Sorteio</th><th>Período</th><th>Regras</th><th>Números</th><th>Situação</th><th /></tr></thead>
        <tbody>
          {raffles.map((r) => {
            const winner = r.draws.find((d) => d.status !== "expirado");
            const expired = r.draws.filter((d) => d.status === "expirado").length;
            const ended = new Date(r.ends_at) <= new Date();
            return (
              <tr key={r.id} className={r.status === "cancelado" ? "faded" : ""}>
                <td><strong>{r.title}</strong><div className="muted small-up">Prêmio: {r.prize}</div></td>
                <td className="small-up">{when(r.starts_at)} até {when(r.ends_at)}<div className="muted">sorteio em {when(r.draw_at)}</div></td>
                <td className="small-up">{r.min_order_cents ? `pedido a partir de ${brl(r.min_order_cents)}` : "qualquer pedido"}
                  <div className="muted">{plural(r.claim_days, "dia", "dias")} para resgatar</div></td>
                <td>{r.tickets}<div className="muted small-up">{plural(r.participants, "cliente", "clientes")}</div></td>
                <td className="small-up">
                  <span className={`tag ${r.status === "ativo" || r.status === "sorteado" ? "pay-paid" : "pay-due"}`}>{RAFFLE_STATUS[r.status]}</span>
                  {winner ? (
                    <div>Número {winner.number}: {winner.customer_name ?? "cliente"}, pedido #{winner.order_number}
                      <div className="muted">{RAFFLE_DRAW_STATUS[winner.status]}{winner.status === "aguardando" ? ` (até ${when(winner.claim_until)})` : ""}</div></div>
                  ) : r.status === "encerrado" ? <div className="muted">Sem ganhador</div> : null}
                  {expired ? <div className="muted">{plural(expired, "sorteado não resgatou", "sorteados não resgataram")} no prazo</div> : null}
                </td>
                <td>{admin ? (
                  <div className="actions">
                    {r.status === "rascunho" || r.status === "ativo" ? <button className="btn sm" onClick={() => onEdit(r)}>Editar</button> : null}
                    {r.status === "rascunho" ? <button className="btn sm primary" disabled={busy === r.id} onClick={() => act(r, "ativar")}>Ativar</button> : null}
                    {r.status === "ativo" && ended ? <button className="btn sm primary" disabled={busy === r.id} onClick={() => act(r, "sortear")}>Sortear agora</button> : null}
                    {r.status === "rascunho" || r.status === "ativo" ? <button className="btn sm" disabled={busy === r.id} onClick={() => act(r, "cancelar")}>Cancelar</button> : null}
                    {r.status === "sorteado" && winner ? <button className="btn sm primary" disabled={busy === r.id} onClick={() => act(r, "entregue")}>Prêmio entregue</button> : null}
                  </div>
                ) : null}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function RaffleForm({ item, onDone, onClose }: { item: Partial<Raffle>; onDone: () => void; onClose: () => void }) {
  const { save, busy, error } = useSave("city_save_raffle", onDone);
  const [title, setTitle] = useState(item.title ?? "");
  const [prize, setPrize] = useState(item.prize ?? "");
  const [from, setFrom] = useState(toLocalInput(item.starts_at ?? null));
  const [to, setTo] = useState(toLocalInput(item.ends_at ?? null));
  const [draw, setDraw] = useState(toLocalInput(item.draw_at ?? null));
  const [minOrder, setMinOrder] = useState(fromCents(item.min_order_cents));
  const [days, setDays] = useState(String(item.claim_days ?? 7));

  return (
    <div className="card form-card">
      <FormHead title={item.id ? "Editar sorteio" : "Novo sorteio"} onClose={onClose} />
      <label className="field">Nome do sorteio<input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} placeholder="Pedido premiado de sexta" /></label>
      <label className="field">Prêmio<input value={prize} maxLength={120} onChange={(e) => setPrize(e.target.value)} placeholder="Uma pizza grande" /></label>
      <div className="fields-2">
        <label className="field">Começa em<input type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Sorteio começa em" /></label>
        <label className="field">Termina em<input type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Sorteio termina em" /></label>
      </div>
      <label className="field">Hora do sorteio<input type="datetime-local" value={draw} onChange={(e) => setDraw(e.target.value)} aria-label="Hora do sorteio" /></label>
      <p className="muted small-up">Em branco, o sorteio sai 2 horas depois do fim, para dar tempo de os últimos pedidos serem entregues.</p>
      <div className="fields-2">
        <label className="field">Pedido mínimo para concorrer (R$)<input value={minOrder} inputMode="decimal" onChange={(e) => setMinOrder(e.target.value)} placeholder="sem mínimo" /></label>
        <label className="field">Prazo para resgatar (dias)<input value={days} inputMode="numeric" onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} /></label>
      </div>
      <p className="muted small-up">Se o ganhador não pedir o prêmio no prazo, o sistema sorteia outro cliente.</p>
      {error ? <p className="error">{error}</p> : null}
      <button className="btn primary" disabled={busy}
        onClick={() => save({ id: item.id ?? null, title, prize, starts_at: fromLocalInput(from), ends_at: fromLocalInput(to), draw_at: fromLocalInput(draw),
          min_order_cents: toCents(minOrder), claim_days: Number(days) || 7 })}>
        {busy ? "Salvando…" : item.id ? "Salvar sorteio" : "Criar sorteio"}
      </button>
    </div>
  );
}
