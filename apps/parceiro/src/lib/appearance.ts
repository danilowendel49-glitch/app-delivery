import AsyncStorage from "@react-native-async-storage/async-storage";
import { Appearance, DevSettings, Platform } from "react-native";

/** Aparência escolhida no Perfil (do entregador ou da loja). */
export type AppearanceMode = "claro" | "escuro" | "sistema";

/**
 * Chave própria do app empresarial. Na demonstração os dois apps abrem no mesmo endereço
 * (/app e /parceiro); com a mesma chave, a escolha de um mudaria o outro.
 */
const KEY = "aparencia-parceiro";
export const APPEARANCE_KEY = KEY;

/** No celular a escolha é lida antes do app abrir (index.js) e guardada aqui. */
let preloaded: AppearanceMode | null = null;
export function setPreloadedMode(mode: string | null) {
  preloaded = mode === "claro" || mode === "escuro" || mode === "sistema" ? mode : null;
}

/** Sem escolha, o app abre escuro, como sempre foi (melhor na rua, à noite e para a bateria). */
export function currentMode(): AppearanceMode {
  if (Platform.OS === "web") {
    try {
      const v = globalThis.localStorage?.getItem(KEY);
      if (v === "claro" || v === "escuro" || v === "sistema") return v;
    } catch {
      // navegador sem localStorage: segue o padrão
    }
    return "escuro";
  }
  return preloaded ?? "escuro";
}

export function isDarkNow(mode: AppearanceMode = currentMode()): boolean {
  if (mode === "sistema") return Appearance.getColorScheme() !== "light";
  return mode === "escuro";
}

/** Guarda a escolha e reabre o app para aplicar as cores. */
export async function saveMode(mode: AppearanceMode): Promise<"reabriu" | "reabra"> {
  if (Platform.OS === "web") {
    try { globalThis.localStorage?.setItem(KEY, mode); } catch { /* sem localStorage */ }
    globalThis.location?.reload();
    return "reabriu";
  }
  await AsyncStorage.setItem(KEY, mode);
  if (__DEV__) {
    DevSettings.reload();
    return "reabriu";
  }
  return "reabra";
}
