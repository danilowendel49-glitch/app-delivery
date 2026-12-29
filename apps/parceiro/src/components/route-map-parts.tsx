// Peças comuns do mapa da rota (web e celular).
import type { MapPoint } from "@app/shared";
import { StyleSheet, View } from "react-native";
import { theme, radius } from "../theme";
import { Icon, T } from "./ui";

export type RouteMapProps = {
  /** Destino de agora: a loja até coletar, depois o cliente. */
  target: MapPoint;
  targetKind: "loja" | "cliente";
  targetLabel: string;
  /** Onde o entregador está (último sinal). */
  me: MapPoint | null;
  height: number;
  /** Chamado quando não há mapa (sem chave, sem internet ou recusado pelo Google). */
  onUnavailable?: () => void;
};

/** Bolinha do entregador no mapa. */
export function MeDot() {
  return <View style={s.me}><Icon name="bicycle" size={16} color={theme.onColor} /></View>;
}

/** Marca do destino: loja ou casa do cliente. */
export function TargetDot({ kind }: { kind: "loja" | "cliente" }) {
  return <View style={s.target}><Icon name={kind === "loja" ? "storefront" : "home"} size={16} color={theme.onColor} /></View>;
}

export function RouteMapFallback() {
  return (
    <View style={s.fallback}>
      <Icon name="map-outline" size={22} color={theme.muted} />
      <T v="small" style={{ flex: 1 }}>O mapa não abriu agora. Use os botões do Google Maps ou do Waze.</T>
    </View>
  );
}

const s = StyleSheet.create({
  me: { width: 32, height: 32, borderRadius: radius.pill, backgroundColor: theme.blue, borderWidth: 3, borderColor: theme.onColor, alignItems: "center", justifyContent: "center" },
  target: { width: 34, height: 34, borderRadius: radius.pill, backgroundColor: theme.accent, borderWidth: 3, borderColor: theme.onColor, alignItems: "center", justifyContent: "center" },
  fallback: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: radius.md, backgroundColor: theme.surface2, padding: 12 },
});
