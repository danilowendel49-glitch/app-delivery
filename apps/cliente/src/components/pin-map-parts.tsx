// Peças comuns do mapa do endereço (web e celular): o pino fixo no meio e o quadro de "mapa indisponível".
import { StyleSheet, View } from "react-native";
import type { LatLng } from "../lib/geo";
import { theme, radius } from "../theme";
import { Icon, T } from "./ui";

export type PinMapProps = {
  /** Onde o mapa abre (e para onde volta quando o centro muda de fora). */
  center: LatLng;
  /** Com onMove o mapa é de escolher: o pino fica parado no meio e o cliente arrasta o mapa. */
  onMove?: (c: LatLng) => void;
  /** Sem onMove, o mapa é só para ver: mostra este pino. */
  pin?: LatLng | null;
  /** Bolinha azul de "você está aqui". */
  extra?: LatLng | null;
  /** Entregador a caminho (moto laranja). Com pin e courier juntos, o mapa enquadra os dois. */
  courier?: LatLng | null;
  /** Quem está na moto (padrão: "Entregador"). */
  courierLabel?: string;
  height: number;
  label: string;
  /** Chamado quando não há mapa (sem chave, sem internet ou recusado pelo Google). */
  onUnavailable?: () => void;
};

/** Pino laranja no meio do mapa; a ponta fica exatamente no centro. */
export function CenterPin() {
  return (
    <View pointerEvents="none" style={s.center}>
      <View style={s.pinBody}><Icon name="location" size={40} color={theme.accent} /></View>
      <View style={s.shadow} />
    </View>
  );
}

/** Moto laranja do entregador no mapa. */
export function CourierDot() {
  return (
    <View style={s.courier}>
      <Icon name="bicycle" size={18} color={theme.onColor} />
    </View>
  );
}

export function MapFallback({ height }: { height: number }) {
  return (
    <View style={[s.fallback, { height: Math.min(height, 120) }]}>
      <Icon name="map-outline" size={26} color={theme.muted} />
      <T v="small" style={{ textAlign: "center" }}>O mapa não abriu agora. Use sua localização ou preencha o endereço com a referência.</T>
    </View>
  );
}

const s = StyleSheet.create({
  center: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  // o ícone tem 40 px; sobe metade para a ponta cair no centro
  pinBody: { marginTop: -40 },
  shadow: { width: 10, height: 4, borderRadius: radius.pill, backgroundColor: "rgba(0,0,0,0.25)", marginTop: -2 },
  courier: { width: 34, height: 34, borderRadius: radius.pill, backgroundColor: theme.accent, borderWidth: 3, borderColor: theme.onColor, alignItems: "center", justifyContent: "center" },
  fallback: { borderRadius: radius.lg, backgroundColor: theme.soft, alignItems: "center", justifyContent: "center", gap: 6, padding: 14 },
});
