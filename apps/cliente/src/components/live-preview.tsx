// Prévia da ilha dinâmica (iPhone) e do aviso do Android, só na demonstração online.
// No app instalado quem desenha é o próprio iPhone (src/live/pedido-ao-vivo.ios.tsx), com os mesmos textos.
import { liveOrderProps, type LiveOrderInput } from "@app/shared";
import type { ComponentProps } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { Icon, T } from "./ui";
import { theme } from "../theme";

const SHOW = Platform.OS === "web" && process.env.EXPO_PUBLIC_DEMO === "1";

// Símbolo do iPhone -> ícone parecido na web
const ICON: Record<string, ComponentProps<typeof Icon>["name"]> = {
  "bag.fill": "bag",
  "flame.fill": "flame",
  "checkmark.circle.fill": "checkmark-circle",
  scooter: "bicycle",
  "house.fill": "home",
  "checkmark.seal.fill": "checkmark-done-circle",
  "xmark.circle.fill": "close-circle",
};

const ACCENT = "#E8461A";
const font = { fontFamily: "PlusJakartaSans_700Bold" } as const;

export function LivePreview({ input }: { input: LiveOrderInput }) {
  if (!SHOW) return null;
  const p = liveOrderProps(input);
  if (!p.step && !p.cancelled) return null;
  const color = p.cancelled ? "#C62828" : ACCENT;
  const icon = ICON[p.icon] ?? "bag";
  const progress = p.steps > 0 ? p.step / p.steps : 1;
  const shortEta = p.eta ? p.eta.split(" ")[0] : p.title;

  return (
    <View style={s.card}>
      <T v="title">Fora do app (prévia)</T>
      <T v="small">Assim o cliente acompanha o pedido sem abrir o app. Muda sozinho a cada etapa.</T>

      <T v="small" style={s.label}>iPhone: ilha dinâmica, perto da câmera</T>
      <View style={s.phoneTop}>
        <View style={s.island} accessibilityLabel={`Ilha dinâmica: ${p.title}, ${shortEta}`}>
          <Icon name={icon} size={16} color={color} />
          <View style={{ flex: 1 }} />
          <Text style={[s.islandText, { color }]}>{shortEta}</Text>
        </View>
      </View>

      <T v="small" style={s.label}>iPhone: tela de bloqueio</T>
      <View style={s.wallpaper}>
        <View style={s.banner}>
          <View style={s.row}>
            <Icon name={icon} size={16} color={color} />
            <Text style={s.head} numberOfLines={1}>{p.store} · #{p.number}</Text>
          </View>
          <View style={s.row}>
            <Text style={s.title} numberOfLines={2}>{p.title}</Text>
            {p.eta ? (
              <View style={{ alignItems: "flex-end" }}>
                <Text style={s.head}>{p.etaLabel}</Text>
                <Text style={[s.eta, { color }]} numberOfLines={1}>{p.eta}</Text>
              </View>
            ) : null}
          </View>
          {p.steps > 0 ? (
            <View style={s.track}><View style={[s.fill, { width: `${Math.round(progress * 100)}%`, backgroundColor: color }]} /></View>
          ) : null}
          <Text style={s.detail}>{p.detail}</Text>
        </View>
      </View>

      <T v="small" style={s.label}>Android: um aviso só, que se atualiza no lugar</T>
      <View style={s.android}>
        <View style={[s.dot, { backgroundColor: color }]}><Icon name={icon} size={14} color="#fff" /></View>
        <View style={{ flex: 1 }}>
          <Text style={s.androidTitle} numberOfLines={1}>{p.store}</Text>
          <Text style={s.androidBody} numberOfLines={2}>{p.title}{p.eta ? ` · ${p.etaLabel.toLowerCase()} ${p.eta}` : ""}</Text>
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: theme.surface, borderRadius: 16, padding: 16, gap: 8, borderWidth: 1, borderColor: theme.line },
  label: { marginTop: 6, color: theme.muted },
  phoneTop: { backgroundColor: "#2A2B31", borderRadius: 18, paddingVertical: 10, alignItems: "center" },
  island: { width: 190, height: 34, borderRadius: 17, backgroundColor: "#000", flexDirection: "row", alignItems: "center", paddingHorizontal: 12 },
  islandText: { ...font, fontSize: 14 },
  wallpaper: { backgroundColor: "#3B3F58", borderRadius: 18, padding: 10 },
  banner: { backgroundColor: "rgba(255,255,255,0.94)", borderRadius: 16, padding: 14, gap: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  head: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 12, color: "#6B6B75", flexShrink: 1 },
  title: { ...font, fontSize: 18, color: "#1B1B1F", flex: 1 },
  eta: { ...font, fontSize: 15 },
  track: { height: 6, borderRadius: 3, backgroundColor: "#E3E3E8", overflow: "hidden" },
  fill: { height: 6, borderRadius: 3 },
  detail: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 12, color: "#6B6B75" },
  android: { flexDirection: "row", gap: 10, alignItems: "center", backgroundColor: "#ECEEF3", borderRadius: 16, padding: 12 },
  dot: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  androidTitle: { ...font, fontSize: 13, color: "#1B1B1F" },
  androidBody: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 12, color: "#44464F" },
});
