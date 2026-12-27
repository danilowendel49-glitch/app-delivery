"use client";

// Aba Pagamentos da cidade (pedido do Danilo, 23/12): gateway do pagamento online, maquininhas do
// franqueado com as taxas de cada forma (só para controle), com quem fica o dinheiro recebido na
// entrega em cada loja e o resumo do período.
import { Loading } from "@/components/ui";
import {
  CARD_KINDS, CARD_OPERATORS, HOLDER_LABEL, bpToPercent, cardKindLabel, cardOperatorLabel, percentToBp, summarizeOnDelivery,
  todayInSaoPaulo, type CardMachine, type Holder, type OnDeliveryRow,
} from "@app/shared";
import { useEffect, useMemo, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { Drawer } from "../loja/product-editor";
import { brl, useCity } from "./city-context";
import { askConfirm } from "@/lib/ask";

type StoreRow = { id: string; name: string; cash_held_by: Holder; card_held_by: Holder; accepts_cash: boolean; accepts_card: boolean };
type Data = { gateway: "asaas" | "mercado_pago"; is_admin: boolean; machines: CardMachine[]; stores: StoreRow[]; on_delivery: OnDeliveryRow[] };
type Form = {
  id: string | null; operator: string; label: string; serial: string; notes: string;
  accepts_credit: boolean; accepts_debit: boolean; accepts_pix: boolean;
  credit: string; debit: string; pix: string; is_default: boolean; active: boolean;
};
const EMPTY: Form = {
  id: null, operator: "stone", label: "", serial: "", notes: "", accepts_credit: true, accepts_debit: true, accepts_pix: false,
  credit: "", debit: "", pix: "", is_default: false, active: true,
};
const pct = (bp: number) => (bp / 100).toFixed(2).replace(".", ",");
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export function PaymentsPage() {
  const { city } = useCity();
  const today = todayInSaoPaulo();
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [data, setData] = useState<Data | null>(null);
  const [version, setVersion] = useState(0);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_payments", { city: city.id, p_from: from, p_to: to }).then(({ data: d, error: err }) => {
      if (!active) return;
      if (err) setError(err.message);
      else { setError(null); setData(d as unknown as Data); }
    });
    return () => { active = false; };
  }, [city.id, from, to, version]);

  const machine = data?.machines.find((m) => m.active && m.is_default) ?? null;
  const summary = useMemo(() => summarizeOnDelivery(data?.on_delivery ?? [], machine), [data, machine]);

  if (!data) return error ? <><h1 className="h1">Pagamentos</h1><p className="error">{error}</p></> : <Loading kind="page" label="Carregando os pagamentos…" />;
  const admin = data.is_admin;

  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>, ok?: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    const { error: err } = await fn();
    setBusy(false);
    if (err) setError(err.message);
    else { setVersion((v) => v + 1); if (ok) setNotice(ok); }
    return !err;
  };

  const saveGateway = async (gw: string) => {
    const { data: c, error: err } = await getSupabase().from("cities").select("rules").eq("id", city.id).maybeSingle();
    if (err || !c) return setError(err?.message ?? "Cidade não encontrada");
    const rules = { ...((c.rules ?? {}) as Record<string, unknown>) };
    if (gw === "asaas") delete rules.payment_gateway; else rules.payment_gateway = gw;
    await run(() => getSupabase().from("cities").update({ rules: rules as never }).eq("id", city.id), "Gateway salvo. Vale para os pedidos novos.");
  };

  const saveMachine = async () => {
    if (!form) return;
    const credit = form.accepts_credit ? percentToBp(form.credit) : 0;
    const debit = form.accepts_debit ? percentToBp(form.debit) : 0;
    const pix = form.accepts_pix ? percentToBp(form.pix) : 0;
    if (credit == null || debit == null || pix == null) return setError("Taxa inválida. Use um número de 0 a 20, por exemplo 1,99.");
    if (!form.accepts_credit && !form.accepts_debit && !form.accepts_pix) return setError("Marque ao menos uma forma que a maquininha aceita.");
    const ok = await run(() => getSupabase().rpc("city_save_card_machine", {
      city: city.id,
      machine: {
        id: form.id, operator: form.operator, label: form.label.trim(), serial: form.serial, notes: form.notes,
        accepts_credit: form.accepts_credit, accepts_debit: form.accepts_debit, accepts_pix: form.accepts_pix,
        credit_bp: credit, debit_bp: debit, pix_bp: pix, is_default: form.is_default, active: form.active,
      },
    }), "Maquininha salva.");
    if (ok) setForm(null);
  };
  const edit = (m: CardMachine) => setForm({
    id: m.id, operator: m.operator, label: m.label, serial: m.serial ?? "", notes: m.notes ?? "",
    accepts_credit: m.accepts_credit, accepts_debit: m.accepts_debit, accepts_pix: m.accepts_pix,
    credit: pct(m.credit_bp), debit: pct(m.debit_bp), pix: pct(m.pix_bp), is_default: m.is_default, active: m.active,
  });
  const setHolder = (s: StoreRow, field: "cash_held_by" | "card_held_by", value: Holder) =>
    run(() => getSupabase().from("stores").update({ [field]: value } as never).eq("id", s.id), `${s.name}: salvo. Vale para os pedidos novos.`);
  const setAll = (field: "cash" | "card", value: Holder) =>
    run(() => getSupabase().rpc("city_set_all_holders", { city: city.id, cash: (field === "cash" ? value : null) as string, card: (field === "card" ? value : null) as string }),
      "Aplicado a todas as lojas. Vale para os pedidos novos.");

  const activeMachines = data.machines.filter((m) => m.active);

  return (
    <>
      <div className="row">
        <div>
          <h1 className="h1">Pagamentos</h1>
          <p className="muted">Como o cliente paga nesta cidade, as maquininhas e com quem fica o dinheiro.</p>
        </div>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {notice ? <p className="ok-text" role="status">{notice}</p> : null}

      <section className="card stack">
        <h2 className="h2">Pagamento online no app</h2>
        <div className="row">
          <div>
            <strong>Gateway de pagamento</strong>
            <div className="muted small-up">
              Por onde passam o Pix e o cartão pagos no app. Todo o valor entra na conta da operação e a loja recebe no repasse.
              Vale para os pedidos novos. {admin ? "Só o franqueado e a rede alteram." : "Só o franqueado altera."}
            </div>
          </div>
          <select className="input" value={data.gateway} disabled={!admin || busy} aria-label="Gateway de pagamento" onChange={(e) => void saveGateway(e.target.value)}>
            <option value="asaas">Asaas</option>
            <option value="mercado_pago">Mercado Pago</option>
          </select>
        </div>
        <p className="muted small-up">As chaves do gateway ficam no cofre do projeto. Sem a chave, o pagamento online fica em modo de teste.</p>
      </section>

      <section className="card stack">
        <div className="row">
          <div>
            <h2 className="h2">Maquininhas da cidade</h2>
            <p className="muted small-up">
              As taxas são só para você acompanhar quanto paga. Não descontam da loja nem do entregador.
              A maquininha padrão é usada para estimar as taxas do período.
            </p>
          </div>
          <button className="btn primary" disabled={busy} onClick={() => setForm({ ...EMPTY })}>+ Nova maquininha</button>
        </div>
        <table className="table">
          <thead><tr><th>Maquininha</th><th>Operadora</th><th>Crédito</th><th>Débito</th><th>Pix</th><th>Situação</th><th></th></tr></thead>
          <tbody>
            {data.machines.length === 0 ? (
              <tr><td colSpan={7} className="muted td-empty">Nenhuma maquininha cadastrada. Sem maquininha, o cliente escolhe só “Maquininha na entrega”, sem dizer se é crédito, débito ou Pix.</td></tr>
            ) : null}
            {data.machines.map((m) => (
              <tr key={m.id} className={m.active ? "" : "muted"}>
                <td><strong>{m.label}</strong>{m.serial ? <div className="muted small-up">nº {m.serial}</div> : null}{m.notes ? <div className="muted small-up">{m.notes}</div> : null}</td>
                <td>{cardOperatorLabel(m.operator)}</td>
                <td>{m.accepts_credit ? bpToPercent(m.credit_bp) : <span className="muted">não aceita</span>}</td>
                <td>{m.accepts_debit ? bpToPercent(m.debit_bp) : <span className="muted">não aceita</span>}</td>
                <td>{m.accepts_pix ? bpToPercent(m.pix_bp) : <span className="muted">não aceita</span>}</td>
                <td>{!m.active ? <span className="tag plain">Desligada</span> : m.is_default ? <span className="tag" data-tone="ok">Padrão</span> : <span className="tag plain">Ligada</span>}</td>
                <td><button className="btn sm" disabled={busy} onClick={() => edit(m)}>Editar</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {activeMachines.length > 0 ? (
          <p className="muted small-up">
            No app, o cliente escolhe: {CARD_KINDS.filter(([k]) => activeMachines.some((m) => (k === "credito" ? m.accepts_credit : k === "debito" ? m.accepts_debit : m.accepts_pix))).map(([, l]) => l).join(", ")}.
          </p>
        ) : null}
      </section>

      <section className="card stack">
        <h2 className="h2">Com quem fica o dinheiro da entrega</h2>
        <p className="muted small-up">
          Vale para o dinheiro e a maquininha recebidos pelo entregador do app. <strong>Fica com a loja</strong>: o entregador deixa o dinheiro
          na loja (ou paga a loja na coleta) e a loja paga a comissão no repasse. <strong>Fica com o franqueado</strong>: o dinheiro vem para a
          central e a loja recebe a parte dela no repasse, igual ao pagamento online. Retirada no balcão e motoboy da própria loja ficam sempre com a loja.
          A troca vale para os pedidos novos. {admin ? "" : "Só o franqueado altera."}
        </p>
        {admin && data.stores.length > 1 ? (
          <div className="row-left">
            <span className="muted small-up">Para todas as lojas:</span>
            <button className="btn sm" disabled={busy} onClick={() => setAll("cash", "loja")}>Dinheiro com a loja</button>
            <button className="btn sm" disabled={busy} onClick={() => setAll("cash", "operacao")}>Dinheiro com o franqueado</button>
            <button className="btn sm" disabled={busy} onClick={() => setAll("card", "loja")}>Maquininha com a loja</button>
            <button className="btn sm" disabled={busy} onClick={() => setAll("card", "operacao")}>Maquininha com o franqueado</button>
          </div>
        ) : null}
        <table className="table">
          <thead><tr><th>Loja</th><th>Dinheiro em espécie</th><th>Maquininha</th></tr></thead>
          <tbody>
            {data.stores.length === 0 ? <tr><td colSpan={3} className="muted td-empty">Nenhuma loja na cidade.</td></tr> : null}
            {data.stores.map((s) => (
              <tr key={s.id}>
                <td><strong>{s.name}</strong></td>
                <td>
                  <select className="input" disabled={!admin || busy} value={s.cash_held_by} aria-label={`Dinheiro de ${s.name}`} onChange={(e) => void setHolder(s, "cash_held_by", e.target.value as Holder)}>
                    {Object.entries(HOLDER_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                  {!s.accepts_cash ? <div className="muted small-up">a loja não aceita dinheiro</div> : null}
                </td>
                <td>
                  <select className="input" disabled={!admin || busy} value={s.card_held_by} aria-label={`Maquininha de ${s.name}`} onChange={(e) => void setHolder(s, "card_held_by", e.target.value as Holder)}>
                    {Object.entries(HOLDER_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                  {!s.accepts_card ? <div className="muted small-up">a loja não aceita maquininha</div> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card stack">
        <div className="row">
          <h2 className="h2">Resumo de {ddmm(from)} a {ddmm(to)}</h2>
          <div className="row gap-4">
            <input className="input" type="date" value={from} max={to} aria-label="De" onChange={(e) => e.target.value && setFrom(e.target.value)} />
            <input className="input" type="date" value={to} min={from} max={today} aria-label="Até" onChange={(e) => e.target.value && setTo(e.target.value)} />
          </div>
        </div>
        <p className="muted small-up">Pedidos entregues no período e pagos na entrega ao entregador do app. Até 62 dias.</p>
        <div className="kpis">
          <div className="card kpi"><p>Maquininha do franqueado</p><strong>{brl(summary.card_cents)}</strong><p>{summary.card_orders} {summary.card_orders === 1 ? "pedido" : "pedidos"}</p></div>
          <div className="card kpi"><p>Taxa estimada</p><strong>{brl(summary.fee_cents)}</strong><p>{machine ? `pela ${machine.label}` : "cadastre uma maquininha"}</p></div>
          <div className="card kpi"><p>Dinheiro com o franqueado</p><strong>{brl(summary.cash_cents)}</strong><p>{summary.cash_orders} {summary.cash_orders === 1 ? "pedido" : "pedidos"} · confira no Caixa</p></div>
          <div className="card kpi"><p>Ficou com as lojas</p><strong>{brl(summary.store_card_cents + summary.store_cash_cents)}</strong><p>maquininha {brl(summary.store_card_cents)} · dinheiro {brl(summary.store_cash_cents)}</p></div>
        </div>
        {summary.by_kind.length > 0 ? (
          <table className="table">
            <thead><tr><th>Forma na maquininha do franqueado</th><th>Pedidos</th><th>Valor</th><th>Taxa estimada</th></tr></thead>
            <tbody>
              {summary.by_kind.map((k) => (
                <tr key={k.kind ?? "sem"}>
                  <td>{cardKindLabel(k.kind) ?? "Sem forma escolhida (conta como crédito)"}</td>
                  <td>{k.orders}</td>
                  <td className="price">{brl(k.total_cents)}</td>
                  <td className="price">{brl(k.fee_cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </section>

      {form ? (
        <Drawer onClose={() => setForm(null)}>
          <h2 className="h2">{form.id ? "Editar maquininha" : "Nova maquininha"}</h2>
          <div className="fields-2">
            <label className="field">Operadora
              <select value={form.operator} onChange={(e) => setForm({ ...form, operator: e.target.value })}>
                {CARD_OPERATORS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            <label className="field">Nome para você reconhecer
              <input value={form.label} maxLength={60} placeholder="Ex.: Stone do Gabriel" onChange={(e) => setForm({ ...form, label: e.target.value })} />
            </label>
          </div>
          <label className="field">Número de série (opcional)
            <input value={form.serial} maxLength={60} onChange={(e) => setForm({ ...form, serial: e.target.value })} />
          </label>
          <p className="muted small-up">Formas que esta maquininha aceita e a taxa de cada uma (%):</p>
          {([["accepts_credit", "credit", "Crédito à vista"], ["accepts_debit", "debit", "Débito"], ["accepts_pix", "pix", "Pix na maquininha"]] as const).map(([flag, rate, label]) => (
            <div key={flag} className="row gap-8">
              <label className="check" style={{ minWidth: 170 }}>
                <input type="checkbox" checked={form[flag]} onChange={(e) => setForm({ ...form, [flag]: e.target.checked })} /> {label}
              </label>
              <span className="input-wrap">
                <input className="input" inputMode="decimal" disabled={!form[flag]} value={form[rate]} placeholder="0,00" aria-label={`Taxa do ${label} (%)`}
                  onChange={(e) => setForm({ ...form, [rate]: e.target.value })} /> %
              </span>
            </div>
          ))}
          <label className="field">Observação (opcional)
            <textarea value={form.notes} maxLength={300} rows={2} placeholder="Ex.: fica com o entregador da noite" onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </label>
          <label className="check"><input type="checkbox" checked={form.is_default} disabled={!form.active} onChange={(e) => setForm({ ...form, is_default: e.target.checked })} /> Maquininha padrão (usada para estimar as taxas)</label>
          <label className="check"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Ligada</label>
          {error ? <p className="error">{error}</p> : null}
          <div className="row">
            <button className="btn primary" disabled={busy || form.label.trim().length < 1} onClick={saveMachine}>Salvar</button>
            {form.id ? (
              <button className="btn danger" disabled={busy} onClick={async () => {
                if (!(await askConfirm("Apagar esta maquininha? Os pedidos já feitos não mudam.", { ok: "Apagar", danger: true }))) return;
                if (await run(() => getSupabase().rpc("city_remove_card_machine", { machine: form.id! }), "Maquininha apagada.")) setForm(null);
              }}>Apagar</button>
            ) : null}
          </div>
        </Drawer>
      ) : null}
    </>
  );
}
