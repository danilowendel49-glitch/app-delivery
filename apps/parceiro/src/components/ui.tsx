import { Ionicons } from "@expo/vector-icons";
import type { ComponentProps, ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { theme } from "../theme";

type Variant = "h1" | "h2" | "title" | "body" | "muted" | "small" | "big" | "accent";

const variants: Record<Variant, TextStyle> = {
  h1: { fontFamily: "PlusJakartaSans_800ExtraBold", fontSize: 26, color: theme.text, letterSpacing: -0.3 },
  h2: { fontFamily: "PlusJakartaSans_800ExtraBold", fontSize: 18, color: theme.text },
  title: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 15, color: theme.text },
  body: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 14, color: theme.text },
  muted: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 13, color: theme.muted },
  small: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 12, color: theme.muted },
  big: { fontFamily: "PlusJakartaSans_800ExtraBold", fontSize: 40, color: theme.text, letterSpacing: -1, lineHeight: 44 },
  accent: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 14, color: theme.accentSoft },
};

export function T({ v = "body", style, children, lines }: { v?: Variant; style?: StyleProp<TextStyle>; children: ReactNode; lines?: number }) {
  return <Text style={[variants[v], style]} numberOfLines={lines}>{children}</Text>;
}

export function Icon(props: ComponentProps<typeof Ionicons>) {
  return <Ionicons color={theme.text} size={20} {...props} />;
}

export function Button({ label, onPress, disabled, busy, style, kind = "primary" }: {
  label: string; onPress: () => void; disabled?: boolean; busy?: boolean; style?: StyleProp<ViewStyle>;
  kind?: "primary" | "secondary" | "green";
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [s.button, kind === "secondary" && s.secondary, kind === "green" && { backgroundColor: theme.green },
        (disabled || busy) && { opacity: 0.5 }, pressed && { opacity: 0.85 }, style]}
    >
      {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.buttonText}>{label}</Text>}
    </Pressable>
  );
}

type Tone = "neutral" | "green" | "gold" | "danger" | "accent";
const TONES: Record<Tone, { bg: string; fg: string }> = {
  neutral: { bg: theme.line, fg: "#E4E4E7" },
  green: { bg: theme.greenBg, fg: theme.greenSoft },
  gold: { bg: theme.goldBg, fg: theme.gold },
  danger: { bg: theme.dangerBg, fg: theme.danger },
  accent: { bg: theme.accent, fg: "#fff" },
};

/** Etiqueta pequena colorida (ex.: "Pago pelo app", "Conta para a meta"). */
export function Chip({ label, tone = "neutral", icon }: { label: string; tone?: Tone; icon?: ComponentProps<typeof Ionicons>["name"] }) {
  const c = TONES[tone];
  return (
    <View style={[s.chip, { backgroundColor: c.bg }]}>
      {icon ? <Ionicons name={icon} size={14} color={c.fg} /> : null}
      <Text style={[s.chipText, { color: c.fg }]}>{label}</Text>
    </View>
  );
}

/** Título de tela com subtítulo opcional. */
export function Header({ title, subtitle, right }: { title: string; subtitle?: string; right?: ReactNode }) {
  return (
    <View style={s.header}>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="h1">{title}</T>
        {subtitle ? <T v="muted">{subtitle}</T> : null}
      </View>
      {right}
    </View>
  );
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  if (onPress) {
    return <Pressable onPress={onPress} style={({ pressed }) => [s.card, pressed && { opacity: 0.85 }, style]}>{children}</Pressable>;
  }
  return <View style={[s.card, style]}>{children}</View>;
}

export function Progress({ percent, color = theme.accent }: { percent: number; color?: string }) {
  return (
    <View style={s.track}>
      <View style={[s.bar, { width: `${Math.max(0, Math.min(100, percent))}%`, backgroundColor: color }]} />
    </View>
  );
}

export function Loading() {
  return <View style={{ flex: 1, justifyContent: "center", backgroundColor: theme.background }}><ActivityIndicator color={theme.accent} /></View>;
}

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <T v="small" style={{ color: theme.danger }}>{children}</T> : null;
}

const s = StyleSheet.create({
  chip: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7 },
  chipText: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 12 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingTop: 12, paddingBottom: 4 },
  button: { backgroundColor: theme.accent, borderRadius: 18, minHeight: 56, paddingHorizontal: 18, alignItems: "center", justifyContent: "center" },
  secondary: { backgroundColor: theme.surface2 },
  buttonText: { fontFamily: "PlusJakartaSans_800ExtraBold", fontSize: 16, color: "#fff" },
  card: { backgroundColor: theme.surface, borderRadius: 18, padding: 16, gap: 6 },
  track: { height: 8, borderRadius: 4, backgroundColor: theme.line, overflow: "hidden" },
  bar: { height: 8, borderRadius: 4 },
});
