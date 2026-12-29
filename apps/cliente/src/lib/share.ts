import * as Clipboard from "expo-clipboard";
import { Platform, Share } from "react-native";

/**
 * Compartilhar um texto. No celular abre a janela do aparelho; no navegador do computador, que não tem essa janela,
 * copia o texto. Devolve "copiado" para a tela avisar a pessoa que é só colar.
 */
export async function shareText(message: string): Promise<"enviado" | "copiado"> {
  try {
    if (Platform.OS === "web" && !(typeof navigator !== "undefined" && "share" in navigator)) throw new Error("sem compartilhar");
    await Share.share({ message });
    return "enviado";
  } catch (e) {
    // Fechou a janela sem escolher ninguém: não é erro
    if (e instanceof Error && e.name === "AbortError") return "enviado";
    await Clipboard.setStringAsync(message);
    return "copiado";
  }
}

export const COPIED_TEXT = "Texto copiado. É só colar no WhatsApp ou onde quiser.";
