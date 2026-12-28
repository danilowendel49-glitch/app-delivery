// Aparência do app empresarial: escuro (padrão), claro ou igual ao celular. Igual ao Perfil do app do cliente.
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { BIG_TEXT_SCALE, currentMode, currentTextSize, saveMode, saveTextSize, type AppearanceMode, type TextSizeMode } from "../lib/appearance";
import { font, fonts, radius, theme } from "../theme";
import { Card, Icon, T } from "./ui";

const MODES: { mode: AppearanceMode; label: string; icon: "moon-outline" | "sunny-outline" | "phone-portrait-outline" }[] = [
  { mode: "escuro", label: "Escuro", icon: "moon-outline" },
  { mode: "claro", label: "Claro", icon: "sunny-outline" },
  { mode: "sistema", label: "Igual ao celular", icon: "phone-portrait-outline" },
];

/** Trocar reabre o app com as cores novas (no app instalado, pede para fechar e abrir). */
export function AppearancePicker() {
  const [mode, setMode] = useState<AppearanceMode>(currentMode());
  const [reopen, setReopen] = useState(false);
  const pick = async (m: AppearanceMode) => {
    if (m === mode) return;
    setMode(m);
    if ((await saveMode(m)) === "reabra") setReopen(true);
  };
  return (
    <Card style={{ gap: 12 }}>
      <View style={s.head}>
        <Icon name="contrast-outline" color={theme.accentSoft} />
        <View style={{ flex: 1 }}>
          <T v="title">Aparência</T>
          <T v="small">{reopen ? "Feche e abra o app para ver as cores novas" : "Escuro cansa menos a vista à noite. Claro lê melhor no sol."}</T>
        </View>
      </View>
      <View style={s.modes} accessibilityRole="radiogroup">
        {MODES.map((o) => {
          const on = o.mode === mode;
          return (
            <Pressable key={o.mode} onPress={() => void pick(o.mode)} style={[s.mode, on && s.modeOn]}
              accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={o.label}>
              <Icon name={o.icon} size={18} color={on ? theme.accentSoft : theme.muted} />
              <T v="small" style={{ color: on ? theme.text : theme.muted, fontFamily: fonts.bold, textAlign: "center" }} lines={2}>{o.label}</T>
            </Pressable>
          );
        })}
      </View>
    </Card>
  );
}

const SIZES: { mode: TextSizeMode; label: string; scale: number }[] = [
  { mode: "normal", label: "Normal", scale: 1 },
  { mode: "maior", label: "Maior", scale: BIG_TEXT_SCALE },
];

/** Letra maior para quem tem dificuldade de ler: todos os textos do app crescem juntos. Trocar reabre o app. */
export function TextSizePicker() {
  const [mode, setMode] = useState<TextSizeMode>(currentTextSize());
  const [reopen, setReopen] = useState(false);
  const pick = async (m: TextSizeMode) => {
    if (m === mode) return;
    setMode(m);
    if ((await saveTextSize(m)) === "reabra") setReopen(true);
  };
  const base = font.base / (currentTextSize() === "maior" ? BIG_TEXT_SCALE : 1);
  return (
    <Card style={{ gap: 12 }}>
      <View style={s.head}>
        <Icon name="text-outline" color={theme.accentSoft} />
        <View style={{ flex: 1 }}>
          <T v="title">Tamanho da letra</T>
          <T v="small">{reopen ? "Feche e abra o app para ver a letra nova" : "Letra maior para ler melhor na rua"}</T>
        </View>
      </View>
      <View style={s.modes} accessibilityRole="radiogroup">
        {SIZES.map((o) => {
          const on = o.mode === mode;
          return (
            <Pressable key={o.mode} onPress={() => void pick(o.mode)} style={[s.mode, on && s.modeOn]}
              accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`Letra ${o.label.toLowerCase()}`}>
              <T v="title" style={{ fontSize: Math.round(base * o.scale * 1.2), color: on ? theme.accentSoft : theme.muted }}>Aa</T>
              <T v="small" style={{ color: on ? theme.text : theme.muted, fontFamily: fonts.bold, fontSize: Math.round(12 * o.scale) }}>{o.label}</T>
            </Pressable>
          );
        })}
      </View>
    </Card>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: 12 },
  modes: { flexDirection: "row", gap: 8 },
  mode: { flex: 1, alignItems: "center", gap: 4, paddingVertical: 10, paddingHorizontal: 4, borderRadius: radius.md, borderWidth: 1.5,
    borderColor: theme.line, backgroundColor: theme.surface2, minHeight: 64, justifyContent: "center" },
  modeOn: { borderColor: theme.accent, backgroundColor: theme.surface },
});
