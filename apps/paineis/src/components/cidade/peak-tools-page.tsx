"use client";

// Ferramentas do pico (28/12): o modo da operação e os ajustes rápidos de cada serviço num lugar só, com o
// que cada um faria se fosse usado agora. Página irmã do Monitoramento (abas no topo).
// As contas e as frases ficam em @app/shared (peak-tools.ts). O banco aplica: city_set_mode troca o modo,
// city_monitor_apply faz os ajustes soltos (e tudo cai no mesmo registro, com Desfazer).
// Automático: o franqueado liga e escolhe o que o sistema usa sozinho (city_autopilot_save); quem age é o
// relógio do banco, a cada minuto. A página mostra a escolha e o que o sistema faria agora.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AUTOPILOT_RANGE, PEAK_MODES, PEAK_MODE_LABEL, autopilotRule, autopilotStatus, autopilotToggle, buildMonitor, buildPeakTools, listenLive, liveTopic,
  peakModeStatus, peakModeSummary,
  type AutopilotStep, type AutopilotToolKey, type LiveStatus, type MonitorAction, type MonitorActionStep, type MonitorData, type PeakModeKey, type PeakTool, type PeakToolsData,
} from "@app/shared";
import { Loading } from "@/components/ui";
import { getSupabase } from "@/lib/supabase";
import { useCity } from "./city-context";
import { MonitorLog, MonitorNotice, MonitorTabs, hhmm, type MonitorApplied } from "./monitor-parts";

type Json = NonNullable<import("@app/shared").Database["public"]["Functions"]["city_monitor_apply"]["Args"]["subject"]>;
type Snapshot = { city: string; monitor: MonitorData; tools: PeakToolsData };
type Adjust = { key: string; title: string; steps: string[]; subject?: Record<string, unknown> };
type AutoNumber = keyof typeof AUTOPILOT_RANGE;
const AUTO_NUMBERS: { key: AutoNumber; label: string }[] = [
  { key: "min_waiting", label: "Pedidos esperando" },
  { key: "wait_minutes", label: "Minutos de espera" },
  { key: "max_limit", label: "Teto por entregador" },
];
const PAUSE_OPTIONS = [15, 30, 60] as const;
const noDot = (t: string | null | undefined) => (t ?? "").replace(/\.+$/, "");

export function PeakToolsPage() {
  const { city } = useCity();
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState<MonitorApplied | null>(null);
  // menus de um toque só: "pausar por quanto tempo" e "desligar mesmo?"
  const [asking, setAsking] = useState<string | null>(null);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const soon = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reloadSoon = useCallback(() => {
    if (soon.current) return;
    soon.current = setTimeout(() => { soon.current = null; setVersion((v) => v + 1); }, 5000);
  }, []);
  useEffect(() => () => { if (soon.current) clearTimeout(soon.current); }, []);

  useEffect(() => {
    let active = true;
    const sb = getSupabase();
    void Promise.all([sb.rpc("city_monitor", { city: city.id }), sb.rpc("city_peak_tools", { city: city.id }),
      sb.rpc("city_autopilot_more", { city: city.id })]).then(([mon, tl, more]) => {
      if (!active) return;
      // Sem internet a resposta volta vazia: mantém o último dado na tela e avisa
      if (mon.error || tl.error || !mon.data || !tl.data) { setFailed(true); return; }
      setFailed(false);
      setNow(Date.now());
      const tools = tl.data as unknown as PeakToolsData;
      // Avisar e trocar vêm numa chamada à parte e entram no mesmo plano do automático
      const extra = (more.data as unknown as AutopilotStep[] | null) ?? [];
      if (tools.autopilot && extra.length) {
        tools.autopilot = { ...tools.autopilot, plan: { ...tools.autopilot.plan, steps: [...tools.autopilot.plan.steps.filter((x) => !["avisar", "trocar", "cozinha", "perguntar"].includes(x.key)), ...extra] } };
      }
      setSnap({ city: city.id, monitor: mon.data as unknown as MonitorData, tools });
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
    document.title = "Ferramentas do pico";
    return () => { document.title = "Monitoramento"; };
  }, []);

  const data = snap?.city === city.id ? snap : null;
  const m = useMemo(() => (data ? buildMonitor(data.monitor, now) : null), [data, now]);
  const groups = useMemo(() => (data ? buildPeakTools(data.monitor, data.tools, now) : []), [data, now]);

  if (!data || !m) {
    return failed
      ? <><h1 className="h1">Ferramentas do pico</h1><p className="error">Não deu para carregar agora. Confira a internet. <button className="linkbtn" onClick={reload}>Tentar de novo</button></p></>
      : <Loading kind="page" label="Carregando as ferramentas…" />;
  }
  const mon = data.monitor;
  const tl = data.tools;

  const start = (key: string) => { setBusy(key); setError(null); setApplied(null); setAsking(null); };
  const adjust = async (a: Adjust) => {
    if (busy) return;
    start(a.key);
    const { data: res, error: err } = await getSupabase().rpc("city_monitor_apply", {
      city: city.id, cause: "ajuste", cause_key: `ajuste:${a.key}`, title: a.title, steps: a.steps, subject: (a.subject ?? {}) as Json, before_count: 0,
    });
    setBusy(null);
    if (err) { setError(err.message); return; }
    setApplied({ title: a.title, steps: (res as { steps?: MonitorActionStep[] } | null)?.steps ?? [], plain: true });
    reload();
  };
  const setMode = async (mode: PeakModeKey) => {
    if (busy) return;
    start(`modo:${mode}`);
    const { data: res, error: err } = await getSupabase().rpc("city_set_mode", { city: city.id, mode });
    setBusy(null);
    if (err) { setError(err.message); return; }
    const steps = (res as { steps?: MonitorActionStep[] } | null)?.steps ?? [];
    setApplied({ title: mode === "normal" ? "Operação de volta ao modo Normal" : `Modo ${PEAK_MODE_LABEL[mode]} ligado`, steps });
    reload();
  };
  const undo = async (a: MonitorAction) => {
    if (busy) return;
    start(`u:${a.id}`);
    const { error: err } = await getSupabase().rpc("city_monitor_undo", { action: a.id });
    setBusy(null);
    if (err) setError(err.message);
    reload();
  };
  // Ligar e desligar um serviço é do franqueado (e ligar o mototáxi, só da rede): usa a função que já existia
  const power = async (kind: "encomenda" | "moto", enabled: boolean) => {
    if (busy) return;
    start(`power:${kind}`);
    const { error: err } = await getSupabase().rpc("ride_settings_save", { city: city.id, kind, changes: { enabled } });
    setBusy(null);
    if (err) { setError(err.message); return; }
    setApplied({ title: kind === "moto" ? `Mototáxi ${enabled ? "ligado" : "desligado"} na cidade` : `Encomendas ${enabled ? "ligadas" : "desligadas"} na cidade`, steps: [] });
    reload();
  };

  // O que o sistema faz sozinho: só o franqueado (ou a rede) muda
  const saveAuto = async (changes: Record<string, unknown>, title: string) => {
    if (busy) return;
    start("auto");
    const { error: err } = await getSupabase().rpc("city_autopilot_save", { city: city.id, changes: changes as Json });
    setBusy(null);
    if (err) { setError(err.message); return; }
    setApplied({ title, steps: [] });
    reload();
  };
  const ap = tl.autopilot;
  const apStatus = ap ? autopilotStatus(ap) : null;
  const setWho = (tool: AutopilotToolKey, label: string, auto: boolean) => {
    if (!ap || ap.tools.includes(tool) === auto) return;
    void saveAuto({ tools: autopilotToggle(ap, tool, auto) },
      tool === "caminho" ? (auto ? `${label}: ligado` : `${label}: desligado`) : auto ? `${label}: o sistema decide sozinho` : `${label}: quem decide é você`);
  };

  const status = peakModeStatus(tl, now);
  const lim = mon.limit;
  const cap = mon.capacity;
  const busyOn = cap?.mode === "ligado";
  const extra = cap?.extra_minutes ?? 10;
  const boostOn = mon.peak_boost_until != null && new Date(mon.peak_boost_until).getTime() > now;

  // Chegou no normal da cidade: tira o ajuste em vez de marcar "2 até as 20h" numa cidade em que o normal já é 2
  const limitTo = (n: number) => (n === lim.normal
    ? adjust({ key: "limite", title: "Entregas por entregador de volta ao normal", steps: ["limite_normal"] })
    : adjust({ key: "limite", title: `Entregas por entregador: de ${lim.now} para ${n}`, steps: ["limite"], subject: { limit: n } }));

  /** O controle da coluna "Agora" de cada ferramenta. */
  const control = (t: PeakTool) => {
    const off = busy !== null;
    switch (t.key) {
      case "limite":
        return (
          <>
            <span className="mn-stepper">
              <button type="button" aria-label="Uma entrega a menos por entregador" disabled={off || lim.now <= 1}
                onClick={() => limitTo(lim.now - 1)}>−</button>
              <b>{lim.now}</b>
              <button type="button" aria-label="Uma entrega a mais por entregador" disabled={off || lim.now >= 5}
                onClick={() => limitTo(lim.now + 1)}>+</button>
            </span>
            {lim.until ? (
              <span className="mt-sub">volta sozinho às {hhmm(lim.until)} · <button type="button" className="mn-link" disabled={off}
                onClick={() => adjust({ key: "limite", title: "Entregas por entregador de volta ao normal", steps: ["limite_normal"] })}>voltar agora</button></span>
            ) : <span className="mt-sub">normal da cidade</span>}
          </>
        );
      case "prazo":
        return (
          <>
            <span className="mn-stepper">
              <button type="button" aria-label="Menos 5 minutos no prazo do app" disabled={off || !busyOn}
                onClick={() => (extra <= 5
                  ? adjust({ key: "prazo", title: "Prazo do app de volta ao automático", steps: ["prazo_normal"] })
                  : adjust({ key: "prazo", title: `Prazo do app com + ${extra - 5} min`, steps: ["prazo_cidade"], subject: { eta_minutes: extra - 5 } }))}>−</button>
              <b>{busyOn || cap?.active ? `+ ${extra}` : "0"}</b>
              <button type="button" aria-label="Mais 5 minutos no prazo do app" disabled={off || (busyOn && extra >= 60)}
                onClick={() => { const n = busyOn || cap?.active ? Math.min(60, extra + 5) : 10; void adjust({ key: "prazo", title: `Prazo do app com + ${n} min`, steps: ["prazo_cidade"], subject: { eta_minutes: n } }); }}>+</button>
            </span>
            {busyOn ? (
              <span className="mt-sub">min a mais · <button type="button" className="mn-link" disabled={off}
                onClick={() => adjust({ key: "prazo", title: "Prazo do app de volta ao automático", steps: ["prazo_normal"] })}>voltar ao automático</button></span>
            ) : <span className="mt-sub">{cap?.active ? "min a mais, ligou sozinho pelo movimento" : "min a mais · liga sozinho com movimento alto"}</span>}
          </>
        );
      case "caminho":
        // Sem botão: é o despacho que escolhe. O estado vem do automático e a escolha fica em "Quem decide".
        return <span className={`mt-state ${t.tone === "on" ? "on" : "off"}`}><i />{t.now}</span>;
      case "chamar":
        return <button type="button" className="btn sm" disabled={off || Boolean(t.blocked)} onClick={() => adjust({ key: "chamar", title: "Chamar entregadores desligados", steps: ["chamar_desligados"] })}>
          {t.blocked ?? `Chamar ${mon.offline.couriers}`}</button>;
      case "avisar":
        return <button type="button" className="btn sm" disabled={off || Boolean(t.blocked)} onClick={() => adjust({ key: "avisar", title: "Avisar clientes atrasados", steps: ["avisar_clientes"] })}>
          {t.blocked ?? "Avisar agora"}</button>;
      case "cozinha": {
        const ids = (tl.autopilot?.plan.steps.find((x) => x.key === "cozinha")?.subject?.store_ids as string[] | undefined) ?? [];
        return <button type="button" className="btn sm" disabled={off || Boolean(t.blocked) || ids.length === 0}
          onClick={() => adjust({ key: "cozinha", title: "Cozinha cheia nas lojas atrasando", steps: ["cozinha_cheia"], subject: { store_ids: ids } })}>
          {t.blocked ?? `Marcar ${ids.length === 1 ? "1 loja" : `${ids.length} lojas`}`}</button>;
      }
      case "perguntar":
        return <span className={`mt-state ${t.tone === "warn" ? "warn" : "off"}`}><i />{t.now}</span>;
      case "trocar":
        // A troca é pedido a pedido: na mão, quem escolhe o entregador é a pessoa, no Monitoramento ou na Central
        return t.tone === "warn"
          ? <Link className="btn sm" href="/cidade/monitoramento">Ver no Monitoramento</Link>
          : <span className="mt-state off"><i />{t.now}</span>;
      case "pilotos":
        return <button type="button" className="btn sm" disabled={off || Boolean(t.blocked)} onClick={() => adjust({ key: "pilotos", title: "Chamar pilotos desligados", steps: ["chamar_pilotos"] })}>
          {t.blocked ?? `Chamar ${mon.offline.pilots}`}</button>;
      case "bonus":
        if (t.blocked) return <span className="mt-sub">{t.blocked}</span>;
        return boostOn
          ? <><span className="mt-state on"><i />{t.now}</span><button type="button" className="btn sm" disabled={off} onClick={() => adjust({ key: "bonus", title: "Bônus por entrega desligado", steps: ["bonus_desligar"] })}>Desligar</button></>
          : <button type="button" className="btn sm" disabled={off || mon.peak_bonus_cents <= 0} onClick={() => adjust({ key: "bonus", title: "Bônus por entrega por 1 hora", steps: ["bonus_pico"] })}>Ligar 1 hora</button>;
      case "chuva":
        if (t.blocked) return <span className="mt-sub">{t.blocked}</span>;
        return tl.rain.on
          ? <><span className="mt-state on"><i />{t.now}</span><button type="button" className="btn sm" disabled={off} onClick={() => adjust({ key: "chuva", title: "Chuva desligada", steps: ["chuva_desligar"] })}>Desligar</button></>
          : <button type="button" className="btn sm" disabled={off} onClick={() => adjust({ key: "chuva", title: "Chuva ligada por 2 horas", steps: ["chuva"] })}>Ligar 2 horas</button>;
      case "encomendas":
      case "mototaxi": {
        const kind = t.key === "mototaxi" ? "moto" : "encomenda";
        const word = t.key === "mototaxi" ? "mototaxi" : "encomendas";
        const label = t.key === "mototaxi" ? "Mototáxi" : "Encomendas";
        const st = mon.services[kind];
        if (!st?.enabled) {
          const canOn = kind === "moto" ? tl.can.network : tl.can.admin;
          return <><span className="mt-state off"><i />Desligado</span>{canOn ? <button type="button" className="btn sm" disabled={off} onClick={() => power(kind, true)}>Ligar</button> : null}</>;
        }
        if (st.paused) {
          // pausa sem hora é do franqueado: só ele volta
          const canBack = Boolean(st.paused_until) || tl.can.admin;
          return <><span className="mt-state warn"><i />{t.now}</span>{canBack ? <button type="button" className="btn sm" disabled={off}
            onClick={() => adjust({ key: kind, title: `${label} recebendo de novo`, steps: [`voltar_${word}`] })}>Voltar</button> : null}</>;
        }
        if (asking === `pause:${kind}`) {
          return (
            <span className="mt-ask">
              {PAUSE_OPTIONS.map((min) => (
                <button key={min} type="button" className="btn sm" disabled={off}
                  onClick={() => adjust({ key: kind, title: `${label} em pausa por ${min === 60 ? "1 hora" : `${min} min`}`, steps: [`pausar_${word}`], subject: { minutes: min } })}>
                  {min === 60 ? "1 h" : `${min} min`}</button>
              ))}
              <button type="button" className="mn-link" onClick={() => setAsking(null)}>cancelar</button>
            </span>
          );
        }
        if (asking === `off:${kind}`) {
          return (
            <span className="mt-ask">
              <span className="mt-sub">{kind === "moto" && !tl.can.network
                ? "Some do app do cliente, e só a rede consegue ligar o mototáxi de novo."
                : "Some do app do cliente até o franqueado ligar de novo."}</span>
              <button type="button" className="btn sm danger" disabled={off} onClick={() => power(kind, false)}>Desligar mesmo</button>
              <button type="button" className="mn-link" onClick={() => setAsking(null)}>cancelar</button>
            </span>
          );
        }
        return (
          <>
            <span className="mt-state on"><i />Ligado</span>
            <button type="button" className="btn sm" disabled={off} onClick={() => setAsking(`pause:${kind}`)}>Pausar</button>
            {tl.can.admin ? <button type="button" className="btn sm" disabled={off} onClick={() => setAsking(`off:${kind}`)}>Desligar</button> : null}
          </>
        );
      }
    }
  };

  /** A coluna "Quem decide": escolha do franqueado nas 4 ferramentas que o sistema pode usar; texto nas outras. */
  const whoCell = (t: PeakTool) => {
    const w = t.who;
    if (w.kind === "fixed") return <><span className="mt-fixed">{w.label}</span><span className="mt-sub">{w.note}</span></>;
    return (
      <>
        {tl.can.admin && ap ? (
          <span className="mt-seg" role="group" aria-label={`Quem decide: ${t.title}`}>
            <button type="button" className={w.auto ? "" : "on"} aria-pressed={!w.auto} disabled={busy !== null} onClick={() => setWho(w.key, t.title, false)}>{w.manual ?? "Você"}</button>
            <button type="button" className={w.auto ? "on" : ""} aria-pressed={w.auto} disabled={busy !== null} onClick={() => setWho(w.key, t.title, true)}>Sozinho</button>
          </span>
        ) : <span className="mt-fixed">{w.auto && ap?.enabled ? "Sozinho" : w.manual ?? "Você"}</span>}
        {w.note ? <span className={`mt-sub ${w.tone}`}>{w.note}</span> : null}
      </>
    );
  };

  return (
    <div className="mn mt">
      <div className="mn-top">
        <MonitorTabs current="tools" />
        <span className="mn-where">{city.name}</span>
        <span className="mn-grow" />
        <span className="mn-clock" aria-label="Hora de Brasília">{hhmm(now)}</span>
      </div>
      {failed ? <p className="mn-stale" role="status">Sem conexão agora. Mostrando os dados das {hhmm(mon.checked_at)}.</p> : null}
      {error ? <p className="mn-note bad" role="alert"><span>{error}</span><button type="button" className="mn-x" onClick={() => setError(null)}>fechar</button></p> : null}
      {applied ? <MonitorNotice applied={applied} onClose={() => setApplied(null)} /> : null}

      <section className="mn-panel mt-modes" aria-label="Modo da operação">
        <div className="mn-cap" role="heading" aria-level={2}>Modo da operação</div>
        <div className="mt-cards">
          {PEAK_MODES.map((k) => {
            const on = tl.mode.key === k;
            return (
              <button key={k} type="button" className={`mt-mode${on ? " on" : ""}`} aria-pressed={on} disabled={busy !== null || on} onClick={() => setMode(k)}>
                <b>{PEAK_MODE_LABEL[k]}{on ? <em>agora</em> : null}</b>
                <span>{peakModeSummary(k, mon, tl)}</span>
              </button>
            );
          })}
        </div>
        <p className="mt-status">
          {status.text}
          {status.missed.length ? <em> Não entrou: {status.missed.map(noDot).join("; ")}.</em> : null}
        </p>
      </section>

      {ap && apStatus ? (
        <section className="mn-panel mt-auto" aria-label="Automático">
          <div className="mt-auto-top">
            <div className="mn-cap" role="heading" aria-level={2}>Automático</div>
            {tl.can.admin ? (
              <span className="mt-seg" role="group" aria-label="Automático ligado ou desligado">
                <button type="button" className={ap.enabled ? "" : "on"} aria-pressed={!ap.enabled} disabled={busy !== null || !ap.enabled}
                  onClick={() => saveAuto({ enabled: false }, "Automático desligado")}>Desligado</button>
                <button type="button" className={ap.enabled ? "on" : ""} aria-pressed={ap.enabled} disabled={busy !== null || ap.enabled}
                  onClick={() => saveAuto({ enabled: true }, "Automático ligado")}>Ligado</button>
              </span>
            ) : <span className={`mt-state ${ap.enabled ? "on" : "off"}`}><i />{ap.enabled ? "Ligado" : "Desligado"}</span>}
            <span className={`mt-auto-st ${apStatus.tone}`}>{apStatus.text}</span>
          </div>
          <p className="mt-auto-rule">{autopilotRule(ap)} Tudo o que ele faz tem hora para acabar, fica no registro e pode ser desfeito.</p>
          {tl.can.admin ? (
            <div className="mt-auto-nums">
              {AUTO_NUMBERS.map((f) => {
                const [min, max] = AUTOPILOT_RANGE[f.key];
                const v = ap[f.key];
                return (
                  <label key={f.key} className="mt-num">
                    <span>{f.label}</span>
                    <span className="mn-stepper">
                      <button type="button" aria-label={`Menos: ${f.label}`} disabled={busy !== null || v <= min} onClick={() => saveAuto({ [f.key]: v - 1 }, `${f.label}: ${v - 1}`)}>−</button>
                      <b>{v}</b>
                      <button type="button" aria-label={`Mais: ${f.label}`} disabled={busy !== null || v >= max} onClick={() => saveAuto({ [f.key]: v + 1 }, `${f.label}: ${v + 1}`)}>+</button>
                    </span>
                  </label>
                );
              })}
            </div>
          ) : <p className="mt-sub">Só o franqueado liga o automático e muda os limites.</p>}
        </section>
      ) : null}

      <div className="mt-stack">
        <section className="mn-panel mt-table" aria-label="Ferramentas">
          <div className="mt-row mt-head" aria-hidden><span>Ferramenta</span><span>Agora</span><span>Se usar agora</span><span>Quem decide</span></div>
          {groups.map((g) => (
            <div key={g.service} className="mt-group">
              <div className="mt-gh">
                <span className="mn-k"><i className={g.service} />{g.label}</span>
                <b>{g.headline}</b>
                {g.note ? <span>{g.note}</span> : null}
              </div>
              {g.tools.map((t) => (
                <div key={t.key} className="mt-row">
                  <div className="mt-what"><b>{t.title}</b><span>{t.about}</span></div>
                  <div className="mt-now">{control(t)}</div>
                  <p className="mt-effect"><span className="mt-lbl">Se usar agora: </span>{t.effect}</p>
                  <div className="mt-who"><span className="mt-lbl">Quem decide: </span>{whoCell(t)}</div>
                </div>
              ))}
            </div>
          ))}
          <p className="mt-foot">
            Tudo o que é ligado aqui tem hora para acabar e volta sozinho. Ligar e desligar um serviço é do franqueado, e ligar o mototáxi numa cidade é só da rede.
          </p>
        </section>

        <section className="mn-panel mt-logwide" aria-label="O que foi feito hoje">
          <div className="mn-ph"><h2>O que foi feito hoje</h2><span>por você, pela equipe e pelo automático</span></div>
          <MonitorLog actions={mon.actions} m={m} now={now} busy={busy} onUndo={undo} empty="Nada aplicado nas últimas 6 horas." />
        </section>
      </div>
    </div>
  );
}
