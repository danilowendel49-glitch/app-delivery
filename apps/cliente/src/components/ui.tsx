import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useState, type ComponentProps, type ReactNode } from "react";
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { theme } from "../theme";

type Variant = "h1" | "h2" | "title" | "body" | "muted" | "small" | "price" | "accent";

const variants: Record<Variant, TextStyle> = {
  h1: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 24, color: theme.text, letterSpacing: -0.3 },
  h2: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 18, color: theme.text },
  title: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 15, color: theme.text },
  body: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 14, color: theme.text },
  // Letra de apoio um ponto maior (27/12): 12 era pequena demais para quem tem dificuldade de leitura
  muted: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 14, color: theme.muted },
  small: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 13, color: theme.muted },
  price: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 15, color: theme.text },
  accent: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 14, color: theme.accentText },
};

export function T({ v = "body", style, children, lines }: { v?: Variant; style?: StyleProp<TextStyle>; children: ReactNode; lines?: number }) {
  return <Text style={[variants[v], style]} numberOfLines={lines}>{children}</Text>;
}

export function Icon(props: ComponentProps<typeof Ionicons>) {
  return <Ionicons color={theme.text} size={20} {...props} />;
}

export function Button({ label, onPress, disabled, busy, style, secondary, labelColor }: {
  label: string; onPress: () => void; disabled?: boolean; busy?: boolean; style?: StyleProp<ViewStyle>; secondary?: boolean;
  /** Cor da letra quando o botão fica sobre fundo colorido (ex.: botão branco na retrospectiva) */
  labelColor?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [s.button, secondary && s.secondary, (disabled || busy) && { opacity: 0.5 }, pressed && { opacity: 0.85 }, style]}
    >
      {busy ? <ActivityIndicator color="#fff" /> : <Text style={[s.buttonText, secondary && { color: theme.text }, labelColor ? { color: labelColor } : null]}>{label}</Text>}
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
  const [focused, setFocused] = useState(false);
  return (
    <View style={[{ gap: 4 }, style]}>
      <T v="muted">{label}</T>
      <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={theme.muted}
        keyboardType={keyboard ?? "default"} maxLength={maxLength} style={[s.input, focused && s.inputOn]} accessibilityLabel={label}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />
    </View>
  );
}

const s = StyleSheet.create({
  input: {
    borderWidth: 1, borderColor: theme.border, borderRadius: 12, paddingHorizontal: 12, minHeight: 46, width: "100%",
    fontFamily: "PlusJakartaSans_400Regular", fontSize: 15, color: theme.text, backgroundColor: theme.surface,
    // No navegador a borda do foco vem do próprio campo (laranja), sem o contorno do navegador por cima
    ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : null),
  },
  inputOn: { borderColor: theme.accent, borderWidth: 2, paddingHorizontal: 11 },
  button: { backgroundColor: theme.accent, borderRadius: 14, minHeight: 52, paddingHorizontal: 18, alignItems: "center", justifyContent: "center" },
  secondary: { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
  buttonText: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 15, color: "#fff" },
  prompt: { backgroundColor: theme.surface, borderRadius: 20, padding: 24, gap: 12, alignItems: "center" },
  placeholder: { backgroundColor: theme.soft, alignItems: "center", justifyContent: "center", overflow: "hidden" },
});

/** Tela de quem ainda não entrou: diz em uma frase por que entrar e leva ao login. */
export function LoginPrompt({ title, text, next, icon = "person-circle-outline" }: {
  title: string; text: string; next?: string; icon?: ComponentProps<typeof Ionicons>["name"];
}) {
  return (
    <View style={s.prompt}>
      <Ionicons name={icon} size={48} color={theme.accent} />
      <T v="h2" style={{ textAlign: "center" }}>{title}</T>
      <T v="muted" style={{ textAlign: "center", fontSize: 15 }}>{text}</T>
      <Button label="Entrar com meu celular" onPress={() => router.push({ pathname: "/entrar", params: next ? { next } : {} })} style={{ alignSelf: "stretch" }} />
    </View>
  );
}

/**
 * Topo das telas que abrem por cima das abas: o mesmo em todas, para a pessoa não ter de reaprender
 * onde fica o voltar. Seta para tela que continua o caminho; X (close) para o que abre por cima e fecha.
 */
export function ScreenHeader({ title, subtitle, close, fallback = "/", right }: {
  title: string; subtitle?: string | null; close?: boolean;
  /** Para onde ir quando não há tela anterior (abriu por link) */
  fallback?: string; right?: ReactNode;
}) {
  return (
    <View style={headerStyles.bar}>
      <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace(fallback as never))} style={headerStyles.back}
        accessibilityRole="button" accessibilityLabel={close ? "Fechar" : "Voltar"} hitSlop={8}>
        <Icon name={close ? "close" : "arrow-back"} size={22} />
      </Pressable>
      <View style={{ flex: 1 }}>
        <T v="h2" lines={1}>{title}</T>
        {subtitle ? <T v="small" lines={1}>{subtitle}</T> : null}
      </View>
      {right}
    </View>
  );
}

const headerStyles = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 8, paddingRight: 16, minHeight: 56, paddingVertical: 8,
    backgroundColor: theme.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border },
  back: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
});
