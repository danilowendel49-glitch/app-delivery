"use client";

// Escala de entregadores: a cidade abre vagas por dia e horário; o entregador escolhe no app e confirma
// até 2 horas antes. No horário de um turno, a oferta automática só vai para quem está confirmado.
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { useCity } from "./city-context";

type Person = { partner_id: string; name: string; status: string };
type Shift = { id: string; starts_at: string; ends_at: string; capacity: number; note: string | null; taken: number; confirmed: number; people: Person[] };
const TZ = "America/Sao_Paulo";
const STATUS: Record<string, { label: string; cls: string }> = {
  confirmado: { label: "confirmado", cls: "sla ok" },
  reservado: { label: "falta confirmar", cls: "sla warn" },
  liberado: { label: "não confirmou", cls: "sla late" },
  cancelado: { label: "desistiu", cls: "sla" },
};
const spDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });
const hour = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const dayLabel = (iso: string) => {
  const text = new Date(iso).toLocaleDateString("pt-BR", { timeZone: TZ, weekday: "long", day: "2-digit", month: "2-digit" });
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const addDays = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** Hora de Brasília (sem horário de verão) para o instante certo. */
const at = (day: string, time: string) => new Date(`${day}T${time}:00-03:00`);

export function ShiftsPage() {
  const { city } = useCity();
  const [from, setFrom] = useState(() => spDay(new Date()));
  const [rows, setRows] = useState<Shift[] | null>(null);
  const [form, setForm] = useState({ day: spDay(new Date()), start: "18:00", end: "23:00", capacity: "3", repeat: "1" });
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_shifts", { city: city.id, from_day: from, days: 7 }).then(({ data, error: err }) => {
      if (!active) return;
      if (err) setError(err.message); else setRows((data ?? []) as unknown as Shift[]);
    });
    return () => { active = false; };
  }, [city.id, from, version]);

  const add = async () => {
    setOk(null);
    const capacity = Number(form.capacity);
    const repeat = Math.min(Math.max(Number(form.repeat) || 1, 1), 14);
    if (!form.day || !form.start || !form.end) return setError("Preencha o dia e os horários.");
    if (!Number.isInteger(capacity) || capacity < 1) return setError("Informe quantos entregadores o turno precisa.");
    const list = Array.from({ length: repeat }, (_, n) => {
      const day = addDays(form.day, n);
      const start = at(day, form.start);
      // terminar "antes" de começar quer dizer que o turno vira a noite
      const end = form.end > form.start ? at(day, form.end) : at(addDays(day, 1), form.end);
      return { city_id: city.id, starts_at: start.toISOString(), ends_at: end.toISOString(), capacity };
    });
    const { error: err } = await getSupabase().from("shift_slots").insert(list);
    if (err) return setError(err.code === "23505" ? "Já existe um turno nesse dia e horário." : err.message);
    setError(null);
    setOk(repeat > 1 ? `${repeat} turnos criados.` : "Turno criado.");
    setVersion((v) => v + 1);
  };
  const setCapacity = async (s: Shift, capacity: number) => {
    if (!Number.isInteger(capacity) || capacity < 1 || capacity === s.capacity) return;
    const { error: err } = await getSupabase().from("shift_slots").update({ capacity }).eq("id", s.id);
    setError(err ? err.message : null);
    setVersion((v) => v + 1);
  };
  const remove = async (s: Shift) => {
    const { error: err } = await getSupabase().from("shift_slots").delete().eq("id", s.id);
    setError(err ? err.message : null);
    setVersion((v) => v + 1);
  };

  return (
    <>
      <div className="row">
        <div><p className="muted">{city.name} · quantos entregadores a cidade precisa em cada horário</p><h1 className="h1">Escala</h1></div>
        <div className="row-left">
          <button className="btn" onClick={() => setFrom(addDays(from, -7))}>Semana anterior</button>
          <button className="btn" onClick={() => setFrom(spDay(new Date()))}>Hoje</button>
          <button className="btn" onClick={() => setFrom(addDays(from, 7))}>Próxima semana</button>
        </div>
      </div>
      <div className="tip">
        <strong>Como funciona</strong>
        <span>Você abre as vagas, o entregador escolhe os turnos no app e confirma até 2 horas antes de começar. Quem não confirma perde a vaga e ela abre para outro. No horário de um turno, a oferta automática de pedidos só vai para quem está confirmado nele. Horário sem turno continua livre para qualquer entregador online, e a central sempre pode passar um pedido na mão.</span>
      </div>
      <section className="card stack">
        <strong>Abrir turno</strong>
        <div className="row-left">
          <label className="stack">Dia<input className="input" type="date" aria-label="Dia do turno" value={form.day} onChange={(e) => setForm({ ...form, day: e.target.value })} /></label>
          <label className="stack">Começa<input className="input" type="time" aria-label="Começa" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} /></label>
          <label className="stack">Termina<input className="input" type="time" aria-label="Termina" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} /></label>
          <label className="stack">Entregadores<input className="input" inputMode="numeric" aria-label="Entregadores" style={{ width: 110 }} value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} /></label>
          <label className="stack">Repetir por (dias)<input className="input" inputMode="numeric" aria-label="Repetir por dias" style={{ width: 110 }} value={form.repeat} onChange={(e) => setForm({ ...form, repeat: e.target.value })} /></label>
          <button className="btn primary" onClick={() => void add()}>Abrir turno</button>
        </div>
        {ok ? <span className="ok-msg">{ok}</span> : null}
        {error ? <p className="error">{error}</p> : null}
      </section>
      {!rows ? <p className="muted">Carregando…</p> : (
        <table className="table" style={{ marginTop: 16 }} aria-label="Turnos da semana">
          <thead><tr><th>Dia</th><th>Horário</th><th>Vagas</th><th>Preenchidas</th><th>Confirmados</th><th>Entregadores</th><th /></tr></thead>
          <tbody>
            {rows.length === 0 ? <tr><td colSpan={7} className="muted">Nenhum turno de {from.split("-").reverse().join("/")} a {addDays(from, 6).split("-").reverse().join("/")}. Sem turno, qualquer entregador online recebe pedido.</td></tr> : null}
            {rows.map((s, n) => {
              const day = dayLabel(s.starts_at);
              const show = n === 0 || dayLabel(rows[n - 1]!.starts_at) !== day;
              const missing = s.capacity - s.confirmed;
              return (
                <tr key={s.id}>
                  <td>{show ? <strong>{day}</strong> : null}</td>
                  <td>{hour(s.starts_at)} às {hour(s.ends_at)}</td>
                  <td><input className="input" style={{ width: 70 }} inputMode="numeric" aria-label={`Vagas de ${day} ${hour(s.starts_at)}`} defaultValue={s.capacity} key={`${s.id}-${s.capacity}`}
                    onBlur={(e) => void setCapacity(s, Number(e.target.value))} /></td>
                  <td>{s.taken} de {s.capacity}</td>
                  <td>{s.confirmed}{missing > 0 ? <span className="sla warn" style={{ marginLeft: 8 }}>faltam {missing}</span> : <span className="sla ok" style={{ marginLeft: 8 }}>completo</span>}</td>
                  <td>{s.people.length === 0 ? <span className="muted">Ninguém escolheu ainda</span> : s.people.map((p) => (
                    <div key={p.partner_id}>{p.name} <span className={STATUS[p.status]?.cls ?? "sla"}>{STATUS[p.status]?.label ?? p.status}</span></div>
                  ))}</td>
                  <td><button className="linkbtn" onClick={() => void remove(s)}>Excluir</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}
