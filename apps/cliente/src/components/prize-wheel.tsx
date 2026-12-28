// A roda da roleta, com cara de jogo: aro dourado com luzes que piscam, ponteiro que "bate" nas fatias,
// botão GIRAR no meio e confete quando sai prêmio. Quem escolhe o prêmio é o servidor; a roda só gira
// e para na fatia que o servidor sorteou. Usada na tela Roleta e sorteios e na janela do início.
import { formatBRL, WHEEL_COLORS, wheelColors, wheelLabelPlacement, wheelPrizeText, wheelShortText, wheelSlicePath, wheelStopRotation, type WheelPrizeKind } from "@app/shared";
import { router } from "expo-router";
import { useEffect, useId, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Defs, G, LinearGradient, Path, RadialGradient, Stop, Text as SvgText } from "react-native-svg";
import { supabase } from "../lib/supabase";
import { Glow, PopIn, Pulse, useReduceMotion } from "./game-fx";
import { Button, Icon, T } from "./ui";
import { font, fonts, radius, theme, decor } from "../theme";

export type WheelSlice = { id: string; label: string; kind: WheelPrizeKind; value: number };
export type SpinResult = {
  prize_id: string; label: string; kind: WheelPrizeKind; value: number; coupon_code: string | null; valid_to: string | null;
  min_order_cents: number; spins_left: number;
};

const native = Platform.OS !== "web";
const GOLD = theme.gold;
const day = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });

/** Gira a roda: pede o resultado ao servidor e anima até a fatia sorteada. `win` conta os prêmios (para soltar confete). */
export function useWheelSpin(slices: WheelSlice[], onDone: () => void) {
  const [rotation] = useState(() => new Animated.Value(0));
  const at = useRef(0);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<SpinResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [win, setWin] = useState(0);
  useEffect(() => () => rotation.stopAnimation(), [rotation]);

  const spin = async () => {
    if (spinning) return;
    setSpinning(true); setError(null); setResult(null);
    const { data, error: err } = await supabase.rpc("wheel_spin");
    if (err) { setSpinning(false); setError(err.message); onDone(); return; }
    const r = data as unknown as SpinResult;
    const index = Math.max(0, slices.findIndex((x) => x.id === r.prize_id));
    const finish = () => { setResult(r); setSpinning(false); if (r.kind !== "nada") setWin((n) => n + 1); onDone(); };
    const reduce = await AccessibilityInfo.isReduceMotionEnabled().catch(() => false);
    const jitter = (Math.random() - 0.5) * 0.6;
    const from = at.current;
    const to = wheelStopRotation(index, slices.length, from, reduce ? 0 : 6, jitter);
    at.current = to;
    if (reduce) { rotation.setValue(to); finish(); return; }
    // puxa um pouco para trás (como quem pega impulso) e solta; o fim é bem lento para dar suspense
    Animated.sequence([
      Animated.timing(rotation, { toValue: from - 14, duration: 260, easing: Easing.out(Easing.quad), useNativeDriver: native }),
      Animated.timing(rotation, { toValue: to, duration: 5200, easing: Easing.bezier(0.15, 0.55, 0.1, 1), useNativeDriver: native }),
    ]).start(finish);
  };
  return { rotation, spin, spinning, result, error, win };
}

type WheelProps = {
  slices: WheelSlice[]; rotation: Animated.Value; size?: number;
  spinning?: boolean; canSpin?: boolean; onSpin?: () => void;
};

export function PrizeWheel({ slices, rotation, size = 280, spinning = false, canSpin = false, onSpin }: WheelProps) {
  const reduce = useReduceMotion();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const R = size / 2;
  const rim = Math.max(14, Math.round(size * 0.055));
  const r = R - rim;
  const colors = wheelColors(slices.map((x) => x.kind));
  const rotate = rotation.interpolate({ inputRange: [0, 360], outputRange: ["0deg", "360deg"], extrapolate: "extend" });
  const small = slices.length > 8;
  const hub = Math.round(size * 0.27);

  // luzes do aro: metade acende enquanto a outra apaga; girando, piscam rápido
  const [blink] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduce) { blink.setValue(1); return; }
    const d = spinning ? 140 : 600;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(blink, { toValue: 1, duration: d, useNativeDriver: native }),
      Animated.timing(blink, { toValue: 0, duration: d, useNativeDriver: native }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [spinning, reduce, blink]);

  // ponteiro balança como se batesse nos pinos durante o giro
  const [tick] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!spinning || reduce) { Animated.spring(tick, { toValue: 0, friction: 4, useNativeDriver: native }).start(); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(tick, { toValue: 1, duration: 70, useNativeDriver: native }),
      Animated.timing(tick, { toValue: 0, duration: 110, easing: Easing.out(Easing.quad), useNativeDriver: native }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [spinning, reduce, tick]);

  const bulbs = 16;
  const bulb = (i: number) => {
    const a = (i / bulbs) * Math.PI * 2;
    return { cx: R + (R - rim / 2) * Math.sin(a), cy: R - (R - rim / 2) * Math.cos(a) };
  };
  const bulbR = Math.max(3, rim * 0.26);
  const lights = (even: boolean, on: boolean) => (
    <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
      {Array.from({ length: bulbs }, (_, i) => i).filter((i) => (i % 2 === 0) === even).map((i) => {
        const p = bulb(i);
        return <Circle key={i} cx={p.cx} cy={p.cy} r={bulbR} fill={on ? decor.goldLight : decor.amberDeep} stroke={on ? theme.onColor : "none"} strokeWidth={on ? 1 : 0} />;
      })}
    </Svg>
  );

  return (
    <View style={{ width: size, height: size + 22, alignItems: "center" }}
      accessible={!canSpin} accessibilityRole="image" accessibilityLabel={`Roleta com os prêmios: ${slices.map((x) => x.label).join(", ")}`}>
      <Glow size={size * 1.35} color={decor.orangeGlow} style={{ top: 22 + size / 2 - (size * 1.35) / 2, left: size / 2 - (size * 1.35) / 2 }} />
      <View style={{ marginTop: 22, width: size, height: size }}>
        {/* aro dourado */}
        <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
          <Defs>
            <LinearGradient id={`rim${uid}`} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={decor.goldPale} />
              <Stop offset="0.5" stopColor={theme.gold} />
              <Stop offset="1" stopColor={decor.amberDeep} />
            </LinearGradient>
          </Defs>
          <Circle cx={R} cy={R} r={R - 1} fill={`url(#rim${uid})`} />
          <Circle cx={R} cy={R} r={r + 1} fill={theme.ink} />
        </Svg>
        {/* luzes: dois grupos que se revezam */}
        <View style={StyleSheet.absoluteFill}>{lights(true, false)}{lights(false, false)}</View>
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: blink }]}>{lights(true, true)}</Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: blink.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}>{lights(false, true)}</Animated.View>

        {/* a roda que gira */}
        <Animated.View style={{ position: "absolute", top: rim, left: rim, width: r * 2, height: r * 2, borderRadius: r, transform: [{ rotate }] }}>
          <Svg width={r * 2} height={r * 2} viewBox={`0 0 ${r * 2} ${r * 2}`}>
            <Defs>
              <RadialGradient id={`shine${uid}`} cx="50%" cy="50%" r="50%">
                <Stop offset="0" stopColor={theme.onColor} stopOpacity={0.35} />
                <Stop offset="0.55" stopColor={theme.onColor} stopOpacity={0.06} />
                <Stop offset="1" stopColor={theme.shadow} stopOpacity={0.18} />
              </RadialGradient>
            </Defs>
            {slices.map((x, i) => {
              const p = wheelLabelPlacement(i, slices.length, r);
              const dark = x.kind === "nada" || colors[i] === WHEEL_COLORS[1];
              const [l1, l2] = splitLabel(wheelShortText(x.kind, x.value));
              return (
                <G key={x.id}>
                  <Path d={wheelSlicePath(i, slices.length, r)} fill={colors[i]} stroke={theme.onColor} strokeOpacity={0.9} strokeWidth={2} />
                  <G transform={`rotate(${p.angle} ${p.x} ${p.y})`}>
                    <SvgText x={p.x} y={l2 ? p.y - (small ? 6 : 8) : p.y} textAnchor="middle" alignmentBaseline="central"
                      fontSize={small ? 11 : 15} fontFamily={fonts.heavy} fontWeight="800" fill={dark ? theme.ink : theme.onColor}>
                      {l1}
                    </SvgText>
                    {l2 ? (
                      <SvgText x={p.x} y={p.y + (small ? 7 : 9)} textAnchor="middle" alignmentBaseline="central"
                        fontSize={small ? 9 : 11} fontFamily={fonts.bold} fontWeight="700" fill={dark ? theme.ink : theme.onColor}>
                        {l2}
                      </SvgText>
                    ) : null}
                  </G>
                </G>
              );
            })}
            <Circle cx={r} cy={r} r={r} fill={`url(#shine${uid})`} />
          </Svg>
        </Animated.View>

        {/* botão do meio */}
        <View style={{ position: "absolute", top: R - hub / 2, left: R - hub / 2 }}>
          <Pulse on={canSpin && !spinning} scale={1.08}>
            <Pressable onPress={canSpin && !spinning ? onSpin : undefined} disabled={!canSpin || spinning}
              accessibilityRole={canSpin ? "button" : undefined} accessibilityLabel={canSpin ? "Girar a roleta" : undefined}
              accessibilityState={{ disabled: !canSpin || spinning }}
              style={{ width: hub, height: hub, alignItems: "center", justifyContent: "center" }}>
              <Svg width={hub} height={hub} style={StyleSheet.absoluteFill}>
                <Defs>
                  <LinearGradient id={`hub${uid}`} x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0" stopColor={canSpin ? decor.orangeLight : theme.onColor} />
                    <Stop offset="1" stopColor={canSpin ? theme.accentDeep : decor.disabled} />
                  </LinearGradient>
                </Defs>
                <Circle cx={hub / 2} cy={hub / 2} r={hub / 2 - 1} fill={GOLD} />
                <Circle cx={hub / 2} cy={hub / 2} r={hub / 2 - 5} fill={`url(#hub${uid})`} />
              </Svg>
              {canSpin ? (
                <Text style={[s.hubText, { fontSize: Math.round(hub * 0.2) }]}>{spinning ? "..." : "GIRAR"}</Text>
              ) : <Icon name="gift" size={Math.round(hub * 0.38)} color={theme.accent} />}
            </Pressable>
          </Pulse>
        </View>
      </View>

      {/* ponteiro dourado */}
      <Animated.View pointerEvents="none" style={[s.pointer, { left: R - 18, transform: [{ rotate: tick.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "-22deg"] }) }] }]}>
        <Svg width={36} height={46} viewBox="0 0 36 46">
          <Defs>
            <LinearGradient id={`pin${uid}`} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={decor.goldGlass} />
              <Stop offset="1" stopColor={decor.amber} />
            </LinearGradient>
          </Defs>
          <Path d="M18 45 L3 16 A15 15 0 1 1 33 16 Z" fill={`url(#pin${uid})`} stroke={decor.goldEdge} strokeWidth={1.5} />
          <Circle cx={18} cy={15} r={6} fill={theme.accent} stroke={theme.onColor} strokeWidth={2} />
        </Svg>
      </Animated.View>
    </View>
  );
}

/** "Entrega grátis" vira duas linhas; "R$ 5 off" fica "R$ 5" em cima e "OFF" embaixo. */
function splitLabel(t: string): [string, string | null] {
  if (t.endsWith(" off")) return [t.slice(0, -4), "OFF"];
  const i = t.indexOf(" ");
  return i > 0 ? [t.slice(0, i), t.slice(i + 1)] : [t, null];
}

/** O resultado do giro: prêmio em destaque, como um bilhete, e o atalho para usar o cupom. */
export function SpinResultCard({ result, onUse }: { result: SpinResult; onUse?: () => void }) {
  if (result.kind === "nada") {
    return (
      <PopIn style={[s.result, s.lose]}>
        <View accessibilityLiveRegion="polite" style={{ alignItems: "center", gap: 4 }}>
          <Text style={s.loseTitle}>Quase!</Text>
          <T v="muted" style={{ textAlign: "center" }}>
            {result.spins_left > 0 ? "Não foi dessa vez, mas você ainda tem giro. Tenta de novo!" : "Não foi dessa vez. Seu próximo pedido entregue vale outro giro."}
          </T>
        </View>
      </PopIn>
    );
  }
  return (
    <PopIn style={[s.result, s.win]}>
      <View accessibilityLiveRegion="polite" style={{ alignItems: "center", gap: 6 }}>
        <Text style={s.winKicker}>VOCÊ GANHOU!</Text>
        <Text style={s.winPrize}>{wheelPrizeText(result.kind, result.value)}</Text>
        {result.coupon_code ? (
          <View style={s.ticket} accessibilityLabel={`Cupom ${result.coupon_code}`}>
            <Icon name="ticket" size={18} color={theme.accent} />
            <Text style={s.ticketCode}>{result.coupon_code}</Text>
          </View>
        ) : null}
        <Text style={s.winText}>
          Já está na sua carteira{result.valid_to ? ` e vale até ${day(result.valid_to)}` : ""}
          {result.min_order_cents ? `, em pedidos a partir de ${formatBRL(result.min_order_cents)}` : ""}. Aparece no pagamento para usar com um toque.
        </Text>
      </View>
      <Button label="Usar no meu pedido" secondary={result.spins_left > 0} onPress={() => { onUse?.(); router.replace("/"); }} />
    </PopIn>
  );
}

const s = StyleSheet.create({
  pointer: { position: "absolute", top: 0, zIndex: 3, width: 36, height: 46 },
  hubText: { fontFamily: fonts.heavy, color: theme.onColor, letterSpacing: 0.5 },
  result: { borderRadius: radius.lg, padding: 16, gap: 12, alignSelf: "stretch" },
  lose: { backgroundColor: theme.onColor, borderWidth: 2, borderColor: decor.purpleSoft },
  loseTitle: { fontFamily: fonts.heavy, fontSize: font.x2, color: decor.purple },
  win: { backgroundColor: decor.goldCream, borderWidth: 2, borderColor: GOLD },
  winKicker: { fontFamily: fonts.heavy, fontSize: font.sm, color: theme.accentDeep, letterSpacing: 1.5 },
  winPrize: { fontFamily: fonts.heavy, fontSize: font.x3, color: theme.ink, textAlign: "center", letterSpacing: -0.5 },
  ticket: {
    flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.onColor, borderRadius: radius.sm,
    borderWidth: 2, borderStyle: "dashed", borderColor: theme.gold, paddingHorizontal: 14, paddingVertical: 6,
  },
  ticketCode: { fontFamily: fonts.heavy, fontSize: font.base, color: theme.ink, letterSpacing: 1 },
  winText: { fontFamily: fonts.regular, fontSize: font.sm, color: decor.goldInk, textAlign: "center" },
});
