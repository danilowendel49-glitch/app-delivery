"use client";

import { RowMenu, StatusTag, Loading } from "@/components/ui";
import { plural } from "@app/shared";

// Lojas e entregadores (protótipo 4-painel-cidade/Lojas): aprovações, lojas parceiras e ranking de entregadores.
import Link from "next/link";
import { useEffect, useState } from "react";
import { getSupabase, startStoreVisit } from "@/lib/supabase";
import { brl, useCity } from "./city-context";
import { NewPartnerForm, PartnerInvitesList } from "./new-partner";
import { InvitesList, NewStoreForm } from "./new-store";
import { PartnerSheet } from "./partner-sheet";
import { OpenCaseForm, PartnerCases } from "./partner-cases";
import { StarIco } from "@/components/viz";

type Pending = { kind: "loja" | "entregador"; id: string; name: string; since: string; detail: string; documents: { label: string; path: string }[] };
type Store = { id: string; name: string; status: string; segment: string | null; open_now: boolean; sales_cents: number; cancels_30d: number; no_photo: number };
type Partner = {
  id: string; name: string; status: string; online: boolean; busy: boolean; rating: number | null; accept_rate: number | null;
  level: string; deliveries: number; avg_min: number | null;
};
type People = { pending: Pending[]; stores: Store[]; partners: Partner[] };

const DOC_LABEL: Record<string, string> = { cnh: "CNH", selfie: "Selfie", veiculo: "Documento do veículo" };
const clean = (n: string) => n.replace(/\s*\(teste\)/i, "");
const waiting = (iso: string) => {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days >= 60) return { text: `esperando há ${Math.floor(days / 30)} meses`, late: true };
  if (days >= 1) return { text: `esperando há ${days} dia${days > 1 ? "s" : ""}`, late: days > 3 };
  return { text: "chegou hoje", late: false };
};
const STORE_STATUS: Record<string, string> = { ativa: "Ativa", pausada: "Pausada", bloqueada: "Bloqueada", em_analise: "Em análise" };

function PendingCard({ p, isAdmin, onDone }: { p: Pending; isAdmin: boolean; onDone: () => void }) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Mototaxista é aprovado em Encomendas e mototáxi (lá ficam o seguro e as regras do passageiro): aqui só avisa e leva para lá
  const [moto, setMoto] = useState(false);
  useEffect(() => {
    if (p.kind !== "entregador") return;
    let active = true;
    getSupabase().from("partners").select("moto_only").eq("id", p.id).maybeSingle()
      .then(({ data }) => { if (active) setMoto(Boolean((data as { moto_only?: boolean } | null)?.moto_only)); });
    return () => { active = false; };
  }, [p.id, p.kind]);

  useEffect(() => {
    if (p.documents.length === 0) return;
    let active = true;
    getSupabase().storage.from("partner-docs").createSignedUrls(p.documents.map((d) => d.path), 600).then(({ data }) => {
      if (!active || !data) return;
      setUrls(Object.fromEntries(data.filter((x) => x.signedUrl).map((x) => [x.path, x.signedUrl])));
    });
    return () => { active = false; };
  }, [p.documents]);

  const review = async (approve: boolean) => {
    setBusy(true);
    setError(null);
    const db = getSupabase();
    const { error: err } = p.kind === "loja"
      ? await db.rpc("city_review_store", { store_id: p.id, approve, note: approve ? undefined : note })
      : await db.rpc("city_review_partner", { partner_id: p.id, approve, note: approve ? undefined : note });
    setBusy(false);
    if (err) return setError(err.message);
    onDone();
  };
  const w = waiting(p.since);

  return (
    <div className="pending">
      <span className={`tag kind-${p.kind}`}>{p.kind === "loja" ? "Loja" : moto ? "Mototaxista" : "Entregador"}</span>
      <div className="grow">
        <strong>{clean(p.name)}</strong>
        <div className="muted small-up">{p.detail}</div>
        <div className={`small-up ${w.late ? "error-text" : "muted"}`}>{w.text}</div>
        {p.documents.length ? (
          <div className="docs">
            {p.documents.map((d) => (
              <a key={d.path} href={urls[d.path]} target="_blank" rel="noreferrer" className="doc">
                {urls[d.path] ? <img src={urls[d.path]} alt={DOC_LABEL[d.label] ?? d.label} /> : <span className="muted">…</span>}
                <span>{DOC_LABEL[d.label] ?? d.label}</span>
              </a>
            ))}
          </div>
        ) : null}
        {rejecting ? (
          <div className="row mt-8">
            <input className="grow input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Motivo (vai para a pessoa)" aria-label="Motivo da recusa" />
            <button className="btn sm danger" disabled={busy || !note.trim()} onClick={() => review(false)}>Recusar</button>
            <button className="btn sm" onClick={() => setRejecting(false)}>Voltar</button>
          </div>
        ) : null}
        {error ? <p className="error">{error}</p> : null}
      </div>
      {isAdmin && !rejecting && moto ? (
        <div className="row">
          <Link className="btn sm primary" href="/cidade/encomendas?aba=pilotos">Aprovar em Mototaxistas</Link>
        </div>
      ) : isAdmin && !rejecting ? (
        <div className="row">
          <button className="btn sm" disabled={busy} onClick={() => setRejecting(true)}>Recusar</button>
          <button className="btn sm primary" disabled={busy} onClick={() => review(true)}>Aprovar</button>
        </div>
      ) : null}
    </div>
  );
}

type PixRequest = { id: string; partner_id: string; name: string; old_key: string | null; new_key: string; created_at: string };

// Troca da chave Pix do repasse pedida pelo entregador: só vale depois que o franqueado aprova.
function PixRequests({ cityId, isAdmin }: { cityId: string; isAdmin: boolean }) {
  const [list, setList] = useState<PixRequest[] | null>(null);
  const [version, setVersion] = useState(0);
  const [refusing, setRefusing] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_pix_requests", { city: cityId }).then(({ data: d }) => { if (active) setList((d ?? []) as unknown as PixRequest[]); });
    return () => { active = false; };
  }, [cityId, version]);

  const review = async (id: string, approve: boolean) => {
    setBusy(true);
    setError(null);
    const { error: err } = await getSupabase().rpc("city_review_pix", { request_id: id, approve, note: approve ? undefined : note });
    setBusy(false);
    if (err) return setError(err.message);
    setRefusing(null);
    setNote("");
    setVersion((v) => v + 1);
  };

  if (!list || list.length === 0) return null;
  return (
    <section className="card">
      <div className="row"><h2>Troca de chave Pix do repasse</h2><span className="muted">{plural(list.length, "pendente", "pendentes")}</span></div>
      <p className="muted small-up">Antes de aprovar, ligue para o entregador e confirme que foi a própria pessoa que pediu. Até aprovar, o repasse segue na chave antiga.</p>
      {list.map((r) => (
        <div key={r.id} className="pending">
          <span className="tag kind-entregador">Entregador</span>
          <div className="grow">
            <strong>{clean(r.name)}</strong>
            <div className="muted small-up">Chave atual: {r.old_key ?? "nenhuma"}</div>
            <div className="small-up">Chave nova: <strong>{r.new_key}</strong></div>
            <div className="muted small-up">{waiting(r.created_at).text}</div>
            {refusing === r.id ? (
              <div className="row mt-8">
                <input className="grow input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Motivo (vai para o entregador)" aria-label="Motivo da recusa da chave" />
                <button className="btn sm danger" disabled={busy || !note.trim()} onClick={() => review(r.id, false)}>Recusar</button>
                <button className="btn sm" onClick={() => setRefusing(null)}>Voltar</button>
              </div>
            ) : null}
          </div>
          {isAdmin && refusing !== r.id ? (
            <div className="row">
              <button className="btn sm" disabled={busy} onClick={() => { setRefusing(r.id); setNote(""); }}>Recusar</button>
              <button className="btn sm primary" disabled={busy} onClick={() => review(r.id, true)}>Aprovar chave</button>
            </div>
          ) : null}
        </div>
      ))}
      {error ? <p className="error">{error}</p> : null}
      {!isAdmin ? <p className="muted small-up">Só o franqueado aprova ou recusa.</p> : null}
    </section>
  );
}

export function PeoplePage() {
  const { city, isAdmin } = useCity();
  const [data, setData] = useState<People | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [addingPartner, setAddingPartner] = useState(false);
  const [partnerNotice, setPartnerNotice] = useState<string | null>(null);
  const [entering, setEntering] = useState<string | null>(null);
  const [sheet, setSheet] = useState<string | null>(null);
  const [logos, setLogos] = useState<Record<string, string>>({});
  const [caseFor, setCaseFor] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_people", { city: city.id }).then(({ data: d }) => { if (active) setData(d as unknown as People); });
    getSupabase().from("stores").select("id, logo_url").eq("city_id", city.id).then(({ data: d }) => {
      if (active) setLogos(Object.fromEntries((d ?? []).filter((r) => r.logo_url).map((r) => [r.id, r.logo_url as string])));
    });
    return () => { active = false; };
  }, [city.id, version]);

  if (!data) return <Loading kind="page" />;
  const reload = () => setVersion((v) => v + 1);
  // A central abre o painel de uma loja da cidade (visita de 2 horas, registrada)
  const enterStore = async (storeId: string) => {
    setEntering(storeId);
    const { error: err } = await getSupabase().rpc("city_enter_store", { store_id: storeId });
    if (err) { setEntering(null); return setError(err.message); }
    startStoreVisit();
    window.location.assign("/loja");
  };
  // Bloquear só por caso (com defesa); reativar continua com o franqueado
  const reactivate = async (id: string) => {
    setError(null);
    const { error: err } = await getSupabase().rpc("city_set_partner_status", { partner_id: id, status: "aprovado" });
    if (err) setError(err.message);
    reload();
  };
  const ranked = data.partners.filter((p) => p.status === "aprovado" || p.status === "suspenso");

  return (
    <>
      <div className="row">
        <div><p className="muted">{city.name} · {data.stores.length} lojas · {ranked.length} entregadores</p><h1 className="h1">Cadastros e aprovações</h1></div>
      </div>

      <section className="card">
        <div className="row"><h2>Esperando sua aprovação</h2><span className="muted">{plural(data.pending.length, "pendente", "pendentes")}</span></div>
        {data.pending.length === 0 ? <p>Ninguém esperando. Novos entregadores se cadastram pelo app empresarial ou pela central, no botão “Cadastrar entregador”.</p> : null}
        {data.pending.map((p) => <PendingCard key={p.id} p={p} isAdmin={isAdmin} onDone={reload} />)}
        {!isAdmin && data.pending.length ? <p className="muted small-up">Só o franqueado aprova ou recusa.</p> : null}
      </section>

      <PixRequests cityId={city.id} isAdmin={isAdmin} />

      <div className="dash-grid">
        <section className="card">
          <div className="row"><h2>Lojas parceiras</h2>{/* Franqueado e operador com esta tela cadastram; quem aprova a loja é o franqueado */}
          {!adding ? <button className="btn sm primary" onClick={() => { setAdding(true); setNotice(null); }}>Cadastrar loja</button> : <span className="muted">vendas dos últimos 7 dias</span>}</div>
          {adding ? <NewStoreForm cityId={city.id} onClose={() => setAdding(false)} onDone={(t) => { setAdding(false); setNotice(t); reload(); }} /> : null}
          {notice ? <p className="ok-msg">{notice}</p> : null}
          <ul className="people">
            {data.stores.map((s) => {
              const warn = s.status === "ativa" && s.sales_cents === 0 ? "sem vender 7 dias" : s.cancels_30d >= 5 ? "cancela muito" : s.no_photo > 0 ? `${s.no_photo} sem foto` : "";
              return (
                <li key={s.id}>
                  {logos[s.id] ? <img className="avatar logo" src={logos[s.id]} alt="" /> : <span className="avatar">{clean(s.name).split(" ").filter((w) => w.length > 2).map((w) => w[0]).slice(0, 2).join("")}</span>}
                  <div className="grow"><strong>{clean(s.name)}</strong><div className="muted small-up">{s.segment ?? "—"}{warn ? <> · <span className="warn-text">{warn}</span></> : null}</div></div>
                  <StatusTag tone={s.status !== "ativa" ? "bad" : s.open_now ? "ok" : "off"}>{s.status !== "ativa" ? STORE_STATUS[s.status] : s.open_now ? "Aberta" : "Fechada"}</StatusTag>
                  <strong className="num people-value">{brl(s.sales_cents)}</strong>
                  <RowMenu label={clean(s.name)} items={[{ label: entering === s.id ? "Abrindo…" : "Abrir o painel da loja", onClick: () => enterStore(s.id) }]} />
                </li>
              );
            })}
          </ul>
          <InvitesList cityId={city.id} version={version} onChange={reload} />
        </section>
        <section className="card">
          <div className="row"><h2>Ranking de entregadores</h2>{!addingPartner ? <button className="btn sm primary" onClick={() => { setAddingPartner(true); setNotice(null); }}>Cadastrar entregador</button> : null}</div>
          {addingPartner ? <NewPartnerForm cityId={city.id} isAdmin={isAdmin} onClose={() => setAddingPartner(false)} onDone={(t) => { setAddingPartner(false); setPartnerNotice(t); reload(); }} /> : null}
          {partnerNotice ? <p className="ok-msg">{partnerNotice}</p> : null}
          <PartnerInvitesList cityId={city.id} version={version} onChange={reload} />
          {caseFor !== null ? (
            <OpenCaseForm cityId={city.id} partners={ranked} partnerId={caseFor || undefined} onClose={() => setCaseFor(null)}
              onDone={(t) => { setCaseFor(null); setPartnerNotice(t); reload(); }} />
          ) : null}
          <p className="muted small-up">Ranking desta semana</p>
          {error ? <p className="error">{error}</p> : null}
          <ul className="people">
            {ranked.map((p, i) => (
              <li key={p.id}>
                <span className={`pos${i < 3 ? " top" : ""}`}>{i + 1}º</span>
                <div className="grow">
                  <strong>{clean(p.name)}</strong>
                  <div className="muted small-up">
                    {p.deliveries} {p.deliveries === 1 ? "entrega" : "entregas"}{p.avg_min != null ? ` · ${p.avg_min} min em média` : ""}{p.accept_rate != null ? ` · aceita ${Math.round(p.accept_rate)}%` : ""} · nível {p.level}
                  </div>
                </div>
                <StatusTag tone={p.status === "suspenso" ? "bad" : p.online ? (p.busy ? "warn" : "ok") : "off"}>
                  {p.status === "suspenso" ? "Suspenso" : p.online ? (p.busy ? "Em entrega" : "Online") : "Offline"}
                </StatusTag>
                <strong className="num people-value">{p.rating ? <><StarIco size={13} /> {String(p.rating).replace(".", ",")}</> : "—"}</strong>
                <RowMenu label={clean(p.name)} items={[
                  { label: "Ficha e restrições", onClick: () => setSheet(p.id) },
                  { label: "Abrir caso (bloqueio com defesa)", onClick: () => { setCaseFor(p.id); setPartnerNotice(null); }, danger: true },
                  { label: "Reativar", onClick: () => reactivate(p.id), hidden: !isAdmin || p.status !== "suspenso" },
                ]} />
              </li>
            ))}
          </ul>
          <p className="muted small-up">Quem fica no nível Ouro (nota acima de 4,8 e menos de 5% de recusas) recebe os pedidos primeiro.</p>
        </section>
      </div>
      <PartnerCases cityId={city.id} isAdmin={isAdmin} version={version} />
      {sheet ? <PartnerSheet partnerId={sheet} isAdmin={isAdmin} onClose={() => setSheet(null)} /> : null}
    </>
  );
}
