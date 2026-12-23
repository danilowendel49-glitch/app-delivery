// Roleta e pedido premiado do cliente. A roleta só aparece quando a cidade deixa aberta; cada pedido entregue vale um giro.
// O resultado do giro vem do servidor: a animação só mostra onde parou. No pedido premiado o cliente vê os números dele
// e, se for sorteado, pede o prêmio dentro do prazo.
import { formatBRL, type RaffleDrawStatus, type WheelPrizeKind } from "@app/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Confetti, Gradient } from "../components/game-fx";
import { PrizeWheel, SpinResultCard, useWheelSpin, type WheelSlice } from "../components/prize-wheel";
import { Button, Icon, Loading, T } from "../components/ui";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";

type Last = { label: string; kind: WheelPrizeKind; at: string; coupon_code: string | null; valid_to: string | null };
type Raffle = { id: string; title: string; prize: string; starts_at: string; ends_at: string; draw_at: string; min_order_cents: number; running: boolean; my_numbers: number[] };
type Win = { draw_id: string; title: string; prize: string; number: number; status: RaffleDrawStatus; claim_until: string; drawn_at: string };
type Prizes = {
  wheel: {
    open: boolean; ends_at: string | null; min_order_cents: number | null; spins_per_order: number | null; spins: number;
    slices: WheelSlice[]; last: Last[];
  };
  raffles: Raffle[];
  wins: Win[];
};
const dayTime = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const day = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
const WIN_TEXT: Record<RaffleDrawStatus, string> = {
  aguardando: "Você foi sorteado! Peça o seu prêmio.",
  resgatado: "Prêmio pedido. A central vai combinar a entrega com você.",
  entregue: "Prêmio entregue.",
  expirado: "O prazo para pedir este prêmio acabou.",
};

export default function Premios() {
  const { session } = useSession();
  const [p, setP] = useState<Prizes | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [claiming, setClaiming] = useState<string | null>(null);

  const load = useCallback(() => {
    void supabase.rpc("my_prizes").then(({ data, error: err }) => {
      if (err) setError("Não deu para carregar. Tente de novo.");
      else setP(data as unknown as Prizes);
    });
  }, []);
  useFocusEffect(useCallback(() => { if (session) load(); }, [session, load]));
  const wheelSpin = useWheelSpin(p?.wheel.slices ?? [], load);

  if (!session) {
    return (
      <SafeAreaView style={s.screen}>
        <Header />
        <View style={{ padding: 16, gap: 12 }}>
          <T v="muted">Entre com seu telefone para ver a roleta e os sorteios.</T>
          <Button label="Entrar" onPress={() => router.push("/entrar")} />
        </View>
      </SafeAreaView>
    );
  }
  if (!p) return error ? <SafeAreaView style={s.screen}><Header /><View style={{ padding: 16 }}><T v="accent">{error}</T></View></SafeAreaView> : <Loading />;

  const claim = async (w: Win) => {
    setClaiming(w.draw_id); setError(null);
    const { error: err } = await supabase.rpc("raffle_claim", { draw_id: w.draw_id });
    setClaiming(null);
    if (err) setError(err.message);
    load();
  };

  const wheel = p.wheel;
  const nothing = !wheel.open && p.raffles.length === 0 && p.wins.length === 0 && wheel.last.length === 0;

  return (
    <SafeAreaView style={s.screen}>
      <Header />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
        {error ? <T v="accent">{error}</T> : null}
        {nothing ? (
          <View style={s.card}>
            <T v="title">Nada por aqui agora</T>
            <T v="muted">Quando tiver roleta ou sorteio na sua cidade, aparece nesta tela.</T>
          </View>
        ) : null}

        {p.wins.map((w) => (
          <View key={w.draw_id} style={[s.card, w.status === "aguardando" && s.win]}>
            <T v="small">{w.title} · número {w.number}</T>
            <T v="h2">{w.prize}</T>
            <T v="body">{WIN_TEXT[w.status]}</T>
            {w.status === "aguardando" ? (
              <>
                <T v="small">Peça até {dayTime(w.claim_until)}. Depois disso o prêmio vai para outro cliente.</T>
                <Button label="Quero meu prêmio" busy={claiming === w.draw_id} onPress={() => claim(w)} />
              </>
            ) : null}
          </View>
        ))}

        {wheel.open ? (
          <View style={s.stage}>
            <Gradient from="#2A1060" to="#B8320E" radius={22} />
            <View style={s.pill}><Text style={s.pillText}>{wheel.spins > 0 ? (wheel.spins === 1 ? "VOCÊ TEM 1 GIRO" : `VOCÊ TEM ${wheel.spins} GIROS`) : "ROLETA DE PRÊMIOS"}</Text></View>
            <Text style={s.stageTitle}>Gire e ganhe desconto</Text>
            <Text style={s.stageText}>
              Cada pedido entregue{wheel.min_order_cents ? ` a partir de ${formatBRL(wheel.min_order_cents)}` : ""} vale{" "}
              {(wheel.spins_per_order ?? 1) === 1 ? "1 giro" : `${wheel.spins_per_order} giros`}.
              {wheel.ends_at ? ` Aberta até ${dayTime(wheel.ends_at)}.` : ""}
            </Text>
            <PrizeWheel slices={wheel.slices} rotation={wheelSpin.rotation} size={290}
              spinning={wheelSpin.spinning} canSpin={wheel.spins > 0} onSpin={wheelSpin.spin} />
            {wheelSpin.error ? <Text style={s.stageText}>{wheelSpin.error}</Text> : null}
            {wheelSpin.result && !wheelSpin.spinning ? <SpinResultCard result={wheelSpin.result} /> : null}
            <Button label={wheelSpin.spinning ? "Girando…" : wheel.spins > 0 ? (wheel.spins === 1 ? "Girar (1 giro)" : `Girar (${wheel.spins} giros)`) : "Sem giro agora"}
              disabled={wheelSpin.spinning || wheel.spins === 0} onPress={wheelSpin.spin} style={{ alignSelf: "stretch" }} />
            {wheel.spins === 0 && !wheelSpin.result ? <Text style={s.stageText}>Faça um pedido pelo app. Quando ele for entregue, o giro aparece aqui.</Text> : null}
            <Confetti burst={wheelSpin.win} />
          </View>
        ) : wheel.spins > 0 ? (
          <View style={s.card}>
            <T v="title">A roleta está fechada agora</T>
            <T v="muted">{wheel.spins === 1 ? "Seu giro fica guardado" : `Seus ${wheel.spins} giros ficam guardados`} para quando ela abrir de novo.</T>
          </View>
        ) : null}

        {p.raffles.map((r) => (
          <View key={r.id} style={s.card}>
            <T v="small">Pedido premiado</T>
            <T v="h2">{r.title}</T>
            <T v="body">Prêmio: {r.prize}</T>
            <T v="muted">
              {r.running ? `Peça pelo app até ${dayTime(r.ends_at)}` : new Date(r.starts_at) > new Date() ? `Vale para pedidos de ${dayTime(r.starts_at)} até ${dayTime(r.ends_at)}` : "O período de pedidos acabou"}
              {r.min_order_cents ? `, a partir de ${formatBRL(r.min_order_cents)}` : ""}. Cada pedido entregue vale um número. Sorteio em {dayTime(r.draw_at)}.
            </T>
            {r.my_numbers.length > 0 ? (
              <View style={s.numbers} accessibilityLabel={`Seus números: ${r.my_numbers.join(", ")}`}>
                <T v="small">Seus números</T>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {r.my_numbers.map((n) => <View key={n} style={s.number}><T v="title" style={{ fontSize: 13 }}>{n}</T></View>)}
                </View>
              </View>
            ) : <T v="small">Você ainda não tem número neste sorteio.</T>}
          </View>
        ))}

        {wheel.last.length > 0 ? (
          <View style={s.card}>
            <T v="h2">Seus últimos giros</T>
            {wheel.last.map((l, i) => (
              <View key={`${l.at}-${i}`} style={s.row}>
                <View style={{ flex: 1 }}>
                  <T v="title">{l.label}</T>
                  <T v="small">{day(l.at)}{l.coupon_code ? ` · cupom ${l.coupon_code}${l.valid_to ? `, vale até ${day(l.valid_to)}` : ""}` : ""}</T>
                </View>
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Header() {
  return (
    <View style={s.header}>
      <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} accessibilityRole="button" accessibilityLabel="Voltar" hitSlop={12}>
        <Icon name="chevron-down" size={24} />
      </Pressable>
      <T v="h2">Roleta e sorteios</T>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  header: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingTop: 12 },
  card: { backgroundColor: theme.surface, borderRadius: 16, padding: 14, gap: 10 },
  win: { borderWidth: 2, borderColor: theme.accent },
  stage: { borderRadius: 22, padding: 16, gap: 10, alignItems: "center", overflow: "hidden", borderWidth: 2, borderColor: "#FFC93C" },
  pill: { backgroundColor: "#FFC93C", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 },
  pillText: { fontFamily: "PlusJakartaSans_800ExtraBold", fontSize: 12, color: "#3B1408", letterSpacing: 0.8 },
  stageTitle: { fontFamily: "PlusJakartaSans_800ExtraBold", fontSize: 24, color: "#FFFFFF", textAlign: "center", letterSpacing: -0.4 },
  stageText: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 13, color: "#FDE7DF", textAlign: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  numbers: { gap: 6 },
  number: { minWidth: 36, alignItems: "center", borderRadius: 8, borderWidth: 1, borderColor: theme.border, borderStyle: "dashed", paddingHorizontal: 8, paddingVertical: 4 },
});
