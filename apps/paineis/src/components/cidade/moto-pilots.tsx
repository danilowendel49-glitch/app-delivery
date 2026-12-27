"use client";

// Mototaxistas da cidade: conferir os documentos (CNH com EAR, curso, moto, antecedentes, capacete) e aprovar, recusar ou suspender.
// Só o franqueado decide (o banco confere). O telefone aparece mascarado.
import { useEffect, useState } from "react";
import { MOTO_PILOT_DOCS } from "@app/shared";
import { StatusTag, Loading } from "@/components/ui";
import { getSupabase } from "@/lib/supabase";

type Pilot = {
  id: string; name: string; phone: string | null; status: string; age: number; cnh_category: string; cnh_years: number;
  vehicle_model: string | null; vehicle_year: number | null; plate: string; is_woman: boolean; documents: Record<string, string>;
  moto_only: boolean; delivery_status: string | null; online: boolean; rating: number | null; rides_done: number;
  review_note: string | null; created_at: string;
};
const STATUS: Record<string, [string, string]> = {
  em_analise: ["Em análise", "warn"], aprovado: ["Aprovado", "ok"], recusado: ["Recusado", "bad"], suspenso: ["Suspenso", "bad"],
};

export function MotoPilots({ cityId }: { cityId: string }) {
  const [pilots, setPilots] = useState<Pilot[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    void getSupabase().rpc("city_moto_pilots", { city: cityId }).then(({ data, error: err }) => {
      if (!active) return;
      if (err) setError(err.message);
      setPilots((data ?? []) as unknown as Pilot[]);
    });
    return () => { active = false; };
  }, [cityId, version]);

  if (!pilots) return <Loading kind="page" />;
  const current = pilots.find((p) => p.id === open) ?? null;
  return (
    <>
      <div className="tip">A lei pede 21 anos ou mais, CNH categoria A há pelo menos 2 anos com EAR (exerce atividade remunerada) e o curso de mototaxista. O app já confere as datas; aqui você confere as fotos.</div>
      {error ? <p className="error">{error}</p> : null}
      <table className="table" aria-label="Mototaxistas">
        <thead><tr><th>Nome</th><th>Situação</th><th>CNH</th><th>Moto</th><th>Também entrega?</th><th /></tr></thead>
        <tbody>
          {pilots.length === 0 ? <tr><td colSpan={6} className="muted td-empty">Nenhum cadastro de mototaxista ainda. Eles se cadastram pelo app empresarial.</td></tr> : null}
          {pilots.map((p) => (
            <tr key={p.id}>
              <td><strong>{p.name}</strong><br /><span className="muted">{p.phone ?? ""} · {p.age} anos{p.is_woman ? " · mulher" : ""}</span></td>
              <td><StatusTag tone={(STATUS[p.status]?.[1] ?? "warn") as "ok" | "warn" | "bad"}>{STATUS[p.status]?.[0] ?? p.status}</StatusTag>{p.online ? <><br /><span className="muted">online agora</span></> : null}</td>
              <td>{p.cnh_category} · {p.cnh_years} anos</td>
              <td>{p.vehicle_model ?? "—"}{p.vehicle_year ? ` ${p.vehicle_year}` : ""}<br /><span className="muted">{p.plate}</span></td>
              <td>{p.moto_only ? "Só mototáxi" : `Entregador ${p.delivery_status === "aprovado" ? "aprovado" : "em análise"}`}</td>
              <td><button className="btn sm" onClick={() => setOpen(p.id)}>Conferir</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      {current ? <PilotDrawer pilot={current} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); setVersion((v) => v + 1); }} /> : null}
    </>
  );
}

function PilotDrawer({ pilot, onClose, onChanged }: { pilot: Pilot; onClose: () => void; onChanged: () => void }) {
  const [urls, setUrls] = useState<Record<string, string> | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const entries = Object.entries(pilot.documents ?? {});
    void getSupabase().storage.from("partner-docs").createSignedUrls(entries.map(([, path]) => path), 600).then(({ data }) => {
      const map: Record<string, string> = {};
      entries.forEach(([key], i) => { const u = data?.[i]?.signedUrl; if (u) map[key] = u; });
      setUrls(map);
    });
  }, [pilot.documents]);

  const decide = async (decision: "aprovado" | "recusado" | "suspenso") => {
    setBusy(true);
    setError(null);
    const { error: err } = await getSupabase().rpc("city_review_moto_pilot", { pilot: pilot.id, decision, note: note.trim() || undefined });
    setBusy(false);
    if (err) setError(err.message); else onChanged();
  };

  return (
    <div className="drawer-bg" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()} aria-label={`Mototaxista ${pilot.name}`}>
        <div className="row"><h2 className="h1">{pilot.name}</h2><button className="btn sm" onClick={onClose}>Fechar</button></div>
        <div className="card stack">
          <p>{pilot.age} anos · CNH {pilot.cnh_category} há {pilot.cnh_years} anos · {pilot.vehicle_model ?? "moto"} {pilot.vehicle_year ?? ""} · {pilot.plate}</p>
          {pilot.rating ? <p>Nota {String(pilot.rating).replace(".", ",")} · {pilot.rides_done} corridas</p> : null}
          {pilot.review_note ? <p className="muted">Última observação: {pilot.review_note}</p> : null}
        </div>
        <div className="card stack">
          <h2>Documentos</h2>
          {MOTO_PILOT_DOCS.map((d) => (
            <div key={d.key}>
              <p><strong>{d.label}</strong> <span className="muted">· {d.hint}</span></p>
              {urls?.[d.key] ? <a href={urls[d.key]} target="_blank" rel="noreferrer"><img src={urls[d.key]} alt={d.label} style={{ maxWidth: "100%", maxHeight: 220, borderRadius: 8 }} /></a>
                : <p className="muted">{!pilot.documents?.[d.key] ? "Não enviado" : urls === null ? "Carregando a foto…" : "Foto não encontrada"}</p>}
            </div>
          ))}
        </div>
        <div className="card form">
          <h2>Decisão</h2>
          <input className="input" aria-label="Motivo" placeholder="Motivo (obrigatório para recusar ou suspender)" value={note} onChange={(e) => setNote(e.target.value)} />
          {error ? <p className="error">{error}</p> : null}
          <div className="row-left">
            {pilot.status !== "aprovado" ? <button className="btn primary" disabled={busy} onClick={() => void decide("aprovado")}>Aprovar mototaxista</button> : null}
            {pilot.status === "em_analise" ? <button className="btn" disabled={busy || !note.trim()} onClick={() => void decide("recusado")}>Recusar</button> : null}
            {pilot.status === "aprovado" ? <button className="btn" disabled={busy || !note.trim()} onClick={() => void decide("suspenso")}>Suspender</button> : null}
          </div>
        </div>
      </aside>
    </div>
  );
}
