"use client";

// Missões e selos: o franqueado liga os giros extras da roleta (boas-vindas, volta e indicação), a cartela de selos,
// as missões da semana e os níveis do cliente. Os prêmios viram cupons só do cliente, pagos pela operação.
// As três últimas não têm sorte: o cliente sabe o que ganha antes de pedir.
import { useEffect, useState } from "react";
import { bpToInput, parsePercentBp, wheelPrizeText } from "@app/shared";
import { getSupabase } from "@/lib/supabase";
import { brl, useCity } from "./city-context";

type Kind = "valor" | "percentual" | "frete_gratis";
type Settings = {
  welcome_spin: boolean; comeback_days: number | null; referral_spin: boolean;
  stamps_active: boolean; stamps_needed: number; stamps_min_order_cents: number;
  stamps_reward_kind: Kind; stamps_reward_value: number; stamps_reward_max_cents: number | null;
  levels_active: boolean; reward_valid_days: number;
};
type Mission = {
  id: string; title: string; target_orders: number; min_order_cents: number; reward_kind: Kind; reward_value: number;
  reward_max_cents: number | null; active: boolean; done_week: number;
};
type Level = { id: string; name: string; min_spend_cents: number; reward_kind: Kind; reward_value: number; reward_max_cents: number | null; reached_month: number };
type Data = {
  is_admin: boolean; wheel_open: boolean; settings: Settings; missions: Mission[]; levels: Level[];
  stats: { extra_spins: number; welcome: number; comeback: number; referral: number; rewards: number; rewards_used: number; discount_cents: number };
};

const KINDS: Record<Kind, string> = { frete_gratis: "Entrega grátis", valor: "Desconto em R$", percentual: "Desconto em %" };
const toCents = (s: string) => {
  const n = Number(s.replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
const fromCents = (c: number | undefined | null) => (c ? (c / 100).toFixed(2).replace(".", ",") : "");
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// O prêmio é guardado na tela como texto enquanto a pessoa digita
type RewardInput = { kind: Kind; value: string; max: string };
const rewardIn = (kind: Kind, value: number, max: number | null): RewardInput =>
  ({ kind, value: kind === "percentual" ? bpToInput(value) : kind === "valor" ? fromCents(value) : "", max: fromCents(max) });
const rewardOut = (r: RewardInput) => ({
  kind: r.kind,
  value: r.kind === "percentual" ? parsePercentBp(r.value) ?? 0 : r.kind === "valor" ? toCents(r.value) : 0,
  max: r.kind === "percentual" && r.max ? toCents(r.max) : null,
});

function RewardFields({ value, onChange, disabled, label }: { value: RewardInput; onChange: (v: RewardInput) => void; disabled: boolean; label: string }) {
  return (
    <div className="actions" style={{ alignItems: "center", justifyContent: "flex-start", flexWrap: "nowrap", marginTop: 6 }}>
      <select value={value.kind} disabled={disabled} onChange={(e) => onChange({ ...value, kind: e.target.value as Kind })} aria-label={`Prêmio de ${label}`}>
        {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      {value.kind !== "frete_gratis" ? (
        <input value={value.value} inputMode="decimal" disabled={disabled} style={{ width: 90 }} placeholder={value.kind === "valor" ? "R$ 5,00" : "10"}
          onChange={(e) => onChange({ ...value, value: e.target.value })} aria-label={value.kind === "valor" ? `Valor do prêmio de ${label}` : `Percentual do prêmio de ${label}`} />
      ) : null}
      {value.kind === "percentual" ? (
        <input value={value.max} inputMode="decimal" disabled={disabled} style={{ width: 90 }} placeholder="teto R$"
          onChange={(e) => onChange({ ...value, max: e.target.value })} aria-label={`Desconto máximo de ${label}`} />
      ) : null}
    </div>
  );
}

export function GamificationTab() {
  const { city } = useCity();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_gamification", { city: city.id }).then(({ data: d, error: err }) => {
      if (!active) return;
      if (err) setError(err.message);
      else setData(d as unknown as Data);
    });
    return () => { active = false; };
  }, [city.id, version]);

  if (!data) return error ? <p className="error">{error}</p> : <p className="muted">Carregando…</p>;
  const reload = () => setVersion((v) => v + 1);
  const st = data.stats;
  return (
    <>
      <div className="kpis" style={{ marginTop: 0 }}>
        <div className="card kpi"><p>Giros extras (30 dias)</p><strong>{st.extra_spins}</strong>
          <p>{st.welcome} de boas-vindas · {st.comeback} de volta · {st.referral} por indicação</p></div>
        <div className="card kpi"><p>Prêmios entregues (30 dias)</p><strong>{st.rewards}</strong>
          <p>cartela, missões e níveis</p></div>
        <div className="card kpi"><p>Usados em pedidos</p><strong>{st.rewards_used}</strong>
          <p>custo {brl(st.discount_cents)}</p></div>
      </div>
      <SettingsCard key={JSON.stringify(data.settings)} data={data} onChange={reload} />
      <MissionsCard key={`m${data.missions.map((m) => m.id).join()}`} data={data} onChange={reload} />
      <LevelsCard key={`l${data.levels.map((l) => l.id).join()}`} data={data} onChange={reload} />
    </>
  );
}

function SettingsCard({ data, onChange }: { data: Data; onChange: () => void }) {
  const { city } = useCity();
  const s = data.settings;
  const admin = data.is_admin;
  const [welcome, setWelcome] = useState(s.welcome_spin);
  const [comeback, setComeback] = useState(s.comeback_days ? String(s.comeback_days) : "");
  const [referral, setReferral] = useState(s.referral_spin);
  const [stamps, setStamps] = useState(s.stamps_active);
  const [needed, setNeeded] = useState(String(s.stamps_needed));
  const [stampMin, setStampMin] = useState(fromCents(s.stamps_min_order_cents));
  const [reward, setReward] = useState(rewardIn(s.stamps_reward_kind, s.stamps_reward_value, s.stamps_reward_max_cents));
  const [days, setDays] = useState(String(s.reward_valid_days));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const save = async () => {
    setBusy(true); setError(null); setSaved(false);
    const r = rewardOut(reward);
    const { error: err } = await getSupabase().rpc("city_save_gamification", { city: city.id, data: {
      welcome_spin: welcome, comeback_days: Number(comeback) || null, referral_spin: referral,
      stamps_active: stamps, stamps_needed: Number(needed) || 10, stamps_min_order_cents: toCents(stampMin),
      stamps_reward_kind: r.kind, stamps_reward_value: r.value, stamps_reward_max_cents: r.max,
      levels_active: s.levels_active, reward_valid_days: Number(days) || 15,
    } as never });
    setBusy(false);
    if (err) setError(err.message);
    else { setSaved(true); onChange(); }
  };

  return (
    <section className="card form-card">
      <h2 className="h2">Giros extras na roleta</h2>
      <p className="muted small-up">
        Além do giro por pedido, o cliente pode ganhar giro em outros momentos. Eles só valem com a roleta aberta
        {data.wheel_open ? " (ela está aberta agora)." : ". A roleta está fechada agora, então nenhum giro extra sai."}
      </p>
      <label className="check"><input type="checkbox" checked={welcome} disabled={!admin} onChange={(e) => setWelcome(e.target.checked)} />
        Giro de boas-vindas: quem ainda não fez pedido ganha 1 giro ao abrir o app</label>
      <label className="check"><input type="checkbox" checked={referral} disabled={!admin} onChange={(e) => setReferral(e.target.checked)} />
        Giro por indicação: quando o amigo indicado faz o primeiro pedido, quem indicou ganha 1 giro (além do bônus de hoje)</label>
      <label className="field" style={{ maxWidth: 420 }}>Giro para quem sumiu: dias sem pedir (em branco = desligado)
        <input value={comeback} inputMode="numeric" disabled={!admin} placeholder="desligado" onChange={(e) => setComeback(e.target.value.replace(/\D/g, ""))} aria-label="Dias sem pedir para ganhar o giro de volta" />
      </label>

      <h2 className="h2" style={{ marginTop: 12 }}>Cartela de selos</h2>
      <p className="muted small-up">Cada pedido do app entregue vale 1 selo. Com a cartela cheia, o cliente ganha o prêmio e a cartela recomeça.</p>
      <label className="check"><input type="checkbox" checked={stamps} disabled={!admin} onChange={(e) => setStamps(e.target.checked)} /> Cartela ligada</label>
      <div className="fields-2">
        <label className="field">Selos para encher a cartela (3 a 30)
          <input value={needed} inputMode="numeric" disabled={!admin} onChange={(e) => setNeeded(e.target.value.replace(/\D/g, ""))} aria-label="Selos para encher a cartela" /></label>
        <label className="field">Pedido mínimo para ganhar o selo (R$)
          <input value={stampMin} inputMode="decimal" disabled={!admin} placeholder="qualquer pedido" onChange={(e) => setStampMin(e.target.value)} aria-label="Pedido mínimo para ganhar o selo" /></label>
      </div>
      <div className="field">Prêmio da cartela cheia<RewardFields value={reward} onChange={setReward} disabled={!admin} label="cartela" /></div>

      <label className="field" style={{ maxWidth: 320, marginTop: 12 }}>Validade dos prêmios de cartela, missões e níveis (dias)
        <input value={days} inputMode="numeric" disabled={!admin} onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} aria-label="Validade dos prêmios em dias" /></label>
      {error ? <p className="error">{error}</p> : null}
      {saved ? <p className="muted small-up" role="status">Salvo.</p> : null}
      {admin ? <button className="btn primary" disabled={busy} style={{ justifySelf: "start" }} onClick={save}>{busy ? "Salvando…" : "Salvar"}</button> : null}
    </section>
  );
}

type MRow = { key: string; id?: string; title: string; target: string; min: string; reward: RewardInput; active: boolean; done: number };
let seq = 0;

function MissionsCard({ data, onChange }: { data: Data; onChange: () => void }) {
  const { city } = useCity();
  const admin = data.is_admin;
  const [rows, setRows] = useState<MRow[]>(() => data.missions.map((m) => ({
    key: m.id, id: m.id, title: m.title, target: String(m.target_orders), min: fromCents(m.min_order_cents),
    reward: rewardIn(m.reward_kind, m.reward_value, m.reward_max_cents), active: m.active, done: m.done_week,
  })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const set = (key: string, patch: Partial<MRow>) => { setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r))); setSaved(false); };
  const add = () => setRows((rs) => [...rs, { key: `n${seq++}`, title: "Peça 3 vezes na semana", target: "3", min: "", reward: { kind: "frete_gratis", value: "", max: "" }, active: true, done: 0 }]);
  const save = async () => {
    setBusy(true); setError(null);
    const list = rows.map((r) => {
      const w = rewardOut(r.reward);
      return { id: r.id ?? null, title: r.title, target_orders: Number(r.target) || 0, min_order_cents: toCents(r.min),
        reward_kind: w.kind, reward_value: w.value, reward_max_cents: w.max, active: r.active };
    });
    const { error: err } = await getSupabase().rpc("city_save_missions", { city: city.id, missions: list as never });
    setBusy(false);
    if (err) setError(err.message);
    else { setSaved(true); onChange(); }
  };

  return (
    <section className="card">
      <div className="row">
        <div>
          <h2 className="h2">Missões da semana</h2>
          <p className="muted small-up">De segunda a domingo. O cliente vê a barra de progresso no app e ganha o prêmio sozinho ao cumprir, uma vez por semana.</p>
        </div>
        {admin ? <button className="btn sm" disabled={rows.length >= 5} onClick={add}>Nova missão</button> : null}
      </div>
      <div className="wheel-table">
        <table className="table">
          <thead><tr><th>Missão</th><th>Pedidos</th><th>Pedido mínimo</th><th>Prêmio</th><th>Cumpriram esta semana</th><th /></tr></thead>
          <tbody>
            {rows.length === 0 ? <tr><td colSpan={6} className="muted">Nenhuma missão. Toque em &quot;Nova missão&quot; para criar a primeira.</td></tr> : null}
            {rows.map((r) => (
              <tr key={r.key} className={r.active ? "" : "faded"}>
                <td><input value={r.title} maxLength={60} disabled={!admin} onChange={(e) => set(r.key, { title: e.target.value })} aria-label="Nome da missão" style={{ minWidth: 200 }} />
                  <label className="check small-up"><input type="checkbox" checked={r.active} disabled={!admin} onChange={(e) => set(r.key, { active: e.target.checked })} /> Ativa</label></td>
                <td><input value={r.target} inputMode="numeric" disabled={!admin} style={{ width: 60 }} onChange={(e) => set(r.key, { target: e.target.value.replace(/\D/g, "") })} aria-label={`Pedidos da missão ${r.title}`} /></td>
                <td><input value={r.min} inputMode="decimal" disabled={!admin} style={{ width: 110 }} placeholder="qualquer pedido" onChange={(e) => set(r.key, { min: e.target.value })} aria-label={`Pedido mínimo da missão ${r.title}`} /></td>
                <td><RewardFields value={r.reward} onChange={(v) => set(r.key, { reward: v })} disabled={!admin} label={r.title} /></td>
                <td>{r.id ? r.done : <span className="muted small-up">nova</span>}</td>
                <td>{admin ? <button className="btn sm" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} aria-label={`Tirar a missão ${r.title}`}>Tirar</button> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {saved ? <p className="muted small-up" role="status">Missões salvas.</p> : null}
      {admin ? <button className="btn primary" disabled={busy} onClick={save}>{busy ? "Salvando…" : "Salvar missões"}</button> : null}
    </section>
  );
}

type LRow = { key: string; id?: string; name: string; min: string; reward: RewardInput; reached: number };

function LevelsCard({ data, onChange }: { data: Data; onChange: () => void }) {
  const { city } = useCity();
  const admin = data.is_admin;
  const [on, setOn] = useState(data.settings.levels_active);
  const [rows, setRows] = useState<LRow[]>(() => data.levels.map((l) => ({
    key: l.id, id: l.id, name: l.name, min: fromCents(l.min_spend_cents), reward: rewardIn(l.reward_kind, l.reward_value, l.reward_max_cents), reached: l.reached_month,
  })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const set = (key: string, patch: Partial<LRow>) => { setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r))); setSaved(false); };
  const preset = () => {
    setRows([
      { key: `n${seq++}`, name: "Bronze", min: "100,00", reward: { kind: "frete_gratis", value: "", max: "" }, reached: 0 },
      { key: `n${seq++}`, name: "Prata", min: "250,00", reward: { kind: "valor", value: "10,00", max: "" }, reached: 0 },
      { key: `n${seq++}`, name: "Ouro", min: "500,00", reward: { kind: "valor", value: "20,00", max: "" }, reached: 0 },
    ]);
    setSaved(false);
  };
  const save = async () => {
    setBusy(true); setError(null);
    const list = rows.map((r) => {
      const w = rewardOut(r.reward);
      return { id: r.id ?? null, name: r.name, min_spend_cents: toCents(r.min), reward_kind: w.kind, reward_value: w.value, reward_max_cents: w.max };
    });
    const sb = getSupabase();
    const { error: err } = await sb.rpc("city_save_levels", { city: city.id, levels: list as never });
    let fail = err;
    if (!fail && on !== data.settings.levels_active) {
      const s = data.settings;
      ({ error: fail } = await sb.rpc("city_save_gamification", { city: city.id, data: { ...s, levels_active: on } as never }));
    }
    setBusy(false);
    if (fail) setError(fail.message);
    else { setSaved(true); onChange(); }
  };

  return (
    <section className="card">
      <div className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
        <div style={{ flex: "1 1 auto", minWidth: 0 }}>
          <h2 className="h2">Níveis do cliente</h2>
          <p className="muted small-up">
            O nível sai do quanto o cliente pediu pelo app no mês. Ao chegar num nível, ele ganha o prêmio daquele nível uma vez no mês.
            No dia 1º, todo mundo recomeça.
          </p>
        </div>
        {admin ? (
          <div className="actions" style={{ flexShrink: 0 }}>
            {rows.length === 0 ? <button className="btn sm" onClick={preset}>Usar bronze, prata e ouro</button> : null}
            <button className="btn sm" disabled={rows.length >= 4} onClick={() => setRows((rs) => [...rs, { key: `n${seq++}`, name: "", min: "", reward: { kind: "valor", value: "", max: "" }, reached: 0 }])}>Novo nível</button>
          </div>
        ) : null}
      </div>
      <label className="check"><input type="checkbox" checked={on} disabled={!admin} onChange={(e) => { setOn(e.target.checked); setSaved(false); }} /> Níveis ligados</label>
      <div className="wheel-table">
        <table className="table">
          <thead><tr><th>Nível</th><th>Pedidos no mês a partir de (R$)</th><th>Prêmio</th><th>Chegaram este mês</th><th /></tr></thead>
          <tbody>
            {rows.length === 0 ? <tr><td colSpan={5} className="muted">Nenhum nível. Use o modelo bronze, prata e ouro ou crie os seus.</td></tr> : null}
            {rows.map((r) => (
              <tr key={r.key}>
                <td><input value={r.name} maxLength={20} disabled={!admin} onChange={(e) => set(r.key, { name: e.target.value })} aria-label="Nome do nível" style={{ width: 120 }} /></td>
                <td><input value={r.min} inputMode="decimal" disabled={!admin} style={{ width: 110 }} onChange={(e) => set(r.key, { min: e.target.value })} aria-label={`Valor no mês do nível ${r.name}`} /></td>
                <td><RewardFields value={r.reward} onChange={(v) => set(r.key, { reward: v })} disabled={!admin} label={r.name} />
                  <div className="muted small-up">{(() => { const w = rewardOut(r.reward); return w.kind === "frete_gratis" || w.value ? wheelPrizeText(w.kind, w.value) : ""; })()}</div></td>
                <td>{r.id ? r.reached : <span className="muted small-up">novo</span>}</td>
                <td>{admin ? <button className="btn sm" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} aria-label={`Tirar o nível ${r.name}`}>Tirar</button> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {saved ? <p className="muted small-up" role="status">Níveis salvos.</p> : null}
      {admin ? <button className="btn primary" disabled={busy} onClick={save}>{busy ? "Salvando…" : "Salvar níveis"}</button> : null}
    </section>
  );
}
