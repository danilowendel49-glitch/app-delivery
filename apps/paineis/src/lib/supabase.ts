"use client";

import type { Database } from "@app/shared";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

export const supabaseConfigured = Boolean(url && key);

let client: SupabaseClient<Database> | null = null;

/** Cliente do banco no navegador. As regras de acesso (RLS) valem para tudo que ele lê. */
export function getSupabase() {
  // Login com nome próprio: na demonstração os apps ficam no mesmo endereço dos painéis.
  client ??= createClient<Database>(url || "http://localhost", key || "missing", { auth: { storageKey: "paineis-auth" } });
  return client;
}
