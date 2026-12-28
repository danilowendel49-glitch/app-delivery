// Mapa ilustrativo (o mapa de verdade entra quando houver a chave do Google Maps).
// Feito só com caixas, sem biblioteca: leve para Android simples.
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { theme, radius } from "../theme";

export function MapArt({ height, route = false, pulse = false, children }: {
  height: number; route?: boolean; pulse?: boolean; children?: ReactNode;
}) {
  return (
    <View style={[s.map, { height }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {/* Ruas */}
      {[0.24, 0.53, 0.83].map((t) => <View key={`h${t}`} style={[s.street, { top: height * t, left: 0, right: 0, height: 14 }]} />)}
      {["15%", "48%", "82%"].map((l) => <View key={`v${l}`} style={[s.street, { left: l as `${number}%`, top: 0, bottom: 0, width: 14 }]} />)}
      {/* Quarteirões com movimento */}
      <View style={[s.heat, { top: height * 0.2, left: "58%", width: 150, height: 150, opacity: 0.16 }]} />
      <View style={[s.heat, { top: height * 0.2 + 37, left: "58%", marginLeft: 37, width: 76, height: 76, opacity: 0.22 }]} />
      <View style={[s.heat, { top: height * 0.62, left: "18%", width: 100, height: 100, opacity: 0.12 }]} />
      {route ? (
        <>
          <View style={[s.route, { left: "15%", top: height * 0.53, width: 5, height: height * 0.3 + 4 }]} />
          <View style={[s.route, { left: "15%", top: height * 0.53, width: "33%", height: 5 }]} />
          <View style={[s.route, { left: "48%", top: height * 0.24, width: 5, height: height * 0.29 + 4 }]} />
          <View style={[s.route, { left: "48%", top: height * 0.24, width: "34%", height: 5 }]} />
          <View style={[s.store, { left: "48%", top: height * 0.53 }]}><View style={s.storeBag} /></View>
          <View style={[s.dest, { left: "82%", top: height * 0.24 }]} />
        </>
      ) : null}
      {/* Você */}
      <View style={[s.meWrap, route ? { left: "15%", top: height * 0.83 } : { left: "48%", top: height * 0.53 }]}>
        {pulse ? <View style={s.meHalo} /> : null}
        <View style={s.me} />
      </View>
      {children}
    </View>
  );
}

const s = StyleSheet.create({
  map: { backgroundColor: theme.map, overflow: "hidden" },
  street: { position: "absolute", backgroundColor: theme.surface2 },
  heat: { position: "absolute", borderRadius: radius.pill, backgroundColor: theme.accent },
  route: { position: "absolute", backgroundColor: theme.accent, borderRadius: radius.xs, marginLeft: 5, marginTop: 5 },
  store: { position: "absolute", width: 26, height: 26, marginLeft: -1, marginTop: -1, borderRadius: radius.xs, backgroundColor: theme.onColor, alignItems: "center", justifyContent: "center" },
  storeBag: { width: 12, height: 10, borderRadius: radius.xs, backgroundColor: theme.accent },
  dest: { position: "absolute", width: 22, height: 22, marginLeft: -1, marginTop: -2, borderRadius: radius.pill, backgroundColor: theme.onColor, borderWidth: 6, borderColor: theme.accent },
  meWrap: { position: "absolute", width: 0, height: 0, marginLeft: 7, marginTop: 7, alignItems: "center", justifyContent: "center" },
  meHalo: { position: "absolute", width: 64, height: 64, borderRadius: radius.pill, backgroundColor: theme.blue, opacity: 0.18 },
  me: { position: "absolute", width: 20, height: 20, borderRadius: radius.pill, backgroundColor: theme.blue, borderWidth: 3, borderColor: theme.onColor },
});
