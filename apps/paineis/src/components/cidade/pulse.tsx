"use client";
// "Agora na cidade": no pico o gestor vê comida, encomendas e mototáxi lado a lado e as alavancas que já
// existem (pausar serviço, cozinha cheia, dinheiro na mão, horário de pico, chuva) sem trocar de tela.
// Referência: torre de controle do iFood/Uber (um quadro por serviço, exceções primeiro).
import Link from "next/link";
import { elapsedText, formatBRL, plural } from "@app/shared";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { capacityShort, type Capacity } from "./capacity-banner";
import { usePeakReports } from "./peak-reports";

type Lane = { enabled: boolean; paused: boolean; search_minutes: number; searching: number; oldest_since: string | null; active: number; done_hour: number; cancelled_hour: number };
export type Pulse = {
  rides: { encomenda?: Lane; moto?: Lane };
  pilots: { online: number; free: number };
  kitchens: { id: string; name: string; extra_minutes: number; until: string | null; auto: string | null; paused_until: string | null }[];
  cash_limit_cents: number; cash_near_limit: number; cash_at_limit: number;
  peak_now: boolean; peak_bonus: boolean; peak_bonus_cents?: number; boost_until?: string | null; rain: boolean;
};

const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

/** Semáforo de uma raia: vermelho quando alguém espera mais da metade do tempo de busca. */
export function laneTone(l: Lane | undefined, now: number): "ok" | "warn" | "bad" | "off" {
  if (!l || !l.enabled) return "off";
  if (l.paused) return "warn";
  if (!l.searching || !l.oldest_since) return "ok";
  const waited = (now - new Date(l.oldest_since).getTime()) / 60000;
  return waited >= l.search_minutes / 2 ? "bad" : waited >= 3 ? "warn" : "ok";
}

export function CityPulse({ cityId, capacity, now, version }: { cityId: string; capacity: Capacity | null; now: number; version: number }) {
  const [pulse, setPulse] = useState<Pulse | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [shortR, setShortR] = useState<{ auto: boolean; km: number; active: boolean; off_until: string | null } | null>(null);
  const reports = usePeakReports(cityId, version + tick);
  // Resumo do último pico fica à vista na Central por 3 horas depois que acaba
  const lastPeak = reports?.reports[0];
  const recentPeak = lastPeak && now - new Date(lastPeak.ended_at).getTime() < 3 * 3600_000 ? lastPeak : null;
  const [call, setCall] = useState<{ at: string; called: number; next_at: string; came: number } | null>(null);

  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_pulse", { city: cityId }).then(({ data }) => { if (active && data) setPulse(data as unknown as Pulse); });
    getSupabase().rpc("city_short_radius", { city: cityId }).then(({ data }) => { if (active) setShortR((data as unknown as typeof shortR) ?? null); });
    getSupabase().rpc("city_last_call", { city: cityId }).then(({ data }) => { if (active) setCall((data as unknown as typeof call) ?? null); });
    return () => { active = false; };
  }, [cityId, version, tick]);

  if (!pulse) return null;
  const run = async (key: string, fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(key); setError(null);
    const { error: err } = await fn();
    setBusy(null);
    if (err) setError(err.message); else setTick((t) => t + 1);
  };
  // Pausar e voltar pelo mesmo caminho do Monitoramento: o operador também pode, fica em "Soluções em andamento"
  // e a pausa acaba sozinha em 30 min (antes ia pela configuração do serviço, que só o franqueado muda).
  const pause = (kind: "encomenda" | "moto", paused: boolean) => run(kind, () => {
    const svc = kind === "moto" ? "mototaxi" : "encomendas";
    const label = kind === "moto" ? "Mototáxi" : "Encomendas";
    return getSupabase().rpc("city_monitor_apply", {
      city: cityId, cause: "ajuste", cause_key: `ajuste:${kind}`, before_count: 0,
      title: paused ? `${label} em pausa por 30 min` : `${label} recebendo de novo`,
      steps: [paused ? `pausar_${svc}` : `voltar_${svc}`], subject: paused ? { minutes: 30 } : {},
    });
  });
  const boost = (on: boolean) => run("boost", () => getSupabase().rpc("city_peak_boost", { city: cityId, turn_on: on }));
  const callPartners = () => run("call", () => getSupabase().rpc("city_call_partners", { city: cityId }));
  const shortNormal = (normal: boolean) => run("short", () => getSupabase().rpc("city_short_radius_normal", { city: cityId, normal }));
  const normal = (id: string) => run(id, () => getSupabase().rpc("store_set_busy", { store: id, extra_minutes: 0, hours: 1 }));

  const short = capacityShort(capacity);
  const food = {
    tone: !capacity ? "ok" : short ? "bad" : capacity.waiting > 0 ? "warn" : "ok",
    main: capacity ? (capacity.waiting ? `${plural(capacity.waiting, "pedido esperando", "pedidos esperando")} entregador` : "Nenhum pedido esperando entregador") : "—",
    sub: capacity ? `${plural(capacity.free_partners, "entregador livre", "entregadores livres")} de ${capacity.online_partners} online` : "",
  };
  const rideLane = (kind: "encomenda" | "moto", label: string, who: string) => {
    const l = pulse.rides[kind];
    const tone = laneTone(l, now);
    if (!l || !l.enabled) return { kind, label, tone, main: "Desligado na cidade", sub: "", l };
    const waited = l.oldest_since ? (now - new Date(l.oldest_since).getTime()) / 60000 : 0;
    return {
      kind, label, tone, l,
      main: l.paused ? "Pausado: o cliente vê o aviso" : l.searching ? `${l.searching} procurando ${who}${waited >= 1 ? ` · o mais antigo há ${elapsedText(waited)}` : ""}` : `Ninguém esperando ${who}`,
      sub: `${l.active} em andamento · ${l.done_hour} feitas e ${l.cancelled_hour} canceladas na última hora`
        + (kind === "moto" ? ` · ${pulse.pilots.free} de ${pulse.pilots.online} mototaxistas livres` : ""),
    };
  };
  const lanes = [rideLane("encomenda", "Encomendas", "entregador"), rideLane("moto", "Mototáxi", "piloto")];
  const cash = pulse.cash_at_limit + pulse.cash_near_limit;

  return (
    <section className="pulse" aria-label="Agora na cidade">
      <div className="pulse-lanes">
        <div className={`pulse-lane ${food.tone}`}>
          <div className="pulse-head"><strong>Comida</strong></div>
          <div className="pulse-main">{food.main}</div>
          <div className="small-up muted">{food.sub}</div>
          {call ? (
            <div className="small-up muted">
              Chamados às {hm.format(new Date(call.at))}: {plural(call.called, "entregador avisado", "entregadores avisados")}, {call.came} ficaram online.
              {" "}De novo a partir das {hm.format(new Date(call.next_at))}.
            </div>
          ) : (
            <button className={`btn sm ${short ? "primary" : ""}`} disabled={busy === "call"} onClick={() => void callPartners()}>
              Chamar entregadores desligados
            </button>
          )}
        </div>
        {lanes.map((x) => (
          <div key={x.kind} className={`pulse-lane ${x.tone}`}>
            <div className="pulse-head"><strong>{x.label}</strong><Link href="/cidade/encomendas" className="link small-up">abrir</Link></div>
            <div className="pulse-main">{x.main}</div>
            {x.sub ? <div className="small-up muted">{x.sub}</div> : null}
            {x.l?.enabled ? (
              <button className="btn sm" disabled={busy === x.kind} onClick={() => void pause(x.kind, !x.l!.paused)}>
                {x.l.paused ? `Voltar a aceitar ${x.kind === "moto" ? "corridas" : "encomendas"}` : "Pausar novos pedidos"}
              </button>
            ) : null}
          </div>
        ))}
      </div>
      <div className="pulse-tools">
        <span className={`pulse-chip ${pulse.kitchens.length ? "warn" : ""}`}>
          {pulse.kitchens.length ? `Cozinha cheia: ${plural(pulse.kitchens.length, "loja", "lojas")}` : "Nenhuma loja em cozinha cheia"}
        </span>
        <Link href="/cidade/caixa" className={`pulse-chip ${pulse.cash_at_limit ? "bad" : pulse.cash_near_limit ? "warn" : ""}`}>
          {cash ? `Dinheiro na mão: ${pulse.cash_at_limit} no limite, ${pulse.cash_near_limit} perto` : "Ninguém perto do limite de dinheiro"}
        </Link>
        {pulse.boost_until ? (
          <span className="pulse-chip on">
            Bônus do pico ligado até {hm.format(new Date(pulse.boost_until))}
            <button className="link small-up" disabled={busy === "boost"} onClick={() => void boost(false)}>desligar</button>
          </span>
        ) : (
          <>
            <Link href="/cidade/pico" className={`pulse-chip ${pulse.peak_now ? "on" : ""}`}>
              {pulse.peak_now ? `Horário de pico agora · bônus ${pulse.peak_bonus ? "ligado" : "desligado"}` : "Fora do horário de pico"}
            </Link>
            {!pulse.peak_bonus ? (
              <button className={`pulse-chip action ${short ? "bad" : ""}`} disabled={busy === "boost"} onClick={() => void boost(true)}>
                Ligar bônus por 1 hora{pulse.peak_bonus_cents ? ` (+${formatBRL(pulse.peak_bonus_cents)} por entrega)` : ""}
              </button>
            ) : null}
          </>
        )}
        {shortR?.active ? (
          <span className="pulse-chip warn">
            Entrega curta: lojas só até {String(shortR.km).replace(".", ",")} km
            <button className="link small-up" disabled={busy === "short"} onClick={() => void shortNormal(true)}>voltar ao normal por 30 min</button>
          </span>
        ) : shortR?.off_until ? (
          <span className="pulse-chip">
            Entrega normal até {hm.format(new Date(shortR.off_until))}
            <button className="link small-up" disabled={busy === "short"} onClick={() => void shortNormal(false)}>encurtar de novo</button>
          </span>
        ) : null}
        {recentPeak ? (
          <Link href="/cidade/pico#resumos" className={`pulse-chip ${recentPeak.summary.late >= 5 ? "warn" : ""}`}>
            Pico acabou às {hm.format(new Date(recentPeak.ended_at))}: {recentPeak.summary.orders} pedidos, {recentPeak.summary.late} atrasados · ver resumo
          </Link>
        ) : null}
        <Link href="/cidade/taxas" className={`pulse-chip ${pulse.rain ? "on" : ""}`}>{pulse.rain ? "Chuva ligada" : "Chuva desligada"}</Link>
      </div>
      {pulse.kitchens.length ? (
        <details className="pulse-kitchens">
          <summary>Lojas com prazo maior ou pausadas agora</summary>
          <ul>
            {pulse.kitchens.map((k) => (
              <li key={k.id}>
                <span className="grow"><strong>{k.name}</strong>{" "}
                  {k.paused_until ? `pausada até ${hm.format(new Date(k.paused_until))}` : `+${k.extra_minutes} min no prazo${k.until ? ` até ${hm.format(new Date(k.until))}` : ""}`}
                  {k.auto ? " · ligado sozinho" : ""}
                </span>
                {k.extra_minutes > 0 ? <button className="btn sm" disabled={busy === k.id} onClick={() => void normal(k.id)}>Voltar ao prazo normal</button> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {error ? <p className="error-text small-up">{error}</p> : null}
    </section>
  );
}
