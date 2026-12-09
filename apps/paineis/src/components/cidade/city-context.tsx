"use client";

import { createContext, useContext } from "react";

export type CityInfo = { id: string; name: string; state: string };
export type CityCtx = { city: CityInfo; cities: CityInfo[]; isAdmin: boolean; setCityId: (id: string) => void };

export const CityContext = createContext<CityCtx | null>(null);

export function useCity() {
  const v = useContext(CityContext);
  if (!v) throw new Error("useCity fora do painel da cidade");
  return v;
}

export const brl = (cents: number) =>
  (cents < 0 ? "− " : "") + (Math.abs(cents) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export const shortName = (full: string | null | undefined) => {
  const parts = (full ?? "").replace(/\s*\(teste\)\s*/i, " ").trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts[1]![0]}.` : parts[0] || "Cliente";
};
