// Localização do entregador com o app em segundo plano (tela bloqueada ou outro app aberto).
// Enquanto ele está online, o celular manda a posição a cada 20 segundos por um serviço que fica
// visível na barra de avisos ("Você está online"). Ao ficar offline ou sair da conta, o serviço para.
// No navegador vale o arquivo background-location.web.ts.
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { Platform } from "react-native";
import { supabase } from "./supabase";

const TASK = "posicao-do-entregador";
const EVERY_MS = 20000;
let lastSent = 0;

// Precisa ficar no topo do arquivo: o sistema chama esta tarefa mesmo sem nenhuma tela aberta
TaskManager.defineTask<{ locations?: Location.LocationObject[] }>(TASK, async ({ data, error }) => {
  if (error) return;
  const list = data?.locations ?? [];
  const last = list[list.length - 1];
  if (!last) return;
  // O sistema às vezes entrega várias posições de uma vez: manda só uma a cada 15 s
  if (Date.now() - lastSent < EVERY_MS - 5000) return;
  lastSent = Date.now();
  try {
    const { error: err } = await supabase.rpc("partner_ping", { lat: last.coords.latitude, lng: last.coords.longitude });
    // Saiu da conta ou deixou de ser parceiro com o app fechado: não faz sentido continuar medindo
    if (err && /não é parceiro|JWT|not authenticated/i.test(err.message)) await stopBackgroundPings();
  } catch {
    // Sem sinal: a próxima posição tenta de novo
  }
});

/** Liga o envio em segundo plano. Devolve false se o celular não deixou (aí o app usa o envio só com a tela aberta). */
export async function startBackgroundPings(): Promise<boolean> {
  try {
    const fg = await Location.getForegroundPermissionsAsync();
    if (!fg.granted) return false;
    // No iPhone o sistema só entrega posição em segundo plano com a permissão "Sempre".
    // No Android o serviço visível na barra de avisos já basta, sem pedir permissão a mais.
    if (Platform.OS === "ios") {
      const bg = await Location.requestBackgroundPermissionsAsync();
      if (!bg.granted) return false;
    }
    if (await Location.hasStartedLocationUpdatesAsync(TASK)) return true;
    await Location.startLocationUpdatesAsync(TASK, {
      // Alta: a média não usa o GPS, e sem sinal de Wi-Fi ou antena por perto o entregador sairia do ar
      accuracy: Location.Accuracy.High,
      timeInterval: EVERY_MS,
      distanceInterval: 0,
      deferredUpdatesInterval: EVERY_MS,
      pausesUpdatesAutomatically: false,
      activityType: Location.ActivityType.AutomotiveNavigation,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: "Você está online",
        notificationBody: "Recebendo pedidos perto de você. Para parar, fique offline no app.",
        notificationColor: "#E8461A",
      },
    });
    return true;
  } catch {
    return false;
  }
}

export async function stopBackgroundPings(): Promise<void> {
  try {
    if (await Location.hasStartedLocationUpdatesAsync(TASK)) await Location.stopLocationUpdatesAsync(TASK);
  } catch {
    // Já estava parado
  }
}
