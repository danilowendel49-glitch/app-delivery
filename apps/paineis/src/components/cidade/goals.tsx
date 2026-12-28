"use client";

// Metas dos entregadores: "10 entregas hoje = + R$ 20". O entregador vê na aba Metas do app e o bônus
// cai sozinho na carteira dele quando bate a meta. É só prêmio: quem não bate a meta não perde nada.
// Três tipos: por entregas, por valor ganho com entregas e por entregas dentro de um horário de pico.
// Os dois últimos (regra aprovada pelo Danilo em 28/12) têm teto de R$ 100,00 e nascem desligados.
import { formatBRL } from "@app/shared";
import { useEffect, useState } from "react";
import { MoneyInput } from "@/components/loja/money-input";
import { getSupabase } from "@/lib/supabase";
import { useCity } from "./city-context";

type Kind = "entregas" | "ganhos" | "pico";
const BONUS_CAP = 10000;
type Goal = { id: string; title: string; kind: Kind; from_time: string | null; period: "dia" | "semana"; target: number; bonus_cents: number; weekdays: number[] | null; until_time: string | null; active: boolean };
const DAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const EMPTY = { kind: "entregas" as Kind, period: "dia" as "dia" | "semana", target: "10", value: 10000 as number | null, bonus: 2000 as number | null, days: [] as number[], from: "", until: "" };

const shortHour = (t: string) => t.slice(0, 5).replace(":00", "h");

export function goalTitle(period: "dia" | "semana", target: number, kind: Kind = "entregas", from = "", until = "") {
  if (kind === "ganhos") return `${formatBRL(target)} em entregas ${period === "dia" ? "no dia" : "na semana"}`;
  if (kind === "pico") return `${target} ${target === 1 ? "entrega" : "entregas"} das ${shortHour(from)} às ${shortHour(until)}`;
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
    getSupabase().from("partner_goals").select("id, title, kind, from_time, period, target, bonus_cents, weekdays, until_time, active")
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
    const { kind } = form;
    const period = kind === "pico" ? "dia" : form.period;
    const target = kind === "ganhos" ? (form.value ?? 0) : Number(form.target);
    if (kind === "ganhos" && target < 1000) return setMsg({ ok: false, text: "O valor da meta precisa ser de pelo menos R$ 10,00." });
    if (kind !== "ganhos" && (!Number.isInteger(target) || target < 1)) return setMsg({ ok: false, text: "Informe quantas entregas valem a meta." });
    if (!form.bonus || form.bonus < 1) return setMsg({ ok: false, text: "Informe o valor do bônus." });
    if (kind !== "entregas" && form.bonus > BONUS_CAP) return setMsg({ ok: false, text: `Neste tipo de meta o bônus vai até ${formatBRL(BONUS_CAP)}.` });
    if (kind === "pico" && (!form.from || !form.until || form.from >= form.until)) return setMsg({ ok: false, text: "Informe o começo e o fim do horário de pico." });
    const { error } = await getSupabase().from("partner_goals").insert({
      city_id: city.id, title: goalTitle(period, target, kind, form.from, form.until), kind, period, target, bonus_cents: form.bonus,
      weekdays: period === "dia" && form.days.length > 0 ? form.days : null,
      from_time: kind === "pico" ? form.from : null,
      until_time: kind === "pico" ? form.until : kind === "entregas" && period === "dia" && form.until ? form.until : null,
    });
    if (!error) setForm(EMPTY);
    done(error, kind === "entregas" ? "Meta criada. Os entregadores já veem na aba Metas do app." : "Meta criada, ainda desligada. Clique em Ligar quando quiser que ela comece a valer.");
  };
  const toggle = async (g: Goal) => done((await getSupabase().from("partner_goals").update({ active: !g.active }).eq("id", g.id)).error, g.active ? "Meta pausada." : "Meta ligada de novo.");
  const remove = async (g: Goal) => done((await getSupabase().from("partner_goals").delete().eq("id", g.id)).error, "Meta apagada.");

  return (
    <section className="card stack mt-16" aria-label="Metas dos entregadores">
      <div>
        <strong>Metas dos entregadores</strong>
        <div className="muted small-up">Quem bate a meta ganha o bônus na carteira, pago pela operação. Quem não bate não perde nada. O entregador acompanha na aba Metas do app.</div>
      </div>
      {msg ? <p className={msg.ok ? "ok-msg" : "error"}>{msg.text}</p> : null}
      {isAdmin ? (
        <div className="row-left">
          <label className="stack">Tipo
            <select className="input" aria-label="Tipo da meta" value={form.kind} onChange={(e) => { setMsg(null); setForm({ ...form, kind: e.target.value as Kind, from: "", until: "" }); }}>
              <option value="entregas">Por entregas</option><option value="ganhos">Por valor ganho</option><option value="pico">Por horário de pico</option>
            </select></label>
          {form.kind !== "pico" ? (
            <label className="stack">Período
              <select className="input" aria-label="Período da meta" value={form.period} onChange={(e) => setForm({ ...form, period: e.target.value as "dia" | "semana" })}>
                <option value="dia">No dia</option><option value="semana">Na semana</option>
              </select></label>
          ) : null}
          {form.kind === "ganhos"
            ? <div className="stack">Ganhar em entregas (R$)<span className="input-wrap" style={{ width: 130 }}><MoneyInput value={form.value} onChange={(v) => setForm({ ...form, value: v })} label="Valor da meta" /></span></div>
            : <label className="stack">Entregas<input className="input" inputMode="numeric" aria-label="Entregas da meta" style={{ width: 90 }} value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })} /></label>}
          {form.kind === "pico" ? (
            <>
              <label className="stack">Das<input className="input" type="time" aria-label="Começo do horário" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} /></label>
              <label className="stack">Até<input className="input" type="time" aria-label="Fim do horário" value={form.until} onChange={(e) => setForm({ ...form, until: e.target.value })} /></label>
            </>
          ) : null}
          <div className="stack">Bônus (R$)<span className="input-wrap" style={{ width: 110 }}><MoneyInput value={form.bonus} onChange={(v) => setForm({ ...form, bonus: v })} label="Bônus da meta" /></span></div>
          {form.period === "dia" || form.kind === "pico" ? (
            <>
              {form.kind === "entregas" ? <label className="stack">Só conta até (opcional)<input className="input" type="time" aria-label="Só conta até" value={form.until} onChange={(e) => setForm({ ...form, until: e.target.value })} /></label> : null}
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
      {isAdmin && form.kind !== "entregas" ? (
        <p className="muted small-up">
          {form.kind === "ganhos"
            ? "Conta só o que o entregador ganhou com as entregas. Bônus, outras metas e gorjeta não entram na conta."
            : "Conta só as entregas concluídas dentro do horário marcado."}
          {` O bônus vai até ${formatBRL(BONUS_CAP)}, cai uma vez só por ${form.kind === "pico" || form.period === "dia" ? "dia" : "semana"} e a meta nasce desligada. Não muda quem recebe pedido primeiro.`}
        </p>
      ) : null}
      <table className="table" aria-label="Metas criadas">
        <thead><tr><th>Meta</th><th>Bônus</th><th>Quando vale</th><th>Situação</th><th /></tr></thead>
        <tbody>
          {!list ? <tr><td colSpan={5} className="muted td-loading">Carregando…</td></tr> : list.length === 0 ? <tr><td colSpan={5} className="muted td-empty">Nenhuma meta criada. A aba Metas do app do entregador fica vazia.</td></tr> : null}
          {(list ?? []).map((g) => (
            <tr key={g.id}>
              <td><strong>{g.title}</strong></td>
              <td>{formatBRL(g.bonus_cents)}</td>
              <td>{g.period === "semana" ? "Segunda a domingo" : `${g.weekdays?.length ? g.weekdays.map((d) => DAYS[d]).join(", ") : "Todo dia"}${g.kind === "pico" && g.from_time && g.until_time ? ` · das ${g.from_time.slice(0, 5)} às ${g.until_time.slice(0, 5)}` : g.until_time ? ` · até ${g.until_time.slice(0, 5)}` : ""}`}</td>
              <td>{g.active ? <span className="sla ok">valendo</span> : <span className="sla warn">desligada</span>}</td>
              <td>{isAdmin ? <span className="row-left"><button className="btn sm" onClick={() => void toggle(g)}>{g.active ? "Pausar" : "Ligar"}</button><button className="btn sm" onClick={() => void remove(g)}>Apagar</button></span> : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
