"use client";

// A central altera o valor dos produtos de um pedido em andamento (ex.: o cliente ligou e pediu mais um item).
// Só vale para pedido pago na entrega ou direto à loja; a conta inteira é refeita no banco e fica no histórico.
import { formatBRL } from "@app/shared";
import { useState } from "react";
import { MoneyInput } from "@/components/loja/money-input";
import { getSupabase } from "@/lib/supabase";

export function ChangeSubtotal({ orderId, subtotalCents, totalCents, onDone }: {
  orderId: string; subtotalCents: number; totalCents: number; onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<number | null>(subtotalCents);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return <button className="btn" onClick={() => { setValue(subtotalCents); setReason(""); setError(null); setOpen(true); }}>Alterar valor dos produtos</button>;

  const newTotal = value == null ? null : totalCents + (value - subtotalCents);
  const ready = value != null && value !== subtotalCents && newTotal != null && newTotal >= 0 && reason.trim().length >= 3;
  const save = async () => {
    if (value == null) return;
    setBusy(true);
    setError(null);
    const { error: err } = await getSupabase().rpc("city_change_subtotal", { order_id: orderId, new_subtotal_cents: value, reason });
    setBusy(false);
    if (err) return setError(err.message);
    setOpen(false);
    onDone();
  };

  return (
    <div className="card form">
      <h2>Alterar valor dos produtos</h2>
      <label className="field">Novo valor dos produtos (hoje {formatBRL(subtotalCents)})
        <MoneyInput value={value} onChange={setValue} live label="Novo valor dos produtos" />
      </label>
      <label className="field">Motivo
        <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200}
          placeholder="Ex.: cliente ligou e pediu mais um refrigerante" aria-label="Motivo da alteração" />
      </label>
      {newTotal != null && value !== subtotalCents ? (
        <p className={newTotal < 0 ? "error" : "muted"}>
          {newTotal < 0 ? "O valor fica menor que o desconto do pedido." : <>Total do pedido: de {formatBRL(totalCents)} para <strong>{formatBRL(newTotal)}</strong>.</>}
        </p>
      ) : null}
      <p className="muted small-up">Entrega, cupom e saldo usado continuam iguais. A comissão é refeita sobre o valor novo. O motivo fica no histórico com o seu nome.</p>
      {error ? <p className="error">{error}</p> : null}
      <div className="row">
        <button className="btn primary" disabled={!ready || busy} onClick={save}>Salvar valor novo</button>
        <button className="btn" onClick={() => setOpen(false)}>Voltar</button>
      </div>
    </div>
  );
}
