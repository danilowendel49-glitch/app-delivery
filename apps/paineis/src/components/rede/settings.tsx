"use client";

import { Loading } from "@/components/ui";
import { bpToInput, formatBRL, formatBp, parseBRL, parsePercentBp } from "@app/shared";
import { useCallback, useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { askConfirm, notify } from "@/lib/ask";

type Field = "commission" | "launched" | "cashback" | "unattended";
type Settings = {
  default_commission_bp: number; default_launched_commission_bp: number | null; default_cashback_bp: number; default_unattended_fee_cents: number;
  stores: number; differ: Record<Field, number>; holidays: { day: string; name: string }[];
};
const FIELD_LABEL: Record<Field, string> = {
  commission: "Comissão do pedido pelo app",
  launched: "Comissão do pedido lançado",
  cashback: "Cashback da loja",
  unattended: "Taxa Não atendido",
};
const FIELDS = Object.keys(FIELD_LABEL) as Field[];
const dayBR = (iso: string) => iso.split("-").reverse().join("/");

/** Configurações da rede: padrões para loja nova, aplicar o padrão às lojas e feriados nacionais. */
export function NetworkSettings({ cities, part }: { part: "padroes" | "feriados"; cities: { id: string; name: string }[] }) {
  const [data, setData] = useState<Settings | null>(null);
  const [form, setForm] = useState({ commission: "", launched: "", cashback: "", unattended: "" });
  const [failed, setFailed] = useState<string | null>(null);
  // Aviso embaixo da tela: aparece perto de qualquer botão, em vez de no topo
  const setMsg = (m: { ok: boolean; text: string }) => notify(m.text, { error: !m.ok });
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState<Field[]>([]);
  const [city, setCity] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [holiday, setHoliday] = useState({ day: "", name: "" });

  const load = useCallback((fill: boolean) => {
    getSupabase().rpc("network_settings_get").then(({ data: d, error }) => {
      if (error) return setFailed(error.message);
      const s = d as unknown as Settings;
      setData(s);
      if (fill) setForm({
        commission: bpToInput(s.default_commission_bp),
        launched: s.default_launched_commission_bp == null ? "" : bpToInput(s.default_launched_commission_bp),
        cashback: bpToInput(s.default_cashback_bp),
        unattended: formatBRL(s.default_unattended_fee_cents).replace(/^R\$\s*/, ""),
      });
    });
  }, []);
  useEffect(() => { load(true); }, [load]);

  if (!data) return failed ? <p className="error">{failed}</p> : <Loading kind="page" />;

  const save = async () => {
    const commission = parsePercentBp(form.commission);
    const launched = parsePercentBp(form.launched);
    const cashback = parsePercentBp(form.cashback, 2000);
    let fee: number | undefined;
    try { fee = parseBRL(form.unattended); } catch { fee = undefined; }
    if (commission == null) return setMsg({ ok: false, text: "Informe a comissão do app, de 0 a 100%." });
    if (launched === undefined) return setMsg({ ok: false, text: "A comissão do lançado vai de 0 a 100%. Deixe vazio para ser igual à do app." });
    if (cashback == null) return setMsg({ ok: false, text: "Informe o cashback, de 0 a 20%." });
    if (fee === undefined || fee < 0) return setMsg({ ok: false, text: "Informe a taxa Não atendido em reais, por exemplo 0,50." });
    setBusy(true);
    const { error } = await getSupabase().rpc("network_save_settings", {
      commission_bp: commission, launched_commission_bp: launched as unknown as number, cashback_bp: cashback, unattended_fee_cents: fee,
    });
    setBusy(false);
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: "Padrões salvos. Valem para as lojas novas. As lojas que já existem só mudam se você aplicar abaixo." });
    if (!error) load(true);
  };

  const apply = async () => {
    setBusy(true);
    const { data: n, error } = await getSupabase().rpc("network_apply_defaults", { fields: pick, city: city || undefined });
    setBusy(false);
    setConfirming(false);
    if (error) return setMsg({ ok: false, text: error.message });
    setMsg({ ok: true, text: n === 0 ? "Nenhuma loja precisou mudar." : `Padrão aplicado em ${n} ${n === 1 ? "loja" : "lojas"}. Os pedidos antigos não mudam.` });
    setPick([]);
    load(false);
  };

  const valueText = (f: Field) =>
    f === "commission" ? formatBp(data.default_commission_bp)
    : f === "launched" ? (data.default_launched_commission_bp == null ? "igual à do app" : formatBp(data.default_launched_commission_bp))
    : f === "cashback" ? formatBp(data.default_cashback_bp)
    : formatBRL(data.default_unattended_fee_cents);

  const addHoliday = async () => {
    const { error } = await getSupabase().rpc("network_set_holiday", { day: holiday.day, name: holiday.name });
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: "Feriado nacional gravado em todas as cidades." });
    if (!error) { setHoliday({ day: "", name: "" }); load(false); }
  };
  const removeHoliday = async (day: string, name: string) => {
    if (!(await askConfirm(`${name} (${dayBR(day)}) sai da lista de todas as cidades.`, { title: "Remover o feriado?", ok: "Remover", danger: true }))) return;
    const { error } = await getSupabase().rpc("network_remove_holiday", { day });
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: "Feriado nacional removido." });
    if (!error) load(false);
  };
  const cityName = cities.find((c) => c.id === city)?.name;

  return (
    <div className="d-grid gap-12">
      {part === "padroes" ? <>
      <section className="card stack" aria-label="Padrões da rede">
        <h2 className="mt-0">Padrões para loja nova</h2>
        <p className="muted">Toda loja nova nasce com estes valores. A cidade ainda pode combinar outro valor com cada loja em Taxas e regras.</p>
        <div className="row-left" style={{ flexWrap: "wrap", alignItems: "flex-end" }}>
          <label className="field">Comissão do app (%)
            <input className="input" inputMode="decimal" value={form.commission} onChange={(e) => setForm({ ...form, commission: e.target.value })} style={{ width: 120 }} />
          </label>
          <label className="field">Comissão do lançado (%)
            <input className="input" inputMode="decimal" placeholder="igual à do app" value={form.launched} onChange={(e) => setForm({ ...form, launched: e.target.value })} style={{ width: 150 }} />
          </label>
          <label className="field">Cashback da loja (%)
            <input className="input" inputMode="decimal" value={form.cashback} onChange={(e) => setForm({ ...form, cashback: e.target.value })} style={{ width: 120 }} />
          </label>
          <label className="field">Taxa Não atendido (R$)
            <input className="input" inputMode="decimal" value={form.unattended} onChange={(e) => setForm({ ...form, unattended: e.target.value })} style={{ width: 120 }} />
          </label>
          <button className="btn primary sm" disabled={busy} onClick={save}>Salvar padrões</button>
        </div>
      </section>

      <section className="card stack" aria-label="Aplicar o padrão às lojas">
        <h2 className="mt-0">Aplicar o padrão às lojas que já existem</h2>
        <p className="muted">Marque o que aplicar. Isso troca o valor combinado de cada loja pelo padrão salvo acima. Os pedidos antigos não mudam.</p>
        <div className="stack" role="group" aria-label="O que aplicar">
          {FIELDS.map((f) => (
            <label key={f} className="check">
              <input type="checkbox" checked={pick.includes(f)} onChange={() => { setConfirming(false); setPick(pick.includes(f) ? pick.filter((x) => x !== f) : [...pick, f]); }} />
              <span><strong>{FIELD_LABEL[f]}:</strong> {valueText(f)} <span className="muted">({data.differ[f]} de {data.stores} lojas estão diferentes)</span></span>
            </label>
          ))}
        </div>
        <div className="row-left fw">
          <select className="input" value={city} onChange={(e) => { setCity(e.target.value); setConfirming(false); }} aria-label="Onde aplicar" style={{ width: 240 }}>
            <option value="">Todas as cidades</option>
            {cities.map((c) => <option key={c.id} value={c.id}>Só {c.name}</option>)}
          </select>
          {!confirming ? <button className="btn sm" disabled={busy || pick.length === 0} onClick={() => setConfirming(true)}>Aplicar às lojas</button> : null}
        </div>
        {confirming ? (
          <div className="stack" role="alertdialog" aria-label="Confirmar aplicação">
            <p><strong>Confirma?</strong> Vou trocar {pick.map((f) => FIELD_LABEL[f].toLowerCase()).join(", ")} {cityName ? `nas lojas de ${cityName}` : "em todas as lojas da rede"}. O valor de antes de cada loja fica guardado no registro.</p>
            <div className="row-left">
              <button className="btn primary sm" disabled={busy} onClick={apply}>Sim, aplicar</button>
              <button className="btn sm" disabled={busy} onClick={() => setConfirming(false)}>Voltar</button>
            </div>
          </div>
        ) : null}
      </section>

      </> : (
      <section className="card stack" aria-label="Feriados nacionais">
        <h2 className="mt-0">Feriados nacionais</h2>
        <p className="muted">O feriado entra na lista de todas as cidades, e de toda cidade nova. Se a cidade já tinha um feriado no mesmo dia, o dela fica.</p>
        <div className="row-left fw">
          <input className="input" type="date" value={holiday.day} onChange={(e) => setHoliday({ ...holiday, day: e.target.value })} aria-label="Dia do feriado" style={{ width: 180 }} />
          <input className="input" placeholder="Ex.: Independência do Brasil" value={holiday.name} maxLength={80} onChange={(e) => setHoliday({ ...holiday, name: e.target.value })} aria-label="Nome do feriado" style={{ width: 300 }} />
          <button className="btn primary sm" disabled={!holiday.day || holiday.name.trim().length < 2} onClick={addHoliday}>Adicionar</button>
        </div>
        <table className="table">
          <thead><tr><th>Dia</th><th>Feriado</th><th /></tr></thead>
          <tbody>
            {data.holidays.length === 0 ? <tr><td colSpan={3} className="muted td-empty">Nenhum feriado nacional cadastrado.</td></tr> : null}
            {data.holidays.map((h) => (
              <tr key={h.day}><td>{dayBR(h.day)}</td><td>{h.name}</td>
                <td className="num"><button className="btn sm danger" onClick={() => removeHoliday(h.day, h.name)}>Remover</button></td></tr>
            ))}
          </tbody>
        </table>
      </section>
      )}
    </div>
  );
}
