import type { Database } from "@app/shared";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";
import { AppState, Platform } from "react-native";

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";

export const supabaseConfigured = Boolean(url && key);

// Na geração estática da versão web (no servidor) não existe navegador para guardar a sessão.
const isServer = Platform.OS === "web" && typeof window === "undefined";

export const supabase = createClient<Database>(url || "http://localhost", key || "missing", {
  auth: {
    storage: isServer ? undefined : AsyncStorage,
    persistSession: !isServer,
    autoRefreshToken: !isServer,
    detectSessionInUrl: false,
    // Cada app guarda o login com nome próprio: na demonstração os três ficam no mesmo endereço.
    storageKey: "parceiro-auth",
  },
});

// Renova o login só enquanto o app está aberto na tela (economiza bateria e dados).
if (Platform.OS !== "web") {
  AppState.addEventListener("change", (state) => {
    if (state === "active") supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
