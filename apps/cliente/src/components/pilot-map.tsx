// "Seu piloto no mapa" (mototáxi): com o piloto a caminho, mostra a moto e o ponto de embarque; em viagem, a moto e o
// próximo ponto (parada ou destino), com quanto falta. O app do piloto manda a posição a cada 20 s; esta tela pergunta
// a cada 10 s, só enquanto está aberta. Sem mapa (sem chave ou sem internet), ficam o tempo e a distância em texto.
import { pilotText, type PilotLocation } from "@app/shared";
import { useEffect, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { supabase } from "../lib/supabase";
import { theme, radius } from "../theme";
import { PinMap } from "./pin-map";
import { Icon, T } from "./ui";

const EVERY_MS = 10_000;

export function PilotMap({ rideId, status }: { rideId: string; status: string }) {
  const [loc, setLoc] = useState<PilotLocation | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [noMap, setNoMap] = useState(false);

  // Embarcou: o ponto muda do embarque para o destino, então pergunta de novo na hora
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setInterval> | undefined;
    const load = () => {
      void supabase.rpc("ride_pilot_location", { ride: rideId }).then(({ data, error }) => {
        if (!active || error || !data) return;
        setLoc(data as unknown as PilotLocation);
        setNow(new Date());
      });
    };
    const start = () => { if (!timer) { load(); timer = setInterval(load, EVERY_MS); } };
    const stop = () => { if (timer) clearInterval(timer); timer = undefined; };
    start();
    const sub = AppState.addEventListener("change", (st) => (st === "active" ? start() : stop()));
    return () => { active = false; stop(); sub.remove(); };
  }, [rideId, status]);

  if (!loc) return null;
  const text = pilotText(loc, now);
  if (!text.title) return null;
  const moto = loc.tracking ? { lat: loc.lat, lng: loc.lng } : null;
  const target = loc.tracking && loc.target_lat != null && loc.target_lng != null ? { lat: loc.target_lat, lng: loc.target_lng } : null;
  const targetName = !loc.tracking || loc.heading === "embarque" ? "o ponto de embarque" : loc.heading === "parada" ? "a próxima parada" : "o destino";

  return (
    <View style={s.card} accessibilityLiveRegion="polite">
      <View style={s.row}>
        <View style={[s.icon, !moto && { backgroundColor: theme.muted }]}><Icon name="bicycle" size={20} color={theme.onColor} /></View>
        <View style={{ flex: 1, gap: 2 }}>
          <T v="title">{text.title}</T>
          {text.detail ? <T v="small">{text.detail}</T> : null}
        </View>
      </View>
      {moto && !noMap ? (
        <PinMap center={moto} pin={target} courier={moto} courierLabel="Piloto" height={220} label={`Mapa com o piloto e ${targetName}`} onUnavailable={() => setNoMap(true)} />
      ) : null}
      {text.updated ? <T v="small" style={text.stale ? { color: theme.text } : undefined}>{text.updated}</T> : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 10, borderWidth: 1, borderColor: theme.line },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  icon: { width: 40, height: 40, borderRadius: radius.pill, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
});
