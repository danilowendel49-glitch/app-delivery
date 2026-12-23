"use client";

// Código de entrega deste cliente: pela regra do valor da cidade, sempre pedir ou dispensar.
// O cliente não é avisado da marcação; só deixa de ver (ou volta a ver) o código nos pedidos novos.
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

type Mode = "valor" | "sempre" | "dispensar";
const OPTIONS: [Mode, string, string][] = [
  ["valor", "Pela regra da cidade", "Segue o valor de Taxas e regras"],
  ["sempre", "Sempre pedir o código", "Para quem já teve problema de entrega"],
  ["dispensar", "Dispensar o código", "Para cliente de confiança"],
];

export function CustomerCodeRule({ cityId, customerId }: { cityId: string; customerId: string }) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_customer_code_rule", { city: cityId, customer: customerId }).then(({ data }) => {
      if (!active) return;
      const r = data as { mode?: Mode; note?: string | null } | null;
      setMode(r?.mode ?? "valor");
      setNote(r?.note ?? "");
    });
    return () => { active = false; };
  }, [cityId, customerId]);

  if (mode === null) return null;
  const save = async (next: Mode) => {
    setBusy(true);
    setMsg(null);
    const { error } = await getSupabase().rpc("city_set_customer_code_rule", {
      city: cityId, customer: customerId, mode: (next === "valor" ? null : next) as string, note: note.trim() || undefined,
    });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: error.message });
    setMode(next);
    setMsg({ ok: true, text: "Salvo. Vale para os próximos pedidos." });
  };

  return (
    <section className="card stack">
      <h2>Código de entrega</h2>
      <div className="stack-sm" role="radiogroup" aria-label="Código de entrega deste cliente">
        {OPTIONS.map(([k, label, hint]) => (
          <label key={k} className="check">
            <input type="radio" name={`code-${customerId}`} checked={mode === k} disabled={busy} onChange={() => void save(k)} />
            <span><strong>{label}</strong> <span className="muted small-up">· {hint}</span></span>
          </label>
        ))}
      </div>
      {mode !== "valor" ? (
        <label className="field">Motivo (opcional, só a central vê)
          <input className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} onBlur={() => void save(mode)} />
        </label>
      ) : null}
      {msg ? <p className={msg.ok ? "ok-msg" : "error"}>{msg.text}</p> : null}
    </section>
  );
}
