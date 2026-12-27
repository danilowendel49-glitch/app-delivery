"use client";

// Horários e abertura (26/12, pedido do Danilo): cada cidade coordena o horário do app, a central vê todas as
// lojas agora (aberta, fechada, esqueceu de abrir, perdendo pedido), abre e fecha com um clique, acerta o horário
// de cada loja e põe datas especiais. A conta de "aberta ou não" é do banco (app.store_open_state).
import { everyWhileVisible } from "@/lib/poll";
import {
  CITY_CLOSE_OPTIONS, CITY_CLOSE_REASONS, cityHoursNotice, clipToCityHours, closedUntilText, dayHoursText, hoursError,
  outsideCityHours, outsideCityText, storeStateLabel, WEEK_ORDER, WEEKDAYS, weekHoursText, type StoreHour,
} from "@app/shared";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Drawer } from "@/components/loja/product-editor";
import { StatusTag, Loading } from "@/components/ui";
import { getSupabase } from "@/lib/supabase";
import { useCity } from "./city-context";

type BoardStore = {
  id: string; name: string; logo_url: string | null; status: string; is_open: boolean; paused_until: string | null;
  state: string; should_be_open: boolean; city_closed_until: string | null; city_closed_reason: string | null;
  today: { opens_at: string; closes_at: string }[]; hours: StoreHour[]; last_order_at: string | null; missed_today: number;
  last_change: { action: string; who: string; at: string; reason: string | null } | null;
};
type Special = { id: string; day: string; closed: boolean; opens_at: string | null; closes_at: string | null; note: string | null; store_id: string | null; store: string | null };
type LogRow = { at: string; action: string; who: string; reason: string | null; until: string | null; store: string; by_name: string | null };
type Board = { now: string; city_open: boolean; hours: StoreHour[]; special: Special[]; auto_close_missed: number; stores: BoardStore[]; log: LogRow[] };
type DayForm = { on: boolean; opens_at: string; closes_at: string };

const clean = (n: string) => n.replace(/\s*\(teste\)/i, "");
const time = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const dateTime = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const dayLabel = (d: string) => new Date(`${d}T12:00:00-03:00`).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "2-digit", month: "2-digit" });
const ACTION: Record<string, string> = {
  abriu: "abriu", fechou: "fechou", pausou: "pausou", central_fechou: "foi fechada pela central", central_reabriu: "foi reaberta pela central", fechou_sozinha: "fechou sozinha",
};
const WHO: Record<string, string> = { loja: "pela loja", central: "pela central", sistema: "pelo sistema" };
// Mesma grade dos formulários da remodelagem (Encomendas e mototáxi): um campo sozinho não estica até o fim
const GRID = { gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))" } as const;

/** Loja precisa de atenção? Esqueceu de abrir, perdeu pedido hoje ou está aberta sem pedido há muito tempo. */
function attention(s: BoardStore): string | null {
  if (s.state === "botao_desligado" && s.should_be_open) return "Esqueceu de abrir? Está no horário e o botão está desligado.";
  if (s.missed_today > 0 && s.state === "aberta") return `Perdeu ${s.missed_today} ${s.missed_today === 1 ? "pedido" : "pedidos"} hoje sem aceitar.`;
  return null;
}
function tone(state: string): "ok" | "off" | "bad" | "warn" {
  if (state === "aberta") return "ok";
  if (state === "fechada_central") return "bad";
  if (state === "pausada") return "warn";
  return "off";
}

export function HoursPage() {
  const { city, isAdmin } = useCity();
  const [board, setBoard] = useState<Board | null>(null);
  const [version, setVersion] = useState(0);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<"todas" | "abertas" | "fechadas" | "atencao">("todas");
  const [drawer, setDrawer] = useState<{ kind: "fechar" | "horario"; store: BoardStore } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  useEffect(() => {
    let active = true;
    const load = () => getSupabase().rpc("city_hours_board", { city: city.id }).then(({ data, error }) => {
      if (!active) return;
      if (error) setMsg({ ok: false, text: error.message }); else setBoard(data as unknown as Board);
    });
    void load();
    const stopPoll = everyWhileVisible(load, 30_000);
    return () => { active = false; stopPoll(); };
  }, [city.id, version]);

  const done = useCallback((error: { message: string } | null, text: string) => {
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text });
    setVersion((v) => v + 1);
  }, []);

  const stores = useMemo(() => board?.stores ?? [], [board]);
  const counts = useMemo(() => ({
    abertas: stores.filter((s) => s.state === "aberta").length,
    fechadas: stores.filter((s) => s.state !== "aberta").length,
    atencao: stores.filter((s) => attention(s) || outsideCityHours(s.hours, board?.hours ?? []).length).length,
    central: stores.filter((s) => s.state === "fechada_central").length,
  }), [stores, board]);
  if (!board) return msg && !msg.ok ? <p className="error">{msg.text}</p> : <Loading kind="page" />;

  const shown = stores.filter((s) => filter === "todas" ? true : filter === "abertas" ? s.state === "aberta"
    : filter === "fechadas" ? s.state !== "aberta" : Boolean(attention(s) || outsideCityHours(s.hours, board.hours).length));
  const db = getSupabase();

  const reopen = async (s: BoardStore) => {
    setBusy(true);
    const { error } = await db.rpc("city_reopen_store", { store: s.id, switch_on: true });
    setBusy(false);
    done(error, `${clean(s.name)} aberta.`);
  };
  const copyCityHours = async () => {
    setBusy(true);
    const { data, error } = await db.rpc("city_apply_hours_to_stores", { city: city.id, store_ids: [...selected] });
    setBusy(false);
    setSelected(new Set());
    done(error, `Horário da cidade copiado para ${data ?? 0} ${data === 1 ? "loja" : "lojas"}.`);
  };
  const toggle = (id: string) => setSelected((x) => { const n = new Set(x); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <>
      <div className="row">
        <div><p className="muted">{city.name} · o horário do app e cada loja agora</p><h1 className="h1">Horários e abertura</h1></div>
        <StatusTag tone={board.city_open ? "ok" : "off"}>{board.city_open ? "App funcionando agora" : "App fechado agora na cidade"}</StatusTag>
      </div>
      {msg ? <p className={msg.ok ? "ok-msg" : "error"} role="status">{msg.text}</p> : null}

      <section className="card stack">
        <div className="row">
          <div>
            <h2>Lojas agora</h2>
            <p className="muted">“Fechar” pela central vale mesmo se a loja ligar o botão. Quem fechou e por quê fica no histórico, lá embaixo. A lista se atualiza sozinha a cada 30 segundos.</p>
          </div>
          <div className="quick" role="group" aria-label="Filtrar lojas">
            {([["todas", `Todas (${stores.length})`], ["abertas", `Abertas (${counts.abertas})`], ["fechadas", `Fechadas (${counts.fechadas})`], ["atencao", `Atenção (${counts.atencao})`]] as const).map(([k, label]) => (
              <button key={k} type="button" className={`chip${filter === k ? " on" : ""}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>
            ))}
          </div>
        </div>
        {isAdmin && selected.size ? (
          <div className="row-left">
            <span className="muted">{selected.size} selecionada{selected.size > 1 ? "s" : ""}</span>
            <button className="btn sm" disabled={busy || board.hours.length === 0} onClick={copyCityHours}
              title={board.hours.length === 0 ? "Cadastre primeiro o horário da cidade" : undefined}>Usar o horário da cidade nessas lojas</button>
          </div>
        ) : null}
        <div className="table-wrap">
          <table className="table" aria-label="Lojas agora">
            <thead><tr>{isAdmin ? <th /> : null}<th>Loja</th><th>Situação</th><th>Hoje</th><th>Último pedido</th><th /></tr></thead>
            <tbody>
              {shown.length === 0 ? <tr><td colSpan={6} className="muted td-empty">Nenhuma loja aqui.</td></tr> : null}
              {shown.map((s) => {
                const warn = attention(s);
                const outside = outsideCityHours(s.hours, board.hours);
                return (
                  <tr key={s.id}>
                    {isAdmin ? <td><input type="checkbox" checked={selected.has(s.id)} onChange={() => toggle(s.id)} aria-label={`Selecionar ${clean(s.name)}`} /></td> : null}
                    <td>
                      <span className="cell-store">{s.logo_url ? <img src={s.logo_url} alt="" /> : <span className="store-logo" />}
                        <span><strong>{clean(s.name)}</strong>
                          {warn ? <div className="warn-note">{warn}</div> : null}
                          {outside.length ? <div className="warn-note" title={`Fora do horário do app: ${outsideCityText(outside).join("; ")}.`}>Horário passa do horário do app</div> : null}
                        </span>
                      </span>
                    </td>
                    <td>
                      <StatusTag tone={tone(s.state)}>{storeStateLabel(s.state)}</StatusTag>
                      {s.state === "fechada_central" ? <div className="muted small-up">{closedUntilText(s.city_closed_until)}{s.city_closed_reason ? ` · ${s.city_closed_reason}` : ""}</div> : null}
                      {s.state === "pausada" && s.paused_until ? <div className="muted small-up">volta às {time(s.paused_until)}</div> : null}
                      {s.last_change && s.state !== "fechada_central" ? <div className="muted small-up">{ACTION[s.last_change.action] ?? s.last_change.action} {WHO[s.last_change.who] ?? ""} às {time(s.last_change.at)}</div> : null}
                    </td>
                    <td className="nowrap">{s.today.length ? s.today.map((w) => `${w.opens_at}–${w.closes_at}`).join(", ") : <span className="muted">fechada hoje</span>}</td>
                    <td className="nowrap">{s.last_order_at ? dateTime(s.last_order_at) : <span className="muted">nenhum</span>}</td>
                    <td>
                      <span className="cell-actions">
                        {s.state === "fechada_central" || (s.state === "botao_desligado" && s.should_be_open)
                          ? <button className="btn sm primary" disabled={busy} onClick={() => void reopen(s)}>{s.state === "fechada_central" ? "Reabrir" : "Abrir"}</button>
                          : s.state !== "inativa" ? <button className="btn sm danger" disabled={busy} onClick={() => setDrawer({ kind: "fechar", store: s })}>Fechar</button> : null}
                        <button className="btn sm" onClick={() => setDrawer({ kind: "horario", store: s })}>Horário</button>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <CityHoursCard key={`h-${version}`} hours={board.hours} cityName={city.name} cityId={city.id} isAdmin={isAdmin} stores={stores} onDone={done} />
      <SpecialDaysCard special={board.special} stores={stores} cityId={city.id} isAdmin={isAdmin} onDone={done} />
      <AutoCloseCard value={board.auto_close_missed} cityId={city.id} isAdmin={isAdmin} onDone={done} />

      <section className="card stack">
        <h2>Histórico de abertura e fechamento</h2>
        <p className="muted">As últimas 60 mudanças: quem abriu, fechou ou pausou cada loja, e por quê.</p>
        {board.log.length === 0 ? <p className="empty-line">Nenhuma mudança ainda.</p> : (
          <ul className="log-list" aria-label="Histórico">
            {board.log.map((l, i) => (
              <li key={i}>
                <span className="muted">{dateTime(l.at)}</span> · <strong>{clean(l.store)}</strong> {ACTION[l.action] ?? l.action}
                {l.action.startsWith("central") ? (l.by_name ? ` (${l.by_name})` : "") : ` ${WHO[l.who] ?? ""}`}
                {l.until ? ` ${closedUntilText(l.until)}` : ""}{l.reason ? ` · ${l.reason}` : ""}
              </li>
            ))}
          </ul>
        )}
      </section>

      {drawer ? (
        <Drawer onClose={() => setDrawer(null)}>
          {drawer.kind === "fechar"
            ? <CloseStore store={drawer.store} onClose={() => setDrawer(null)} onDone={(e, t) => { setDrawer(null); done(e, t); }} />
            : <StoreHoursEditor store={drawer.store} cityHours={board.hours} onClose={() => setDrawer(null)} onDone={(e, t) => { setDrawer(null); done(e, t); }} />}
        </Drawer>
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------------------------- fechar pela central
function CloseStore({ store, onClose, onDone }: { store: BoardStore; onClose: () => void; onDone: (e: { message: string } | null, t: string) => void }) {
  const [minutes, setMinutes] = useState<number | null>(null);
  const [reason, setReason] = useState<string>(CITY_CLOSE_REASONS[0]);
  const [busy, setBusy] = useState(false);
  const close = async () => {
    setBusy(true);
    const { data, error } = await getSupabase().rpc("city_close_store", { store: store.id, minutes: minutes as number, reason: reason.trim() || (null as unknown as string) });
    setBusy(false);
    onDone(error, `${clean(store.name)} fechada ${closedUntilText(data as unknown as string)}.`);
  };
  return (
    <>
      <div className="row"><h2 className="h1">Fechar {clean(store.name)}</h2><button className="btn sm" onClick={onClose}>Voltar</button></div>
      <p className="muted">A loja some do app na hora e não consegue reabrir sozinha enquanto valer. Os pedidos que já estão na cozinha seguem normalmente.</p>
      <div className="field">Por quanto tempo
        <div className="quick" role="radiogroup" aria-label="Por quanto tempo">
          {CITY_CLOSE_OPTIONS.map((o) => (
            <button key={o.label} type="button" role="radio" aria-checked={minutes === o.minutes} className={`chip${minutes === o.minutes ? " on" : ""}`} onClick={() => setMinutes(o.minutes)}>{o.label}</button>
          ))}
        </div>
        <span className="muted">“Até o fim do dia” vale até as 5h da manhã. No dia seguinte a loja volta a funcionar no horário dela.</span>
      </div>
      <div className="field">Motivo (a loja vê)
        <div className="quick" role="group" aria-label="Motivos prontos">
          {CITY_CLOSE_REASONS.map((r) => <button key={r} type="button" className={`chip${reason === r ? " on" : ""}`} onClick={() => setReason(r)}>{r}</button>)}
        </div>
        <input className="input" value={reason} maxLength={120} onChange={(e) => setReason(e.target.value)} aria-label="Motivo" />
      </div>
      <div className="row-left"><button className="btn danger" disabled={busy} onClick={close}>{busy ? "Fechando…" : "Fechar a loja"}</button></div>
    </>
  );
}

// ---------------------------------------------------------------------------------------------- horário de uma loja
type Period = { opens_at: string; closes_at: string };
function StoreHoursEditor({ store, cityHours, onClose, onDone }: { store: BoardStore; cityHours: StoreHour[]; onClose: () => void; onDone: (e: { message: string } | null, t: string) => void }) {
  const toDays = (rows: StoreHour[]) => WEEKDAYS.map((_, d) => rows.filter((r) => r.weekday === d).map((r) => ({ opens_at: r.opens_at.slice(0, 5), closes_at: r.closes_at.slice(0, 5) })));
  const [days, setDays] = useState<Period[][]>(toDays(store.hours));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const rows: StoreHour[] = days.flatMap((ps, weekday) => ps.map((p) => ({ weekday, ...p })));
  const outside = outsideCityTextSafe(rows, cityHours);
  const set = (d: number, i: number, patch: Partial<Period>) => setDays((x) => x.map((ps, k) => (k === d ? ps.map((p, j) => (j === i ? { ...p, ...patch } : p)) : ps)));
  const save = async () => {
    const e = hoursError(rows);
    if (e) return setErr(e);
    setBusy(true);
    const { error } = await getSupabase().rpc("city_save_store_hours", { store: store.id, hours: rows as never });
    setBusy(false);
    onDone(error, `Horário da ${clean(store.name)} salvo.`);
  };
  return (
    <>
      <div className="row"><h2 className="h1">Horário da {clean(store.name)}</h2><button className="btn sm" onClick={onClose}>Voltar</button></div>
      <p className="muted">Horário do app na cidade: {weekHoursText(cityHours)}.</p>
      {outside.length ? (
        <div className="tip row">
          <div><strong>Fora do horário do app</strong><span>Nesses trechos o cliente não consegue pedir: {outside.join("; ")}.</span></div>
          <button className="btn sm" onClick={() => setDays(toDays(clipToCityHours(rows, cityHours)))}>Ajustar ao horário do app</button>
        </div>
      ) : null}
      {err ? <p className="error">{err}</p> : null}
      <div className="hours-list">
      {WEEK_ORDER.map((d) => (
        <div key={d} className="hours-row">
          <strong>{WEEKDAYS[d]}</strong>
          <div>
            {days[d]!.length === 0 ? <span className="muted">Fechada</span> : null}
            {days[d]!.map((p, i) => (
              <div key={i} className="period">
                <input className="input" type="time" aria-label={`${WEEKDAYS[d]} abre`} value={p.opens_at} onChange={(e) => set(d, i, { opens_at: e.target.value })} />
                <span className="muted">até</span>
                <input className="input" type="time" aria-label={`${WEEKDAYS[d]} fecha`} value={p.closes_at} onChange={(e) => set(d, i, { closes_at: e.target.value })} />
                <button className="linkbtn small-up" onClick={() => setDays((x) => x.map((ps, k) => (k === d ? ps.filter((_, j) => j !== i) : ps)))}>tirar</button>
              </div>
            ))}
          </div>
          {days[d]!.length < 3 ? <button className="btn sm" onClick={() => setDays((x) => x.map((ps, k) => (k === d ? [...ps, { opens_at: "18:00", closes_at: "23:00" }] : ps)))}>+ período</button> : <span />}
        </div>
      ))}
      </div>
      <div className="row-left">
        <button className="btn primary" disabled={busy} onClick={save}>{busy ? "Salvando…" : "Salvar horário"}</button>
        {cityHours.length ? <button className="btn" disabled={busy} onClick={() => setDays(toDays(cityHours))}>Copiar o horário do app</button> : null}
      </div>
    </>
  );
}
function outsideCityTextSafe(rows: StoreHour[], city: StoreHour[]) {
  return rows.some((r) => !r.opens_at || !r.closes_at) ? [] : outsideCityText(outsideCityHours(rows, city));
}

// ---------------------------------------------------------------------------------------------- horário da cidade
function CityHoursCard({ hours, cityName, cityId, isAdmin, stores, onDone }: {
  hours: StoreHour[]; cityName: string; cityId: string; isAdmin: boolean; stores: BoardStore[]; onDone: (e: { message: string } | null, t: string) => void;
}) {
  const initial = (): DayForm[] => WEEKDAYS.map((_, d) => {
    const r = hours.find((h) => h.weekday === d);
    return r ? { on: true, opens_at: r.opens_at.slice(0, 5), closes_at: r.closes_at.slice(0, 5) } : { on: hours.length === 0, opens_at: d === 0 ? "10:00" : "08:00", closes_at: "23:00" };
  });
  const [form, setForm] = useState<DayForm[]>(initial);
  const [limit, setLimit] = useState(hours.length > 0);
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const rows: StoreHour[] = limit ? form.flatMap((f, weekday) => (f.on ? [{ weekday, opens_at: f.opens_at, closes_at: f.closes_at }] : [])) : [];
  const affected = stores.filter((s) => outsideCityHours(s.hours, rows).length > 0);
  const save = async () => {
    if (limit && rows.length === 0) return onDone({ message: "Marque pelo menos um dia em que o app funciona." }, "");
    const e = hoursError(rows);
    if (e) return onDone({ message: e }, "");
    setBusy(true);
    const db = getSupabase();
    const { error } = await db.rpc("city_save_hours", { city: cityId, hours: rows as never });
    let sent = false;
    if (!error && notify) {
      const n = cityHoursNotice(cityName, rows);
      sent = !(await db.rpc("city_save_notice", { city: cityId, title: n.title, body: n.body, must_accept: true })).error;
    }
    setBusy(false);
    onDone(error, `Horário do app salvo: ${weekHoursText(rows)}.${sent ? " As lojas recebem o aviso com “Li e concordo”." : ""}`);
  };
  return (
    <section className="card stack">
      <div className="row">
        <div>
          <h2>Horário do app em {cityName}</h2>
          <p className="muted">Cada cidade tem o seu. Fora dele nenhuma loja recebe pedido, nem agendado, mesmo com o botão ligado.{isAdmin ? "" : " Só o franqueado muda."}</p>
        </div>
        {isAdmin ? (
          <div className="seg" role="radiogroup" aria-label="Limite de horário">
            <button type="button" role="radio" aria-checked={!limit} className={!limit ? "on" : ""} onClick={() => setLimit(false)}>Sem horário (o dia todo)</button>
            <button type="button" role="radio" aria-checked={limit} className={limit ? "on" : ""} onClick={() => setLimit(true)}>Com horário</button>
          </div>
        ) : null}
      </div>
      <p className="value-line"><span className="muted">Agora</span> <strong>{weekHoursText(hours)}</strong></p>
      {isAdmin ? (
        <>
          {limit ? <div className="hours-list">{WEEK_ORDER.map((d) => {
            const f = form[d]!;
            const upd = (patch: Partial<DayForm>) => setForm((x) => x.map((y, k) => (k === d ? { ...y, ...patch } : y)));
            return (
              <div key={d} className="hours-row">
                <label className="check"><input type="checkbox" checked={f.on} onChange={(e) => upd({ on: e.target.checked })} /> <strong>{WEEKDAYS[d]}</strong></label>
                <div className="period">
                  {f.on ? <>
                    <input className="input" type="time" aria-label={`Cidade: ${WEEKDAYS[d]} abre`} value={f.opens_at} onChange={(e) => upd({ opens_at: e.target.value })} />
                    <span className="muted">até</span>
                    <input className="input" type="time" aria-label={`Cidade: ${WEEKDAYS[d]} fecha`} value={f.closes_at} onChange={(e) => upd({ closes_at: e.target.value })} />
                  </> : <span className="muted">App fechado</span>}
                </div>
                <span />
              </div>
            );
          })}</div> : null}
          <p className="value-line"><span className="muted">Vai ficar</span> <strong>{weekHoursText(rows)}</strong></p>
          {affected.length ? (
            <div className="tip row">
              <div>
                <strong>{affected.length} {affected.length === 1 ? "loja tem" : "lojas têm"} horário fora desse</strong>
                <span>{affected.slice(0, 5).map((s) => clean(s.name)).join(", ")}{affected.length > 5 ? "…" : ""}. Elas são avisadas e podem ajustar. Você também pode usar “Horário” na lista ou copiar o horário da cidade nelas.</span>
              </div>
            </div>
          ) : null}
          <div className="row-left">
            <label className="check"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Avisar todas as lojas (aviso com “Li e concordo”)</label>
          </div>
          <div className="row-left"><button className="btn primary" disabled={busy} onClick={save}>{busy ? "Salvando…" : "Salvar horário do app"}</button></div>
        </>
      ) : null}
    </section>
  );
}

// ---------------------------------------------------------------------------------------------- datas especiais
function SpecialDaysCard({ special, stores, cityId, isAdmin, onDone }: {
  special: Special[]; stores: BoardStore[]; cityId: string; isAdmin: boolean; onDone: (e: { message: string } | null, t: string) => void;
}) {
  const [form, setForm] = useState({ day: "", closed: true, opens_at: "08:00", closes_at: "18:00", note: "", store: "" });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!form.day) return onDone({ message: "Escolha a data." }, "");
    setBusy(true);
    const { error } = await getSupabase().rpc("city_save_special", {
      city: cityId, day: form.day, closed: form.closed, opens_at: form.closed ? (null as unknown as string) : form.opens_at,
      closes_at: form.closed ? (null as unknown as string) : form.closes_at, note: form.note || (null as unknown as string), store: form.store || (null as unknown as string),
    });
    setBusy(false);
    if (!error) setForm({ ...form, day: "", note: "" });
    onDone(error, `Data especial salva: ${dayLabel(form.day)}.`);
  };
  const remove = async (s: Special) => {
    const { error } = await getSupabase().rpc("city_remove_special", { special: s.id });
    onDone(error, "Data especial removida.");
  };
  return (
    <section className="card stack">
      <h2>Datas especiais</h2>
      <p className="muted">Feriado, festa da cidade ou reforma: horário diferente ou fechado o dia todo, só naquele dia. Vale para a cidade inteira ou para uma loja. Feriado que bloqueia entrega continua em Taxas e regras.</p>
      {special.length === 0 ? <p className="empty-line">Nenhuma data especial daqui para a frente.</p> : (
        <table className="table" aria-label="Datas especiais">
          <thead><tr><th>Dia</th><th>Para</th><th>Horário</th><th>Nota</th><th /></tr></thead>
          <tbody>
            {special.map((s) => (
              <tr key={s.id}>
                <td>{dayLabel(s.day)}</td>
                <td>{s.store ? clean(s.store) : "Cidade inteira"}</td>
                <td>{s.closed ? "Fechado o dia todo" : dayHoursText([{ weekday: 0, opens_at: s.opens_at!, closes_at: s.closes_at! }])}</td>
                <td className="muted">{s.note ?? ""}</td>
                <td className="num">{isAdmin || s.store_id ? <button className="btn sm" onClick={() => void remove(s)}>Remover</button> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h3 className="sub-title">Nova data especial</h3>
      <div className="form-grid" style={GRID}>
        <label className="field">Data<input className="input" type="date" value={form.day} onChange={(e) => setForm({ ...form, day: e.target.value })} /></label>
        <label className="field">Para
          <select value={form.store} onChange={(e) => setForm({ ...form, store: e.target.value })}>
            {isAdmin ? <option value="">Cidade inteira (o app)</option> : null}
            {!isAdmin && !form.store ? <option value="">Escolha a loja</option> : null}
            {stores.map((s) => <option key={s.id} value={s.id}>{clean(s.name)}</option>)}
          </select>
        </label>
        <label className="field">Nota (opcional)<input className="input" maxLength={80} placeholder="Ex.: Natal, Festa do Divino" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></label>
      </div>
      <div className="row-left">
        <div className="seg" role="radiogroup" aria-label="Como fica o dia">
          <button type="button" role="radio" aria-checked={form.closed} className={form.closed ? "on" : ""} onClick={() => setForm({ ...form, closed: true })}>Fechado o dia todo</button>
          <button type="button" role="radio" aria-checked={!form.closed} className={!form.closed ? "on" : ""} onClick={() => setForm({ ...form, closed: false })}>Horário especial</button>
        </div>
        {!form.closed ? (
          <div className="period">
            <input className="input" type="time" aria-label="Abre" value={form.opens_at} onChange={(e) => setForm({ ...form, opens_at: e.target.value })} />
            <span className="muted">até</span>
            <input className="input" type="time" aria-label="Fecha" value={form.closes_at} onChange={(e) => setForm({ ...form, closes_at: e.target.value })} />
          </div>
        ) : null}
      </div>
      <div className="row-left"><button className="btn primary" disabled={busy || (!isAdmin && !form.store)} onClick={save}>{busy ? "Salvando…" : "Salvar data especial"}</button></div>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------- fechamento automático
function AutoCloseCard({ value, cityId, isAdmin, onDone }: { value: number; cityId: string; isAdmin: boolean; onDone: (e: { message: string } | null, t: string) => void }) {
  const [busy, setBusy] = useState(false);
  const save = async (n: number) => {
    setBusy(true);
    const db = getSupabase();
    const { data } = await db.from("cities").select("rules").eq("id", cityId).single();
    const { error } = await db.from("cities").update({ rules: { ...((data?.rules ?? {}) as Record<string, unknown>), auto_close_missed: n } as never }).eq("id", cityId);
    setBusy(false);
    onDone(error, n ? `A loja fecha sozinha depois de ${n} ${n === 1 ? "pedido perdido" : "pedidos perdidos seguidos"}.` : "Fechamento automático desligado.");
  };
  return (
    <section className="card stack">
      <div className="row">
        <div>
          <h2>Loja que esqueceu de fechar</h2>
          <p className="muted">Se a loja deixa passar pedidos seguidos sem aceitar (o pedido cancela sozinho e o cliente recebe de volta), o botão dela desliga sozinho para não chegar mais pedido. A loja religa quando voltar, e fica no histórico.</p>
        </div>
        <label className="field inline-field">Fechar a loja depois de
        <select value={value} disabled={busy || !isAdmin} onChange={(e) => void save(Number(e.target.value))}>
          <option value={0}>Desligado</option>
          {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} {n === 1 ? "pedido perdido" : "pedidos perdidos seguidos"}{n === 2 ? " (recomendado)" : ""}</option>)}
        </select>
        </label>
      </div>
    </section>
  );
}
