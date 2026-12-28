"use client";

// Peças que o Monitoramento e as Ferramentas do pico dividem: as duas abas do topo e o registro do que foi feito.
import Link from "next/link";
import { actionOutcome, canUndoAction, staleAdjusts, type Monitor, type MonitorAction, type MonitorActionStep } from "@app/shared";

const HHMM = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
export const hhmm = (t: string | number) => HHMM.format(new Date(t));

const TABS = [
  { key: "monitor", href: "/cidade/monitoramento", label: "Monitoramento" },
  { key: "tools", href: "/cidade/monitoramento/ferramentas", label: "Ferramentas do pico" },
] as const;

/** As duas páginas irmãs. A aberta é o título da página (h1); a outra é um link. */
export function MonitorTabs({ current }: { current: (typeof TABS)[number]["key"] }) {
  return (
    <nav className="mn-tabs" aria-label="Páginas do monitoramento">
      {TABS.map((t) => (t.key === current
        ? <h1 key={t.key} aria-current="page">{t.label}</h1>
        : <Link key={t.key} href={t.href}>{t.label}</Link>))}
    </nav>
  );
}

const noDot = (t: string | null | undefined) => (t ?? "").replace(/\.+$/, "");
/** O que acabou de ser aplicado. `plain`: ajuste de uma ferramenta só, em que a frase do passo já diz tudo. */
export type MonitorApplied = { title: string; steps: MonitorActionStep[]; plain?: boolean };

/** Aviso depois de um clique: o que entrou e o que não entrou. */
export function MonitorNotice({ applied, onClose }: { applied: MonitorApplied; onClose: () => void }) {
  const done = applied.steps.filter((s) => s.ok).map((s) => noDot(s.detail)).filter((d) => d && d.toLowerCase() !== applied.title.toLowerCase());
  const missed = applied.steps.filter((s) => !s.ok);
  const lead = applied.plain && done.length > 0 ? done.shift()! : applied.title;
  return (
    <p className={`mn-note${applied.steps.length === 0 || applied.steps.some((s) => s.ok) ? "" : " bad"}`} role="status">
      <span>
        <b>{noDot(lead)}.</b>{" "}
        {done.map((d) => `${d}. `).join("")}
        {missed.map((s) => <em key={s.key}>Não foi feito: {noDot(s.detail)}. </em>)}
      </span>
      <button type="button" className="mn-x" onClick={onClose}>fechar</button>
    </p>
  );
}

/** O registro: o que foi aplicado, por quem, se funcionou, e o Desfazer do que tem volta. */
export function MonitorLog({ actions, m, now, busy, onUndo, empty }: {
  actions: MonitorAction[]; m: Monitor; now: number; busy: string | null; onUndo: (a: MonitorAction) => void; empty: string;
}) {
  if (actions.length === 0) return <p className="mn-none">{empty}</p>;
  const stale = staleAdjusts(actions, now);
  const isMode = (a: MonitorAction) => a.cause_key.startsWith("modo:");
  // De cada ferramenta fica só o último ajuste (3 cliques no "+" não viram 3 linhas); os modos e o que o
  // automático fez ficam todos
  const shown = actions.filter((a) => isMode(a) || a.source === "automatico" || !stale.has(a.id));
  return (
    <div className="mn-log">
      {shown.slice(0, 8).map((a) => {
        const out = actionOutcome(a, m, now);
        const ok = a.steps.filter((s) => s.ok && s.detail).map((s) => s.detail);
        // num ajuste de uma ferramenta só, a frase do passo já diz tudo ("2 para 3, até 20:11"): ela vira o título
        const plain = a.cause === "ajuste" && !isMode(a) && ok.length > 0;
        const title = plain ? noDot(ok[0]) : a.title;
        // o automático não tem nome de pessoa: no lugar vai o motivo ("porque havia 6 prontos esperando…")
        const tail = a.source === "automatico" ? [a.title.charAt(0).toLowerCase() + a.title.slice(1)] : a.by ? [`por ${a.by}`] : [];
        const done = [...(plain ? ok.slice(1) : ok).filter((d) => d?.toLowerCase() !== a.title.toLowerCase()), ...tail];
        const missed = a.steps.filter((s) => !s.ok && s.detail);
        return (
          <div key={a.id} className="mn-ev">
            <time dateTime={a.created_at}>{hhmm(a.created_at)}</time>
            <div>
              <span className="mn-ev-t">{a.source === "automatico" ? <em>Automático</em> : null}{title}</span>
              {done.length ? <span className="mn-ev-d">{done.join(" · ")}</span> : null}
              {missed.length && ok.length ? <span className="mn-ev-d"><em>Não foi feito:</em> {missed.map((s) => s.detail).join(" · ")}</span> : null}
              <span className={`mn-ev-r ${out.tone}`}>
                <i />{out.text}
                {canUndoAction(a) && !stale.has(a.id) ? <button type="button" className="mn-link" disabled={busy !== null} onClick={() => onUndo(a)}>{busy === `u:${a.id}` ? "Desfazendo…" : "Desfazer"}</button> : null}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
