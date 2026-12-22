// Avisos no celular para a loja (pedido novo) e para o entregador (oferta de entrega), mesmo com a
// tela bloqueada ou o app fechado. Só no app instalado (Android/iOS) e só quando o projeto já tem o
// id do EAS. No navegador vale o arquivo push.web.tsx, que não faz nada.
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { AndroidImportance, AndroidNotificationVisibility } from "expo-notifications";
import { router, type Href } from "expo-router";
import { useEffect } from "react";
import { Platform } from "react-native";
import { useSession } from "./session";
import { supabase } from "./supabase";

// Arquivo de som embutido no app pelo plugin do expo-notifications (app.json)
const SOUND = "novo_pedido.wav";

// Com o app aberto, o alarme da tela e a janela da oferta já avisam: o aviso do sistema não repete por cima
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldPlaySound: false, shouldSetBadge: false, shouldShowBanner: false, shouldShowList: false }),
});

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

function openFrom(response: Notifications.NotificationResponse | null) {
  const url = response?.notification.request.content.data?.url;
  if (typeof url === "string" && url.startsWith("/")) router.push(url as Href);
}

export function PushRegistrar() {
  const { session } = useSession();
  const uid = session?.user.id ?? null;

  // Toque no aviso abre o pedido (loja) ou o início com a oferta (entregador)
  useEffect(() => {
    if (!uid) return;
    void Notifications.getLastNotificationResponseAsync().then(openFrom).catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener(openFrom);
    return () => sub.remove();
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    const projectId = (Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId) as string | undefined;
    if (!projectId) return;
    void (async () => {
      try {
        if (Platform.OS === "android") {
          // Canais de prioridade máxima, com o som de pedido novo: tocam e acendem a tela bloqueada
          const channel = {
            importance: AndroidImportance.MAX, sound: SOUND, vibrationPattern: [0, 500, 200, 500],
            lockscreenVisibility: AndroidNotificationVisibility.PUBLIC, enableVibrate: true,
          };
          await Notifications.setNotificationChannelAsync("pedidos", { name: "Pedidos novos na loja", ...channel });
          await Notifications.setNotificationChannelAsync("ofertas", { name: "Ofertas de entrega", ...channel });
        }
        let { status } = await Notifications.getPermissionsAsync();
        if (status !== "granted") ({ status } = await Notifications.requestPermissionsAsync());
        if (status !== "granted") return;
        const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
        await supabase.rpc("register_push_token", { token, platform: Platform.OS, target: "parceiro" });
        registered = token;
      } catch {
        // Sem internet ou sem permissão: tenta de novo na próxima vez que abrir
      }
    })();
  }, [uid]);
  return null;
}
