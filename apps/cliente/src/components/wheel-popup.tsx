// Janela da roleta no início do app: quem ganhou giro (pedido entregue a partir do valor que a cidade escolheu)
// vê a roleta sozinha na próxima vez que abrir o app, e pode girar ali mesmo ou deixar para depois.
// Aparece uma vez por abertura do app, para não incomodar a cada volta à tela inicial.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { Confetti, Gradient } from "./game-fx";
import { PrizeWheel, SpinResultCard, useWheelSpin, type WheelSlice } from "./prize-wheel";
import { Button, Icon } from "./ui";

type Wheel = { open: boolean; spins: number; slices: WheelSlice[]; next_reason: Reason | null };
type Reason = "pedido" | "boas_vindas" | "volta" | "indicacao";
const KICKER: Record<Reason, string> = {
  pedido: "Obrigado pelo pedido!",
  boas_vindas: "Boas-vindas!",
  volta: "Que bom te ver de volta!",
  indicacao: "Seu amigo fez o primeiro pedido!",
};
let shownThisLaunch = false;
// Quem tocou em "Girar depois" não vê a janela de novo a cada abertura: só quando ganhar mais giros.
const dismissedKey = (uid: string) => `roleta-depois:${uid}`;

export function WheelPopup() {
  const { session } = useSession();
  const uid = session?.user.id;
  const [wheel, setWheel] = useState<Wheel | null>(null);
  const [visible, setVisible] = useState(false);
  const [kicker, setKicker] = useState(KICKER.pedido);

  const load = useCallback(() => {
    void supabase.rpc("my_prizes").then(({ data }) => {
      const w = (data as unknown as { wheel?: Wheel } | null)?.wheel ?? null;
      setWheel(w);
      return w;
    });
  }, []);

  useFocusEffect(useCallback(() => {
    if (!uid || shownThisLaunch) return;
    let active = true;
    // primeiro o servidor vê se há giro de boas-vindas ou de volta para dar; depois busca a roleta
    void supabase.rpc("wheel_check_in").then(() => supabase.rpc("my_prizes")).then(async ({ data }) => {
      const w = (data as unknown as { wheel?: Wheel } | null)?.wheel ?? null;
      if (!active || !w || !w.open || w.spins < 1 || w.slices.length < 2) return;
      const dismissed = Number(await AsyncStorage.getItem(dismissedKey(uid)).catch(() => null) ?? 0);
      if (!active || w.spins <= dismissed) return;
      shownThisLaunch = true;
      setKicker(KICKER[w.next_reason ?? "pedido"]);
      setWheel(w);
      setVisible(true);
    });
    return () => { active = false; };
  }, [uid]));

  const spin = useWheelSpin(wheel?.slices ?? [], load);
  if (!wheel || !visible) return null;
  const close = () => {
    setVisible(false);
    if (uid) void AsyncStorage.setItem(dismissedKey(uid), String(wheel.spins)).catch(() => undefined);
  };
  const spins = wheel.spins;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <View style={s.bg}>
        <View style={s.box}>
          <Gradient from="#2A1060" to="#B8320E" radius={26} />
          <ScrollView contentContainerStyle={{ padding: 18, paddingTop: 22, gap: 12, alignItems: "center" }}>
            <Pressable onPress={close} style={s.close} accessibilityRole="button" accessibilityLabel="Fechar a roleta" hitSlop={12}>
              <Icon name="close" size={22} color="#FFFFFF" />
            </Pressable>
            <View style={s.kicker}><Text style={s.kickerText}>{kicker}</Text></View>
            <Text style={s.title}>
              {spin.result ? (spins > 0 ? `Ainda ${spins === 1 ? "sobra 1 giro" : `sobram ${spins} giros`}!` : "Seu giro de hoje")
                : spins === 1 ? "Você ganhou 1 giro!" : `Você ganhou ${spins} giros!`}
            </Text>
            {!spin.result ? <Text style={s.sub}>Toque em GIRAR e veja o que você leva.</Text> : null}
            <PrizeWheel slices={wheel.slices} rotation={spin.rotation} size={270}
              spinning={spin.spinning} canSpin={spins > 0} onSpin={spin.spin} />
            {spin.error ? <Text style={s.error}>{spin.error}</Text> : null}
            {spin.result && !spin.spinning ? <SpinResultCard result={spin.result} onUse={close} /> : null}
            {spins > 0 || spin.spinning ? (
              <Button label={spin.spinning ? "Girando…" : "Girar agora"} disabled={spin.spinning} onPress={spin.spin} style={{ alignSelf: "stretch" }} />
            ) : null}
            {!spin.spinning ? (
              <Pressable onPress={close} accessibilityRole="button" hitSlop={8} style={{ padding: 6 }}>
                <Text style={s.later}>{spin.result && spins === 0 ? "Fechar" : "Girar depois"}</Text>
              </Pressable>
            ) : null}
            {!spin.result ? <Text style={s.note}>O giro fica guardado. Você acha a roleta no seu Perfil, em Roleta e sorteios.</Text> : null}
          </ScrollView>
          <Confetti burst={spin.win} />
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  bg: { flex: 1, backgroundColor: "rgba(10,6,20,0.7)", alignItems: "center", justifyContent: "center", padding: 16 },
  box: { width: "100%", maxWidth: 400, maxHeight: "94%", borderRadius: 26, overflow: "hidden", borderWidth: 2, borderColor: "#FFC93C" },
  close: { position: "absolute", top: 10, right: 10, zIndex: 2, padding: 6 },
  kicker: { backgroundColor: "#FFC93C", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 },
  kickerText: { fontFamily: "PlusJakartaSans_800ExtraBold", fontSize: 12, color: "#3B1408", letterSpacing: 0.3 },
  title: { fontFamily: "PlusJakartaSans_800ExtraBold", fontSize: 26, color: "#FFFFFF", textAlign: "center", letterSpacing: -0.5 },
  sub: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 14, color: "#FDE7DF", textAlign: "center", marginTop: -6 },
  error: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 14, color: "#FFE4D6", textAlign: "center" },
  later: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 15, color: "#FFFFFF", textDecorationLine: "underline" },
  note: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 12, color: "#E9D5FF", textAlign: "center" },
});
