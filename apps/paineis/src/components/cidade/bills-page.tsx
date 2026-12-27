"use client";

// Contas a pagar da operação da cidade (lote 10, vindo do MD Financeiro): contas do mês com repetição
// mensal, calendário, cartões de vencidas/hoje/7 dias e soma por tipo e por conta de origem.
// Só o franqueado vê: é o dinheiro da operação dele.
import { Loading } from "@/components/ui";
import {
  BILL_CATEGORIES, BILL_SOURCES, billCategoryLabel, billSourceLabel, billState, billSummary, billTotals, monthGrid, parseBRL,
  shiftMonth, todayInSaoPaulo, type Bill, type BillState,
} from "@app/shared";
import { useEffect, useMemo, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { Drawer } from "../loja/product-editor";
import { brl, useCity } from "./city-context";
import { askConfirm, askChoice } from "@/lib/ask";
import { Ico } from "@/components/viz";

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const monthName = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} de ${m.slice(0, 4)}`;
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const STATE: Record<BillState, { label: string; cls: string }> = {
  paga: { label: "Paga", cls: "pay-paid" },
  vencida: { label: "Vencida", cls: "pay-due" },
  hoje: { label: "Vence hoje", cls: "pay-due" },
  semana: { label: "Nos próximos 7 dias", cls: "" },
  futura: { label: "A pagar", cls: "" },
  cancelada: { label: "Cancelada", cls: "" },
};
type Form = { id: string | null; description: string; category: string; source: string; amount: string; due_date: string; repeat_monthly: boolean; note: string };
const EMPTY: Form = { id: null, description: "", category: "outros", source: "banco", amount: "", due_date: "", repeat_monthly: false, note: "" };

export function BillsPage() {
  const { city, isAdmin } = useCity();
  const today = todayInSaoPaulo();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [bills, setBills] = useState<Bill[] | null>(null);
  const [version, setVersion] = useState(0);
  const [form, setForm] = useState<Form | null>(null);
  const [view, setView] = useState<"lista" | "calendario">("lista");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    // O mês escolhido e tudo o que está em aberto de antes (vencidas continuam aparecendo)
    const end = shiftMonth(month, 1) + "-01";
    getSupabase().from("city_bills").select("id, description, category, source, amount_cents, due_date, repeat_monthly, note, paid_at, canceled_at")
      .eq("city_id", city.id).lt("due_date", end).or(`due_date.gte.${month}-01,and(paid_at.is.null,canceled_at.is.null)`)
      .order("due_date").limit(500)
      .then(({ data, error: err }) => {
        if (!active) return;
        if (err) setError(err.message);
        setBills((data ?? []) as Bill[]);
      });
    return () => { active = false; };
  }, [city.id, month, version, isAdmin]);

  const summary = useMemo(() => billSummary(bills ?? [], today, month), [bills, today, month]);
  const bySource = useMemo(() => billTotals(bills ?? [], month, "source"), [bills, month]);
  const byCategory = useMemo(() => billTotals(bills ?? [], month, "category"), [bills, month]);

  if (!isAdmin) return <><h1 className="h1">Contas a pagar</h1><p className="muted">Só o franqueado da cidade vê as contas da operação.</p></>;
  if (!bills) return error ? <p className="error">{error}</p> : <Loading kind="page" label="Carregando as contas…" />;

  const visible = bills.filter((b) => !b.canceled_at);
  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(true);
    setError(null);
    const { error: err } = await fn();
    setBusy(false);
    if (err) setError(err.message);
    else setVersion((v) => v + 1);
    return !err;
  };
  const save = async () => {
    if (!form) return;
    let cents: number;
    try { cents = parseBRL(form.amount); } catch { return setError("Valor inválido. Exemplo: 150,00"); }
    const ok = await run(() => getSupabase().rpc("city_save_bill", {
      city: city.id, bill_id: form.id as string, description: form.description, category: form.category, source: form.source,
      amount_cents: cents, due_date: form.due_date, repeat_monthly: form.repeat_monthly, note: form.note,
    }));
    if (ok) setForm(null);
  };
  const edit = (b: Bill) => setForm({
    id: b.id, description: b.description, category: b.category, source: b.source, amount: (b.amount_cents / 100).toFixed(2).replace(".", ","),
    due_date: b.due_date, repeat_monthly: b.repeat_monthly, note: b.note ?? "",
  });

  return (
    <>
      <div className="row">
        <div>
          <p className="muted">
            <button className="linkbtn" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Mês anterior"><Ico name="voltar" size={16} /></button>{" "}
            {monthName(month)}{" "}
            <button className="linkbtn" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Próximo mês"><Ico name="avancar" size={16} /></button>
          </p>
          <h1 className="h1">Contas a pagar</h1>
        </div>
        <button className="btn primary" onClick={() => setForm({ ...EMPTY, due_date: today })}>+ Nova conta</button>
      </div>

      <div className="kpis">
        <div className="card kpi"><p>Vencidas</p><strong className={summary.overdue ? "error-text" : ""}>{brl(summary.overdueCents)}</strong><p>{summary.overdue} {summary.overdue === 1 ? "conta" : "contas"}</p></div>
        <div className="card kpi"><p>Vencem hoje</p><strong>{brl(summary.todayCents)}</strong><p>{summary.today} {summary.today === 1 ? "conta" : "contas"}</p></div>
        <div className="card kpi"><p>Próximos 7 dias</p><strong>{brl(summary.next7Cents)}</strong><p>{summary.next7} {summary.next7 === 1 ? "conta" : "contas"}</p></div>
        <div className="card kpi"><p>No mês: pago</p><strong>{brl(summary.paidMonthCents)}</strong><p>a pagar {brl(summary.openMonthCents)}</p></div>
      </div>
      {error ? <p className="error">{error}</p> : null}

      <div className="row">
        <div className="seg">
          <button className={view === "lista" ? "on" : ""} onClick={() => setView("lista")}>Lista</button>
          <button className={view === "calendario" ? "on" : ""} onClick={() => setView("calendario")}>Calendário</button>
        </div>
        <span className="muted small-up">Contas que se repetem ganham a do mês seguinte quando você marca como paga.</span>
      </div>

      {view === "lista" ? (
        <table className="table">
          <thead><tr><th>Vencimento</th><th>Conta</th><th>Tipo</th><th>Sai de</th><th>Valor</th><th>Situação</th><th>Ação</th></tr></thead>
          <tbody>
            {visible.length === 0 ? <tr><td colSpan={7} className="muted td-empty">Nenhuma conta neste mês. Use “+ Nova conta”.</td></tr> : null}
            {visible.map((b) => {
              const st = billState(b, today);
              return (
                <tr key={b.id}>
                  <td>{ddmm(b.due_date)}{b.due_date.slice(0, 7) !== month ? <div className="muted small-up">{monthName(b.due_date.slice(0, 7))}</div> : null}</td>
                  <td><strong>{b.description}</strong>{b.repeat_monthly ? <div className="muted small-up">todo mês</div> : null}{b.note ? <div className="muted small-up">{b.note}</div> : null}</td>
                  <td>{billCategoryLabel(b.category)}</td>
                  <td>{billSourceLabel(b.source)}</td>
                  <td className="price"><strong>{brl(b.amount_cents)}</strong></td>
                  <td><span className={`tag ${STATE[st].cls}`}>{STATE[st].label}</span></td>
                  <td>
                    {st === "paga" ? (
                      <button className="linkbtn small-up" disabled={busy} onClick={() => run(() => getSupabase().rpc("city_pay_bill", { bill_id: b.id, paid: false }))}>desfazer</button>
                    ) : (
                      <div className="row gap-4">
                        <button className="btn sm primary" disabled={busy} onClick={() => run(() => getSupabase().rpc("city_pay_bill", { bill_id: b.id, paid: true }))}>Paguei</button>
                        <button className="btn sm" disabled={busy} onClick={() => edit(b)}>Editar</button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <Calendar month={month} bills={visible} today={today} onPick={edit} />
      )}

      <div className="fields-2">
        <Totals title="Por conta de origem" rows={bySource} />
        <Totals title="Por tipo de conta" rows={byCategory} />
      </div>

      {form ? (
        <Drawer onClose={() => setForm(null)}>
          <h2 className="h2">{form.id ? "Editar conta" : "Nova conta"}</h2>
          <label className="field">Descrição
            <input value={form.description} maxLength={120} placeholder="Ex.: Aluguel da sala" onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </label>
          <div className="fields-2">
            <label className="field">Valor (R$)
              <input value={form.amount} inputMode="decimal" placeholder="150,00" onChange={(e) => setForm({ ...form, amount: e.target.value })} />
            </label>
            <label className="field">Vencimento
              <input type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} />
            </label>
          </div>
          <div className="fields-2">
            <label className="field">Tipo
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {BILL_CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            <label className="field">Sai de qual conta
              <select value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })}>
                {BILL_SOURCES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
          </div>
          <label className="check"><input type="checkbox" checked={form.repeat_monthly} onChange={(e) => setForm({ ...form, repeat_monthly: e.target.checked })} /> Repete todo mês no mesmo dia</label>
          <label className="field">Observação (opcional)
            <textarea value={form.note} maxLength={300} rows={2} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </label>
          {error ? <p className="error">{error}</p> : null}
          <div className="row">
            <button className="btn primary" disabled={busy || form.description.trim().length < 2 || !form.amount || !form.due_date} onClick={save}>Salvar</button>
            {form.id ? (
              <button className="btn danger" disabled={busy} onClick={async () => {
                let stop = false;
                if (form.repeat_monthly) {
                  const r = await askChoice("Esta conta se repete todo mês. Cancelar só a deste mês ou parar de repetir nos próximos também?", { title: "Cancelar esta conta", ok: "Parar de repetir", cancel: "Só este mês", danger: true });
                  if (r === null) return;
                  stop = r === "ok";
                } else if (!(await askConfirm("A conta sai da lista deste mês.", { title: "Cancelar esta conta?", ok: "Cancelar conta", cancel: "Voltar", danger: true }))) return;
                if (await run(() => getSupabase().rpc("city_cancel_bill", { bill_id: form.id!, stop_repeating: stop }))) setForm(null);
              }}>Cancelar esta conta</button>
            ) : null}
          </div>
        </Drawer>
      ) : null}
    </>
  );
}

function Calendar({ month, bills, today, onPick }: { month: string; bills: Bill[]; today: string; onPick: (b: Bill) => void }) {
  const weeks = monthGrid(month);
  return (
    <div className="card bills-cal" role="table" aria-label={`Calendário de ${monthName(month)}`}>
      {["dom", "seg", "ter", "qua", "qui", "sex", "sáb"].map((d) => <div key={d} className="muted small-up cal-head" role="columnheader">{d}</div>)}
      {weeks.flat().map((day, i) => (
        <div key={day ?? `v${i}`} className={`cal-day${day === today ? " today" : ""}${day ? "" : " empty"}`} role="cell">
          {day ? <span className="cal-num">{Number(day.slice(8))}</span> : null}
          {day ? bills.filter((b) => b.due_date === day).map((b) => {
            const st = billState(b, today);
            return (
              <button key={b.id} className={`cal-bill ${STATE[st].cls}`} onClick={() => onPick(b)} title={`${b.description} · ${brl(b.amount_cents)}`}>
                {b.description} · {brl(b.amount_cents)}
              </button>
            );
          }) : null}
        </div>
      ))}
    </div>
  );
}

function Totals({ title, rows }: { title: string; rows: ReturnType<typeof billTotals> }) {
  return (
    <div className="card">
      <h2 className="h2">{title}</h2>
      {rows.length === 0 ? <p className="muted">Nada neste mês.</p> : (
        <table className="table">
          <thead><tr><th></th><th>Pago</th><th>A pagar</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.key}><td>{r.label}</td><td className="price">{brl(r.paid)}</td><td className="price">{brl(r.open)}</td></tr>)}</tbody>
        </table>
      )}
    </div>
  );
}
