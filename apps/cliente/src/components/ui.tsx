import { Ionicons } from "@expo/vector-icons";
import type { ComponentProps, ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { theme } from "../theme";

type Variant = "h1" | "h2" | "title" | "body" | "muted" | "small" | "price" | "accent";

const variants: Record<Variant, TextStyle> = {
  h1: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 24, color: theme.text, letterSpacing: -0.3 },
  h2: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 18, color: theme.text },
  title: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 15, color: theme.text },
  body: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 14, color: theme.text },
  muted: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 13, color: theme.muted },
  small: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 12, color: theme.muted },
  price: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 15, color: theme.text },
  accent: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 14, color: theme.accent },
};

export function T({ v = "body", style, children, lines }: { v?: Variant; style?: StyleProp<TextStyle>; children: ReactNode; lines?: number }) {
  return <Text style={[variants[v], style]} numberOfLines={lines}>{children}</Text>;
}

export function Icon(props: ComponentProps<typeof Ionicons>) {
  return <Ionicons color={theme.text} size={20} {...props} />;
}

export function Button({ label, onPress, disabled, busy, style, secondary }: {
  label: string; onPress: () => void; disabled?: boolean; busy?: boolean; style?: StyleProp<ViewStyle>; secondary?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [s.button, secondary && s.secondary, (disabled || busy) && { opacity: 0.5 }, pressed && { opacity: 0.85 }, style]}
    >
      {busy ? <ActivityIndicator color="#fff" /> : <Text style={[s.buttonText, secondary && { color: theme.text }]}>{label}</Text>}
    </Pressable>
  );
}

export function Loading() {
  return <View style={{ flex: 1, justifyContent: "center", backgroundColor: theme.background }}><ActivityIndicator color={theme.accent} /></View>;
}

export function Placeholder({ label, style }: { label: string; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.placeholder, style]}><T v="small">{label}</T></View>;
}

export function Field({ label, value, onChange, placeholder, style, keyboard, maxLength }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string;
  style?: StyleProp<ViewStyle>; keyboard?: "numeric" | "default" | "email-address"; maxLength?: number;
}) {
  return (
    <View style={[{ gap: 4 }, style]}>
      <T v="muted">{label}</T>
      <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor="#A0A0A8"
        keyboardType={keyboard ?? "default"} maxLength={maxLength} style={s.input} accessibilityLabel={label} />
    </View>
  );
}

const s = StyleSheet.create({
  input: {
    borderWidth: 1, borderColor: theme.border, borderRadius: 12, paddingHorizontal: 12, minHeight: 46, width: "100%",
    fontFamily: "PlusJakartaSans_400Regular", fontSize: 15, color: theme.text,
  },
  button: { backgroundColor: theme.accent, borderRadius: 14, minHeight: 52, paddingHorizontal: 18, alignItems: "center", justifyContent: "center" },
  secondary: { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
  buttonText: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 15, color: "#fff" },
  placeholder: { backgroundColor: "#F1EFEA", alignItems: "center", justifyContent: "center", overflow: "hidden" },
});
