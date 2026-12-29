"use client";

// Rede: cadastrar cidade com o telefone do franqueado, dar acesso a mais um franqueado e abrir/pausar a cidade.
import { RowMenu } from "@/components/ui";
import { useState } from "react";
import { askConfirm } from "@/lib/ask";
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

export function CityActions({ city, onDone, onProfile, onAddAdmin }: { city: CityLite; onAddAdmin: () => void; onDone: (text: string, ok?: boolean) => void; onProfile?: () => void }) {
  const db = getSupabase();
  const setStatus = async (status: "ativa" | "pausada" | "implantacao") => {
    const { error } = await db.rpc("network_set_city_status", { city: city.id, status });
    onDone(error ? error.message : status === "ativa" ? `${city.name} aberta para os clientes.` : status === "pausada" ? `${city.name} pausada.` : `${city.name} voltou para implantação.`, !error);
  };
  const pause = async () => {
    if (await askConfirm("Ela some do app dos clientes na hora e ninguém consegue pedir. Os pedidos que já estão em andamento continuam.", { title: `Pausar ${city.name}?`, ok: "Pausar a cidade", danger: true })) void setStatus("pausada");
  };
  // Abrir mostra a cidade para todo cliente: antes, lembra o que ainda falta na ficha.
  const openCity = async () => {
    const { data } = await db.rpc("network_city_profile", { city: city.id });
    const missing = ((data as unknown as { checklist?: { key: string; label: string; done: boolean }[] } | null)?.checklist ?? [])
      .filter((c) => !c.done && !/aberta para os clientes|primeiro pedido/i.test(c.label)).map((c) => c.label.toLowerCase());
    if (await askConfirm(missing.length ? `Ainda falta: ${missing.join("; ")}. Se abrir agora, os clientes já veem a cidade no app.` : "Tudo pronto na ficha. Os clientes passam a ver a cidade no app na hora.",
      { title: `Abrir ${city.name} para os clientes?`, ok: missing.length ? "Abrir mesmo assim" : "Abrir a cidade" })) void setStatus("ativa");
  };
  return (
    <span className="cell-actions">
      {city.status !== "ativa" ? <button className="btn sm primary" onClick={openCity} title="Mostrar a cidade no app dos clientes">Abrir</button> : null}
      <RowMenu label={city.name} items={[
        { label: "Ficha e limites", onClick: () => onProfile?.(), hidden: !onProfile },
        { label: "Adicionar franqueado", onClick: onAddAdmin },
        { label: "Pausar a cidade", onClick: pause, danger: true, hidden: city.status !== "ativa" },
      ]} />
    </span>
  );
}

/** Dar acesso a mais um franqueado. Fica acima da tabela: dentro da linha, os campos saíam pela borda. */
export function NewAdminForm({ city, onDone, onClose }: { city: { id: string; name: string }; onDone: (text: string) => void; onClose: () => void }) {
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    const { data, error: e } = await getSupabase().rpc("network_add_city_admin", { city: city.id, phone, person_name: name.trim() || undefined });
    setBusy(false);
    if (e) return setError(e.message);
    onDone(data === "ligado" ? `Franqueado com acesso a ${city.name}.` : "Convite criado: o acesso aparece quando a pessoa entrar no app.");
  };
  return (
    <div className="card new-form">
      <div className="row"><h3>Novo franqueado de {city.name}</h3><button className="btn sm" onClick={onClose}>Fechar</button></div>
      <div className="form-grid">
        <label>Nome do franqueado<input className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label>Celular do franqueado (com DDD)<input className="input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(62) 99999-0000" /></label>
      </div>
      <p className="muted small-up">Esta pessoa vai ver e mudar tudo na cidade, dentro dos limites da ficha.</p>
      {error ? <p className="error">{error}</p> : null}
      <button className="btn primary" disabled={busy || phone.replace(/\D/g, "").length < 10} onClick={save}>{busy ? "Salvando…" : "Dar acesso"}</button>
    </div>
  );
}
