"use client";

import { formatPhoneBR, whatsappLink } from "@app/shared";
import { useState } from "react";
import { getSupabase } from "@/lib/supabase";

/** Busca o telefone inteiro de uma pessoa. O banco confere a permissão e registra quem viu. */
export async function revealPhone(person: string, orderId?: string): Promise<{ phone: string | null; error: string | null }> {
  const { data, error } = await getSupabase().rpc("reveal_contact", { person, field: "phone", order_id: orderId });
  if (error) return { phone: null, error: error.message };
  const raw = typeof data === "string" && data ? data : null;
  return { phone: raw ? (raw.startsWith("+") ? raw : `+${raw}`) : null, error: raw ? null : "Esta pessoa não tem telefone cadastrado." };
}

/**
 * Telefone de outra pessoa nos painéis: aparece escondido, como "(62) 9••••-1234".
 * "Ver número" mostra o telefone inteiro com os botões de WhatsApp e ligar, e a consulta fica registrada.
 * Sem `person` (painel da loja), o número fica só escondido.
 */
export function PrivatePhone({ masked, person, orderId, text, whatsappLabel = "WhatsApp" }: {
  masked: string | null | undefined; person?: string | null; orderId?: string; text?: string; whatsappLabel?: string;
}) {
  const [full, setFull] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!masked) return null;

  const reveal = async () => {
    if (!person) return;
    setBusy(true);
    setError(null);
    const r = await revealPhone(person, orderId);
    setBusy(false);
    if (r.phone) setFull(r.phone); else setError(r.error);
  };
  const wa = full ? whatsappLink(full, text) : null;

  return (
    <div className="private-phone small-up">
      <span>{full ? formatPhoneBR(full) : masked}</span>
      {!full && person ? (
        <button type="button" className="linkbtn small-up" disabled={busy} onClick={reveal} title="A consulta fica registrada na tela Segurança">
          {busy ? "Abrindo…" : "Ver número"}
        </button>
      ) : null}
      {full ? (
        <span className="row-left">
          {wa ? <a className="btn sm" href={wa} target="_blank" rel="noreferrer">{whatsappLabel}</a> : null}
          <a className="btn sm" href={`tel:${full}`}>Ligar</a>
        </span>
      ) : null}
      {error ? <span className="error-text">{error}</span> : null}
    </div>
  );
}
