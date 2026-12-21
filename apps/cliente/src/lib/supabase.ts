import type { Database } from "@app/shared";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";
import { AppState, Platform } from "react-native";

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";

export const supabaseConfigured = Boolean(url && key);

// Na geração estática da versão web (no servidor) não existe navegador para guardar a sessão.
const isServer = Platform.OS === "web" && typeof window === "undefined";

// Visitante sem login: a cidade escolhida vai num cabeçalho, para o banco mostrar só a vitrine dela.
// Com login o banco usa a cidade do perfil e ignora o cabeçalho.
let guestCityId: string | null = null;
export function setGuestCity(id: string | null) {
  guestCityId = id;
}
const cityFetch: typeof fetch = (input, init) => {
  if (!guestCityId) return fetch(input, init);
  const headers = new Headers(init?.headers);
  headers.set("x-city", guestCityId);
  return fetch(input, { ...init, headers });
};

export const supabase = createClient<Database>(url || "http://localhost", key || "missing", {
  global: { fetch: cityFetch },
  auth: {
    storage: isServer ? undefined : AsyncStorage,
    persistSession: !isServer,
    autoRefreshToken: !isServer,
    detectSessionInUrl: false,
    // Cada app guarda o login com nome próprio: na demonstração os três ficam no mesmo endereço.
    storageKey: "cliente-auth",
  },
});

// Renova o login só enquanto o app está aberto na tela (economiza bateria e dados).
if (Platform.OS !== "web") {
  AppState.addEventListener("change", (state) => {
    if (state === "active") supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
