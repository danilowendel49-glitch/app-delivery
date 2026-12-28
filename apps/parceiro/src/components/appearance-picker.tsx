// Aparência do app empresarial: escuro (padrão), claro ou igual ao celular. Igual ao Perfil do app do cliente.
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { currentMode, saveMode, type AppearanceMode } from "../lib/appearance";
import { fonts, radius, theme } from "../theme";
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
              <T v="small" style={{ color: on ? theme.text : theme.muted, fontFamily: fonts.bold, textAlign: "center" }} lines={1}>{o.label}</T>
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
