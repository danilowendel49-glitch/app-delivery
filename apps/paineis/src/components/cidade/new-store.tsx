"use client";

// Cadastrar loja nova com o telefone do dono. Se o dono ainda não usa o app, fica um convite
// e o acesso aparece sozinho quando ele entrar com esse telefone.
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

type Segment = { id: string; name: string };
export type Invite = { id: string; role: string; store: string | null; city: string; name: string | null; phone_end: string; created_at: string };

export function NewStoreForm({ cityId, onDone, onClose }: { cityId: string; onDone: (text: string) => void; onClose: () => void }) {
  const [segments, setSegments] = useState<Segment[]>([]);
  const [form, setForm] = useState({ name: "", segment: "", address: "", owner: "", phone: "", document: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getSupabase().from("segments").select("id, name").eq("city_id", cityId).order("position")
      .then(({ data }) => setSegments(data ?? []));
  }, [cityId]);

  const digits = form.phone.replace(/\D/g, "");
  const ready = form.name.trim().length >= 2 && digits.length >= 10;
  const save = async () => {
    setBusy(true);
    setError(null);
    const { data, error: e } = await getSupabase().rpc("city_create_store", {
      city: cityId, name: form.name.trim(), segment: (form.segment || null) as string, address: form.address.trim(),
      owner_phone: form.phone, owner_name: form.owner.trim() || undefined, document: form.document.trim() || undefined,
    });
    setBusy(false);
    if (e) { setError(e.message); return; }
    const owner = (data as { owner?: string } | null)?.owner;
    setForm({ name: "", segment: "", address: "", owner: "", phone: "", document: "" });
    onDone(owner === "ligado"
      ? `${form.name.trim()} cadastrada. O dono já tem conta e já vê a loja no painel.`
      : `${form.name.trim()} cadastrada. Avise o dono para entrar no app com o telefone ${form.phone}: o painel da loja aparece sozinho.`);
  };

  return (
    <div className="card new-form">
      <div className="row"><h3>Nova loja</h3><button className="btn sm" onClick={onClose}>Fechar</button></div>
      <div className="form-grid">
        <label>Nome da loja<input className="input" value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex.: Pizzaria do Centro" /></label>
        <label>Segmento
          <select className="input" value={form.segment} onChange={(e) => setForm({ ...form, segment: e.target.value })}>
            <option value="">Escolher depois</option>
            {segments.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label>Endereço<input className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Rua, número, bairro" /></label>
        <label>CNPJ ou CPF (opcional)<input className="input" value={form.document} inputMode="numeric" onChange={(e) => setForm({ ...form, document: e.target.value })} /></label>
        <label>Nome do dono<input className="input" value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })} /></label>
        <label>Celular do dono (com DDD)<input className="input" value={form.phone} inputMode="tel" onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="(62) 99999-0000" /></label>
      </div>
      <p className="muted small-up">A loja entra fechada e “Em análise”. Comissão, cashback e taxa “Não atendido” vêm do padrão da rede e podem ser mudados em Taxas e regras. Quando o cardápio estiver pronto, o franqueado aprova a loja em “Esperando sua aprovação”.</p>
      {error ? <p className="error">{error}</p> : null}
      <button className="btn primary" disabled={!ready || busy} onClick={save}>{busy ? "Salvando…" : "Cadastrar loja"}</button>
    </div>
  );
}

export function InvitesList({ cityId, version, onChange }: { cityId: string | null; version: number; onChange: () => void }) {
  const [list, setList] = useState<Invite[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    getSupabase().rpc("pending_invites", cityId ? { city: cityId } : {})
      .then(({ data }) => { if (active) setList((data as unknown as Invite[]) ?? []); });
    return () => { active = false; };
  }, [cityId, version]);
  if (list.length === 0) return null;
  const cancel = async (id: string) => {
    setError(null);
    const { error: e } = await getSupabase().rpc("cancel_invite", { invite: id });
    if (e) setError(e.message); else onChange();
  };
  return (
    <div className="invites">
      <p className="muted small-up"><strong>Esperando entrar no app</strong> · o acesso aparece sozinho quando a pessoa entrar com o telefone</p>
      {error ? <p className="error">{error}</p> : null}
      <ul className="people">
        {list.map((i) => (
          <li key={i.id}>
            <div className="grow">
              <strong>{i.name ?? "Sem nome"}</strong>
              <div className="muted small-up">{i.role === "loja_dono" ? `Dono de ${i.store ?? "loja"}` : `Franqueado de ${i.city}`} · celular terminado em {i.phone_end}</div>
            </div>
            <button className="linkbtn small-up" onClick={() => cancel(i.id)}>cancelar</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
