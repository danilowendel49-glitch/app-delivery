// "Compartilhar onde estou" (decisão do Danilo, 22/12): com o pedido a caminho, o cliente pode mandar a localização
// ao vivo para o entregador daquele pedido. É escolha do cliente, só vale com o app aberto nesta tela e para sozinho
// na entrega ou no cancelamento (o banco apaga o ponto). Loja e central não recebem.
import * as Location from "expo-location";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { supabase } from "../lib/supabase";
import { theme, radius } from "../theme";
import { Button, Icon, T } from "./ui";

const HINT = "Funciona com o app aberto. Para sozinho quando o pedido for entregue.";

export function ShareLocation({ orderId, enRoute }: { orderId: string; enRoute: boolean }) {
  const [sharing, setSharing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState<Date | null>(null);
  const watch = useRef<Location.LocationSubscription | null>(null);

  const stopWatch = () => { watch.current?.remove(); watch.current = null; };

  // saiu de "a caminho" (entregou ou cancelou): para de mandar; o banco já apagou o ponto
  useEffect(() => {
    if (enRoute) return;
    stopWatch();
  }, [enRoute]);
  useEffect(() => () => stopWatch(), []);

  const send = async (c: Location.LocationObjectCoords) => {
    const { error } = await supabase.rpc("share_my_location", {
      order_id: orderId, lat: c.latitude, lng: c.longitude, accuracy_m: c.accuracy != null ? Math.round(c.accuracy) : undefined,
    });
    if (error) { setMsg(error.message); stopWatch(); setSharing(false); return; }
    setSentAt(new Date());
  };

  const start = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") { setMsg("Sem permissão de localização. Use a conversa para explicar onde você está."); return; }
      const first = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      await send(first.coords);
      setSharing(true);
      // manda de novo a cada 15 s ou quando andar 20 m
      watch.current = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: 15_000, distanceInterval: 20 },
        (p) => void send(p.coords),
      );
    } catch {
      setMsg("Não deu para pegar sua localização agora. Tente de novo.");
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    stopWatch();
    setSharing(false);
    setSentAt(null);
    await supabase.rpc("stop_sharing_location", { order_id: orderId });
  };

  if (!enRoute) return null;
  return (
    <View style={[s.card, sharing && s.on]}>
      <View style={s.row}>
        <View style={[s.icon, sharing && { backgroundColor: theme.success }]}>
          <Icon name={sharing ? "radio" : "navigate"} size={20} color={theme.onColor} />
        </View>
        <View style={{ flex: 1 }}>
          <T v="title">{sharing ? "Compartilhando onde você está" : "Não está no endereço?"}</T>
          <T v="small">{sharing
            ? `O entregador vê sua localização ao vivo${sentAt ? `, atualizada às ${sentAt.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}` : ""}.`
            : "Compartilhe sua localização com o entregador só nesta entrega."}</T>
        </View>
      </View>
      {sharing ? (
        <Pressable onPress={() => void stop()} accessibilityRole="button" style={s.stop}><T v="accent">Parar de compartilhar</T></Pressable>
      ) : (
        <Button label="Compartilhar onde estou" onPress={() => void start()} busy={busy} />
      )}
      <T v="small">{HINT}</T>
      {msg ? <T v="accent">{msg}</T> : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 10, borderWidth: 1.5, borderColor: "transparent" },
  on: { borderColor: theme.success, backgroundColor: theme.successSoft },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  icon: { width: 40, height: 40, borderRadius: radius.pill, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
  stop: { minHeight: 44, alignItems: "center", justifyContent: "center" },
});
