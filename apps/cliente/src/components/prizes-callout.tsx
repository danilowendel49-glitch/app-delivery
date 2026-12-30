// Chamada na tela inicial para a roleta e o pedido premiado. Só aparece quando há algo para o cliente ver:
// giro esperando, sorteio valendo ou prêmio para resgatar.
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { theme, font, fonts, radius } from "../theme";
import { Icon, T } from "./ui";

type Summary = {
  wheel: { open: boolean; spins: number };
  raffles: { id: string; title: string; prize: string }[];
  wins: { status: string }[];
};

let checkedThisLaunch = false;

/** Resumo de prêmios do cliente (roleta, sorteio, prêmio a resgatar). Confere o giro de boas-vindas uma vez por abertura do app. */
function usePrizes() {
  const { session } = useSession();
  const [p, setP] = useState<Summary | null>(null);
  const uid = session?.user.id;

  useFocusEffect(useCallback(() => {
    if (!uid) return;
    let active = true;
    // Primeiro o servidor vê se há giro de boas-vindas ou de volta para dar (uma vez por abertura do app); depois busca os prêmios.
    const first = checkedThisLaunch ? Promise.resolve() : Promise.resolve(supabase.rpc("wheel_check_in")).then(() => { checkedThisLaunch = true; }, () => undefined);
    void first.then(() => supabase.rpc("my_prizes")).then(({ data }) => { if (active) setP((data as unknown as Summary) ?? null); });
    return () => { active = false; };
  }, [uid]));

  return uid ? p : null;
}

/**
 * Presente no topo da tela inicial do celular: no lugar do cartão no meio da tela. Só aparece quando há giro
 * esperando (com o número) ou prêmio para resgatar (com um ponto).
 */
export function PrizesButton({ style }: { style?: StyleProp<ViewStyle> }) {
  const p = usePrizes();
  if (!p) return null;
  const toClaim = p.wins.some((w) => w.status === "aguardando");
  const spins = p.wheel.open ? p.wheel.spins : 0;
  if (!toClaim && spins === 0) return null;
  const label = toClaim ? "Você ganhou o pedido premiado. Toque para pedir o seu prêmio" : spins === 1 ? "Você tem 1 giro na roleta. Toque para girar" : `Você tem ${spins} giros na roleta. Toque para girar`;
  return (
    <Pressable style={style} onPress={() => router.push("/premios")} accessibilityRole="button" accessibilityLabel={label}>
      <Icon name="gift-outline" color={theme.accentText} size={20} />
      <View style={s.badge}><Text allowFontScaling={false} numberOfLines={1} style={{ color: theme.onColor, fontSize: 11, lineHeight: 14, includeFontPadding: false, fontFamily: fonts.heavy }}>{toClaim ? "!" : spins > 9 ? "9+" : spins}</Text></View>
    </Pressable>
  );
}

export function PrizesCallout() {
  const p = usePrizes();
  if (!p) return null;
  const toClaim = p.wins.some((w) => w.status === "aguardando");
  const spins = p.wheel.open ? p.wheel.spins : 0;
  const title = toClaim ? "Você ganhou o pedido premiado!"
    : spins > 0 ? (spins === 1 ? "Você tem 1 giro na roleta" : `Você tem ${spins} giros na roleta`)
      : p.raffles.length > 0 ? p.raffles[0].title
        : p.wheel.open ? "Roleta de prêmios" : null;
  if (!title) return null;
  const sub = toClaim ? "Toque para pedir o seu prêmio"
    : spins > 0 ? "Gire e ganhe um cupom"
      : p.raffles.length > 0 ? `Peça pelo app e concorra a: ${p.raffles[0].prize}`
        : "Cada pedido entregue vale um giro";

  return (
    <Pressable style={s.box} onPress={() => router.push("/premios")} accessibilityRole="button" accessibilityLabel={`${title}. ${sub}`}>
      <View style={s.icon}><Icon name="gift-outline" color={theme.accentText} size={22} /></View>
      <View style={{ flex: 1 }}>
        <T v="title">{title}</T>
        <T v="small" lines={2}>{sub}</T>
      </View>
      {spins > 0 && !toClaim ? <View style={s.go}><T v="title" style={{ fontSize: font.sm, fontFamily: fonts.heavy }}>Girar</T></View> : <Icon name="chevron-forward" size={18} />}
    </Pressable>
  );
}

const s = StyleSheet.create({
  box: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: theme.surface, borderRadius: radius.lg, padding: 12, paddingLeft: 14, minHeight: 64,
    borderWidth: 1, borderColor: theme.line },
  icon: { width: 42, height: 42, borderRadius: radius.md, backgroundColor: theme.tint, alignItems: "center", justifyContent: "center" },
  badge: { position: "absolute", top: -4, right: -6, minWidth: 22, height: 20, borderRadius: radius.pill, paddingHorizontal: 5, backgroundColor: theme.accentDeep, alignItems: "center", justifyContent: "center" },
  go: { minHeight: 44, paddingHorizontal: 16, borderRadius: radius.md, borderWidth: 1, borderColor: theme.border, alignItems: "center", justifyContent: "center" },
});
