// Registra o celular para receber notificações (avisos do pedido e campanhas da cidade).
// Só no app instalado (Android/iOS) e só quando o projeto já tem o id do EAS no app.json.
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import { useEffect } from "react";
import { Platform } from "react-native";
import { useSession } from "./session";
import { supabase } from "./supabase";

let registered: string | null = null;

/** Chame antes de sair da conta: o celular para de receber os avisos dela. */
export async function forgetPushToken() {
  const token = registered;
  registered = null;
  if (!token) return;
  try {
    await supabase.rpc("unregister_push_token", { token });
  } catch {
    // Sem internet: o próximo login neste celular passa o aviso para a conta nova
  }
}

export function PushRegistrar() {
  const { session } = useSession();
  const uid = session?.user.id ?? null;
  useEffect(() => {
    if (!uid || Platform.OS === "web") return;
    const projectId = (Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId) as string | undefined;
    if (!projectId) return;
    void (async () => {
      try {
        if (Platform.OS === "android") {
          await Notifications.setNotificationChannelAsync("default", { name: "Avisos", importance: AndroidImportance.HIGH });
        }
        let { status } = await Notifications.getPermissionsAsync();
        if (status !== "granted") ({ status } = await Notifications.requestPermissionsAsync());
        if (status !== "granted") return;
        const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
        await supabase.rpc("register_push_token", { token, platform: Platform.OS, target: "cliente" });
        registered = token;
      } catch {
        // Sem internet ou sem permissão: tenta de novo na próxima vez que abrir
      }
    })();
  }, [uid]);
  return null;
}
