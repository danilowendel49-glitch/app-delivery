"use client";

import type { Database } from "@app/shared";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { trackedFetch } from "@/lib/connection";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

export const supabaseConfigured = Boolean(url && key);

/** Cada painel funciona como um app à parte, com o próprio login (dá para ter a loja e a cidade abertas juntas). */
export const PANEL_AREAS = ["loja", "cidade", "rede"] as const;
export type PanelArea = (typeof PANEL_AREAS)[number];

export function isPanelArea(value: unknown): value is PanelArea {
  return typeof value === "string" && (PANEL_AREAS as readonly string[]).includes(value);
}

const STORE_VISIT_KEY = "visita-central";

/** A central vai abrir o painel de uma loja nesta aba (guarda de qual painel ela veio). */
export function startStoreVisit() {
  window.sessionStorage.setItem(STORE_VISIT_KEY, currentArea() ?? "cidade");
}

/** Acabou a visita: nesta aba o painel da loja volta a usar o login da própria loja. */
export function endStoreVisit() {
  window.sessionStorage.removeItem(STORE_VISIT_KEY);
}

export const inStoreVisit = () => typeof window !== "undefined" && window.sessionStorage.getItem(STORE_VISIT_KEY) !== null;

/** De qual painel a visita veio (cidade ou rede). */
export const storeVisitFrom = () => (typeof window === "undefined" ? null : window.sessionStorage.getItem(STORE_VISIT_KEY));

const CITY_VISIT_KEY = "visita-rede";

/** A rede vai abrir o painel de uma cidade nesta aba: entra com o login da rede, sem pedir de novo. */
export function startCityVisit(cityId: string) {
  window.localStorage.setItem("cidade-atual", cityId);
  window.sessionStorage.setItem(CITY_VISIT_KEY, "1");
}
/** Acabou: nesta aba o painel da cidade volta a usar o login da própria cidade. */
export function endCityVisit() { window.sessionStorage.removeItem(CITY_VISIT_KEY); }
export const inCityVisit = () => typeof window !== "undefined" && window.sessionStorage.getItem(CITY_VISIT_KEY) !== null;

/** De qual painel é este endereço: /loja…, /cidade…, /rede… ou /entrar?area=… */
export function currentArea(): PanelArea | null {
  if (typeof window === "undefined") return null;
  const first = window.location.pathname.split("/")[1];
  // Central visitando uma loja: nesta aba, o painel da loja usa o login do painel de onde a pessoa veio
  if (first === "loja") {
    const from = window.sessionStorage.getItem(STORE_VISIT_KEY);
    if (isPanelArea(from) && from !== "loja") return from;
  }
  if (first === "cidade" && inCityVisit()) return "rede";
  if (isPanelArea(first)) return first;
  const asked = new URLSearchParams(window.location.search).get("area");
  return isPanelArea(asked) ? asked : null;
}

/** Endereço de entrar que volta para o painel certo. */
export function loginPath(area: PanelArea | null = currentArea()) {
  return area ? `/entrar?area=${area}` : "/entrar";
}

const clients = new Map<string, SupabaseClient<Database>>();

/** Cliente do banco no navegador. As regras de acesso (RLS) valem para tudo que ele lê. */
export function getSupabase(area: PanelArea | null = currentArea()) {
  // Login com nome próprio: na demonstração os apps ficam no mesmo endereço dos painéis.
  const storageKey = area ? `paineis-auth-${area}` : "paineis-auth";
  let client = clients.get(storageKey);
  if (!client) {
    client = createClient<Database>(url || "http://localhost", key || "missing", { auth: { storageKey }, global: { fetch: trackedFetch } });
    clients.set(storageKey, client);
  }
  return client;
}
