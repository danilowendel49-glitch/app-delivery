// Notificações do app do cliente (avisos do pedido e mensagens da cidade).
// - Só no app instalado (Android/iOS) e só quando o projeto já tem o id do EAS no app.json.
// - A permissão não é pedida assim que o app abre: o app pede na hora certa (depois do primeiro pedido),
//   com uma tela explicando antes (componente PushAsk). Quem já deu permissão é registrado sozinho.
// - Ao tocar na notificação (ou no botão "Pedir agora"), o app abre a loja/sacola/pedido e conta a abertura.
import { noticeRoute } from "@app/shared";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { router } from "expo-router";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { setPendingCoupon } from "./pending-coupon";
import { useSession } from "./session";
import { supabase } from "./supabase";

let registered: string | null = null;
const ASKED_KEY = "avisos-perguntado";

const projectId = () =>
  (Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId) as string | undefined;

/** Dá para receber notificação aqui? (app instalado e projeto configurado) */
export const pushSupported = () => Platform.OS !== "web" && !!projectId();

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

/** Canais do Android e o botão "Pedir agora" das mensagens da cidade. */
async function setupChannels() {
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", { name: "Avisos", importance: AndroidImportance.HIGH });
    await Notifications.setNotificationChannelAsync("pedido", { name: "Andamento do pedido", importance: AndroidImportance.HIGH });
    await Notifications.setNotificationChannelAsync("promocoes", { name: "Promoções e novidades", importance: AndroidImportance.DEFAULT });
  }
  await Notifications.setNotificationCategoryAsync("pedir", [
    { identifier: "pedir", buttonTitle: "Pedir agora", options: { opensAppToForeground: true } },
  ]);
}

async function register() {
  const id = projectId();
  if (!id) return false;
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: id });
  await supabase.rpc("register_push_token", { token, platform: Platform.OS, target: "cliente" });
  registered = token;
  return true;
}

/** Pede a permissão (depois da tela que explica) e registra o celular. Devolve se ficou ligado. */
export async function askPushPermission(): Promise<boolean> {
  if (!pushSupported()) return false;
  await AsyncStorage.setItem(ASKED_KEY, "1").catch(() => null);
  try {
    await setupChannels();
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== "granted") ({ status } = await Notifications.requestPermissionsAsync());
    if (status !== "granted") return false;
    return await register();
  } catch {
    return false;
  }
}

/** Situação dos avisos neste celular: "ligado", "desligado" (negou), "perguntar" ou "indisponivel" (web). */
export type PushState = "ligado" | "desligado" | "perguntar" | "indisponivel" | "carregando";
export function usePushState(): [PushState, () => Promise<void>] {
  const [state, setState] = useState<PushState>(pushSupported() ? "carregando" : "indisponivel");
  const read = async () => {
    if (!pushSupported()) return;
    const p = await Notifications.getPermissionsAsync().catch(() => null);
    if (!p) return setState("indisponivel");
    if (p.status === "granted") return setState("ligado");
    setState(p.canAskAgain ? "perguntar" : "desligado");
  };
  useEffect(() => {
    if (!pushSupported()) return;
    let active = true;
    Notifications.getPermissionsAsync().then((p) => {
      if (active) setState(p.status === "granted" ? "ligado" : p.canAskAgain ? "perguntar" : "desligado");
    }, () => { if (active) setState("indisponivel"); });
    return () => { active = false; };
  }, []);
  return [state, read];
}

/** Já mostramos a tela que explica os avisos? (para não insistir) */
export async function alreadyAsked() {
  return (await AsyncStorage.getItem(ASKED_KEY).catch(() => null)) === "1";
}

/** Abre o que a notificação aponta e conta como aberta. */
export function openNotice(sendId: string | null | undefined, url: string | null | undefined) {
  if (sendId) void supabase.rpc("notice_opened", { send_id: sendId }).then(() => null, () => null);
  const { path, coupon } = noticeRoute(url);
  if (coupon) setPendingCoupon(coupon);
  router.push(path as never);
}

export function PushRegistrar() {
  const { session } = useSession();
  const uid = session?.user.id ?? null;

  // Quem já deu permissão é registrado ao entrar (sem perguntar de novo)
  useEffect(() => {
    if (!uid || !pushSupported()) return;
    void (async () => {
      try {
        await setupChannels();
        const { status } = await Notifications.getPermissionsAsync();
        if (status === "granted") await register();
      } catch {
        // Sem internet: tenta de novo na próxima vez que abrir
      }
    })();
  }, [uid]);

  // Toque na notificação (com o app aberto, em segundo plano ou fechado)
  useEffect(() => {
    if (Platform.OS === "web") return;
    const handle = (r: Notifications.NotificationResponse | null) => {
      if (!r) return;
      const data = (r.notification.request.content.data ?? {}) as { url?: string; send_id?: string };
      openNotice(data.send_id, data.url);
      Notifications.clearLastNotificationResponse?.();
    };
    const last = Notifications.getLastNotificationResponse?.();
    if (last) handle(last);
    const sub = Notifications.addNotificationResponseReceivedListener(handle);
    return () => sub.remove();
  }, []);
  return null;
}
