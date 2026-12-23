"use client";

// Pré-cadastro de cliente pela central (para quem tem dificuldade com o app).
// Não cria conta nem aceita termos por ninguém: o cliente entra com o próprio celular e aceita no primeiro acesso.
import { preregisterMessage, preregisterWhatsappLink } from "@app/shared";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { useCity } from "./city-context";
import { clientAppUrl } from "./stores-admin-page";

type Hood = { id: string; name: string };
export type CustomerInvite = { id: string; full_name: string; phone: string; has_address: boolean; created_at: string; created_by: string };

const EMPTY = { name: "", phone: "", street: "", number: "", complement: "", reference: "", neighborhood: "" };

export function PreregisterForm({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const { city } = useCity();
  const [form, setForm] = useState(EMPTY);
  const [asked, setAsked] = useState(false);
  const [hoods, setHoods] = useState<Hood[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ name: string; phone: string } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    getSupabase().from("neighborhoods").select("id, name").eq("city_id", city.id).order("name")
      .then(({ data }) => setHoods((data ?? []) as Hood[]));
  }, [city.id]);

  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    const { error: err } = await getSupabase().rpc("city_customer_preregister", {
      city: city.id, phone: form.phone, full_name: form.name, client_asked: asked,
      street: form.street || undefined, number: form.number || undefined, complement: form.complement || undefined,
      reference: form.reference || undefined, neighborhood: form.neighborhood || undefined,
    });
    setBusy(false);
    if (err) { setError(err.message); return; }
    setSent({ name: form.name, phone: form.phone });
    onDone();
  };

  if (sent) {
    const message = preregisterMessage({ name: sent.name, phone: sent.phone, appUrl: clientAppUrl(), cityName: city.name });
    const wa = preregisterWhatsappLink(sent.phone, message);
    return (
      <>
        <div className="row"><h2 className="h1">Pré-cadastro feito</h2><button className="btn sm" onClick={onClose}>Fechar</button></div>
        <p>Agora mande o acesso para o cliente. Ele entra com o próprio celular, recebe um código por SMS e, na primeira vez, lê e aceita os termos. O nome e o endereço já vão estar lá.</p>
        <section className="card stack">
          <h2>Mensagem para o cliente</h2>
          <pre className="prereg-message">{message}</pre>
          <div className="row-left">
            {wa ? <a className="btn primary sm" style={{ display: "inline-flex", alignItems: "center" }} href={wa} target="_blank" rel="noreferrer">Mandar no WhatsApp</a> : null}
            <button className="btn sm" onClick={async () => { await navigator.clipboard?.writeText(message); setCopied(true); }}>{copied ? "Copiado" : "Copiar mensagem"}</button>
            <button className="btn sm" onClick={() => { setSent(null); setForm(EMPTY); setAsked(false); setCopied(false); }}>Cadastrar outro</button>
          </div>
        </section>
      </>
    );
  }

  return (
    <form onSubmit={save} className="stack">
      <div className="row"><h2 className="h1">Cadastrar cliente</h2><button type="button" className="btn sm" onClick={onClose}>Fechar</button></div>
      <p className="muted">Para quem tem dificuldade com o app. A central deixa os dados prontos e o cliente só entra com o celular dele. Ninguém aceita os termos por ele.</p>
      <section className="card stack">
        <h2>Cliente</h2>
        <label className="field">Nome<input value={form.name} onChange={set("name")} maxLength={80} placeholder="Nome e sobrenome" required /></label>
        <label className="field">Celular com DDD<input inputMode="tel" value={form.phone} onChange={set("phone")} placeholder="(62) 99999-1234" required /></label>
      </section>
      <section className="card stack">
        <h2>Endereço de entrega <span className="muted">(opcional)</span></h2>
        <label className="field">Rua<input value={form.street} onChange={set("street")} maxLength={120} /></label>
        <div className="row-left">
          <label className="field">Número<input value={form.number} onChange={set("number")} maxLength={20} /></label>
          <label className="field">Bairro
            <select value={form.neighborhood} onChange={set("neighborhood")}>
              <option value="">Escolha</option>
              {hoods.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
          </label>
        </div>
        <label className="field">Complemento<input value={form.complement} onChange={set("complement")} maxLength={80} placeholder="Casa, apto, fundos" /></label>
        <label className="field">Ponto de referência<input value={form.reference} onChange={set("reference")} maxLength={160} placeholder="Perto de…" /></label>
        <p className="muted">O ponto no mapa o cliente confirma no app, no primeiro pedido.</p>
      </section>
      <label className="check"><input type="checkbox" checked={asked} onChange={(e) => setAsked(e.target.checked)} /> O próprio cliente pediu este cadastro e me passou estes dados.</label>
      {error ? <p className="error">{error}</p> : null}
      <div className="row-left"><button className="btn primary" disabled={busy || !asked || !form.name.trim() || !form.phone.trim()}>{busy ? "Salvando…" : "Fazer pré-cadastro"}</button></div>
    </form>
  );
}

export function PendingInvites({ version, onChange }: { version: number; onChange: () => void }) {
  const { city } = useCity();
  const [rows, setRows] = useState<CustomerInvite[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_customer_invites", { city: city.id }).then(({ data, error: err }) => {
      if (!active) return;
      if (err) setError(err.message); else setRows((data ?? []) as unknown as CustomerInvite[]);
    });
    return () => { active = false; };
  }, [city.id, version]);

  if (error) return <p className="error">{error}</p>;
  if (!rows || rows.length === 0) return null;
  const cancel = async (id: string) => {
    const { error: err } = await getSupabase().rpc("city_customer_invite_cancel", { invite: id });
    if (err) setError(err.message); else onChange();
  };
  return (
    <section className="card stack">
      <h2>Esperando o primeiro acesso <span className="count">{rows.length}</span></h2>
      <p className="muted">Pré-cadastros feitos pela central. Quando o cliente entrar com o celular, ele passa para a lista abaixo.</p>
      <ul className="people">
        {rows.map((r) => (
          <li key={r.id}>
            <span className="grow"><strong>{r.full_name}</strong> · {r.phone}
              <div className="muted small-up">por {r.created_by.replace(/\s*\(teste\)/i, "")} em {new Date(r.created_at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}{r.has_address ? " · com endereço" : ""}</div></span>
            <button className="btn sm" onClick={() => cancel(r.id)}>Cancelar</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
