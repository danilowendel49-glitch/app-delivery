"use client";

import { parseBRL } from "@app/shared";
import { useState } from "react";

const fmt = (cents: number | null) => (cents == null ? "" : (cents / 100).toFixed(2).replace(".", ","));

/** Campo de valor em reais que guarda centavos. Vazio = null. */
export function MoneyInput({ value, onChange, placeholder, id, live, label }: {
  value: number | null; onChange: (cents: number | null) => void; placeholder?: string; id?: string;
  /** Avisa a cada tecla (ex.: total ao vivo), sem reformatar o que está sendo digitado. */
  live?: boolean; label?: string;
}) {
  const [text, setText] = useState(fmt(value));
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    // O valor mudou por fora (ex.: carregou o produto): mostra o novo valor.
    setLastValue(value);
    setText(fmt(value));
  }
  return (
    <input
      id={id}
      inputMode="decimal"
      placeholder={placeholder ?? "0,00"}
      value={text}
      aria-label={label}
      onChange={(e) => {
        setText(e.target.value);
        if (!live) return;
        if (e.target.value.trim() === "") { setLastValue(null); onChange(null); return; }
        try {
          const cents = parseBRL(e.target.value);
          if (cents >= 0) { setLastValue(cents); onChange(cents); }
        } catch { /* ainda digitando */ }
      }}
      onBlur={() => {
        if (text.trim() === "") return onChange(null);
        try {
          const cents = parseBRL(text);
          if (cents < 0) throw new Error();
          onChange(cents);
          setText(fmt(cents));
        } catch {
          setText(fmt(value));
        }
      }}
    />
  );
}

/**
 * Campo de dinheiro que monta os centavos ao digitar, como na maquininha:
 * "4" = 0,04, "4000" = 40,00. Evita "4000" virar R$ 4.000,00 sem querer.
 */
export function CentsInput({ value, onChange, placeholder, label }: {
  value: number | null; onChange: (cents: number | null) => void; placeholder?: string; label?: string;
}) {
  const shown = value == null ? "" : fmt(value).replace(/\B(?=(\d{3})+(?!\d))(?=.*,)/g, ".");
  return (
    <input
      inputMode="numeric"
      placeholder={placeholder ?? "0,00"}
      value={shown}
      aria-label={label}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 9);
        onChange(digits === "" ? null : Number(digits));
      }}
    />
  );
}
