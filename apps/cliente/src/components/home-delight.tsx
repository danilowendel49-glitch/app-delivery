// Mimos do Início: o cartão "Não sabe o que pedir?" (Me surpreenda) e,
// em dezembro e janeiro, o convite para a retrospectiva do ano.
import { BRAND_NAME, yearReviewSeason } from "@app/shared";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { useSession } from "../lib/session";
import { theme } from "../theme";
import { Glow, Gradient, Pulse } from "./game-fx";
import { Icon, T } from "./ui";

/** Cartão "Não sabe o que pedir?" com o botão Me surpreenda (sorteia uma sugestão). */
export function SurpriseCard() {
  return (
    <View style={s.surpriseCard}>
      <View style={s.surpriseIcon}><Icon name="dice" size={22} color={theme.accentText} /></View>
      <View style={{ flex: 1, gap: 1 }}>
        <T v="title" style={{ fontSize: 15, lineHeight: 19, fontFamily: "PlusJakartaSans_800ExtraBold" }} lines={2}>Não sabe o que pedir?</T>
        <T v="small" lines={2}>A gente sorteia uma sugestão para você</T>
      </View>
      <Pressable onPress={() => router.push("/sugestao")} style={({ pressed }) => [s.surpriseBtn, pressed && { opacity: 0.85 }]}
        accessibilityRole="button" accessibilityLabel="Me surpreenda. Sortear uma sugestão">
        <T v="title" style={{ color: "#fff", fontSize: 13, fontFamily: "PlusJakartaSans_800ExtraBold" }}>Me surpreenda</T>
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
  surpriseCard: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, paddingLeft: 14, borderRadius: 18, backgroundColor: theme.tint },
  surpriseIcon: { width: 42, height: 42, borderRadius: 13, backgroundColor: theme.surface, alignItems: "center", justifyContent: "center" },
  surpriseBtn: { minHeight: 44, paddingHorizontal: 14, borderRadius: 12, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
  review: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 20, padding: 18, minHeight: 104, overflow: "hidden" },
  play: { width: 48, height: 48, borderRadius: 24, backgroundColor: "#fff", alignItems: "center", justifyContent: "center", paddingLeft: 3 },
});
