// A roda da roleta: fatias do mesmo tamanho, com o nome curto de cada prêmio. Quem escolhe o prêmio é o servidor;
// a roda só gira e para na fatia que o servidor sorteou. Usada na tela Roleta e sorteios e na janela do início.
import { formatBRL, wheelColors, wheelLabelPlacement, wheelPrizeText, wheelShortText, wheelSlicePath, wheelStopRotation, type WheelPrizeKind } from "@app/shared";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, View } from "react-native";
import Svg, { Circle, G, Path, Text as SvgText } from "react-native-svg";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";
import { Button, Icon, T } from "./ui";

export type WheelSlice = { id: string; label: string; kind: WheelPrizeKind; value: number };
export type SpinResult = {
  prize_id: string; label: string; kind: WheelPrizeKind; value: number; coupon_code: string | null; valid_to: string | null;
  min_order_cents: number; spins_left: number;
};

const day = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });

/** Gira a roda: pede o resultado ao servidor e anima até a fatia sorteada. */
export function useWheelSpin(slices: WheelSlice[], onDone: () => void) {
  const [rotation] = useState(() => new Animated.Value(0));
  const at = useRef(0);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<SpinResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => () => rotation.stopAnimation(), [rotation]);

  const spin = async () => {
    if (spinning) return;
    setSpinning(true); setError(null); setResult(null);
    const { data, error: err } = await supabase.rpc("wheel_spin");
    if (err) { setSpinning(false); setError(err.message); onDone(); return; }
    const r = data as unknown as SpinResult;
    const index = Math.max(0, slices.findIndex((x) => x.id === r.prize_id));
    const finish = () => { setResult(r); setSpinning(false); onDone(); };
    const reduce = await AccessibilityInfo.isReduceMotionEnabled().catch(() => false);
    const jitter = (Math.random() - 0.5) * 0.6;
    const to = wheelStopRotation(index, slices.length, at.current, reduce ? 0 : 5, jitter);
    at.current = to;
    if (reduce) { rotation.setValue(to); finish(); return; }
    Animated.timing(rotation, {
      toValue: to, duration: 4200, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== "web",
    }).start(finish);
  };
  return { rotation, spin, spinning, result, error };
}

export function PrizeWheel({ slices, rotation, size = 280 }: { slices: WheelSlice[]; rotation: Animated.Value; size?: number }) {
  const r = size / 2;
  const colors = wheelColors(slices.map((x) => x.kind));
  const rotate = rotation.interpolate({ inputRange: [0, 360], outputRange: ["0deg", "360deg"], extrapolate: "extend" });
  const small = slices.length > 8;
  return (
    <View style={{ width: size, height: size + 16, alignItems: "center" }}
      accessible accessibilityRole="image" accessibilityLabel={`Roleta com os prêmios: ${slices.map((x) => x.label).join(", ")}`}>
      <View style={[s.pointer, { left: r - 12 }]} />
      <Animated.View style={{ marginTop: 16, width: size, height: size, borderRadius: r, transform: [{ rotate }] }}>
        <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          {slices.map((x, i) => {
            const at = wheelLabelPlacement(i, slices.length, r);
            return (
              <G key={x.id}>
                <Path d={wheelSlicePath(i, slices.length, r)} fill={colors[i]} stroke="#fff" strokeWidth={3} />
                <SvgText x={at.x} y={at.y} transform={`rotate(${at.angle} ${at.x} ${at.y})`} textAnchor="middle" alignmentBaseline="central"
                  fontSize={small ? 10 : 13} fontFamily="PlusJakartaSans_700Bold" fontWeight="700" fill={x.kind === "nada" ? theme.text : "#fff"}>
                  {wheelShortText(x.kind, x.value)}
                </SvgText>
              </G>
            );
          })}
          <Circle cx={r} cy={r} r={r - 2} fill="none" stroke={theme.text} strokeWidth={4} />
        </Svg>
      </Animated.View>
      <View style={[s.hub, { top: 16 + r - 26, left: r - 26 }]}><Icon name="gift" size={24} color={theme.accent} /></View>
    </View>
  );
}

/** O resultado do giro, em poucas palavras, com o atalho para usar o cupom. */
export function SpinResultCard({ result, onUse }: { result: SpinResult; onUse?: () => void }) {
  if (result.kind === "nada") {
    return (
      <View style={s.result} accessibilityLiveRegion="polite">
        <T v="title">Não foi dessa vez</T>
        <T v="muted">{result.spins_left > 0 ? "Você ainda tem giro. Tente de novo!" : "Seu próximo pedido entregue vale outro giro."}</T>
      </View>
    );
  }
  return (
    <View style={[s.result, s.win]} accessibilityLiveRegion="polite">
      <T v="small" style={{ color: theme.accent }}>Você ganhou</T>
      <T v="h2">{wheelPrizeText(result.kind, result.value)}</T>
      <T v="muted">
        O cupom {result.coupon_code} já está na sua carteira
        {result.valid_to ? ` e vale até ${day(result.valid_to)}` : ""}
        {result.min_order_cents ? `, em pedidos a partir de ${formatBRL(result.min_order_cents)}` : ""}. Ele aparece no pagamento para usar com um toque.
      </T>
      <Button label="Pedir agora" secondary={result.spins_left > 0} onPress={() => { onUse?.(); router.replace("/"); }} />
    </View>
  );
}

const s = StyleSheet.create({
  pointer: {
    position: "absolute", top: 0, zIndex: 2, width: 0, height: 0, borderLeftWidth: 12, borderRightWidth: 12, borderTopWidth: 26,
    borderLeftColor: "transparent", borderRightColor: "transparent", borderTopColor: theme.text,
  },
  hub: {
    position: "absolute", width: 52, height: 52, borderRadius: 26, backgroundColor: "#fff", borderWidth: 3, borderColor: theme.text,
    alignItems: "center", justifyContent: "center",
  },
  result: { backgroundColor: theme.background, borderRadius: 14, padding: 14, gap: 6, alignSelf: "stretch" },
  win: { backgroundColor: theme.tint, borderWidth: 1, borderColor: "#FBD3C2" },
});
