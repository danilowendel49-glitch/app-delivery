"use client";

// Resumo da semana escrito pela inteligência artificial, no Dashboard da cidade.
// A IA só lê os números do próprio Dashboard e escreve; não muda nada. Aparece quando a cidade liga
// em Configurações. Na Visão geral da rede (sem cityId) o cartão compara as cidades, e a própria conta
// da rede liga ou desliga ali mesmo. O último resumo fica guardado neste aparelho até o fim do dia.
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

type Summary = { titulo: string; foi_bem: string[]; atencao: string[]; o_que_fazer: string[] };
type Saved = { day: string; summary: Summary; simulated: boolean };

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const keyOf = (cityId: string | null) => `resumo-semana-${cityId ?? "rede"}`;

function load(cityId: string | null): Saved | null {
  try {
    const s = JSON.parse(window.localStorage.getItem(keyOf(cityId)) ?? "null") as Saved | null;
    return s && s.day === today() ? s : null;
  } catch {
    return null;
  }
}

function Block({ title, items, tone }: { title: string; items: string[]; tone: "good" | "warn" | "info" }) {
  if (items.length === 0) return null;
  return (
    <div className={`wk-block wk-${tone}`}>
      <h3>{title}</h3>
      <ul>{items.map((t) => <li key={t}>{t}</li>)}</ul>
    </div>
  );
}

export function WeekAiCard({ cityId = null }: { cityId?: string | null }) {
  const network = cityId == null;
  const [enabled, setEnabled] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const ready = (on: boolean) => {
      if (!active) return;
      setEnabled(on);
      setSaved(load(cityId));
      setError(null);
    };
    if (cityId == null) void getSupabase().rpc("network_ai_report").then(({ data }) => ready(data === true));
    else void getSupabase().from("cities").select("rules").eq("id", cityId).maybeSingle()
      .then(({ data }) => ready(Number((data?.rules as Record<string, unknown> | null)?.ai_report_enabled ?? 0) === 1));
    return () => { active = false; };
  }, [cityId]);

  if (!enabled && !network) return null;

  const toggle = async (on: boolean) => {
    const { error: err } = await getSupabase().rpc("network_set_ai_report", { enabled: on });
    if (err) return setError("Não deu para salvar. Tente de novo.");
    setError(null);
    setEnabled(on);
  };

  const write = async () => {
    setBusy(true);
    setError(null);
    const { data, error: err } = await getSupabase().functions.invoke("resumo-semana", { body: network ? { scope: "rede" } : { city_id: cityId } });
    setBusy(false);
    if (err) {
      const body = await (err as { context?: Response }).context?.json?.().catch(() => null);
      return setError(body?.error ?? "Não deu para escrever o resumo agora.");
    }
    const r = data as { summary: Summary; simulated: boolean };
    const next = { day: today(), summary: r.summary, simulated: r.simulated };
    setSaved(next);
    try { window.localStorage.setItem(keyOf(cityId), JSON.stringify(next)); } catch { /* sem espaço: só não guarda */ }
  };

  return (
    <section className="card dz-card wk" aria-label="Resumo da semana">
      <div className="dz-card-head">
        <h2>Resumo da semana <span className="wk-tag">Inteligência artificial</span></h2>
        <div className="wk-actions">
          {network ? (
            <label className="check">
              <input type="checkbox" checked={enabled} onChange={(e) => void toggle(e.target.checked)} aria-label="Resumo da semana com inteligência artificial" />
              {enabled ? "Ligado" : "Desligado"}
            </label>
          ) : null}
          {enabled ? (
            <button className="btn small" onClick={() => void write()} disabled={busy}>
              {busy ? "Escrevendo…" : saved ? "Escrever de novo" : "Escrever o resumo da semana"}
            </button>
          ) : null}
        </div>
      </div>
      {error ? <p className="dz-warn-txt" role="alert">{error}</p> : null}
      {!enabled ? (
        <p className="muted wk-foot">
          Ligue para a inteligência artificial escrever, quando você pedir, um texto curto comparando as cidades: quais foram bem, quais
          pedem uma conversa com o franqueado e o que fazer. Ela lê só os números por cidade, sem nome de pessoa, e não muda nada.
        </p>
      ) : saved ? (
        <>
          <p className="wk-title">{saved.summary.titulo}</p>
          <div className="wk-grid">
            <Block title="Foi bem" items={saved.summary.foi_bem} tone="good" />
            <Block title="Pede atenção" items={saved.summary.atencao} tone="warn" />
            <Block title="O que fazer" items={saved.summary.o_que_fazer} tone="info" />
          </div>
          <p className="muted wk-foot">
            Escrito pela inteligência artificial com os números dos últimos 7 dias {network ? "de cada cidade" : "desta tela"}. Ela só lê e escreve: não muda nada no app. Confira antes de decidir.
            {saved.simulated ? " (Modo de demonstração: texto montado sem a IA de verdade.)" : ""}
          </p>
        </>
      ) : !error ? (
        <p className="muted wk-foot">Um texto curto com o que foi bem, o que pede atenção e o que fazer, feito dos números dos últimos 7 dias{network ? " de cada cidade" : ""}.</p>
      ) : null}
    </section>
  );
}
