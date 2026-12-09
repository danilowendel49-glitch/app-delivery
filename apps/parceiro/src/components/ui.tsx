import { Ionicons } from "@expo/vector-icons";
import type { ComponentProps, ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { theme } from "../theme";

type Variant = "h1" | "h2" | "title" | "body" | "muted" | "small" | "big" | "accent";

const variants: Record<Variant, TextStyle> = {
  h1: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 24, color: theme.text, letterSpacing: -0.3 },
  h2: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 18, color: theme.text },
  title: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 15, color: theme.text },
  body: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 14, color: theme.text },
  muted: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 13, color: theme.muted },
  small: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 12, color: theme.muted },
  big: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 32, color: theme.text, letterSpacing: -0.5 },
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
  button: { backgroundColor: theme.accent, borderRadius: 16, minHeight: 54, paddingHorizontal: 18, alignItems: "center", justifyContent: "center" },
  secondary: { backgroundColor: theme.surface2 },
  buttonText: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 15, color: "#fff" },
  card: { backgroundColor: theme.surface, borderRadius: 16, padding: 14, gap: 6 },
  track: { height: 8, borderRadius: 4, backgroundColor: theme.line, overflow: "hidden" },
  bar: { height: 8, borderRadius: 4 },
});
