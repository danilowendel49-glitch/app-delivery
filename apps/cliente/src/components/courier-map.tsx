// "Acompanhe o entregador" (pedido do Danilo, 27/12): com o pedido a caminho, o cliente vê no mapa onde o
// entregador está e quanto falta até a casa. O app do entregador manda a posição a cada 20 s; esta tela
// pergunta a cada 10 s, só enquanto está aberta e o pedido está a caminho. Sem mapa (sem chave ou sem
// internet), fica só o texto com a distância e a previsão.
import { courierText, type CourierLocation } from "@app/shared";
import { useEffect, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { supabase } from "../lib/supabase";
import { theme, radius } from "../theme";
import { PinMap } from "./pin-map";
import { Icon, T } from "./ui";

const EVERY_MS = 10_000;

export function CourierMap({ orderId, enRoute }: { orderId: string; enRoute: boolean }) {
  const [loc, setLoc] = useState<CourierLocation | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [noMap, setNoMap] = useState(false);

  useEffect(() => {
    if (!enRoute) return;
    let active = true;
    let timer: ReturnType<typeof setInterval> | undefined;
    const load = () => {
      void supabase.rpc("order_courier_location", { order_id: orderId }).then(({ data, error }) => {
        if (!active || error || !data) return;
        setLoc(data as unknown as CourierLocation);
        setNow(new Date());
      });
    };
    const start = () => { if (!timer) { load(); timer = setInterval(load, EVERY_MS); } };
    const stop = () => { if (timer) clearInterval(timer); timer = undefined; };
    start();
    // Com o app em segundo plano não gasta internet nem bateria; volta a perguntar ao abrir
    const sub = AppState.addEventListener("change", (st) => (st === "active" ? start() : stop()));
    return () => { active = false; stop(); sub.remove(); };
  }, [orderId, enRoute]);

  if (!enRoute || !loc) return null;
  if (!loc.tracking && loc.reason !== "sem_sinal") return null;

  const text = courierText(loc, now);
  const courier = loc.tracking ? { lat: loc.lat, lng: loc.lng } : null;
  const home = loc.tracking && loc.dest_lat != null && loc.dest_lng != null ? { lat: loc.dest_lat, lng: loc.dest_lng } : null;

  return (
    <View style={s.card} accessibilityLiveRegion="polite">
      <View style={s.row}>
        <View style={[s.icon, !loc.tracking && { backgroundColor: theme.muted }]}>
          <Icon name="bicycle" size={20} color={theme.onColor} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <T v="small">Acompanhe o entregador</T>
          <T v="title">{text.title}</T>
        </View>
      </View>
      {courier && !noMap ? (
        <PinMap
          center={courier}
          pin={home}
          courier={courier}
          height={220}
          label="Mapa com o entregador e o seu endereço"
          onUnavailable={() => setNoMap(true)}
        />
      ) : null}
      {text.detail ? <T v="muted">{text.detail}</T> : null}
      {text.updated ? <T v="small" style={text.stale ? { color: theme.text } : undefined}>{text.updated}</T> : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  icon: { width: 40, height: 40, borderRadius: radius.pill, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
});
