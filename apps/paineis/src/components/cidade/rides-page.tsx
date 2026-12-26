"use client";

// Encomendas da cidade: acompanhar as que estão andando, passar para um entregador, cancelar, confirmar a entrega ou a volta,
// ver o resumo do mês e mudar preço, parte do app e regras. O mototáxi aparece só como "desligado" (quem liga é a rede).
import { useEffect, useMemo, useState } from "react";
import { formatBRL, rideScheduleLabel, rideStatusLabel } from "@app/shared";
import { getSupabase } from "@/lib/supabase";
import { useAccess } from "@/lib/use-access";
import { useCity } from "./city-context";
import { MotoPilots } from "./moto-pilots";
import { StatusTag } from "@/components/ui";
import { RideEvidence } from "./ride-evidence";

type Ride = {
  id: string; number: number; kind: string; mode: string; status: string; price_cents: number; commission_cents: number;
  payment_method: string; pickup: string | null; dropoff: string | null; distance_km: number; description: string | null;
  size: string | null; declared_cents: number | null; customer: string | null; partner: string | null; dispatch_alert: boolean;
  created_at: string; accepted_at: string | null; finished_at: string | null; cancel_reason: string | null;
  sos_at?: string | null; women_only?: boolean;
};
type Partner = { id: string; name: string; online: boolean; busy: boolean; status: string };
type Settings = Record<string, unknown> & {
  enabled: boolean; paused: boolean; pause_note: string | null; commission_mode: "pct" | "fixo"; loss_paid_by: "operacao" | "entregador";
};
type Kind = "encomenda" | "moto";
type Report = {
  total: number; done: number; returned: number; cancelled: number; no_partner: number; problems: number; gross_cents: number;
  commission_cents: number; avg_km: number; avg_minutes: number; rating: number | null;
  top_routes: { from: string | null; to: string | null; count: number }[];
  by_day: { day: string; count: number; commission_cents: number }[];
  partners: { name: string; count: number; earned_cents: number }[];
};

const OPEN = ["procurando", "a_caminho", "coletado", "em_viagem", "devolvendo"];
const hm = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const first = (name: string | null) => (name ?? "").replace(/\s*\(teste\)/i, "").split(" ")[0] || "—";
const toReais = (cents: unknown) => (Number(cents ?? 0) / 100).toFixed(2).replace(".", ",");
const toPct = (bp: unknown) => String(Number(bp ?? 0) / 100).replace(".", ",");
const parseNum = (text: string) => Number(text.trim().replace(/\./g, "").replace(",", "."));

// Campos de dinheiro (R$), porcentagem e número inteiro do formulário de regras
const MONEY: [string, string][] = [
  ["base_cents", "Saída (R$)"], ["per_km_cents", "Por km (R$)"], ["min_cents", "Mínimo (R$)"], ["extra_cents", "Taxa da encomenda (R$)"],
  ["size_m_cents", "Adicional pacote médio (R$)"], ["size_g_cents", "Adicional pacote grande (R$)"],
  ["wait_per_minute_cents", "Espera por minuto (R$)"], ["max_declared_cents", "Valor máximo do item (R$)"],
];
const PCT: [string, string][] = [
  ["night_bp", "Noite (%)"], ["holiday_bp", "Feriado (%)"], ["rain_bp", "Chuva (%)"], ["max_surcharge_bp", "Teto dos adicionais (%)"],
  ["return_bp", "Volta do item (% da corrida)"],
];
// Colunas de largura fixa: um campo sozinho na linha não estica até o fim
const GRID = { gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))" } as const;
const INT: [string, string][] = [["wait_free_minutes", "Minutos de espera grátis"], ["max_km", "Distância máxima (km)"], ["search_minutes", "Procurar entregador por (min)"]];

function downloadReport(cityName: string, kind: Kind, r: Report) {
  const brl = (c: number) => (c / 100).toFixed(2).replace(".", ",");
  const rows = [
    [`${kind === "moto" ? "Mototáxi" : "Encomendas"} - ${cityName} - últimos 30 dias`],
    ["Total", String(r.total)], ["Finalizadas", String(r.done)], ["Canceladas", String(r.cancelled)], ["Sem piloto/entregador", String(r.no_partner)],
    ["Com imprevisto", String(r.problems)], ["Valor das corridas (R$)", brl(r.gross_cents)], ["Parte do app (R$)", brl(r.commission_cents)],
    ["Distância média (km)", String(r.avg_km).replace(".", ",")], ["Tempo médio (min)", String(r.avg_minutes)], [],
    ["Dia", "Quantidade", "Parte do app (R$)"], ...r.by_day.map((d) => [d.day.split("-").reverse().join("/"), String(d.count), brl(d.commission_cents)]), [],
    [kind === "moto" ? "Piloto" : "Entregador", "Quantidade", "Ganhou (R$)"], ...r.partners.map((p) => [p.name.replace(/\s*\(teste\)/i, ""), String(p.count), brl(p.earned_cents)]),
  ];
  const csv = "\uFEFF" + rows.map((row) => row.map((c) => `"${c.replace(/"/g, '""')}"`).join(";")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = `${kind}-${cityName.toLowerCase().replace(/\s+/g, "-")}-30-dias.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type Scheduled = { id: string; kind: Kind; scheduled_for: string; estimate_cents: number; pickup_neighborhood: string | null; dropoff_neighborhood: string | null; customer: string | null };

export function RidesPage() {
  const { city } = useCity();
  const [rides, setRides] = useState<Ride[] | null>(null);
  const [scheduled, setScheduled] = useState<Scheduled[]>([]);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [settings, setSettings] = useState<Record<string, Settings>>({});
  const [report, setReport] = useState<Report | null>(null);
  const [reportKind, setReportKind] = useState<Kind>("encomenda");
  const network = useAccess().roles.some((r) => r.role === "rede_admin");
  const [tab, setTab] = useState<"agora" | "regras" | "resumo" | "pilotos">("agora");
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let active = true;
    const db = getSupabase();
    const load = () => Promise.all([
      db.rpc("city_rides", { city: city.id, only_open: true }),
      db.rpc("city_people", { city: city.id }),
      db.rpc("ride_settings_get", { city: city.id }),
      db.rpc("city_ride_report", { city: city.id, kind: reportKind, days: 30 }),
      db.rpc("city_ride_schedules", { city: city.id }),
    ]).then(([r, p, s, rep, sch]) => {
      if (!active) return;
      setNow(Date.now());
      const err = r.error ?? s.error ?? rep.error;
      if (err) setError(err.message);
      setRides((r.data ?? []) as unknown as Ride[]);
      setPartners(((p.data as { partners?: Partner[] } | null)?.partners ?? []));
      setSettings((s.data ?? {}) as unknown as Record<string, Settings>);
      setReport(rep.data as unknown as Report);
      setScheduled((sch.data ?? []) as unknown as Scheduled[]);
    });
    void load();
    const t = setInterval(load, 20_000);
    return () => { active = false; clearInterval(t); };
  }, [city.id, version, reportKind]);

  const reload = () => setVersion((v) => v + 1);
  const open = useMemo(() => (rides ?? []).filter((r) => OPEN.includes(r.status)), [rides]);
  const closed = useMemo(() => (rides ?? []).filter((r) => !OPEN.includes(r.status)), [rides]);
  const current = (rides ?? []).find((r) => r.id === selected) ?? null;
  const enc = settings.encomenda;
  const moto = settings.moto;

  return (
    <>
      <div className="row">
        <div><p className="muted">{city.name} · levar e buscar coisas com os entregadores da cidade</p><h1 className="h1">Encomendas e mototáxi</h1></div>
        <div>
        {enc ? <StatusTag tone={!enc.enabled ? "off" : enc.paused ? "warn" : "ok"}>{!enc.enabled ? "Encomendas desligadas" : enc.paused ? "Encomendas pausadas" : "Encomendas ligadas"}</StatusTag> : null}
        {moto ? <StatusTag tone={moto.enabled ? (moto.paused ? "warn" : "ok") : "off"}>{moto.enabled ? (moto.paused ? "Mototáxi pausado" : "Mototáxi ligado") : "Mototáxi desligado"}</StatusTag> : null}
        </div>
      </div>
      <div className="tabs" role="group" aria-label="Partes da tela">
        {(["agora", "regras", "resumo", "pilotos"] as const).map((t) => (
          <button key={t} aria-pressed={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
            {t === "agora" ? `Agora${open.length ? ` (${open.length})` : ""}` : t === "regras" ? "Preço e regras" : t === "resumo" ? "Resumo do mês" : "Mototaxistas"}
          </button>
        ))}
      </div>
      {error ? <p className="error">{error}</p> : null}
      {ok ? <p><span className="ok-msg">{ok}</span></p> : null}

      {tab === "agora" ? (
        rides === null ? <p className="muted">Carregando…</p> : (
          <>
            {enc && !enc.enabled ? <div className="tip">As encomendas estão desligadas nesta cidade. Ligue em <b>Preço e regras</b> para o botão aparecer no app do cliente.</div> : null}
            <table className="table" aria-label="Encomendas andando">
              <thead><tr><th>Nº</th><th>Situação</th><th>De → para</th><th>Item</th><th>Entregador</th><th>Valor</th><th /></tr></thead>
              <tbody>
                {open.length === 0 ? <tr><td colSpan={7} className="muted">Nenhuma encomenda andando agora.</td></tr> : null}
                {open.map((r) => (
                  <tr key={r.id}>
                    <td><strong>#{r.number}</strong><br /><span className="muted">{hm(r.created_at)} · {Math.round((now - new Date(r.created_at).getTime()) / 60000)} min</span></td>
                    <td>{r.sos_at ? <StatusTag tone="bad">Emergência</StatusTag> : r.dispatch_alert ? <StatusTag tone="bad">{r.kind === "moto" ? "Sem piloto" : "Sem entregador"}</StatusTag> : <StatusTag tone={r.status === "devolvendo" ? "warn" : r.status === "procurando" ? "off" : "ok"}>{rideStatusLabel(r.status, r.kind as "encomenda" | "moto")}</StatusTag>}</td>
                    <td>{r.pickup ?? "—"} → {r.dropoff ?? "—"}<br /><span className="muted">{String(r.distance_km).replace(".", ",")} km · {r.kind === "moto" ? "corrida" : r.mode === "buscar" ? "buscar" : "levar"}</span></td>
                    <td>{r.kind === "moto" ? <>Passageiro{r.women_only ? <span className="muted"> · piloto mulher</span> : null}</> : <>{r.description ?? "—"}{r.size ? <span className="muted"> · {r.size}</span> : null}</>}</td>
                    <td>{r.partner ? first(r.partner) : <span className="muted">procurando…</span>}</td>
                    <td>{formatBRL(r.price_cents)}<br /><span className="muted">{r.payment_method === "dinheiro" ? "dinheiro" : "Pix direto"}</span></td>
                    <td><button className="btn sm" onClick={() => setSelected(r.id)}>Abrir</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {scheduled.length ? (
              <table className="table" aria-label="Agendadas">
                <thead><tr><th>Quando</th><th>Serviço</th><th>De → para</th><th>Cliente</th><th>Estimativa</th></tr></thead>
                <tbody>
                  {scheduled.map((x) => (
                    <tr key={x.id}>
                      <td><strong>{rideScheduleLabel(x.scheduled_for)}</strong><br /><span className="muted">sai 15 min antes</span></td>
                      <td>{x.kind === "moto" ? "Mototáxi" : "Encomenda"}</td>
                      <td>{x.pickup_neighborhood ?? "—"} → {x.dropoff_neighborhood ?? "—"}</td>
                      <td>{x.customer ?? "—"}</td>
                      <td>{formatBRL(x.estimate_cents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            <table className="table" aria-label="Encomendas encerradas nas últimas 12 horas">
              <thead><tr><th>Nº</th><th>Como terminou</th><th>De → para</th><th>Entregador</th><th>Valor</th><th>Parte do app</th></tr></thead>
              <tbody>
                {closed.length === 0 ? <tr><td colSpan={6} className="muted">Nenhuma encomenda encerrada nas últimas 12 horas.</td></tr> : null}
                {closed.map((r) => (
                  <tr key={r.id}>
                    <td><strong>#{r.number}</strong><br /><span className="muted">{hm(r.created_at)}</span></td>
                    <td><StatusTag tone={r.status === "finalizada" ? "ok" : r.status === "devolvida" ? "warn" : "bad"}>{rideStatusLabel(r.status, r.kind as "encomenda" | "moto")}</StatusTag>{r.cancel_reason ? <><br /><span className="muted">{r.cancel_reason}</span></> : null}</td>
                    <td>{r.pickup ?? "—"} → {r.dropoff ?? "—"}</td>
                    <td>{first(r.partner)}</td>
                    <td>{formatBRL(r.price_cents)}</td>
                    <td>{r.status === "cancelada" ? "—" : formatBRL(r.commission_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )
      ) : null}

      {tab === "regras" ? (
        !enc ? <p className="muted">Carregando…</p> : (
          <>
            <h2 className="h2">Encomendas</h2>
            <SettingsForm key={`${city.id}:e:${JSON.stringify(enc)}`} kind="encomenda" network={network} cityId={city.id} settings={enc}
              onSaved={(text) => { setError(null); setOk(text); reload(); }} onError={(m) => { setOk(null); setError(m); }} />
            <h2 className="h2" style={{ marginTop: 12 }}>Mototáxi</h2>
            {moto ? <SettingsForm key={`${city.id}:m:${JSON.stringify(moto)}`} kind="moto" network={network} cityId={city.id} settings={moto}
              onSaved={(text) => { setError(null); setOk(text); reload(); }} onError={(m) => { setOk(null); setError(m); }} /> : null}
          </>
        )
      ) : null}

      {tab === "resumo" ? (
        !report ? <p className="muted">Carregando…</p> : (
          <>
            <div className="row">
              <div className="seg" role="group" aria-label="Serviço do resumo">
                {(["encomenda", "moto"] as const).map((k) => (
                  <button key={k} type="button" aria-pressed={reportKind === k} className={reportKind === k ? "on" : ""} onClick={() => setReportKind(k)}>{k === "moto" ? "Mototáxi" : "Encomendas"}</button>
                ))}
              </div>
              <button className="btn" onClick={() => downloadReport(city.name, reportKind, report)}>Baixar planilha (prefeitura e contador)</button>
            </div>
            <div className="kpis" style={{ marginTop: 0 }}>
              <div className="card kpi"><p>{reportKind === "moto" ? "Corridas" : "Encomendas"} (30 dias)</p><strong>{report.total}</strong><p>{report.done} entregues · {report.returned} voltaram · {report.cancelled} canceladas</p></div>
              <div className="card kpi"><p>Valor das corridas</p><strong>{formatBRL(report.gross_cents)}</strong><p>com espera e volta</p></div>
              <div className="card kpi"><p>Parte do app</p><strong>{formatBRL(report.commission_cents)}</strong><p>sai do repasse {reportKind === "moto" ? "do piloto" : "do entregador"}</p></div>
              <div className="card kpi"><p>Sem entregador</p><strong>{report.no_partner}</strong><p>canceladas por ninguém aceitar</p></div>
              <div className="card kpi"><p>Distância e tempo</p><strong>{String(report.avg_km).replace(".", ",")} km</strong><p>{report.avg_minutes} min do pedido à entrega</p></div>
              <div className="card kpi"><p>Nota dos clientes</p><strong>{report.rating ? String(report.rating).replace(".", ",") : "—"}</strong><p>{report.problems} com imprevisto</p></div>
            </div>
            <table className="table" aria-label="Caminhos mais pedidos">
              <thead><tr><th>Caminhos mais pedidos</th><th>Encomendas</th></tr></thead>
              <tbody>
                {report.top_routes.length === 0 ? <tr><td colSpan={2} className="muted">Ainda sem encomendas.</td></tr> : null}
                {report.top_routes.map((t, i) => <tr key={i}><td>{t.from ?? "—"} → {t.to ?? "—"}</td><td>{t.count}</td></tr>)}
              </tbody>
            </table>
            <table className="table" aria-label="Entregadores nas encomendas">
              <thead><tr><th>{reportKind === "moto" ? "Piloto" : "Entregador"}</th><th>{reportKind === "moto" ? "Corridas" : "Encomendas"}</th><th>Ganhou</th></tr></thead>
              <tbody>
                {report.partners.length === 0 ? <tr><td colSpan={3} className="muted">Nenhum entregador fez encomenda ainda.</td></tr> : null}
                {report.partners.map((p) => <tr key={p.name}><td>{first(p.name)}</td><td>{p.count}</td><td>{formatBRL(p.earned_cents)}</td></tr>)}
              </tbody>
            </table>
          </>
        )
      ) : null}

      {tab === "pilotos" ? <MotoPilots cityId={city.id} /> : null}

      {current ? <RideDrawer ride={current} partners={partners} onClose={() => setSelected(null)} onChanged={() => { setSelected(null); reload(); }} /> : null}
    </>
  );
}

function SettingsForm({ kind, network, cityId, settings, onSaved, onError }: {
  kind: Kind; network: boolean; cityId: string; settings: Settings; onSaved: (text: string) => void; onError: (m: string) => void;
}) {
  const moto = kind === "moto";
  const money = moto ? MONEY.filter(([k]) => !["extra_cents", "size_m_cents", "size_g_cents", "max_declared_cents"].includes(k)) : MONEY;
  const pct = PCT.filter(([k]) => !moto || k !== "return_bp");
  const initial = useMemo(() => {
    const f: Record<string, string> = {};
    for (const [k] of money) f[k] = toReais(settings[k]);
    for (const [k] of pct) f[k] = toPct(settings[k]);
    for (const [k] of INT) f[k] = String(settings[k] ?? "");
    f.commission_bp = toPct(settings.commission_bp);
    f.commission_fixed_cents = toReais(settings.commission_fixed_cents);
    f.pause_note = settings.pause_note ?? "";
    return f;
  }, [settings]); // eslint-disable-line react-hooks/exhaustive-deps
  const [form, setForm] = useState(initial);
  const [mode, setMode] = useState(settings.commission_mode);
  const [loss, setLoss] = useState(settings.loss_paid_by);
  const [busy, setBusy] = useState(false);

  const save = async (changes: Record<string, unknown>, text: string) => {
    setBusy(true);
    const { error } = await getSupabase().rpc("ride_settings_save", { city: cityId, kind, changes: changes as never });
    setBusy(false);
    if (error) onError(error.message); else onSaved(text);
  };
  const saveAll = () => {
    const changes: Record<string, unknown> = { commission_mode: mode, pause_note: form.pause_note };
    if (!moto) changes.loss_paid_by = loss;
    for (const [k, label] of [...money, ["commission_fixed_cents", "Parte do app (R$)"] as [string, string]]) {
      const v = parseNum(form[k] ?? "");
      if (!Number.isFinite(v) || v < 0) return onError(`Confira o campo "${label}": use reais, por exemplo 4,00.`);
      changes[k] = Math.round(v * 100);
    }
    for (const [k, label] of [...pct, ["commission_bp", "Parte do app (%)"] as [string, string]]) {
      const v = parseNum(form[k] ?? "");
      if (!Number.isFinite(v) || v < 0 || v > 100) return onError(`Confira o campo "${label}": use um número de 0 a 100.`);
      changes[k] = Math.round(v * 100);
    }
    for (const [k, label] of INT) {
      const v = Number(form[k]);
      if (!Number.isInteger(v) || v < 0) return onError(`Confira o campo "${label}": use um número inteiro.`);
      changes[k] = v;
    }
    void save(changes, moto ? "Preço e regras do mototáxi salvos." : "Preço e regras das encomendas salvos.");
  };
  const field = (k: string, label: string) => (
    <label key={k}>{label}<input className="input" inputMode="decimal" aria-label={label} value={form[k] ?? ""}
      onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></label>
  );

  return (
    <>
      <section className="card stack">
        <h2>No app do cliente</h2>
        {moto && !settings.enabled ? <p className="muted">Desligado. Fica pronto no app, mas só a rede liga, depois da autorização da prefeitura, da conversa com o advogado e do seguro dos passageiros.</p> : null}
        {moto && settings.enabled && !network ? <p className="muted">Ligado pela rede. Você pode desligar ou pausar quando precisar; para ligar de novo, fale com a rede.</p> : null}
        <div className="row-left">
          <label className="check"><input type="checkbox" aria-label={moto ? "Mototáxi ligado" : "Encomendas ligadas"} checked={settings.enabled} disabled={busy || (moto && !network && !settings.enabled)}
            onChange={(e) => void save({ enabled: e.target.checked }, e.target.checked ? (moto ? "Mototáxi ligado: o botão aparece no app do cliente." : "Encomendas ligadas: o botão aparece no app do cliente.") : (moto ? "Mototáxi desligado." : "Encomendas desligadas."))} /> {moto ? "Mototáxi ligado" : "Encomendas ligadas"}{moto && !network ? (settings.enabled ? " (você pode desligar; ligar de novo só pela rede)" : " (só a rede liga)") : ""}</label>
          <label className="check"><input type="checkbox" aria-label="Pausar agora" checked={settings.paused} disabled={busy || !settings.enabled}
            onChange={(e) => void save({ paused: e.target.checked, pause_note: form.pause_note }, e.target.checked ? "Encomendas pausadas. O cliente vê o aviso." : "Encomendas de volta.")} /> Pausar agora (chuva forte, falta de {moto ? "piloto" : "entregador"})</label>
        </div>
        <label className="stack">Aviso para o cliente quando pausado (opcional)
          <input className="input" aria-label="Aviso da pausa" placeholder="Ex.: voltamos às 18h" value={form.pause_note} onChange={(e) => setForm({ ...form, pause_note: e.target.value })} /></label>
      </section>

      <section className="card stack">
        <h2>Preço da corrida</h2>
        <p className="muted">Preço = saída + km × valor por km, nunca abaixo do mínimo. Os adicionais de noite, feriado e chuva somam, até o teto.</p>
        <div className="form-grid" style={GRID}>{money.filter(([k]) => !["wait_per_minute_cents", "max_declared_cents"].includes(k)).map(([k, l]) => field(k, l))}</div>
        <div className="form-grid" style={GRID}>{pct.filter(([k]) => k !== "return_bp").map(([k, l]) => field(k, l))}</div>
      </section>

      <section className="card stack">
        <h2>Parte do app</h2>
        <p className="muted">O dinheiro fica com o {moto ? "piloto" : "entregador"}. A parte do app sai do que ele tem a receber no repasse.</p>
        <div className="row-left">
          <label className="check"><input type="radio" name={`commission_mode_${kind}`} checked={mode === "pct"} onChange={() => setMode("pct")} /> Porcentagem</label>
          <label className="check"><input type="radio" name={`commission_mode_${kind}`} checked={mode === "fixo"} onChange={() => setMode("fixo")} /> Valor fixo por {moto ? "corrida" : "encomenda"}</label>
        </div>
        <div className="form-grid" style={GRID}>{mode === "pct" ? field("commission_bp", "Parte do app (%)") : field("commission_fixed_cents", "Parte do app (R$)")}</div>
      </section>

      <section className="card stack">
        <h2>{moto ? "Espera e segurança" : "Espera, volta e segurança"}</h2>
        <div className="form-grid" style={GRID}>{INT.map(([k, l]) => field(k, moto ? l.replace("entregador", "piloto") : l))}{field("wait_per_minute_cents", "Espera por minuto (R$)")}{moto ? null : field("return_bp", "Volta do item (% da corrida)")}</div>
        {moto ? (
          <div className="row-left">
            <label className="check"><input type="checkbox" aria-label="Primeira corrida com piloto bem avaliado" checked={!!settings.first_ride_top_rated} disabled={busy}
              onChange={(e) => void save({ first_ride_top_rated: e.target.checked }, "Regra da 1ª corrida salva.")} /> 1ª corrida do cliente só com piloto nota 4,7 ou mais</label>
            <label className="check"><input type="checkbox" aria-label="Opção piloto mulher" checked={!!settings.women_option} disabled={busy}
              onChange={(e) => void save({ women_option: e.target.checked }, e.target.checked ? "Opção piloto mulher ligada." : "Opção piloto mulher desligada.")} /> Passageira pode pedir piloto mulher</label>
          </div>
        ) : (
          <div className="row-left">
            <label className="check"><input type="checkbox" aria-label="Código de coleta" checked={settings.pickup_code !== false} disabled={busy}
              onChange={(e) => void save({ pickup_code: e.target.checked }, e.target.checked ? "Código de coleta ligado." : "Código de coleta desligado.")} /> Pedir código de 4 números na coleta</label>
            <label className="check"><input type="checkbox" aria-label="Foto na coleta e na entrega" checked={settings.photo_proof !== false} disabled={busy}
              onChange={(e) => void save({ photo_proof: e.target.checked }, e.target.checked ? "Foto na coleta e na entrega ligada." : "Foto na coleta e na entrega desligada.")} /> Entregador tira foto do item na coleta e na entrega</label>
          </div>
        )}
        {moto ? null : <div className="form-grid" style={GRID}>
          {field("max_declared_cents", "Valor máximo do item (R$)")}
          <label style={{ gridColumn: "span 2" }}>Se o item sumir ou quebrar, quem devolve ao cliente
            <select className="input" aria-label="Quem paga o item perdido" value={loss} onChange={(e) => setLoss(e.target.value as Settings["loss_paid_by"])}>
              <option value="operacao">A operação (pode cobrar do entregador se foi culpa dele)</option>
              <option value="entregador">O entregador</option>
            </select></label>
        </div>}
      </section>
      <div className="row-left"><button className="btn primary" disabled={busy} onClick={saveAll}>{moto ? "Salvar preço e regras do mototáxi" : "Salvar preço e regras"}</button></div>
    </>
  );
}

function RideDrawer({ ride, partners, onClose, onChanged }: { ride: Ride; partners: Partner[]; onClose: () => void; onChanged: () => void }) {
  const [pick, setPick] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(true);
    setError(null);
    const { error: err } = await fn();
    setBusy(false);
    if (err) return setError(err.message);
    onChanged();
  };
  const db = getSupabase();
  const beforePickup = ["procurando", "a_caminho"].includes(ride.status);

  return (
    <div className="drawer-bg" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()} aria-label={`Encomenda ${ride.number}`}>
        <div className="row"><h2 className="h1">{ride.kind === "moto" ? "Corrida" : "Encomenda"} #{ride.number}</h2><button className="btn sm" onClick={onClose}>Fechar</button></div>
        <div className="card stack">
          <p><strong>{rideStatusLabel(ride.status)}</strong> · {ride.mode === "buscar" ? "buscar para o cliente" : "levar do cliente"}</p>
          <p>{ride.pickup ?? "—"} → {ride.dropoff ?? "—"} · {String(ride.distance_km).replace(".", ",")} km</p>
          <p>{ride.description ?? "—"}{ride.size ? ` · pacote ${ride.size}` : ""}{ride.declared_cents ? ` · vale ${formatBRL(ride.declared_cents)}` : ""}</p>
          <p>Cliente: {first(ride.customer)} · Entregador: {ride.partner ? first(ride.partner) : "ainda ninguém"}</p>
          <p>{formatBRL(ride.price_cents)} em {ride.payment_method === "dinheiro" ? "dinheiro" : "Pix direto"} · parte do app {formatBRL(ride.commission_cents)}</p>
        </div>
        <RideEvidence rideId={ride.id} />
        {error ? <p className="error">{error}</p> : null}
        {beforePickup ? (
          <div className="card form">
            <h2>{ride.partner ? "Trocar o entregador" : "Passar para um entregador"}</h2>
            <select className="input" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Entregador">
              <option value="">Escolha…</option>
              {partners.filter((p) => p.status === "aprovado").map((p) => (
                <option key={p.id} value={p.id}>{p.name}{p.online ? (p.busy ? " · em entrega" : " · livre") : " · offline"}</option>
              ))}
            </select>
            <button className="btn primary" disabled={!pick || busy} onClick={() => run(() => db.rpc("city_assign_ride", { ride: ride.id, partner: pick }))}>Passar a encomenda</button>
          </div>
        ) : null}
        <div className="card form">
          <h2>Resolver pela central</h2>
          <input className="input" aria-label="Motivo ou observação" placeholder="Motivo ou observação (obrigatório para cancelar)" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="row-left">
            {beforePickup ? <button className="btn" disabled={busy || !note.trim()} onClick={() => run(() => db.rpc("city_cancel_ride", { ride: ride.id, reason: note.trim() }))}>Cancelar a encomenda</button> : null}
            {["coletado", "em_viagem"].includes(ride.status) ? <button className="btn" disabled={busy} onClick={() => run(() => db.rpc("city_finish_ride", { ride: ride.id, note: note.trim() || "Confirmada pela central" }))}>{ride.kind === "moto" ? "Encerrar a corrida" : "Confirmar que foi entregue"}</button> : null}
            {ride.status === "devolvendo" ? <button className="btn" disabled={busy} onClick={() => run(() => db.rpc("city_finish_return", { ride: ride.id, note: note.trim() || "Volta confirmada pela central" }))}>Confirmar que o item voltou</button> : null}
          </div>
        </div>
      </aside>
    </div>
  );
}
