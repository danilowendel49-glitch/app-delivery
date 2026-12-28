"use client";

// Monitoramento da cidade (28/12): os atrasos de delivery, encomendas e mototáxi juntos pela causa, da maior
// para a menor, cada uma com a solução pronta; ao lado, quem mais está sentindo e o que já foi feito.
// A conta (quem está atrasado, em que causa entra, quais passos a solução tem) fica em @app/shared (city-monitor.ts).
// O banco entrega tudo numa chamada (city_monitor) e aplica os passos (city_monitor_apply).
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  MONITOR_SERVICE_LABEL, actionOutcome, buildMonitor, canUndoAction, elapsedText, groupMonitor, listenLive, liveTopic, monitorScope, monitorTrend, plural, pushMonitorSample,
  type LiveStatus, type Monitor, type MonitorAction, type MonitorActionStep, type MonitorCause, type MonitorCauseKind, type MonitorData, type MonitorGroup,
  type MonitorGroupBy, type MonitorItem, type MonitorSample, type MonitorService, type MonitorStep,
} from "@app/shared";
import { Loading } from "@/components/ui";
import { Ico } from "@/components/viz";
import { OrderFullView, useOrderFull } from "@/components/pedidos/order-full";
import { useNewOrderAlarm } from "@/components/loja/orders-data";
import { getSupabase } from "@/lib/supabase";
import { useCity } from "./city-context";

type Json = import("@app/shared").Database["public"]["Functions"]["city_monitor_apply"]["Args"]["subject"];
type View = "causa" | MonitorGroupBy;
type Applied = { key: string; title: string; steps: MonitorActionStep[] };
type Solve = { cause: MonitorCauseKind | "ajuste"; key: string; title: string; steps: string[]; subject: Record<string, unknown>; count: number };
type Snapshot = { city: string; data: MonitorData; history: MonitorSample[]; ringUntil: number };

const HHMM = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const hhmm = (t: string | number) => HHMM.format(new Date(t));
const VIEWS: [View, string][] = [["causa", "Causa"], ["servico", "Serviço"], ["loja", "Loja"], ["bairro", "Bairro"]];
const SHORT: Record<MonitorCauseKind, string> = {
  emergencia: "Emergência", cozinha: "Cozinhas", sem_entregador: "Entregadores", loja_nao_aceitou: "Lojas sem aceitar", sem_sinal: "Sem sinal", coleta_parada: "Coletas",
  entrega_demorando: "Na rua", corrida_sem_piloto: "Mototáxi", encomenda_sem_entregador: "Encomendas", corrida_demorando: "Corridas", encomenda_demorando: "Encomendas",
};
const TILE_LABEL: Record<MonitorService, string> = { comida: "Delivery", encomenda: "Encomendas", moto: "Mototáxi" };
const PAUSE_OPTIONS = [15, 30, 60] as const;
const shade = (i: number) => `s${Math.min(i + 1, 6)}`;
const shadeColor = (i: number) => `var(--mn-p${Math.min(i + 1, 6)})`;
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const itemName = (i: MonitorItem) => (i.service === "comida" ? `#${i.number}` : `${i.service === "moto" ? "Corrida" : "Encomenda"} #${i.number}`);

function readHistory(cityId: string): MonitorSample[] {
  try {
    const saved = JSON.parse(sessionStorage.getItem(`monitor-linha-${cityId}`) ?? "[]") as MonitorSample[];
    return Array.isArray(saved) ? saved.filter((s) => typeof s?.t === "number" && typeof s?.total === "number") : [];
  } catch { return []; }
}

/** "sobe o limite, chama os 4 desligados e pausa as encomendas": o que o botão Resolver vai fazer. */
function fixText(steps: MonitorStep[]): string | null {
  const on = steps.filter((s) => s.on && !s.blocked).map((s) => lower(s.label));
  if (on.length === 0) return null;
  return on.length === 1 ? on[0]! : `${on.slice(0, -1).join(", ")} e ${on[on.length - 1]}`;
}

export function MonitorPage() {
  const { city } = useCity();
  const root = useRef<HTMLDivElement>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [version, setVersion] = useState(0);
  const [view, setView] = useState<View>("causa");
  const [openKey, setOpenKey] = useState<string | null | undefined>(undefined);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [listed, setListed] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState<Applied | null>(null);
  const [pausing, setPausing] = useState<"encomenda" | "moto" | null>(null);
  const [order, setOrder] = useState<{ id: string; number: number } | null>(null);
  const [full, setFull] = useState(false);
  const [canFull] = useState(() => typeof document !== "undefined" && document.fullscreenEnabled);

  const memory = useRef<{ city: string; history: MonitorSample[]; seen: Map<string, number> }>({ city: "", history: [], seen: new Map() });
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  // No pico chegam dezenas de mudanças por minuto: junta o que vem em 5 s numa busca só
  const soon = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reloadSoon = useCallback(() => {
    if (soon.current) return;
    soon.current = setTimeout(() => { soon.current = null; setVersion((v) => v + 1); }, 5000);
  }, []);
  useEffect(() => () => { if (soon.current) clearTimeout(soon.current); }, []);

  useEffect(() => {
    let active = true;
    void getSupabase().rpc("city_monitor", { city: city.id }).then(({ data, error: err }) => {
      if (!active) return;
      // Sem internet a resposta volta vazia: mantém o último dado na tela e avisa de quando ele é
      if (err || !data) { setFailed(true); return; }
      const d = data as unknown as MonitorData;
      const t = Date.now();
      const mem = memory.current;
      const first = mem.city !== city.id;
      if (first) memory.current = { city: city.id, history: readHistory(city.id), seen: new Map() };
      const built = buildMonitor(d, t);
      const history = pushMonitorSample(memory.current.history, built.total, t);
      memory.current.history = history;
      try { sessionStorage.setItem(`monitor-linha-${city.id}`, JSON.stringify(history)); } catch { /* aba sem armazenamento: a linha só não sobrevive à recarga */ }
      // Causa nova toca por meio minuto (na primeira abertura não, para não tocar pelo que já estava lá)
      let ringUntil = 0;
      for (const c of built.causes) {
        if (!memory.current.seen.has(c.key)) memory.current.seen.set(c.key, first ? 0 : t);
        ringUntil = Math.max(ringUntil, (memory.current.seen.get(c.key) ?? 0) + 30_000);
      }
      for (const k of [...memory.current.seen.keys()]) if (!built.causes.some((c) => c.key === k)) memory.current.seen.delete(k);
      setFailed(false);
      setNow(t);
      setSnap({ city: city.id, data: d, history, ringUntil });
    });
    return () => { active = false; };
  }, [city.id, version]);

  // Ao vivo (aviso do banco) + conferência a cada 20 s; com o aviso desligado, a cada 10 s. Aba escondida não busca.
  useEffect(() => {
    let live: LiveStatus = "desligado";
    let last = Date.now();
    const stop = listenLive(getSupabase(), liveTopic.city(city.id), reloadSoon, (st) => { live = st; });
    const tick = setInterval(() => {
      setNow(Date.now());
      if (document.visibilityState !== "visible") return;
      if (live === "ligado" && Date.now() - last < 19_000) return;
      last = Date.now();
      setVersion((v) => v + 1);
    }, 10_000);
    const back = () => { if (document.visibilityState === "visible") setVersion((v) => v + 1); };
    document.addEventListener("visibilitychange", back);
    return () => { clearInterval(tick); document.removeEventListener("visibilitychange", back); stop(); };
  }, [city.id, reloadSoon]);

  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === root.current);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void root.current?.requestFullscreen().catch(() => setError("Este navegador não abriu a tela cheia."));
  };

  const data = snap?.city === city.id ? snap.data : null;
  const m = useMemo(() => (data ? buildMonitor(data, now) : null), [data, now]);
  const groups = useMemo(() => (m && view !== "causa" ? groupMonitor(m, view) : []), [m, view]);
  const trend = m && snap ? monitorTrend(snap.history, m.total, m.rising, now) : null;
  const emergency = m?.causes.some((c) => c.kind === "emergencia" && !data?.claims.some((x) => x.cause_key === c.key)) ?? false;
  const alarm = useNewOrderAlarm(emergency || (snap?.city === city.id && now < snap.ringUntil));

  useEffect(() => {
    const base = "Monitoramento";
    document.title = m?.total ? `(${m.total}) ${plural(m.total, "atraso", "atrasos").replace(/^\S+\s/, "")} · ${base}` : base;
    return () => { document.title = base; };
  }, [m?.total]);

  if (!data || !m) {
    return failed
      ? <><h1 className="h1">Monitoramento</h1><p className="error">Não deu para carregar agora. Confira a internet. <button className="linkbtn" onClick={reload}>Tentar de novo</button></p></>
      : <Loading kind="page" label="Carregando o monitoramento…" />;
  }

  // frases do aviso: sem ponto dobrado ("Gabriel R..") e sem repetir o título
  const noDot = (t: string | null | undefined) => (t ?? "").replace(/\.+$/, "");
  const appliedDone = applied
    ? applied.steps.filter((s) => s.ok).map((s) => noDot(s.detail)).filter((d) => d && d.toLowerCase() !== applied.title.toLowerCase())
    : [];

  const solve = async (s: Solve) => {
    if (busy) return;
    setBusy(s.key); setError(null); setApplied(null);
    const { data: res, error: err } = await getSupabase().rpc("city_monitor_apply", {
      city: city.id, cause: s.cause, cause_key: s.key, title: s.title, steps: s.steps, subject: s.subject as Json, before_count: s.count,
    });
    setBusy(null);
    if (err) { setError(err.message); return; }
    setApplied({ key: s.key, title: s.title, steps: ((res as { steps?: MonitorActionStep[] } | null)?.steps ?? []) });
    setPausing(null);
    reload();
  };
  const undo = async (a: MonitorAction) => {
    if (busy) return;
    setBusy(`u:${a.id}`); setError(null); setApplied(null);
    const { error: err } = await getSupabase().rpc("city_monitor_undo", { action: a.id });
    setBusy(null);
    if (err) setError(err.message);
    reload();
  };
  const claim = async (key: string, take: boolean) => {
    setBusy(`c:${key}`); setError(null);
    const { error: err } = await getSupabase().rpc("city_monitor_claim", { city: city.id, cause_key: key, take });
    setBusy(null);
    if (err) setError(err.message);
    reload();
  };

  const stepsOf = (c: MonitorCause) => c.steps.map((s) => ({ ...s, on: !s.blocked && (picked[`${c.key}|${s.key}`] ?? s.on) }));
  const solveCause = (c: MonitorCause) => solve({ cause: c.kind, key: c.key, title: c.title, steps: stepsOf(c).filter((s) => s.on).map((s) => s.key), subject: c.subject, count: monitorScope(m.items, c.key, c.subject).length });
  const open = openKey === undefined ? (m.causes[0]?.key ?? null) : openKey;
  const top2 = m.causes.slice(0, 2).reduce((n, c) => n + c.count, 0);
  const lim = data.limit;
  const setLimit = (n: number) => solve({ cause: "ajuste", key: "ajuste:limite", title: `Entregas por entregador: de ${lim.now} para ${n}`, steps: ["limite"], subject: { limit: n }, count: 0 });
  const jump = (key: string) => {
    setView("causa"); setOpenKey(key);
    requestAnimationFrame(() => document.getElementById(`mn-${key}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  };

  const serviceTile = (service: MonitorService) => {
    const t = m.services[service];
    const st = service === "comida" ? null : data.services[service];
    const off = service !== "comida" && !st?.enabled;
    const word = service === "moto" ? ["corrida", "corridas"] : service === "encomenda" ? ["encomenda", "encomendas"] : ["pedido", "pedidos"];
    const kind = service === "moto" ? "mototaxi" : "encomendas";
    return (
      <div key={service} className={`mn-sv${off ? " off" : ""}`}>
        <div className="mn-k"><i className={service} />{TILE_LABEL[service]}</div>
        <div className={`mn-late${t.late ? "" : " ok"}`}>{t.late}<small>{t.late === 1 ? (service === "comida" ? "atrasado" : "atrasada") : (service === "comida" ? "atrasados" : "atrasadas")}</small></div>
        <div className="mn-of">{off ? "desligado nesta cidade" : `de ${plural(t.active, word[0]!, word[1]!)} andando`}</div>
        <div className="mn-stages" aria-hidden>
          {t.stages.map((s) => <i key={s.label} title={`${s.label}: ${s.count}${s.late ? `, ${s.late} com atraso` : ""}`}
            style={{ ["--w" as string]: Math.max(s.count, 1), ["--late" as string]: s.count ? `${Math.round((s.late / s.count) * 100)}%` : "0%" }} />)}
        </div>
        {service === "comida" ? (
          <div className="mn-ctl">
            <span>Por entregador</span>
            <span className="mn-stepper r">
              <button type="button" aria-label="Diminuir as entregas por entregador" disabled={lim.now <= 1 || busy !== null} onClick={() => setLimit(lim.now - 1)}>−</button>
              <b aria-live="polite">{lim.now}</b>
              <button type="button" aria-label="Aumentar as entregas por entregador" disabled={lim.now >= 5 || busy !== null} onClick={() => setLimit(lim.now + 1)}>+</button>
            </span>
            {lim.until ? (
              <span className="mn-ctl-sub">volta sozinho às {hhmm(lim.until)} · <button type="button" className="mn-link" disabled={busy !== null}
                onClick={() => solve({ cause: "ajuste", key: "ajuste:limite", title: "Entregas por entregador de volta ao normal", steps: ["limite_normal"], subject: {}, count: 0 })}>voltar agora</button></span>
            ) : null}
          </div>
        ) : off ? (
          <div className="mn-ctl"><span className="mn-on offline"><i />Desligado</span></div>
        ) : st?.paused ? (
          <div className="mn-ctl">
            <span className="mn-on paused"><i />{st.paused_until ? `Em pausa até ${hhmm(st.paused_until)}` : "Em pausa"}</span>
            <button type="button" className="btn sm r" disabled={busy !== null}
              onClick={() => solve({ cause: "ajuste", key: `ajuste:${service}`, title: `${TILE_LABEL[service]} recebendo de novo`, steps: [`voltar_${kind}`], subject: {}, count: 0 })}>Voltar</button>
          </div>
        ) : pausing === service ? (
          <div className="mn-ctl">
            <span>Pausar por</span>
            <span className="mn-pick">
              {PAUSE_OPTIONS.map((min) => (
                <button key={min} type="button" className="btn sm" disabled={busy !== null}
                  onClick={() => solve({ cause: "ajuste", key: `ajuste:${service}`, title: `${TILE_LABEL[service]} em pausa por ${min === 60 ? "1 hora" : `${min} min`}`, steps: [`pausar_${kind}`], subject: { minutes: min }, count: 0 })}>
                  {min === 60 ? "1 h" : `${min} min`}
                </button>
              ))}
            </span>
            <button type="button" className="mn-link" onClick={() => setPausing(null)}>cancelar</button>
          </div>
        ) : (
          <div className="mn-ctl">
            <span className="mn-on"><i />Ligado</span>
            <button type="button" className="btn sm r" onClick={() => setPausing(service as "encomenda" | "moto")}>Pausar</button>
          </div>
        )}
      </div>
    );
  };

  const itemsList = (items: MonitorItem[]) => (
    <div className="mn-items">
      {items.slice(0, 12).map((i) => (
        <div key={i.key} className="mn-item">
          <b>{itemName(i)}</b>
          <span>{[i.store, i.neighborhood, i.text].filter(Boolean).join(" · ")}</span>
          <em>{i.over >= 1 ? `+ ${elapsedText(i.over)}` : "agora"}</em>
          {i.service === "comida"
            ? <button type="button" className="btn sm" onClick={() => setOrder({ id: i.id, number: i.number })}>Abrir</button>
            : <Link className="btn sm" href="/cidade/encomendas">Abrir</Link>}
        </div>
      ))}
      {items.length > 12 ? <div className="mn-more">e mais {items.length - 12}, do mais atrasado para o menos. A lista completa está na Central.</div> : null}
    </div>
  );

  const causeRow = (c: MonitorCause, i: number) => {
    const isOpen = open === c.key;
    const steps = stepsOf(c);
    const fix = fixText(steps);
    const anyOn = steps.some((s) => s.on);
    const who = data.claims.find((x) => x.cause_key === c.key);
    const showItems = listed[c.key] ?? c.steps.length === 0;
    const row = (
      <div className="mn-cause" id={`mn-${c.key}`}>
        <span className={`mn-rank ${shade(i)}`} style={{ background: shadeColor(i) }}>{i + 1}</span>
        <div className="mn-w">
          <div className="mn-t">
            <span className="mn-tag"><i className={c.service} />{MONITOR_SERVICE_LABEL[c.service]}</span>
            <b>{c.title}</b>
            {isOpen ? null : <span className="d">{c.detail}</span>}
          </div>
          {isOpen ? null : (
            <p className="mn-fix">
              {fix ? <><b>Solução pronta:</b> {fix}</> : c.advice ? <><b>O que fazer:</b> {c.advice}</> : <><b>Sem solução pronta:</b> {c.steps.find((s) => s.blocked)?.blocked ?? "abra para ver os pedidos"}</>}
            </p>
          )}
        </div>
        <div className="mn-share"><b>{Math.round(c.share * 100)}%</b><span>{isOpen ? "dos atrasos" : plural(c.count, c.unit[0], c.unit[1])}</span></div>
        <div className="mn-acts">
          {isOpen ? null : anyOn
            ? <button type="button" className="btn sm primary" disabled={busy !== null} onClick={() => solveCause(c)}>{busy === c.key ? "Aplicando…" : "Resolver"}</button>
            : <button type="button" className="btn sm" onClick={() => setOpenKey(c.key)}>Ver</button>}
          <button type="button" className="mn-chev" aria-expanded={isOpen} aria-label={isOpen ? `Fechar ${c.title}` : `Abrir ${c.title}`} onClick={() => setOpenKey(isOpen ? null : c.key)}>
            <Ico name="desce" size={16} />
          </button>
        </div>
      </div>
    );
    if (!isOpen) return <div key={c.key}>{row}</div>;
    return (
      <div key={c.key} className="mn-open">
        {row}
        <div className="mn-inner">
          <p>{c.summary}</p>
          {c.stores.length > 1 || c.stores.some((s) => s.held) ? (
            <div className="mn-stores">
              {c.stores.map((s) => <span key={s.id} className={s.held ? "held" : undefined} title={s.held ? "Já está com cozinha cheia" : undefined}>{s.name}<i>{s.late}</i></span>)}
            </div>
          ) : null}
          {c.steps.length ? (
            <div className="mn-plan">
              <div className="mn-cap" role="heading" aria-level={3}>Solução pronta</div>
              {steps.map((s) => (
                <label key={s.key} className={`mn-step${s.blocked ? " blocked" : s.on ? "" : " off"}`}>
                  <input type="checkbox" checked={s.on} disabled={Boolean(s.blocked) || busy !== null}
                    onChange={(e) => setPicked((p) => ({ ...p, [`${c.key}|${s.key}`]: e.target.checked }))} />
                  <span className="mn-box" aria-hidden />
                  <span>{s.label}<small>{s.blocked ?? s.hint ?? ""}</small></span>
                </label>
              ))}
            </div>
          ) : null}
          <div className="mn-go">
            {c.steps.length ? (
              <button type="button" className="btn primary" disabled={!anyOn || busy !== null} onClick={() => solveCause(c)}>{busy === c.key ? "Aplicando…" : "Resolver agora"}</button>
            ) : null}
            {c.steps.length ? (
              <button type="button" className="btn" aria-expanded={showItems} onClick={() => setListed((l) => ({ ...l, [c.key]: !showItems }))}>
                {showItems ? "Esconder a lista" : `Ver ${c.count === 1 ? `${c.unit[0] === "pedido" ? "o" : "a"} ${c.unit[0]}` : `${c.unit[0] === "pedido" ? "os" : "as"} ${plural(c.count, c.unit[0], c.unit[1])}`}`}
              </button>
            ) : null}
            <span className="mn-own">
              {who ? <b>{who.by_me ? "Você está cuidando" : `${who.by} está cuidando`}</b> : "ninguém cuidando"}
              <button type="button" className="mn-link" disabled={busy !== null} onClick={() => claim(c.key, !who?.by_me)}>{who?.by_me ? "Soltar" : "Assumir"}</button>
            </span>
          </div>
          {showItems ? itemsList(c.items) : null}
        </div>
      </div>
    );
  };

  const groupRow = (g: MonitorGroup, i: number) => {
    const isOpen = open === `g:${g.key}`;
    const kitchen = view === "loja" && g.store_id ? m.causes.find((c) => c.kind === "cozinha")?.stores.find((s) => s.id === g.store_id && !s.held) : null;
    const row = (
      <div className="mn-cause">
        <span className={`mn-rank ${shade(i)}`} style={{ background: shadeColor(i) }}>{i + 1}</span>
        <div className="mn-w">
          <div className="mn-t">
            {g.service ? <span className="mn-tag"><i className={g.service} /></span> : null}
            <b>{g.name}</b>
            <span className="d">o pior {g.worst >= 1 ? `está ${elapsedText(g.worst)} além do limite` : "acabou de passar do limite"}</span>
          </div>
          <p className="mn-parts">{g.parts.map((p) => `${p.title} (${p.count})`).join(" · ")}</p>
        </div>
        <div className="mn-share"><b>{Math.round(g.share * 100)}%</b><span>{plural(g.count, "atraso", "atrasos")}</span></div>
        <div className="mn-acts">
          {kitchen ? (
            <button type="button" className="btn sm primary" disabled={busy !== null} title="Soma 20 min ao prazo desta loja por 2 horas"
              onClick={() => solve({ cause: "cozinha", key: "cozinha", title: `Cozinha cheia na ${g.name}`, steps: ["cozinha_cheia"], subject: { store_ids: [g.store_id] }, count: monitorScope(m.items, "cozinha", { store_ids: [g.store_id!] }).length })}>
              Cozinha cheia
            </button>
          ) : null}
          <button type="button" className="mn-chev" aria-expanded={isOpen} aria-label={isOpen ? `Fechar ${g.name}` : `Abrir ${g.name}`} onClick={() => setOpenKey(isOpen ? null : `g:${g.key}`)}>
            <Ico name="desce" size={16} />
          </button>
        </div>
      </div>
    );
    return isOpen ? <div key={g.key} className="mn-open">{row}<div className="mn-inner">{itemsList(g.items)}</div></div> : <div key={g.key}>{row}</div>;
  };

  const maxOf = (list: { count: number }[]) => Math.max(1, ...list.map((x) => x.count));
  const bars = (title: string, list: { name: string; count: number }[]) => (
    <div>
      <div className="mn-cap" role="heading" aria-level={3}>{title}</div>
      {list.length === 0 ? <p className="muted small-up">Nenhum agora.</p> : list.map((x) => (
        <div key={x.name} className="mn-bar"><span>{x.name}</span><b>{x.count}</b><i style={{ ["--w" as string]: `${Math.round((x.count / maxOf(list)) * 100)}%` }} /></div>
      ))}
    </div>
  );
  const spark = snap && snap.history.length >= 3 ? (() => {
    const pts = snap.history;
    const lo = Math.min(...pts.map((p) => p.total)), hi = Math.max(...pts.map((p) => p.total));
    const t0 = pts[0]!.t, span = Math.max(1, pts[pts.length - 1]!.t - t0);
    return pts.map((p) => `${(((p.t - t0) / span) * 120).toFixed(1)},${(28 - ((p.total - lo) / Math.max(1, hi - lo)) * 24).toFixed(1)}`).join(" ");
  })() : null;
  const busyCity = data.capacity?.active ? data.capacity : null;

  return (
    <div className="mn" ref={root}>
      <div className="mn-top">
        <h1>Monitoramento</h1>
        <span className="mn-where">{city.name}</span>
        <span className="mn-grow" />
        {busyCity ? <span className="mn-chip warn"><i />Movimento alto<span>prazo do app com + {busyCity.extra_minutes} min</span></span> : null}
        <span className="mn-clock" aria-label="Hora de Brasília">{hhmm(now)}</span>
        {alarm.enabled ? <span className="mn-sound">Som ligado</span> : <button type="button" className="btn" onClick={alarm.enable}>Ativar som</button>}
        {canFull ? <button type="button" className="btn" onClick={toggleFull}>{full ? "Sair da tela cheia" : "Tela cheia"}</button> : null}
      </div>

      {failed ? <p className="mn-stale" role="status">Sem conexão agora. Mostrando os dados das {hhmm(data.checked_at)}.</p> : null}
      {error ? <p className="mn-note bad" role="alert"><span>{error}</span><button type="button" className="mn-x" onClick={() => setError(null)}>fechar</button></p> : null}
      {applied ? (
        <p className={`mn-note${applied.steps.some((s) => s.ok) ? "" : " bad"}`} role="status">
          <span>
            <b>{applied.title}.</b>{" "}
            {appliedDone.map((d) => `${d}. `).join("")}
            {applied.steps.filter((s) => !s.ok).map((s) => <em key={s.key}>Não foi feito: {noDot(s.detail)}. </em>)}
          </span>
          <button type="button" className="mn-x" onClick={() => setApplied(null)}>fechar</button>
        </p>
      ) : null}

      <section className="mn-panel mn-band" aria-label="Resumo dos atrasos">
        <div className="mn-sum">
          <div className="mn-head">
            <span className={`mn-total${m.total ? "" : " ok"}`}>{m.total}</span>
            <div className="mn-head-t">
              <b>{m.total === 0 ? "Nenhum atraso agora" : m.total === 1 ? "atraso agora, nos três serviços" : "atrasos agora, nos três serviços"}</b>
              <span>
                {m.total === 0 ? "delivery, encomendas e mototáxi dentro do tempo"
                  : m.causes.length === 1 ? "uma causa só responde por todos"
                    : m.causes.length === 2 ? "2 causas respondem por todos"
                      : `2 causas respondem por ${top2} deles`}
              </span>
            </div>
            {trend ? (
              <div className={`mn-trend ${trend.tone}`}>
                {trend.text}
                {spark ? <svg viewBox="0 0 120 32" aria-hidden><polyline points={spark} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg> : null}
              </div>
            ) : null}
          </div>
          {m.causes.length ? (
            <div className="mn-pareto" role="list" aria-label="Parte de cada causa nos atrasos">
              {m.causes.slice(0, 5).map((c, i) => (
                <button key={c.key} type="button" role="listitem" className={shade(i)} style={{ flex: `${c.count} 1 0`, background: shadeColor(i) }} title={`${c.title}: ${c.count}`} onClick={() => jump(c.key)}>
                  {i + 1}{c.share >= 0.13 ? <span>{SHORT[c.kind]} · {c.count}</span> : null}
                </button>
              ))}
              {m.causes.length > 5 ? (
                <button type="button" role="listitem" className="s6" style={{ flex: `${m.causes.slice(5).reduce((n, c) => n + c.count, 0)} 1 0`, background: "var(--mn-p6)" }}
                  title="Outras causas" onClick={() => jump(m.causes[5]!.key)}>+{m.causes.length - 5}</button>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="mn-svc">{(["comida", "encomenda", "moto"] as const).map(serviceTile)}</div>
      </section>

      <div className="mn-body">
        <section className="mn-left" aria-label="Causas dos atrasos">
          <div className="mn-lh">
            <h2>{view === "causa" ? "Causas dos atrasos, da maior para a menor" : `Atrasos por ${view === "servico" ? "serviço" : view}`}</h2>
            <div className="mn-seg" role="group" aria-label="Organizar por">
              <em>Organizar por</em>
              {VIEWS.map(([k, label]) => <button key={k} type="button" className={view === k ? "on" : undefined} aria-pressed={view === k} onClick={() => { setView(k); setOpenKey(k === "causa" ? undefined : null); }}>{label}</button>)}
            </div>
          </div>
          <div className="mn-panel mn-list">
            {m.total === 0 ? (
              <div className="mn-empty">
                <b>Tudo no prazo</b>
                <p>Quando um pedido, uma encomenda ou uma corrida passar do tempo, a causa aparece aqui com a solução pronta.</p>
              </div>
            ) : view === "causa" ? m.causes.map(causeRow) : groups.map(groupRow)}
          </div>
        </section>

        <div className="mn-right">
          <section className="mn-panel" aria-label="Quem mais está sentindo">
            <div className="mn-ph"><h2>Quem mais está sentindo</h2></div>
            {m.total === 0 ? <p className="mn-none">Nenhum cliente esperando além do prazo.</p> : (
              <>
                <div className="mn-who">
                  <b>{m.affected.customers}</b>
                  <span>{m.affected.customers === 1 ? "cliente esperando além do prazo" : "clientes esperando além do prazo"}
                    {m.affected.over30 ? <i>{m.affected.over30 === 1 ? "1 deles há mais de 30 min" : `${m.affected.over30} deles há mais de 30 min`}</i> : null}</span>
                </div>
                <div className="mn-two">{bars("Lojas", m.affected.stores)}{bars("Bairros", m.affected.neighborhoods)}</div>
              </>
            )}
          </section>

          <section className="mn-panel" aria-label="Soluções em andamento">
            <div className="mn-ph"><h2>Soluções em andamento</h2><span>o que já foi feito e se funcionou</span></div>
            {data.actions.length === 0 ? <p className="mn-none">Nada aplicado nas últimas 6 horas.</p> : (
              <div className="mn-log">
                {data.actions.slice(0, 8).map((a) => {
                  const out = actionOutcome(a, m, now);
                  const ok = a.steps.filter((s) => s.ok && s.detail).map((s) => s.detail);
                  // num ajuste simples o passo diz o mesmo que o título: não repete
                  const done = [...ok.filter((d) => d?.toLowerCase() !== a.title.toLowerCase()), ...(a.by ? [`por ${a.by}`] : [])];
                  const missed = a.steps.filter((s) => !s.ok && s.detail);
                  return (
                    <div key={a.id} className="mn-ev">
                      <time dateTime={a.created_at}>{hhmm(a.created_at)}</time>
                      <div>
                        <span className="mn-ev-t">{a.source === "automatico" ? <em>Automático</em> : null}{a.title}</span>
                        {done.length ? <span className="mn-ev-d">{done.join(" · ")}</span> : null}
                        {missed.length && ok.length ? <span className="mn-ev-d"><em>Não foi feito:</em> {missed.map((s) => s.detail).join(" · ")}</span> : null}
                        <span className={`mn-ev-r ${out.tone}`}>
                          <i />{out.text}
                          {canUndoAction(a) ? <button type="button" className="mn-link" disabled={busy !== null} onClick={() => undo(a)}>{busy === `u:${a.id}` ? "Desfazendo…" : "Desfazer"}</button> : null}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      {order ? <OrderDrawer key={order.id} id={order.id} number={order.number} onClose={() => setOrder(null)} /> : null}
    </div>
  );
}

/** O pedido inteiro, só para ver. Cancelar, passar na mão e mudar o pedido continuam na Central. */
function OrderDrawer({ id, number, onClose }: { id: string; number: number; onClose: () => void }) {
  const full = useOrderFull(id);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="drawer-bg" onClick={onClose}>
      <aside className="drawer drawer-order" onClick={(e) => e.stopPropagation()} aria-label={`Pedido ${number}`}>
        <header className="dw-head">
          <div className="dw-title">
            <h2>Pedido #{number}</h2>
            <span className="muted small-up">Para cancelar, passar na mão ou mudar o pedido, use a Central.</span>
          </div>
          <button type="button" className="btn icon dw-close" onClick={onClose} aria-label="Fechar" title="Fechar (Esc)"><Ico name="fechar" size={18} /></button>
        </header>
        {!full ? <Loading label="Carregando o pedido…" /> : full.error ? <p className="error">{full.error}</p> : full.order ? <OrderFullView order={full.order} mode="cidade" /> : null}
        <Link className="btn" href="/cidade">Abrir a Central de pedidos</Link>
      </aside>
    </div>
  );
}

export type { Monitor };
