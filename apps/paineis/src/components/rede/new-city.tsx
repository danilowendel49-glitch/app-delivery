"use client";

// Rede: cadastrar cidade com o telefone do franqueado, dar acesso a mais um franqueado e abrir/pausar a cidade.
import { RowMenu } from "@/components/ui";
import { useState } from "react";
import { getSupabase } from "@/lib/supabase";

type CityLite = { id: string; name: string; state: string; status: string };

export function NewCityForm({ onDone, onClose }: { onDone: (text: string) => void; onClose: () => void }) {
  const [form, setForm] = useState({ name: "", state: "GO", admin: "", phone: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = form.name.trim().length >= 2 && /^[A-Za-z]{2}$/.test(form.state.trim()) && form.phone.replace(/\D/g, "").length >= 10;
  const save = async () => {
    setBusy(true);
    setError(null);
    const { data, error: e } = await getSupabase().rpc("network_create_city", {
      name: form.name.trim(), state: form.state.trim(), admin_phone: form.phone, admin_name: form.admin.trim() || undefined,
    });
    setBusy(false);
    if (e) { setError(e.message); return; }
    const admin = (data as { admin?: string } | null)?.admin;
    onDone(admin === "ligado"
      ? `${form.name.trim()} cadastrada em implantação. O franqueado já tem conta e já vê o painel da cidade.`
      : `${form.name.trim()} cadastrada em implantação. Avise o franqueado para entrar com o telefone ${form.phone}: o painel da cidade aparece sozinho.`);
  };
  return (
    <div className="card new-form">
      <div className="row"><h3>Nova cidade</h3><button className="btn sm" onClick={onClose}>Fechar</button></div>
      <div className="form-grid">
        <label>Cidade<input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex.: Silvânia" /></label>
        <label>Estado (UF)<input className="input" value={form.state} maxLength={2} onChange={(e) => setForm({ ...form, state: e.target.value.toUpperCase() })} /></label>
        <label>Nome do franqueado<input className="input" value={form.admin} onChange={(e) => setForm({ ...form, admin: e.target.value })} /></label>
        <label>Celular do franqueado (com DDD)<input className="input" value={form.phone} inputMode="tel" onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="(62) 99999-0000" /></label>
      </div>
      <p className="muted small-up">A cidade entra “Em implantação”: o cliente ainda não vê. Ela já vem com os segmentos de sempre (Lanches, Pizza, Açaí, Mercado, Farmácia, Gás e água). O franqueado cadastra bairros, taxas e lojas; quando estiver tudo pronto, abra a cidade aqui.</p>
      {error ? <p className="error">{error}</p> : null}
      <button className="btn primary" disabled={!ready || busy} onClick={save}>{busy ? "Salvando…" : "Cadastrar cidade"}</button>
    </div>
  );
}

export function CityActions({ city, onDone, onProfile }: { city: CityLite; onDone: (text: string, ok?: boolean) => void; onProfile?: () => void }) {
  const [adding, setAdding] = useState(false);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [confirm, setConfirm] = useState(false);
  const db = getSupabase();
  const setStatus = async (status: "ativa" | "pausada" | "implantacao") => {
    const { error } = await db.rpc("network_set_city_status", { city: city.id, status });
    onDone(error ? error.message : status === "ativa" ? `${city.name} aberta para os clientes.` : status === "pausada" ? `${city.name} pausada.` : `${city.name} voltou para implantação.`, !error);
  };
  const addAdmin = async () => {
    const { data, error } = await db.rpc("network_add_city_admin", { city: city.id, phone, person_name: name.trim() || undefined });
    if (!error) { setAdding(false); setPhone(""); setName(""); }
    onDone(error ? error.message : data === "ligado" ? "Franqueado com acesso." : "Convite criado: o acesso aparece quando a pessoa entrar no app.", !error);
  };
  if (adding) {
    return (
      <span className="cell-actions">
        <input className="input sm" placeholder="Nome" value={name} onChange={(e) => setName(e.target.value)} aria-label="Nome do franqueado" />
        <input className="input sm" placeholder="Celular com DDD" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} aria-label="Celular do franqueado" />
        <button className="btn sm primary" disabled={phone.replace(/\D/g, "").length < 10} onClick={addAdmin}>Dar acesso</button>
        <button className="btn sm" onClick={() => setAdding(false)}>Cancelar</button>
      </span>
    );
  }
  if (confirm) {
    return (
      <span className="cell-actions">
        <button className="btn sm danger" onClick={() => { setConfirm(false); void setStatus("pausada"); }}>Pausar: some para os clientes</button>
        <button className="btn sm" onClick={() => setConfirm(false)}>Não</button>
      </span>
    );
  }
  return (
    <span className="cell-actions">
      {city.status !== "ativa" ? <button className="btn sm primary" onClick={() => setStatus("ativa")}>Abrir para clientes</button> : null}
      {onProfile ? <button className="btn sm" onClick={onProfile}>Ficha e limites</button> : null}
      <RowMenu label={city.name} items={[
        { label: "Adicionar franqueado", onClick: () => setAdding(true) },
        { label: "Pausar a cidade", onClick: () => setConfirm(true), danger: true, hidden: city.status !== "ativa" },
      ]} />
    </span>
  );
}
