// Efeitos leves de "jogo" para a roleta e os desafios: confete, pulsar e brilho.
// Tudo com Animated (sem biblioteca nova) e poucos elementos, para rodar liso em Android simples.
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from "react-native-svg";
import { decor, theme } from "../theme";

const native = Platform.OS !== "web";
export const FESTIVE = [theme.accent, theme.gold, decor.purple, theme.successStrong, decor.pink, decor.blue, decor.lemon];

/** Número entre 0 e 1 que parece sorteado, mas é sempre o mesmo para a mesma entrada. */
function seeded(n: number, seed: number): number {
  const x = Math.sin(n * 12.9898 + seed * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** Diz se a pessoa pediu menos movimento no celular. */
export function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let on = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => { if (on) setReduce(v); }).catch(() => undefined);
    return () => { on = false; };
  }, []);
  return reduce;
}

/** Chuva de confete por cima de tudo, uma vez a cada `burst` novo. Não pega toque. */
export function Confetti({ burst, count = 28 }: { burst: number; count?: number }) {
  const reduce = useReduceMotion();
  const pieces = useMemo(() => Array.from({ length: count }, (_, i) => {
    const r = (k: number) => seeded(i * 7 + k, burst);
    return {
      left: r(1) * 100,
      drift: (r(2) - 0.5) * 120,
      spin: (r(3) > 0.5 ? 1 : -1) * (360 + r(4) * 540),
      delay: r(5) * 250,
      duration: 1600 + r(6) * 1100,
      color: FESTIVE[i % FESTIVE.length]!,
      w: 6 + r(7) * 6,
      round: i % 3 === 0,
    };
  }), [burst, count]);
  const [values] = useState(() => Array.from({ length: count }, () => new Animated.Value(0)));
  const [height, setHeight] = useState(600);

  useEffect(() => {
    if (!burst || reduce) return;
    values.forEach((v) => v.setValue(0));
    const anim = Animated.parallel(values.map((v, i) => Animated.timing(v, {
      toValue: 1, duration: pieces[i]!.duration, delay: pieces[i]!.delay, easing: Easing.in(Easing.quad), useNativeDriver: native,
    })));
    anim.start();
    return () => anim.stop();
  }, [burst, reduce, values, pieces]);

  if (!burst || reduce) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
      {pieces.map((p, i) => {
        const v = values[i]!;
        return (
          <Animated.View key={i} style={{
            position: "absolute", top: -20, left: `${p.left}%`, width: p.w, height: p.round ? p.w : p.w * 1.8,
            borderRadius: p.round ? p.w / 2 : 2, backgroundColor: p.color,
            opacity: v.interpolate({ inputRange: [0, 0.85, 1], outputRange: [1, 1, 0] }),
            transform: [
              { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, height + 40] }) },
              { translateX: v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, p.drift, p.drift * 0.6] }) },
              { rotate: v.interpolate({ inputRange: [0, 1], outputRange: ["0deg", `${p.spin}deg`] }) },
            ],
          }} />
        );
      })}
    </View>
  );
}

/** Faz o filho pulsar devagar (chama a atenção para "girar" ou para o prêmio). */
export function Pulse({ on = true, children, style, scale = 1.06 }: { on?: boolean; children: ReactNode; style?: StyleProp<ViewStyle>; scale?: number }) {
  const reduce = useReduceMotion();
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!on || reduce) { v.setValue(0); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 650, easing: Easing.inOut(Easing.quad), useNativeDriver: native }),
      Animated.timing(v, { toValue: 0, duration: 650, easing: Easing.inOut(Easing.quad), useNativeDriver: native }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [on, reduce, v]);
  return <Animated.View style={[style, { transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, scale] }) }] }]}>{children}</Animated.View>;
}

/** Entra crescendo com um quique (para o cartão do prêmio e os selos novos). */
export function PopIn({ children, delay = 0, style }: { children: ReactNode; delay?: number; style?: StyleProp<ViewStyle> }) {
  const reduce = useReduceMotion();
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduce) { v.setValue(1); return; }
    const a = Animated.sequence([Animated.delay(delay), Animated.spring(v, { toValue: 1, friction: 5, tension: 120, useNativeDriver: native })]);
    a.start();
    return () => a.stop();
  }, [v, delay, reduce]);
  return (
    <Animated.View style={[style, { opacity: v.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }] }]}>
      {children}
    </Animated.View>
  );
}

/** Fundo em degradê (desenhado em SVG, que o app já usa). */
export function Gradient({ from, to, angle = "diagonal", radius = 0 }: { from: string; to: string; angle?: "diagonal" | "vertical"; radius?: number }) {
  const id = `g${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: "hidden" }]}>
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2={angle === "diagonal" ? "1" : "0"} y2="1">
            <Stop offset="0" stopColor={from} />
            <Stop offset="1" stopColor={to} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

/** Brilho redondo atrás de algo (a roda, a medalha). */
export function Glow({ size, color, style }: { size: number; color: string; style?: StyleProp<ViewStyle> }) {
  const id = `r${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <View pointerEvents="none" style={[{ position: "absolute", width: size, height: size }, style]}>
      <Svg width={size} height={size}>
        <Defs>
          <RadialGradient id={id} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={color} stopOpacity={0.55} />
            <Stop offset="0.6" stopColor={color} stopOpacity={0.18} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width={size} height={size} fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}
