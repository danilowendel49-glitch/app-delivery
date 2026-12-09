"use client";

import { parseBRL } from "@app/shared";
import { useState } from "react";

const fmt = (cents: number | null) => (cents == null ? "" : (cents / 100).toFixed(2).replace(".", ","));

/** Campo de valor em reais que guarda centavos. Vazio = null. */
export function MoneyInput({ value, onChange, placeholder, id }: {
  value: number | null; onChange: (cents: number | null) => void; placeholder?: string; id?: string;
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
      onChange={(e) => setText(e.target.value)}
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
