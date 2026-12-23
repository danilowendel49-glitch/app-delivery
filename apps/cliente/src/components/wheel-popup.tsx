// Janela da roleta no início do app: quem ganhou giro (pedido entregue a partir do valor que a cidade escolheu)
// vê a roleta sozinha na próxima vez que abrir o app, e pode girar ali mesmo ou deixar para depois.
// Aparece uma vez por abertura do app, para não incomodar a cada volta à tela inicial.
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";
import { PrizeWheel, SpinResultCard, useWheelSpin, type WheelSlice } from "./prize-wheel";
import { Button, Icon, T } from "./ui";

type Wheel = { open: boolean; spins: number; slices: WheelSlice[]; next_reason: Reason | null };
type Reason = "pedido" | "boas_vindas" | "volta" | "indicacao";
const KICKER: Record<Reason, string> = {
  pedido: "Obrigado pelo pedido!",
  boas_vindas: "Boas-vindas!",
  volta: "Que bom te ver de volta!",
  indicacao: "Seu amigo fez o primeiro pedido!",
};
let shownThisLaunch = false;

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
    void supabase.rpc("wheel_check_in").then(() => supabase.rpc("my_prizes")).then(({ data }) => {
      const w = (data as unknown as { wheel?: Wheel } | null)?.wheel ?? null;
      if (!active || !w || !w.open || w.spins < 1 || w.slices.length < 2) return;
      shownThisLaunch = true;
      setKicker(KICKER[w.next_reason ?? "pedido"]);
      setWheel(w);
      setVisible(true);
    });
    return () => { active = false; };
  }, [uid]));

  const spin = useWheelSpin(wheel?.slices ?? [], load);
  if (!wheel || !visible) return null;
  const close = () => setVisible(false);
  const spins = wheel.spins;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <View style={s.bg}>
        <View style={s.box}>
          <ScrollView contentContainerStyle={{ padding: 18, gap: 12, alignItems: "center" }}>
            <Pressable onPress={close} style={s.close} accessibilityRole="button" accessibilityLabel="Fechar a roleta" hitSlop={12}>
              <Icon name="close" size={22} />
            </Pressable>
            <T v="small" style={{ color: theme.accent }}>{kicker}</T>
            <T v="h2" style={{ textAlign: "center" }}>
              {spin.result ? (spins > 0 ? `Ainda ${spins === 1 ? "sobra 1 giro" : `sobram ${spins} giros`}` : "Seu giro de hoje")
                : spins === 1 ? "Você ganhou 1 giro na roleta" : `Você ganhou ${spins} giros na roleta`}
            </T>
            <PrizeWheel slices={wheel.slices} rotation={spin.rotation} size={260} />
            {spin.error ? <T v="accent">{spin.error}</T> : null}
            {spin.result && !spin.spinning ? <SpinResultCard result={spin.result} onUse={close} /> : null}
            {spins > 0 || spin.spinning ? (
              <Button label={spin.spinning ? "Girando…" : "Girar agora"} busy={false} disabled={spin.spinning} onPress={spin.spin} style={{ alignSelf: "stretch" }} />
            ) : null}
            {!spin.spinning ? (
              <Button secondary label={spin.result && spins === 0 ? "Fechar" : "Girar depois"} onPress={close} style={{ alignSelf: "stretch" }} />
            ) : null}
            {!spin.result ? <T v="small" style={{ textAlign: "center" }}>O giro fica guardado. Você acha a roleta no seu Perfil, em Roleta e sorteios.</T> : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  bg: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center", padding: 16 },
  box: { width: "100%", maxWidth: 400, maxHeight: "92%", backgroundColor: theme.surface, borderRadius: 22 },
  close: { position: "absolute", top: 10, right: 10, zIndex: 2, padding: 6 },
});
