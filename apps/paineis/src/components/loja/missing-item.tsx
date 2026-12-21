"use client";

import { formatBRL, missingOptionText, openMissingItems, type MissingResolution } from "@app/shared";
import { useState } from "react";
import { getSupabase } from "@/lib/supabase";
import type { StoreOrder } from "./orders-data";

/** A loja marca o que faltou e escolhe: devolver o valor ou mandar de novo. */
export function MissingItemForm({ order, onBack, onDone }: { order: StoreOrder; onBack: () => void; onDone: (text: string) => void }) {
  const open = openMissingItems(order);
  const [picked, setPicked] = useState<string[]>(open.length === 1 ? [open[0]!.id] : []);
  const [resolution, setResolution] = useState<MissingResolution>("estorno");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const amount = open.filter((i) => picked.includes(i.id)).reduce((n, i) => n + i.total_cents, 0);
  const canResend = order.type === "entrega";

  const send = async () => {
    setBusy(true);
    setError(null);
    const { data, error: e } = await getSupabase().rpc("store_missing_item", { order_id: order.id, item_ids: picked, resolution });
    setBusy(false);
    if (e) { setError(e.message); return; }
    const r = data as { resend_number?: number; refund_cents?: number; amount_cents?: number };
    onDone(resolution === "reenvio"
      ? `Reenvio aberto no pedido #${r.resend_number}. Ele já está em preparo.`
      : r.refund_cents ? `${formatBRL(r.refund_cents)} vão voltar para o cliente.` : `Registrado. Devolva ${formatBRL(r.amount_cents ?? 0)} direto ao cliente.`);
  };

  return (
    <div className="inline-form">
      <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend>O que faltou?</legend>
        {open.map((i) => (
          <label key={i.id} className="check">
            <input type="checkbox" checked={picked.includes(i.id)}
              onChange={() => setPicked((p) => (p.includes(i.id) ? p.filter((x) => x !== i.id) : [...p, i.id]))} />
            <span>{i.quantity}× {i.product_snapshot?.name ?? "Item"} · {formatBRL(i.total_cents)}</span>
          </label>
        ))}
      </fieldset>
      <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend>Como resolver?</legend>
        <label className="check">
          <input type="radio" name="missing-resolution" checked={resolution === "estorno"} onChange={() => setResolution("estorno")} />
          <span>Devolver o valor</span>
        </label>
        <label className="check">
          <input type="radio" name="missing-resolution" checked={resolution === "reenvio"} disabled={!canResend} onChange={() => setResolution("reenvio")} />
          <span>Mandar de novo</span>
        </label>
      </fieldset>
      <p className="muted small-up">{missingOptionText(resolution, order, amount)}</p>
      {error ? <p className="error">{error}</p> : null}
      <div className="row-left">
        <button className="btn" onClick={onBack}>Voltar</button>
        <button className="btn primary" disabled={busy || picked.length === 0} onClick={() => void send()}>
          {resolution === "reenvio" ? "Mandar de novo" : `Devolver ${formatBRL(amount)}`}
        </button>
      </div>
    </div>
  );
}
