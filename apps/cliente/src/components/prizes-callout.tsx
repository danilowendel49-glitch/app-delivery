// Chamada na tela inicial para a roleta e o pedido premiado. Só aparece quando há algo para o cliente ver:
// giro esperando, sorteio valendo ou prêmio para resgatar.
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";
import { Icon, T } from "./ui";

type Summary = {
  wheel: { open: boolean; spins: number };
  raffles: { id: string; title: string; prize: string }[];
  wins: { status: string }[];
};

export function PrizesCallout() {
  const { session } = useSession();
  const [p, setP] = useState<Summary | null>(null);
  const uid = session?.user.id;

  useFocusEffect(useCallback(() => {
    if (!uid) return;
    let active = true;
    void supabase.rpc("my_prizes").then(({ data }) => { if (active) setP((data as unknown as Summary) ?? null); });
    return () => { active = false; };
  }, [uid]));

  if (!uid || !p) return null;
  const toClaim = p.wins.some((w) => w.status === "aguardando");
  const spins = p.wheel.open ? p.wheel.spins : 0;
  const title = toClaim ? "Você ganhou o pedido premiado!"
    : spins > 0 ? (spins === 1 ? "Você tem 1 giro na roleta" : `Você tem ${spins} giros na roleta`)
      : p.raffles.length > 0 ? p.raffles[0].title
        : p.wheel.open ? "Roleta de prêmios" : null;
  if (!title) return null;
  const sub = toClaim ? "Toque para pedir o seu prêmio"
    : spins > 0 ? "Toque para girar e ganhar um cupom"
      : p.raffles.length > 0 ? `Peça pelo app e concorra a: ${p.raffles[0].prize}`
        : "Cada pedido entregue vale um giro";

  return (
    <Pressable style={s.box} onPress={() => router.push("/premios")} accessibilityRole="button" accessibilityLabel={`${title}. ${sub}`}>
      <Icon name="gift-outline" color={theme.accent} size={26} />
      <View style={{ flex: 1 }}>
        <T v="title">{title}</T>
        <T v="small" lines={2}>{sub}</T>
      </View>
      <Icon name="chevron-forward" size={18} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  box: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: theme.tint, borderRadius: 16, padding: 14, minHeight: 64,
    borderWidth: 1, borderColor: "#FBD3C2" },
});
