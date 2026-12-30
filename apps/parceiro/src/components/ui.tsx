import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { ActivityIndicator, Animated, Easing, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { theme, font, fonts, radius } from "../theme";

const NATIVE = Platform.OS !== "web";

type Variant = "h1" | "h2" | "title" | "body" | "muted" | "small" | "big" | "accent";

const variants: Record<Variant, TextStyle> = {
  h1: { fontFamily: fonts.heavy, fontSize: font.x2, color: theme.text, letterSpacing: -0.3 },
  h2: { fontFamily: fonts.heavy, fontSize: font.lg, color: theme.text },
  title: { fontFamily: fonts.bold, fontSize: font.base, color: theme.text },
  body: { fontFamily: fonts.regular, fontSize: font.md, color: theme.text },
  muted: { fontFamily: fonts.regular, fontSize: font.sm, color: theme.muted },
  small: { fontFamily: fonts.regular, fontSize: font.xs, color: theme.muted },
  big: { fontFamily: fonts.heavy, fontSize: font.x4, color: theme.text, letterSpacing: -1, lineHeight: 44 },
  accent: { fontFamily: fonts.bold, fontSize: font.md, color: theme.accentSoft },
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
        disabled && !busy && s.off, busy && { opacity: 0.7 }, pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] }, style]}
    >
      {busy ? <ActivityIndicator color={kind === "secondary" ? theme.text : theme.onColor} /> : <Text style={[s.buttonText, kind === "secondary" && { color: theme.text }, disabled && { color: theme.muted }]}>{label}</Text>}
    </Pressable>
  );
}

type Tone = "neutral" | "green" | "gold" | "danger" | "accent";
const TONES: Record<Tone, { bg: string; fg: string }> = {
  neutral: { bg: theme.line, fg: theme.chipText },
  green: { bg: theme.greenBg, fg: theme.greenSoft },
  gold: { bg: theme.goldBg, fg: theme.gold },
  danger: { bg: theme.dangerBg, fg: theme.danger },
  accent: { bg: theme.accent, fg: theme.onColor },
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

/** Barra de progresso que enche devagar quando aparece. */
export function Progress({ percent, color = theme.accent }: { percent: number; color?: string }) {
  const [w] = useState(() => new Animated.Value(0));
  const target = Math.max(0, Math.min(100, percent));
  useEffect(() => {
    Animated.timing(w, { toValue: target, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [w, target]);
  return (
    <View style={s.track}>
      <Animated.View style={[s.bar, { width: w.interpolate({ inputRange: [0, 100], outputRange: ["0%", "100%"] }), backgroundColor: color }]} />
    </View>
  );
}

/** Número que sobe até o valor (ganhos, saldo). */
export function CountUp({ value, format, style }: { value: number; format: (n: number) => string; style?: StyleProp<TextStyle> }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    let raf = 0;
    const start = Date.now();
    const tick = () => {
      const t = Math.min(1, (Date.now() - start) / 900);
      setShown(Math.round(value * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  // A altura da linha fica reservada com a letra do celular: no Android, o que vem embaixo encostava no número
  const { fontScale } = useWindowDimensions();
  const line = StyleSheet.flatten([variants.big, style])?.lineHeight ?? 44;
  return <Text style={[variants.big, style, { minHeight: Math.ceil(line * fontScale) }]} numberOfLines={1}>{format(shown)}</Text>;
}

/** Aparece subindo um pouco, com atraso opcional (para os cartões entrarem em sequência). */
export function FadeIn({ children, delay = 0, style }: { children: ReactNode; delay?: number; style?: StyleProp<ViewStyle> }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 380, delay, easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE }).start();
  }, [v, delay]);
  return (
    <Animated.View style={[{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }, style]}>
      {children}
    </Animated.View>
  );
}

/** Ondas que crescem e somem em volta de um ponto (radar de "procurando pedidos"). */
export function Ripple({ color, size = 44, children }: { color: string; size?: number; children?: ReactNode }) {
  const [a] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(a, { toValue: 1, duration: 1800, easing: Easing.out(Easing.quad), useNativeDriver: NATIVE }));
    loop.start();
    return () => loop.stop();
  }, [a]);
  const ring = (offset: number) => {
    const t = Animated.modulo(Animated.add(a, offset), 1);
    return (
      <Animated.View pointerEvents="none" style={{ position: "absolute", width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: color,
        opacity: t.interpolate({ inputRange: [0, 1], outputRange: [0.7, 0] }), transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1.9] }) }] }} />
    );
  };
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      {ring(0)}{ring(0.5)}
      {children}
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
  chip: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: 7 },
  chipText: { fontFamily: fonts.bold, fontSize: font.xs },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingTop: 12, paddingBottom: 4 },
  button: { backgroundColor: theme.accent, borderRadius: radius.lg, minHeight: 56, paddingHorizontal: 18, alignItems: "center", justifyContent: "center" },
  secondary: { backgroundColor: theme.surface2 },
  /** Botão desligado: cinza, nunca laranja apagado (que parecia marrom e quebrado) */
  off: { backgroundColor: theme.surface2 },
  buttonText: { fontFamily: fonts.heavy, fontSize: font.base, color: theme.onColor },
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 16, gap: 6 },
  track: { height: 8, borderRadius: radius.pill, backgroundColor: theme.line, overflow: "hidden" },
  bar: { height: 8, borderRadius: radius.pill },
});
