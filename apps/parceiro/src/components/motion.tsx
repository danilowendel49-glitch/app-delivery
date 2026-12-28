// Peças com movimento do app empresarial: anel de progresso, contagem regressiva, botão de deslizar,
// confete da entrega concluída, relógio de online e vibração. Tudo com Animated (sem biblioteca pesada).
import * as Haptics from "expo-haptics";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Easing, PanResponder, Platform, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { theme, fonts, radius } from "../theme";
import { Icon, T } from "./ui";

const NATIVE = Platform.OS !== "web";
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** Vibração curta (só no celular). */
export function buzz(kind: "leve" | "forte" | "sucesso" = "leve") {
  if (!NATIVE) return;
  if (kind === "sucesso") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  else void Haptics.impactAsync(kind === "forte" ? Haptics.ImpactFeedbackStyle.Heavy : Haptics.ImpactFeedbackStyle.Light);
}

/** Anel de progresso (0 a 1) que enche com animação. O conteúdo fica no meio. */
export function Ring({ size, stroke = 12, progress, color = theme.accent, track = theme.surface2, children }: {
  size: number; stroke?: number; progress: number; color?: string; track?: string; children?: ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const [v] = useState(() => new Animated.Value(0));
  const target = Math.max(0, Math.min(1, progress));
  useEffect(() => {
    Animated.timing(v, { toValue: target, duration: 1100, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [v, target]);
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        <AnimatedCircle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={`${c} ${c}`} strokeDashoffset={v.interpolate({ inputRange: [0, 1], outputRange: [c, 0] })}
          transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </Svg>
      {children}
    </View>
  );
}

/** Anel que esvazia com o tempo (a oferta de corrida). Sem animação própria: segue o valor que recebe. */
export function TimerRing({ size, stroke = 8, left, total, children }: { size: number; stroke?: number; left: number; total: number; children?: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, left / total));
  const color = left <= 10 ? theme.danger : theme.accent;
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={theme.surface2} strokeWidth={stroke} fill="none" />
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={`${c} ${c}`} strokeDashoffset={c * (1 - p)} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </Svg>
      {children}
    </View>
  );
}

/**
 * Botão de deslizar para confirmar (como nos apps de corrida): evita toque sem querer no bolso ou no guidão.
 * Arraste a bolinha até o fim; soltou antes, ela volta.
 */
export function SwipeButton({ label, onConfirm, color = theme.accent, busy, disabled }: {
  label: string; onConfirm: () => void; color?: string; busy?: boolean; disabled?: boolean;
}) {
  const KNOB = 56;
  const [width, setWidth] = useState(0);
  const [x] = useState(() => new Animated.Value(0));
  const [shine] = useState(() => new Animated.Value(0));
  const max = Math.max(0, width - KNOB - 8);
  // O PanResponder é criado uma vez e lê daqui os valores atuais (só durante o gesto, nunca ao desenhar)
  const live = useRef({ max: 0, disabled: false, busy: false, onConfirm: () => {} });
  useEffect(() => { live.current = { max, disabled: !!disabled, busy: !!busy, onConfirm }; });

  useEffect(() => {
    const loop = Animated.loop(Animated.timing(shine, { toValue: 1, duration: 1800, easing: Easing.linear, useNativeDriver: NATIVE }));
    loop.start();
    return () => loop.stop();
  }, [shine]);
  useEffect(() => { if (!busy) Animated.spring(x, { toValue: 0, useNativeDriver: false }).start(); }, [busy, x]);

  // eslint-disable-next-line react-hooks/refs -- as funções do gesto leem o ref só quando o dedo se move
  const [pan] = useState(() => PanResponder.create({
    onStartShouldSetPanResponder: () => !live.current.disabled && !live.current.busy,
    onMoveShouldSetPanResponder: () => !live.current.disabled && !live.current.busy,
    onPanResponderGrant: () => buzz("leve"),
    onPanResponderMove: (_, g) => x.setValue(Math.max(0, Math.min(live.current.max, g.dx))),
    onPanResponderRelease: (_, g) => {
      const m = live.current.max;
      if (g.dx >= m * 0.85 && m > 0) {
        Animated.timing(x, { toValue: m, duration: 120, useNativeDriver: false }).start();
        buzz("forte");
        live.current.onConfirm();
      } else {
        Animated.spring(x, { toValue: 0, useNativeDriver: false, bounciness: 10 }).start();
      }
    },
    onPanResponderTerminate: () => Animated.spring(x, { toValue: 0, useNativeDriver: false }).start(),
  }));

  const fill = x.interpolate({ inputRange: [0, Math.max(1, max)], outputRange: [KNOB + 8, Math.max(KNOB + 9, width)], extrapolate: "clamp" });
  const textOpacity = x.interpolate({ inputRange: [0, Math.max(1, max * 0.6)], outputRange: [1, 0], extrapolate: "clamp" });
  return (
    <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      style={[sw.track, { borderColor: color }, disabled && { opacity: 0.5 }]}
      accessibilityRole="button" accessibilityLabel={label} accessibilityHint="Deslize para a direita para confirmar"
      // Leitor de tela e teclado: um toque duplo confirma
      onAccessibilityTap={() => { if (!disabled && !busy) onConfirm(); }}>
      <Animated.View style={[sw.fill, { width: fill, backgroundColor: color }]} />
      <Animated.View style={[sw.labelWrap, { opacity: textOpacity }]} pointerEvents="none">
        <T v="title" lines={1} style={{ color: theme.text, fontSize: label.length > 22 ? 14 : 16 }}>{busy ? "Confirmando…" : label}</T>
        <Animated.View style={{ opacity: shine.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.3, 1, 0.3] }), flexDirection: "row" }}>
          <Icon name="chevron-forward" size={18} color={theme.muted} />
          <Icon name="chevron-forward" size={18} color={theme.muted} style={{ marginLeft: -10 }} />
        </Animated.View>
      </Animated.View>
      <Animated.View {...pan.panHandlers} style={[sw.knob, { transform: [{ translateX: x }] }]}>
        <Icon name={busy ? "hourglass-outline" : "arrow-forward"} size={24} color={color} />
      </Animated.View>
    </View>
  );
}

const sw = StyleSheet.create({
  track: { height: 72, borderRadius: radius.pill, backgroundColor: theme.surface, borderWidth: 1.5, justifyContent: "center", overflow: "hidden" },
  fill: { position: "absolute", left: 0, top: 0, bottom: 0, borderRadius: radius.pill, opacity: 0.9 },
  labelWrap: { position: "absolute", left: 72, right: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  knob: { position: "absolute", left: 6, width: 56, height: 56, borderRadius: radius.pill, backgroundColor: theme.onColor, alignItems: "center", justifyContent: "center",
    shadowColor: theme.shadow, shadowOpacity: 0.3, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 4 },
});

/** Confete que cai uma vez (entrega concluída, meta batida). */
export function Confetti({ count = 28 }: { count?: number }) {
  const [pieces] = useState(() => Array.from({ length: count }, (_, i) => ({
    v: new Animated.Value(0),
    left: (i * 37) % 100,
    delay: (i % 7) * 70,
    color: [theme.accent, theme.gold, theme.greenText, theme.onColor, theme.blue][i % 5]!,
    spin: (i % 2 ? 1 : -1) * (180 + (i % 5) * 90),
    drift: ((i % 5) - 2) * 18,
    size: 6 + (i % 3) * 3,
  })));
  useEffect(() => {
    Animated.stagger(25, pieces.map((p) => Animated.timing(p.v, { toValue: 1, duration: 1600 + p.delay, delay: p.delay, easing: Easing.out(Easing.quad), useNativeDriver: NATIVE }))).start();
  }, [pieces]);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {pieces.map((p, i) => (
        <Animated.View key={i} style={{
          position: "absolute", top: -20, left: `${p.left}%`, width: p.size, height: p.size * 1.6, borderRadius: radius.xs, backgroundColor: p.color,
          opacity: p.v.interpolate({ inputRange: [0, 0.8, 1], outputRange: [1, 1, 0] }),
          transform: [
            { translateY: p.v.interpolate({ inputRange: [0, 1], outputRange: [0, 520] }) },
            { translateX: p.v.interpolate({ inputRange: [0, 1], outputRange: [0, p.drift] }) },
            { rotate: p.v.interpolate({ inputRange: [0, 1], outputRange: ["0deg", `${p.spin}deg`] }) },
          ],
        }} />
      ))}
    </View>
  );
}

/** Relógio que conta o tempo online (hh:mm:ss), a partir dos minutos de hoje. */
export function OnlineClock({ minutes, running, style }: { minutes: number; running: boolean; style?: object }) {
  const [start] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);
  const total = minutes * 60 + (running ? Math.floor((now - start) / 1000) : 0);
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), sec = total % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return <T v="h2" style={[{ fontVariant: ["tabular-nums"] }, style]}>{h}:{two(m)}:{two(sec)}</T>;
}

/** Faz algo "respirar" (cresce e volta), para chamar atenção sem piscar. */
export function Breathe({ children, scale = 1.04 }: { children: ReactNode; scale?: number }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE }),
      Animated.timing(v, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [v]);
  return <Animated.View style={{ transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, scale] }) }] }}>{children}</Animated.View>;
}

/** Entra de baixo para cima com mola (tela da oferta, comemoração). */
export function SlideUp({ children, style }: { children: ReactNode; style?: object }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => { Animated.spring(v, { toValue: 1, useNativeDriver: NATIVE, damping: 16, stiffness: 140 }).start(); }, [v]);
  return (
    <Animated.View style={[{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [80, 0] }) }] }, style]}>
      {children}
    </Animated.View>
  );
}

const DAYS = ["S", "T", "Q", "Q", "S", "S", "D"];
/** Barras da semana que crescem ao aparecer; hoje em laranja. */
export function WeekBars({ days, height = 64 }: { days: number[]; height?: number }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => { Animated.timing(v, { toValue: 1, duration: 800, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start(); }, [v]);
  const max = Math.max(1, ...days);
  const today = (new Date().getDay() + 6) % 7;
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8, height: height + 26 }}>
      {days.map((d, i) => (
        <View key={i} style={{ flex: 1, alignItems: "center", gap: 6 }}>
          <Animated.View style={{ width: "100%", borderRadius: radius.xs, backgroundColor: i === today ? theme.accent : theme.surface2,
            height: v.interpolate({ inputRange: [0, 1], outputRange: [4, Math.max(4, (d / max) * height)] }) }} />
          <T v="small" style={i === today ? { color: theme.text, fontFamily: fonts.bold } : undefined}>{DAYS[i]}</T>
        </View>
      ))}
    </View>
  );
}


/** Barra horizontal que cresce até a fração dada (0 a 1) ao aparecer. */
export function GrowBar({ ratio, color = theme.accent, height = 8, delay = 0 }: { ratio: number; color?: string; height?: number; delay?: number }) {
  const [w] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(w, { toValue: Math.max(0, Math.min(1, ratio)), duration: 700, delay, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [w, ratio, delay]);
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: theme.surface2, overflow: "hidden" }}>
      <Animated.View style={{ height, borderRadius: height / 2, backgroundColor: color, width: w.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }) }} />
    </View>
  );
}
