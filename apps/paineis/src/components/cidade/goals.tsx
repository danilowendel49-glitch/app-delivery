"use client";

// Metas dos entregadores: "10 entregas hoje = + R$ 20". O entregador vê na aba Metas do app e o bônus
// cai sozinho na carteira dele quando bate a meta. É só prêmio: quem não bate a meta não perde nada.
import { formatBRL } from "@app/shared";
import { useEffect, useState } from "react";
import { MoneyInput } from "@/components/loja/money-input";
import { getSupabase } from "@/lib/supabase";
import { useCity } from "./city-context";

type Goal = { id: string; title: string; period: "dia" | "semana"; target: number; bonus_cents: number; weekdays: number[] | null; until_time: string | null; active: boolean };
const DAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const EMPTY = { period: "dia" as "dia" | "semana", target: "10", bonus: 2000 as number | null, days: [] as number[], until: "" };

export function goalTitle(period: "dia" | "semana", target: number) {
  return `${target} ${target === 1 ? "entrega" : "entregas"} ${period === "dia" ? "no dia" : "na semana"}`;
}

export function Goals() {
  const { city, isAdmin } = useCity();
  const [list, setList] = useState<Goal[] | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    getSupabase().from("partner_goals").select("id, title, period, target, bonus_cents, weekdays, until_time, active")
      .eq("city_id", city.id).order("period").order("target").then(({ data, error }) => {
        if (!active) return;
        if (error) setMsg({ ok: false, text: error.message });
        setList((data ?? []) as Goal[]);
      });
    return () => { active = false; };
  }, [city.id, version]);

  const done = (error: { message: string } | null, text: string) => {
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text });
    setVersion((v) => v + 1);
  };
  const add = async () => {
    const target = Number(form.target);
    if (!Number.isInteger(target) || target < 1) return setMsg({ ok: false, text: "Informe quantas entregas valem a meta." });
    if (!form.bonus || form.bonus < 1) return setMsg({ ok: false, text: "Informe o valor do bônus." });
    const { error } = await getSupabase().from("partner_goals").insert({
      city_id: city.id, title: goalTitle(form.period, target), period: form.period, target, bonus_cents: form.bonus,
      weekdays: form.period === "dia" && form.days.length > 0 ? form.days : null,
      until_time: form.period === "dia" && form.until ? form.until : null,
    });
    if (!error) setForm(EMPTY);
    done(error, "Meta criada. Os entregadores já veem na aba Metas do app.");
  };
  const toggle = async (g: Goal) => done((await getSupabase().from("partner_goals").update({ active: !g.active }).eq("id", g.id)).error, g.active ? "Meta pausada." : "Meta ligada de novo.");
  const remove = async (g: Goal) => done((await getSupabase().from("partner_goals").delete().eq("id", g.id)).error, "Meta apagada.");

  return (
    <section className="card stack" style={{ marginTop: 16 }} aria-label="Metas dos entregadores">
      <div>
        <strong>Metas dos entregadores</strong>
        <div className="muted small-up">Quem bate a meta ganha o bônus na carteira, pago pela operação. Quem não bate não perde nada. O entregador acompanha na aba Metas do app.</div>
      </div>
      {msg ? <p className={msg.ok ? "ok-msg" : "error"}>{msg.text}</p> : null}
      {isAdmin ? (
        <div className="row-left">
          <label className="stack">Período
            <select className="input" aria-label="Período da meta" value={form.period} onChange={(e) => setForm({ ...form, period: e.target.value as "dia" | "semana" })}>
              <option value="dia">No dia</option><option value="semana">Na semana</option>
            </select></label>
          <label className="stack">Entregas<input className="input" inputMode="numeric" aria-label="Entregas da meta" style={{ width: 90 }} value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })} /></label>
          <div className="stack">Bônus (R$)<span className="input-wrap" style={{ width: 110 }}><MoneyInput value={form.bonus} onChange={(v) => setForm({ ...form, bonus: v })} label="Bônus da meta" /></span></div>
          {form.period === "dia" ? (
            <>
              <label className="stack">Só conta até (opcional)<input className="input" type="time" aria-label="Só conta até" value={form.until} onChange={(e) => setForm({ ...form, until: e.target.value })} /></label>
              <div className="stack">Dias (em branco = todo dia)
                <div className="row-left">
                  {DAYS.map((d, n) => (
                    <label key={d} className="check"><input type="checkbox" checked={form.days.includes(n)}
                      onChange={(e) => setForm({ ...form, days: e.target.checked ? [...form.days, n].sort() : form.days.filter((x) => x !== n) })} />{d}</label>
                  ))}
                </div>
              </div>
            </>
          ) : null}
          <button className="btn primary" onClick={() => void add()}>Criar meta</button>
        </div>
      ) : <p className="muted small-up">Só o franqueado cria e altera metas.</p>}
      <table className="table" aria-label="Metas criadas">
        <thead><tr><th>Meta</th><th>Bônus</th><th>Quando vale</th><th>Situação</th><th /></tr></thead>
        <tbody>
          {!list ? <tr><td colSpan={5} className="muted">Carregando…</td></tr> : list.length === 0 ? <tr><td colSpan={5} className="muted">Nenhuma meta criada. A aba Metas do app do entregador fica vazia.</td></tr> : null}
          {(list ?? []).map((g) => (
            <tr key={g.id}>
              <td><strong>{g.title}</strong></td>
              <td>{formatBRL(g.bonus_cents)}</td>
              <td>{g.period === "semana" ? "Segunda a domingo" : `${g.weekdays?.length ? g.weekdays.map((d) => DAYS[d]).join(", ") : "Todo dia"}${g.until_time ? ` · até ${g.until_time.slice(0, 5)}` : ""}`}</td>
              <td>{g.active ? <span className="sla ok">valendo</span> : <span className="sla warn">pausada</span>}</td>
              <td>{isAdmin ? <span className="row-left"><button className="btn sm" onClick={() => void toggle(g)}>{g.active ? "Pausar" : "Ligar"}</button><button className="btn sm" onClick={() => void remove(g)}>Apagar</button></span> : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
