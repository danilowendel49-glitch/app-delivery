"use client";

// Horários de pico: a cidade avisa quando precisa de mais entregadores, pode pagar um bônus por entrega
// nesses horários e, se quiser, limitar quantos recebem pedido ao mesmo tempo (os outros esperam a vez).
import { everyWhileVisible } from "@/lib/poll";
import { Loading } from "@/components/ui";
import { useEffect, useState } from "react";
import { formatBRL } from "@app/shared";
import { getSupabase } from "@/lib/supabase";
import { useCity } from "./city-context";
import { Goals } from "./goals";
import { PeakReportsCard } from "./peak-reports";
import { PeakWeek } from "./peak-week";

type Window = { id: string; weekday: number; start_time: string; end_time: string; max_partners: number | null };
type Online = { id: string; name: string; since: string; active_orders: number; waiting: boolean; work_mode?: "entregas" | "moto" };
type Peak = { bonus_enabled: boolean; bonus_cents: number; boost_until?: string | null; now: { id: string; end_time: string; max_partners: number | null } | null; windows: Window[]; online: Online[] };
const DAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const hm = (t: string) => t.slice(0, 5);
const since = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

export function PeakPage() {
  const { city } = useCity();
  const [data, setData] = useState<Peak | null>(null);
  const [form, setForm] = useState({ days: [5, 6, 0] as number[], start: "18:00", end: "22:00", max: "" });
  const [bonus, setBonus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    const load = () => getSupabase().rpc("city_peak", { city: city.id }).then(({ data: d, error: err }) => {
      if (!active) return;
      if (err) setError(err.message); else setData(d as unknown as Peak);
    });
    void load();
    const stopPoll = everyWhileVisible(load, 30_000);
    return () => { active = false; stopPoll(); };
  }, [city.id, version]);

  const done = (err: { message: string; code?: string } | null, text: string) => {
    setError(err ? (err.code === "23505" ? "Já existe um horário de pico começando nessa hora nesse dia." : err.message) : null);
    setOk(err ? null : text);
    setVersion((v) => v + 1);
  };
  const [shortKm, setShortKm] = useState<string | null>(null);
  const [rules, setRules] = useState<Record<string, unknown>>({});
  useEffect(() => {
    void getSupabase().from("cities").select("rules").eq("id", city.id).single().then(({ data: c }) => setRules(((c?.rules ?? {}) as Record<string, unknown>)));
  }, [city.id, version]);
  const shortAuto = Number(rules.short_radius_auto ?? 1) === 1;
  const shortValue = Number(rules.short_radius_km ?? 3);
  const saveShortKm = () => {
    const v = Number((shortKm ?? "").replace(",", "."));
    if (!Number.isFinite(v) || v < 1 || v > 20) return done({ message: "Escolha de 1 a 20 km." }, "");
    void saveRules({ short_radius_km: Math.round(v * 10) / 10 }, "Distância da entrega curta salva.");
    setShortKm(null);
  };
  const boost = async (on: boolean) => {
    const { error: err } = await getSupabase().rpc("city_peak_boost", { city: city.id, turn_on: on });
    done(err, on ? "Bônus ligado por 1 hora." : "Bônus desligado.");
  };
  const saveRules = async (patch: Record<string, number>, text: string) => {
    const db = getSupabase();
    const { data: c, error: err } = await db.from("cities").select("rules").eq("id", city.id).single();
    if (err) return done(err, "");
    done((await db.from("cities").update({ rules: { ...((c.rules ?? {}) as Record<string, unknown>), ...patch } as never }).eq("id", city.id)).error, text);
  };
  const saveBonus = () => {
    const value = Math.round(Number((bonus ?? "").replace(",", ".")) * 100);
    setBonus(null);
    if (!Number.isFinite(value) || value < 0) return setError("Informe o valor do bônus em reais, por exemplo 1,00.");
    if (value !== data?.bonus_cents) void saveRules({ peak_bonus_cents: value }, "Valor do bônus salvo.");
  };
  const add = async () => {
    const max = form.max.trim() === "" ? null : Number(form.max);
    if (form.days.length === 0) return setError("Escolha pelo menos um dia da semana.");
    if (!form.start || !form.end || form.end <= form.start) return setError("O horário de término precisa ser depois do começo, no mesmo dia.");
    if (max !== null && (!Number.isInteger(max) || max < 1)) return setError("O limite de entregadores precisa ser um número inteiro, ou fique em branco para não ter fila.");
    done((await getSupabase().from("peak_windows").insert(form.days.map((weekday) => ({ city_id: city.id, weekday, start_time: form.start, end_time: form.end, max_partners: max })))).error,
      form.days.length > 1 ? `${form.days.length} horários de pico criados.` : "Horário de pico criado.");
  };
  const setMax = async (w: Window, text: string) => {
    const max = text.trim() === "" ? null : Number(text);
    if (max === w.max_partners) return;
    if (max !== null && (!Number.isInteger(max) || max < 1)) return setError("O limite de entregadores precisa ser um número inteiro, ou fique em branco para não ter fila.");
    done((await getSupabase().from("peak_windows").update({ max_partners: max }).eq("id", w.id)).error, "Limite salvo.");
  };
  const remove = async (w: Window) => done((await getSupabase().from("peak_windows").delete().eq("id", w.id)).error, "Horário de pico removido.");

  // Mototaxista não leva comida nem encomenda: fica numa lista à parte e não entra na conta do pico
  const couriers = data?.online.filter((p) => p.work_mode !== "moto") ?? [];
  const pilots = data?.online.filter((p) => p.work_mode === "moto") ?? [];
  const waiting = couriers.filter((p) => p.waiting).length;
  return (
    <>
      <div className="row">
        <div><h1 className="h1">Horários de pico</h1><p className="muted">{city.name} · quando a cidade precisa de mais entregadores</p></div>
      </div>
      <div className="tip">
        <strong>Como funciona</strong>
        <span>O entregador fica online quando quiser. Você avisa os horários de pico e ele vê isso no app. Se ligar o bônus, cada entrega aceita no pico paga o valor a mais para o entregador, por conta da operação. Se colocar um limite de entregadores, quem ficou online depois espera a vez enquanto houver gente livre na frente. Ninguém é punido por esperar, e a central pode passar um pedido na mão para qualquer um.</span>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {ok ? <p><span className="ok-msg">{ok}</span></p> : null}
      {!data ? <Loading /> : (
        <>
          <div className="kpis">
            <div className="card kpi"><p>Agora</p><strong>{data.now ? "Em pico" : "Fora do pico"}</strong><p>{data.now ? `até ${hm(data.now.end_time)}${data.now.max_partners ? ` · limite de ${data.now.max_partners}` : " · sem limite"}` : "nenhum horário de pico valendo"}</p></div>
            <div className="card kpi"><p>Entregadores online</p><strong>{couriers.length}</strong><p>{pilots.length ? `${pilots.length} mototaxista${pilots.length === 1 ? "" : "s"} à parte · ` : ""}{waiting ? `${waiting} esperando a vez` : "ninguém esperando a vez"}</p></div>
            <div className="card kpi"><p>Bônus por entrega no pico</p><strong>{data.bonus_enabled || data.boost_until ? formatBRL(data.bonus_cents) : "Desligado"}</strong><p>{data.boost_until ? `ligado na hora até ${since(data.boost_until)}` : data.bonus_enabled ? "pago pela operação" : `ao ligar, paga ${formatBRL(data.bonus_cents)}`}</p></div>
          </div>
          <PeakWeek windows={data.windows} nowId={data.now?.id ?? null} onPick={(day, start, end) => {
            setForm({ ...form, days: [day], start, end });
            document.getElementById("novo-pico")?.scrollIntoView({ behavior: "smooth", block: "center" });
          }} />
          <section className="card stack" id="novo-pico">
            <h2>Novo horário de pico</h2>
            <div className="row-left">
              {DAYS.map((d, n) => (
                <label key={d} className="check"><input type="checkbox" checked={form.days.includes(n)}
                  onChange={(e) => setForm({ ...form, days: e.target.checked ? [...form.days, n] : form.days.filter((x) => x !== n) })} />{d}</label>
              ))}
            </div>
            <div className="row-left">
              <label className="stack">Começa<input className="input" type="time" aria-label="Começa" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} /></label>
              <label className="stack">Termina<input className="input" type="time" aria-label="Termina" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} /></label>
              <label className="stack">Limite de entregadores (opcional)<input className="input" inputMode="numeric" aria-label="Limite de entregadores" placeholder="sem fila" style={{ width: 150 }} value={form.max} onChange={(e) => setForm({ ...form, max: e.target.value })} /></label>
              <button className="btn primary" onClick={() => void add()}>Criar horário de pico</button>
            </div>
          </section>
          <table className="table" aria-label="Horários de pico">
            <thead><tr><th>Dia</th><th>Horário</th><th>Limite de entregadores</th><th /></tr></thead>
            <tbody>
              {data.windows.length === 0 ? <tr><td colSpan={4} className="muted td-empty">Nenhum horário de pico ainda. Sem horário de pico não há bônus nem fila.</td></tr> : null}
              {data.windows.map((w) => (
                <tr key={w.id}>
                  <td><strong>{DAYS[w.weekday]}</strong>{data.now?.id === w.id ? <> <span className="sla ok">valendo agora</span></> : null}</td>
                  <td>{hm(w.start_time)} às {hm(w.end_time)}</td>
                  <td><input className="input" inputMode="numeric" aria-label={`Limite de ${DAYS[w.weekday]} ${hm(w.start_time)}`} placeholder="sem fila" style={{ width: 110 }}
                    defaultValue={w.max_partners ?? ""} key={`${w.id}-${w.max_partners}`} onBlur={(e) => void setMax(w, e.target.value)} /></td>
                  <td><button className="btn" onClick={() => void remove(w)}>Remover</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <PeakReportsCard cityId={city.id} version={version} />
          <section className="card stack">
            <strong>Bônus agora, por 1 hora</strong>
            <span className="muted small-up">Para um pico sem hora marcada (jogo, feriado, chuva forte): paga {formatBRL(data.bonus_cents)} a mais por entrega aceita na próxima hora, mesmo fora dos horários abaixo. Desliga sozinho.</span>
            <div className="row-left">
              {data.boost_until ? (
                <>
                  <span className="ok-msg">Ligado até {since(data.boost_until)}</span>
                  <button className="btn" onClick={() => void boost(false)}>Desligar agora</button>
                </>
              ) : <button className="btn primary" onClick={() => void boost(true)}>Ligar bônus por 1 hora</button>}
            </div>
          </section>
          <section className="card stack">
            <strong>Bônus nos horários de pico</strong>
            <div className="row-left">
              <label className="check"><input type="checkbox" aria-label="Bônus de pico" checked={data.bonus_enabled}
                onChange={(e) => void saveRules({ peak_bonus_enabled: e.target.checked ? 1 : 0 }, e.target.checked ? "Bônus de pico ligado." : "Bônus de pico desligado.")} />{data.bonus_enabled ? "Ligado" : "Desligado"}</label>
              <label className="stack">Valor por entrega (R$)<input className="input" inputMode="decimal" aria-label="Valor do bônus por entrega" style={{ width: 130 }}
                value={bonus ?? (data.bonus_cents / 100).toFixed(2).replace(".", ",")} onChange={(e) => setBonus(e.target.value)} onBlur={() => { if (bonus !== null) saveBonus(); }} /></label>
            </div>
          </section>
          <section className="card stack">
            <strong>Entrega curta quando falta entregador</strong>
            <span className="muted small-up">Com o movimento alto ligado (sozinho ou pela Central), as lojas só aceitam endereços até a distância abaixo da loja, em linha reta. Volta ao normal quando o movimento alto acaba, e na Central dá para desfazer por 30 minutos. Loja com motoboy próprio e retirada não mudam.</span>
            <div className="row-left">
              <label className="check"><input type="checkbox" aria-label="Entrega curta automática" checked={shortAuto}
                onChange={(e) => void saveRules({ short_radius_auto: e.target.checked ? 1 : 0 }, e.target.checked ? "Entrega curta ligada." : "Entrega curta desligada.")} />{shortAuto ? "Ligada" : "Desligada"}</label>
              <label className="stack">Até quantos km<input className="input" inputMode="decimal" aria-label="Distância da entrega curta" style={{ width: 110 }}
                value={shortKm ?? String(shortValue).replace(".", ",")} onChange={(e) => setShortKm(e.target.value)} onBlur={() => { if (shortKm !== null) saveShortKm(); }} /></label>
            </div>
          </section>
          <Goals />
          <table className="table" aria-label="Entregadores online">
            <thead><tr><th>Entregador online</th><th>Online desde</th><th>Entregas em andamento</th><th>Situação</th></tr></thead>
            <tbody>
              {couriers.length === 0 ? <tr><td colSpan={4} className="muted td-empty">Nenhum entregador online agora.</td></tr> : null}
              {couriers.map((p) => (
                <tr key={p.id}><td><strong>{p.name}</strong></td><td>{since(p.since)}</td><td>{p.active_orders}</td>
                  <td>{p.waiting ? <span className="sla warn">esperando a vez</span> : <span className="sla ok">recebendo pedidos</span>}</td></tr>
              ))}
            </tbody>
          </table>
          {pilots.length ? (
            <table className="table" aria-label="Mototaxistas online">
              <thead><tr><th>Mototaxista online</th><th>Online desde</th><th>Corridas em andamento</th><th>Situação</th></tr></thead>
              <tbody>
                {pilots.map((p) => (
                  <tr key={p.id}><td><strong>{p.name}</strong></td><td>{since(p.since)}</td><td>{p.active_orders}</td>
                    <td>{p.active_orders ? <span className="sla warn">em corrida</span> : <span className="sla ok">livre</span>}</td></tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </>
      )}
    </>
  );
}
