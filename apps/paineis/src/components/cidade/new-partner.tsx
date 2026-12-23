"use client";

// Cadastrar entregador pela central (decisão do Danilo, 22/12): a cidade digita os dados e envia as fotos
// dos documentos. Quando a pessoa entrar no app empresarial com o celular, ela só confere, acerta a chave
// Pix e aceita o contrato. Feito pelo franqueado já entra aprovado; pelo operador, espera o franqueado aprovar.
import { isValidCPF, maskCPF, onlyDigits } from "@app/shared";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

type Vehicle = "moto" | "carro" | "bicicleta";
type DocKey = "cnh" | "selfie" | "veiculo";
const DOCS: { key: DocKey; label: string }[] = [
  { key: "cnh", label: "Documento com foto (CNH ou RG)" },
  { key: "selfie", label: "Foto do rosto" },
  { key: "veiculo", label: "Foto do veículo com a placa" },
];
export type PartnerInvite = {
  id: string; name: string; phone_end: string; vehicle: Vehicle; plate: string | null; documents_ok: boolean; approved_by_admin: boolean; created_at: string;
};

async function uploadDocs(invite: string, files: Partial<Record<DocKey, File>>) {
  const db = getSupabase();
  const documents: Record<string, string> = {};
  for (const [key, file] of Object.entries(files) as [DocKey, File][]) {
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const path = `${invite}/${key}-${Date.now().toString(36)}.${ext}`;
    const { error } = await db.storage.from("partner-docs").upload(path, file, { contentType: file.type, upsert: false });
    if (error) throw new Error("Não deu para enviar as fotos. Confira a internet e tente de novo.");
    documents[key] = path;
  }
  const { error } = await db.rpc("city_set_partner_documents", { invite, documents });
  if (error) throw error;
}

export function NewPartnerForm({ cityId, isAdmin, onDone, onClose }: { cityId: string; isAdmin: boolean; onDone: (text: string) => void; onClose: () => void }) {
  const [form, setForm] = useState({ name: "", phone: "", cpf: "", vehicle: "moto" as Vehicle, model: "", plate: "", pix: "" });
  const [files, setFiles] = useState<Partial<Record<DocKey, File>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needed = DOCS.filter((d) => d.key !== "veiculo" || form.vehicle !== "bicicleta");

  const problem = (): string | null => {
    if (form.name.trim().split(/\s+/).length < 2) return "Informe o nome completo";
    if (onlyDigits(form.phone).length < 10) return "Informe o celular com DDD";
    if (!isValidCPF(form.cpf)) return "CPF inválido";
    if (form.vehicle !== "bicicleta" && !form.plate.trim()) return "Informe a placa do veículo";
    if (!form.pix.trim()) return "Informe a chave Pix para receber";
    if (needed.some((d) => !files[d.key])) return "Envie as fotos dos documentos";
    return null;
  };

  const save = async () => {
    const p = problem();
    if (p) return setError(p);
    setBusy(true);
    setError(null);
    const db = getSupabase();
    const { data: invite, error: e } = await db.rpc("city_create_partner", {
      city: cityId, full_name: form.name.trim(), phone: form.phone, cpf: onlyDigits(form.cpf), vehicle: form.vehicle,
      vehicle_model: form.model.trim(), plate: form.vehicle === "bicicleta" ? "" : form.plate.trim(), pix_key: form.pix.trim(),
    });
    if (e || !invite) { setBusy(false); return setError(e?.message ?? "Não deu para salvar."); }
    try {
      await uploadDocs(invite as string, Object.fromEntries(needed.map((d) => [d.key, files[d.key]!])));
    } catch (err) {
      // Sem as fotos o cadastro não serve: desfaz para a central tentar de novo do zero
      await db.rpc("city_cancel_partner_invite", { invite: invite as string });
      setBusy(false);
      return setError((err as Error).message);
    }
    setBusy(false);
    onDone(`${form.name.trim()} cadastrado. Peça para baixar o app empresarial e entrar com o celular ${form.phone}: ele confere os dados, a chave Pix e aceita o contrato.${isAdmin ? " Já entra aprovado." : " Depois o franqueado aprova."}`);
  };

  return (
    <div className="card new-form">
      <div className="row"><h3>Novo entregador</h3><button className="btn sm" onClick={onClose}>Fechar</button></div>
      <div className="form-grid">
        <label>Nome completo<input className="input" value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
        <label>Celular (com DDD)<input className="input" value={form.phone} inputMode="tel" onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="(62) 99999-0000" /></label>
        <label>CPF<input className="input" value={form.cpf} inputMode="numeric" onChange={(e) => setForm({ ...form, cpf: maskCPF(e.target.value) })} placeholder="000.000.000-00" /></label>
        <label>Veículo
          <select className="input" value={form.vehicle} onChange={(e) => setForm({ ...form, vehicle: e.target.value as Vehicle })}>
            <option value="moto">Moto</option><option value="carro">Carro</option><option value="bicicleta">Bicicleta</option>
          </select>
        </label>
        {form.vehicle !== "bicicleta" ? (
          <>
            <label>Modelo (opcional)<input className="input" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} placeholder="Ex.: CG 160" /></label>
            <label>Placa<input className="input" value={form.plate} onChange={(e) => setForm({ ...form, plate: e.target.value.toUpperCase() })} placeholder="ABC1D23" /></label>
          </>
        ) : null}
        <label>Chave Pix (ele confere no app)<input className="input" value={form.pix} onChange={(e) => setForm({ ...form, pix: e.target.value })} placeholder="CPF, celular, e-mail ou chave aleatória" /></label>
      </div>
      <div className="form-grid">
        {needed.map((d) => (
          <label key={d.key}>{d.label}
            <input className="input" type="file" accept="image/jpeg,image/png,image/webp"
              onChange={(e) => setFiles({ ...files, [d.key]: e.target.files?.[0] ?? undefined })} />
          </label>
        ))}
      </div>
      <p className="muted small-up">As fotos ficam guardadas em lugar privado: só a central da cidade vê. O contrato de parceiro a própria pessoa aceita no app.</p>
      {error ? <p className="error">{error}</p> : null}
      <button className="btn primary" disabled={busy} onClick={save}>{busy ? "Salvando…" : "Cadastrar entregador"}</button>
    </div>
  );
}

export function PartnerInvitesList({ cityId, version, onChange }: { cityId: string; version: number; onChange: () => void }) {
  const [list, setList] = useState<PartnerInvite[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_partner_invites", { city: cityId })
      .then(({ data }) => { if (active) setList((data as unknown as PartnerInvite[]) ?? []); });
    return () => { active = false; };
  }, [cityId, version]);
  if (list.length === 0) return null;
  const cancel = async (id: string) => {
    setError(null);
    const { error: e } = await getSupabase().rpc("city_cancel_partner_invite", { invite: id });
    if (e) setError(e.message); else onChange();
  };
  return (
    <div className="invites">
      <p className="muted small-up"><strong>Esperando entrar no app</strong> · o entregador confere os dados e aceita o contrato no primeiro acesso</p>
      {error ? <p className="error">{error}</p> : null}
      <ul className="people">
        {list.map((i) => (
          <li key={i.id}>
            <div className="grow">
              <strong>{i.name}</strong>
              <div className="muted small-up">
                {i.vehicle === "bicicleta" ? "Bicicleta" : `${i.vehicle === "moto" ? "Moto" : "Carro"} ${i.plate ?? ""}`} · celular terminado em {i.phone_end}
                {i.approved_by_admin ? " · entra aprovado" : " · o franqueado aprova depois"}{i.documents_ok ? "" : " · faltam fotos"}
              </div>
            </div>
            <button className="linkbtn small-up" onClick={() => cancel(i.id)}>cancelar</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
