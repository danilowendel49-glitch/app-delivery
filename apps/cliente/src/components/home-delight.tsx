// Mimos do Início: a saudação pela hora com o atalho "Não sei o que pedir" e,
// em dezembro e janeiro, o convite para a retrospectiva do ano.
import { BRAND_NAME, greetingFor, hourInSaoPaulo, yearReviewSeason } from "@app/shared";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { useSession } from "../lib/session";
import { theme } from "../theme";
import { Glow, Gradient, Pulse } from "./game-fx";
import { Icon, T } from "./ui";

/** "Boa noite, Marina" + frase do momento, com o dado do "Não sei o que pedir" ao lado. */
export function Greeting() {
  const { signup } = useSession();
  const g = greetingFor(hourInSaoPaulo(), signup?.full_name);
  return (
    <View style={s.greet}>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="h1" style={{ fontFamily: "PlusJakartaSans_800ExtraBold", fontSize: 22 }} lines={1}>{g.hello}</T>
        <T v="muted" style={{ fontSize: 14 }} lines={1}>{g.line}</T>
      </View>
      <Pressable onPress={() => router.push("/sugestao")} style={({ pressed }) => [s.surprise, pressed && { opacity: 0.85 }]}
        accessibilityRole="button" accessibilityLabel="Não sei o que pedir. Sortear uma sugestão">
        <Icon name="dice" size={18} color="#fff" />
        <T v="title" style={{ color: "#fff", fontSize: 13 }}>Me surpreenda</T>
      </Pressable>
    </View>
  );
}

/** Convite para a retrospectiva. Só para quem entrou, e só em dezembro e janeiro. */
export function YearReviewCallout() {
  const { session } = useSession();
  const year = yearReviewSeason();
  if (!session || !year) return null;
  return (
    <Pressable onPress={() => router.push("/retrospectiva")} style={({ pressed }) => [s.review, pressed && { opacity: 0.92 }]}
      accessibilityRole="button" accessibilityLabel={`Seu ${year} no ${BRAND_NAME}. Ver retrospectiva`}>
      <Gradient from="#7C3AED" to="#E8461A" radius={20} />
      <Glow size={220} color="#FDE047" style={{ top: -90, right: -60 }} />
      <View style={{ flex: 1, gap: 2 }}>
        <T v="small" style={{ color: "rgba(255,255,255,0.9)" }}>Retrospectiva</T>
        <T v="h2" style={{ color: "#fff", fontFamily: "PlusJakartaSans_800ExtraBold", fontSize: 22 }}>Seu {year} chegou</T>
        <T v="small" style={{ color: "#fff" }}>Sua loja do ano, o que você mais pediu e mais.</T>
      </View>
      <Pulse><View style={s.play}><Icon name="play" size={20} color="#7C3AED" /></View></Pulse>
    </Pressable>
  );
}

const s = StyleSheet.create({
  greet: { flexDirection: "row", alignItems: "center", gap: 12 },
  surprise: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: theme.inverse, borderRadius: 22, paddingHorizontal: 14, minHeight: 44 },
  review: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 20, padding: 18, minHeight: 104, overflow: "hidden" },
  play: { width: 48, height: 48, borderRadius: 24, backgroundColor: "#fff", alignItems: "center", justifyContent: "center", paddingLeft: 3 },
});
