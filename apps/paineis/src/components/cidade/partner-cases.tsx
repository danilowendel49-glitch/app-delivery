"use client";

// Bloqueio com direito de defesa: a central abre o caso com motivo e prova, o entregador se defende no app
// (prazo da cidade, padrão 3 dias) e só o franqueado decide. Caso grave: o franqueado pode parar na hora.
import { CASE_DECISIONS, CASE_REASONS, caseDateText, isGraveReason, type CaseDecision, type PartnerCase } from "@app/shared";
import { useEffect, useState } from "react";
import { StatusTag } from "@/components/ui";
import { getSupabase } from "@/lib/supabase";

const clean = (n: string | null | undefined) => (n ?? "—").replace(/\s*\(teste\)/i, "");
const STATUS = {
  aguardando_defesa: { text: "Esperando a defesa", tone: "warn" },
  para_decidir: { text: "Para decidir", tone: "bad" },
  decidido: { text: "Decidido", tone: "off" },
} as const;
const DECISION_TEXT: Record<CaseDecision, string> = { arquivado: "Arquivado", advertencia: "Advertência", suspensao: "Suspensão", desligamento: "Desligamento" };

// Mesma grade dos formulários da remodelagem: um campo sozinho não estica até o fim
const GRID = { gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))" } as const;
type PartnerOption = { id: string; name: string };

async function uploadEvidence(caseId: string, files: File[]) {
  const db = getSupabase();
  for (const f of files.slice(0, 5)) {
    const ext = f.type === "image/png" ? "png" : f.type === "image/webp" ? "webp" : "jpg";
    const path = `${caseId}/prova-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}.${ext}`;
    const { error: up } = await db.storage.from("partner-cases").upload(path, f, { contentType: f.type || "image/jpeg" });
    if (up) throw new Error("Uma foto não subiu. Confira a internet e junte de novo no caso.");
    const { error } = await db.rpc("case_add_photo", { case_id: caseId, path });
    if (error) throw new Error(error.message);
  }
}

export function OpenCaseForm({ cityId, partners, partnerId, onClose, onDone }: {
  cityId: string; partners: PartnerOption[]; partnerId?: string; onClose: () => void; onDone: (text: string) => void;
}) {
  const [partner, setPartner] = useState(partnerId ?? "");
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [orderNumber, setOrderNumber] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    const db = getSupabase();
    let orderId: string | undefined;
    if (orderNumber.trim()) {
      const { data } = await db.from("orders").select("id").eq("city_id", cityId).eq("number", Number(orderNumber.replace(/\D/g, ""))).maybeSingle();
      if (!data) { setBusy(false); return setError("Pedido não encontrado nesta cidade. Confira o número."); }
      orderId = data.id;
    }
    const { data: id, error: err } = await db.rpc("city_open_partner_case", { partner, reason, details, order_id: orderId });
    if (err || !id) { setBusy(false); return setError(err?.message ?? "Não deu para abrir o caso."); }
    try {
      await uploadEvidence(id as string, files);
    } catch (e) {
      setBusy(false);
      return setError(e instanceof Error ? e.message : "Uma foto não subiu.");
    }
    setBusy(false);
    onDone("Caso aberto. O entregador foi avisado e tem o prazo para se defender, trabalhando normalmente.");
  };

  return (
    <section className="card stack" aria-label="Abrir caso">
      <h2>Abrir caso sobre um entregador</h2>
      <p className="muted">Ele é avisado no app, vê o motivo e tem o prazo da cidade para mandar a defesa. Só o franqueado decide, depois da defesa ou do prazo.</p>
      <div className="form-grid" style={GRID}>
      <label className="field">Entregador
        <select className="input" value={partner} onChange={(e) => setPartner(e.target.value)} aria-label="Entregador">
          <option value="">Escolha…</option>
          {partners.map((p) => <option key={p.id} value={p.id}>{clean(p.name)}</option>)}
        </select>
      </label>
      <label className="field">Motivo
        <select className="input" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Motivo">
          <option value="">Escolha o motivo</option>
          {CASE_REASONS.map(([k, label]) => <option key={k} value={k}>{label}{isGraveReason(k) ? " (grave)" : ""}</option>)}
        </select>
      </label>
      </div>
      <label className="field">O que aconteceu
        <textarea className="input" rows={3} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000}
          placeholder="Conte com datas e horários. O entregador vai ler." aria-label="O que aconteceu" />
      </label>
      <div className="form-grid" style={GRID}>
        <label className="field">Pedido (opcional)
          <input className="input" value={orderNumber} onChange={(e) => setOrderNumber(e.target.value)} inputMode="numeric" placeholder="Ex.: 1234" aria-label="Número do pedido" />
        </label>
        <label className="field">Fotos ou prints (até 5)
          <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 5))} aria-label="Fotos da prova" />
        </label>
      </div>
      {error ? <p className="error">{error}</p> : null}
      <div className="row-left">
        <button className="btn primary" disabled={busy || !partner || !reason || details.trim().length < 10} onClick={() => void submit()}>{busy ? "Abrindo…" : "Abrir caso"}</button>
        <button className="btn" onClick={onClose}>Voltar</button>
      </div>
    </section>
  );
}

function CaseRow({ c, isAdmin, onChange }: { c: PartnerCase; isAdmin: boolean; onChange: () => void }) {
  const [open, setOpen] = useState(false);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [decision, setDecision] = useState<CaseDecision | "">("");
  const [note, setNote] = useState("");
  const [days, setDays] = useState(3);
  const [holdNote, setHoldNote] = useState("");
  const [holding, setHolding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const paths = [...c.evidence, ...c.defense_evidence];
    if (!open || paths.length === 0) return;
    let active = true;
    void getSupabase().storage.from("partner-cases").createSignedUrls(paths, 600).then(({ data }) => {
      if (active && data) setUrls(Object.fromEntries(data.filter((x) => x.signedUrl).map((x) => [x.path, x.signedUrl])));
    });
    return () => { active = false; };
  }, [open, c.evidence, c.defense_evidence]);

  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(true);
    setError(null);
    const { error: err } = await fn();
    setBusy(false);
    if (err) return setError(err.message);
    onChange();
  };
  const st = STATUS[c.status];
  const photos = (list: string[], label: string) => list.length ? (
    <div className="docs">
      {list.map((p, i) => (
        <a key={p} href={urls[p]} target="_blank" rel="noreferrer" className="doc">
          {urls[p] ? <img src={urls[p]} alt={`${label} ${i + 1}`} /> : <span className="muted">…</span>}
          <span>{label} {i + 1}</span>
        </a>
      ))}
    </div>
  ) : null;

  return (
    <article className="stack case-row">
      <div className="row">
        <div className="grow">
          <strong>{clean(c.partner_name)}</strong> · {c.reason_label}{c.grave ? <span className="error-text"> · grave</span> : null}
          <div className="muted small-up">
            Aberto em {caseDateText(c.opened_at)} por {clean(c.opened_by_name)}{c.order_number ? ` · pedido #${c.order_number}` : ""}
            {c.status === "aguardando_defesa" ? ` · defesa até ${caseDateText(c.defense_due)}` : ""}
            {c.held ? " · parado na hora" : ""}
          </div>
        </div>
        <StatusTag tone={st.tone}>{c.decision ? DECISION_TEXT[c.decision] : st.text}</StatusTag>
        <button className="btn sm" onClick={() => setOpen((o) => !o)}>{open ? "Fechar" : "Ver"}</button>
      </div>
      {open ? (
        <section className="stack">
          <p className="case-text">{c.details}</p>
          {photos(c.evidence, "Prova")}
          {c.held && c.hold_note ? <p className="warn-text small-up">Parado na hora: {c.hold_note}</p> : null}
          <section className="card stack">
            <h3>Defesa do entregador</h3>
            {c.defense_at ? <><p className="case-text">{c.defense}</p><span className="muted small-up">Enviada em {caseDateText(c.defense_at)}</span></>
              : <p className="muted">{c.status === "aguardando_defesa" ? `Ainda não mandou. O prazo vai até ${caseDateText(c.defense_due)}.` : "Não mandou defesa no prazo."}</p>}
            {photos(c.defense_evidence, "Defesa")}
          </section>
          {c.decision ? (
            <p><strong>Decisão:</strong> {DECISION_TEXT[c.decision]}{c.suspend_days ? ` de ${c.suspend_days} dia(s)` : ""} · {c.decision_note}
              <span className="muted small-up"> · {clean(c.decided_by_name)}, {c.decided_at ? caseDateText(c.decided_at) : ""}</span></p>
          ) : null}

          {isAdmin && !c.decision && c.grave && !c.held ? (
            holding ? (
              <div className="row">
                <input className="grow input" value={holdNote} onChange={(e) => setHoldNote(e.target.value)} maxLength={500}
                  placeholder="Por que precisa parar agora (o entregador vai ler)" aria-label="Motivo de parar na hora" />
                <button className="btn sm danger" disabled={busy || holdNote.trim().length < 10}
                  onClick={() => run(() => getSupabase().rpc("city_hold_partner", { case_id: c.id, note: holdNote }))}>Parar até decidir</button>
                <button className="btn sm" onClick={() => setHolding(false)}>Voltar</button>
              </div>
            ) : <div className="row-left"><button className="btn sm danger" onClick={() => setHolding(true)}>Caso grave: parar o entregador agora</button></div>
          ) : null}

          {isAdmin && !c.decision ? (
            c.can_decide ? (
              <section className="card stack">
                <h3>Decidir</h3>
                <div className="form-grid" style={GRID}>
                  <label className="field">Decisão
                    <select className="input" value={decision} onChange={(e) => setDecision(e.target.value as CaseDecision)} aria-label="Decisão">
                      <option value="">Escolha…</option>
                      {CASE_DECISIONS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                    </select>
                  </label>
                  {decision === "suspensao" ? (
                    <label className="field">Dias (1 a 30)
                      <input className="input" type="number" min={1} max={30} value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Dias de suspensão" />
                    </label>
                  ) : null}
                </div>
                <label className="field">Motivo da decisão (o entregador vai ler)
                  <textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} aria-label="Motivo da decisão" />
                </label>
                <div className="row-left">
                <button className={`btn ${decision === "desligamento" || decision === "suspensao" ? "danger" : "primary"}`}
                  disabled={busy || !decision || note.trim().length < 10 || (decision === "suspensao" && (days < 1 || days > 30))}
                  onClick={() => run(() => getSupabase().rpc("city_decide_partner_case", { case_id: c.id, decision, note, days: decision === "suspensao" ? days : undefined }))}>
                  Confirmar decisão
                </button>
                </div>
              </section>
            ) : <p className="muted small-up">A decisão abre quando o entregador mandar a defesa ou quando o prazo acabar.</p>
          ) : null}
          {!isAdmin && !c.decision ? <p className="muted small-up">Só o franqueado para o entregador na hora e decide o caso.</p> : null}
          {error ? <p className="error">{error}</p> : null}
        </section>
      ) : null}
    </article>
  );
}

export function PartnerCases({ cityId, isAdmin, version }: { cityId: string; isAdmin: boolean; version: number }) {
  const [list, setList] = useState<PartnerCase[] | null>(null);
  const [mine, setMine] = useState(0);
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    let active = true;
    void getSupabase().rpc("city_partner_cases", { city: cityId }).then(({ data }) => { if (active) setList((data ?? []) as unknown as PartnerCase[]); });
    return () => { active = false; };
  }, [cityId, version, mine]);
  if (!list || list.length === 0) return null;
  const openCases = list.filter((c) => !c.decision);
  const shown = showAll ? list : openCases;
  return (
    <section className="card stack">
      <div className="row">
        <div>
          <h2>Casos de entregadores</h2>
          <p className="muted">Bloqueio com direito de defesa. Só o franqueado decide.</p>
        </div>
        <span className="muted small-up">{openCases.length} em aberto · {openCases.filter((c) => c.status === "para_decidir").length} para decidir</span>
      </div>
      {shown.length === 0 ? <p className="empty-line">Nenhum caso em aberto.</p> : (
        <div className="stack">{shown.map((c) => <CaseRow key={c.id} c={c} isAdmin={isAdmin} onChange={() => setMine((v) => v + 1)} />)}</div>
      )}
      {list.length > openCases.length ? <div className="row-left"><button className="btn sm" onClick={() => setShowAll((v) => !v)}>{showAll ? "Só os em aberto" : `Ver também os decididos (${list.length - openCases.length})`}</button></div> : null}
    </section>
  );
}
