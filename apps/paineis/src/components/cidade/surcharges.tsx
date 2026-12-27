"use client";

// Bandeira 2: acréscimo na taxa de entrega por dia da semana e horário (até 3 faixas por dia).
import { Loading } from "@/components/ui";
import { WEEKDAYS_LONG, formatBRL } from "@app/shared";
import { useEffect, useState } from "react";
import { MoneyInput } from "@/components/loja/money-input";
import { getSupabase } from "@/lib/supabase";

type Row = { id: string; weekday: number; starts_at: string; ends_at: string; extra_cents: number; active: boolean };

export function Surcharges({ cityId, isAdmin }: { cityId: string; isAdmin: boolean }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [version, setVersion] = useState(0);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [form, setForm] = useState<{ days: number[]; from: string; to: string; extra: number | null }>({ days: [], from: "18:00", to: "23:00", extra: null });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    getSupabase().from("delivery_surcharges").select("id, weekday, starts_at, ends_at, extra_cents, active").eq("city_id", cityId)
      .order("weekday").order("starts_at").then(({ data }) => { if (active) setRows((data ?? []) as Row[]); });
    return () => { active = false; };
  }, [cityId, version]);

  const done = (error: { message: string } | null, okText: string) => {
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: okText });
    setVersion((v) => v + 1);
  };
  const toggleDay = (d: number) => setForm((f) => ({ ...f, days: f.days.includes(d) ? f.days.filter((x) => x !== d) : [...f.days, d] }));
  const add = async () => {
    if (form.days.length === 0 || !form.from || !form.to || form.from === form.to || !form.extra) return;
    setBusy(true);
    const { error } = await getSupabase().from("delivery_surcharges").insert(
      form.days.map((weekday) => ({ city_id: cityId, weekday, starts_at: form.from, ends_at: form.to, extra_cents: form.extra! })));
    setBusy(false);
    if (!error) setForm({ ...form, days: [], extra: null });
    done(error, "Acréscimo adicionado.");
  };
  const setActive = async (r: Row, active: boolean) => done((await getSupabase().from("delivery_surcharges").update({ active }).eq("id", r.id)).error, active ? "Faixa ligada." : "Faixa desligada.");
  const remove = async (r: Row) => done((await getSupabase().from("delivery_surcharges").delete().eq("id", r.id)).error, "Faixa removida.");

  if (!rows) return <Loading kind="table" />;
  const ready = form.days.length > 0 && Boolean(form.from && form.to) && form.from !== form.to && Boolean(form.extra);
  return (
    <section className="card stack">
      <div>
        <h2>Acréscimo por horário (Bandeira 2)</h2>
        <p className="muted">Nos dias e horários abaixo, a taxa de entrega do bairro fica mais cara pelo valor do acréscimo. Cada dia aceita até 3 faixas. Se a faixa termina depois da meia-noite, coloque a hora de terminar menor que a de começar. O cliente vê a taxa já com o acréscimo antes de pagar. O acréscimo vai inteiro para o entregador que faz a entrega.</p>
      </div>
      {msg ? <p className={msg.ok ? "ok-msg" : "error"}>{msg.text}</p> : null}
      {rows.length === 0 ? <p className="muted empty-note">Nenhuma faixa cadastrada: a taxa de entrega é a mesma o dia todo.</p> : (
        <table className="table">
          <thead><tr><th>Dia</th><th>Horário</th><th>Acréscimo</th><th>Situação</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td><strong>{WEEKDAYS_LONG[r.weekday]}</strong></td>
                <td>{r.starts_at.slice(0, 5)} às {r.ends_at.slice(0, 5)}{r.ends_at < r.starts_at ? " (do dia seguinte)" : ""}</td>
                <td>+ {formatBRL(r.extra_cents)}</td>
                <td><label className="check"><input type="checkbox" disabled={!isAdmin} checked={r.active} onChange={(e) => setActive(r, e.target.checked)} aria-label={`Faixa de ${WEEKDAYS_LONG[r.weekday]} ${r.starts_at.slice(0, 5)}`} />{r.active ? "Ligada" : "Desligada"}</label></td>
                <td>{isAdmin ? <button className="linkbtn small-up" onClick={() => remove(r)}>tirar</button> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {isAdmin ? (
        <div className="stack">
          <strong>Nova faixa</strong>
          <div className="quick" role="group" aria-label="Dias da semana">
            {WEEKDAYS_LONG.map((name, d) => (
              <button key={name} type="button" className={`chip${form.days.includes(d) ? " on" : ""}`} aria-pressed={form.days.includes(d)} onClick={() => toggleDay(d)}>{name}</button>
            ))}
          </div>
          <div className="fields-2">
            <label className="field">Das<input className="input" type="time" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} aria-label="Começa às" /></label>
            <label className="field">Até<input className="input" type="time" value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} aria-label="Termina às" /></label>
          </div>
          <div className="field">Acréscimo na entrega (R$)<span className="input-wrap"><MoneyInput value={form.extra} onChange={(v) => setForm({ ...form, extra: v })} live label="Valor do acréscimo" /></span></div>
          <div><button className="btn primary" disabled={!ready || busy} onClick={add}>Adicionar faixa</button></div>
        </div>
      ) : null}
    </section>
  );
}
