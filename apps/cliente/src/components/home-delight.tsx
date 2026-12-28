// Mimos do Início: o cartão "Não sabe o que pedir?" (Me surpreenda) e,
// em dezembro e janeiro, o convite para a retrospectiva do ano.
import { BRAND_NAME, yearReviewSeason } from "@app/shared";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { useSession } from "../lib/session";
import { theme, font, fonts, radius, fs, decor } from "../theme";
import { Glow, Gradient, Pulse } from "./game-fx";
import { Icon, T } from "./ui";

/** Cartão "Não sabe o que pedir?" com o botão Me surpreenda (sorteia uma sugestão). */
export function SurpriseCard() {
  return (
    <View style={s.surpriseCard}>
      <View style={s.surpriseIcon}><Icon name="dice" size={22} color={theme.accentText} /></View>
      <View style={{ flex: 1, gap: 1 }}>
        <T v="title" style={{ fontSize: font.base, lineHeight: fs(19), fontFamily: fonts.heavy }} lines={2}>Não sabe o que pedir?</T>
        <T v="small" lines={2}>A gente sorteia uma sugestão para você</T>
      </View>
      <Pressable onPress={() => router.push("/sugestao")} style={({ pressed }) => [s.surpriseBtn, pressed && { opacity: 0.85 }]}
        accessibilityRole="button" accessibilityLabel="Me surpreenda. Sortear uma sugestão">
        <T v="title" style={{ color: theme.onColor, fontSize: font.sm, fontFamily: fonts.heavy }}>Me surpreenda</T>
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
      <Gradient from={decor.purple} to={theme.accent} radius={20} />
      <Glow size={220} color={decor.lemon} style={{ top: -90, right: -60 }} />
      <View style={{ flex: 1, gap: 2 }}>
        <T v="small" style={{ color: "rgba(255,255,255,0.9)" }}>Retrospectiva</T>
        <T v="h2" style={{ color: theme.onColor, fontFamily: fonts.heavy, fontSize: font.x2 }}>Seu {year} chegou</T>
        <T v="small" style={{ color: theme.onColor }}>Sua loja do ano, o que você mais pediu e mais.</T>
      </View>
      <Pulse><View style={s.play}><Icon name="play" size={20} color={decor.purple} /></View></Pulse>
    </Pressable>
  );
}

const s = StyleSheet.create({
  surpriseCard: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, paddingLeft: 14, borderRadius: radius.lg, backgroundColor: theme.tint },
  surpriseIcon: { width: 42, height: 42, borderRadius: radius.md, backgroundColor: theme.surface, alignItems: "center", justifyContent: "center" },
  surpriseBtn: { minHeight: 44, paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
  review: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: radius.lg, padding: 18, minHeight: 104, overflow: "hidden" },
  play: { width: 48, height: 48, borderRadius: radius.pill, backgroundColor: theme.onColor, alignItems: "center", justifyContent: "center", paddingLeft: 3 },
});
