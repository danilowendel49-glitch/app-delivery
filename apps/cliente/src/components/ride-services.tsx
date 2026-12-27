// Serviços da cidade (Encomenda e, quando a cidade ligar, Mototáxi) no início: aparecem só onde o serviço está ligado.
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";
import { Icon, T } from "./ui";

type Service = { enabled: boolean; paused: boolean; pause_note: string | null; min_cents: number; women_option?: boolean };
export type RideServices = { encomenda?: Service; moto?: Service };

/** Serviços ligados na cidade. Confere de novo toda vez que a tela volta a aparecer (trocar de aba, voltar de outra
 *  tela) e a cada minuto com ela aberta: a cidade pode ligar, pausar ou desligar a qualquer hora, inclusive no pico.
 *  `loaded` diz se já veio a resposta (antes disso não dá para dizer que está desligado). */
export function useRideServices(cityId: string | undefined): RideServices & { loaded: boolean } {
  const [state, setState] = useState<{ city: string | undefined; services: RideServices } | null>(null);
  useFocusEffect(useCallback(() => {
    if (!cityId) return;
    let active = true;
    const load = () => void supabase.rpc("ride_services", { city: cityId }).then(({ data, error }) => {
      // Falha de internet: fica com o que já sabia
      if (active && !error) setState({ city: cityId, services: (data ?? {}) as RideServices });
    });
    load();
    const t = setInterval(load, 60000);
    return () => { active = false; clearInterval(t); };
  }, [cityId]));
  const fresh = state?.city === cityId ? state : null;
  return { ...(fresh?.services ?? {}), loaded: !!fresh };
}

/** Os serviços da cidade numa fileira baixa, logo abaixo do banner: Pedir (a própria tela inicial), Enviar e Mototáxi.
 *  Só aparece quando a cidade tem encomenda ou mototáxi ligado; serviço desligado não ganha botão. */
export function ServiceRow({ cityId }: { cityId: string | undefined }) {
  const services = useRideServices(cityId);
  const e = services.encomenda;
  const m = services.moto;
  if (!e?.enabled && !m?.enabled) return null;
  return (
    <View style={s.services} accessibilityRole="tablist">
      <View style={[s.service, s.serviceOn]} accessibilityRole="tab" accessibilityState={{ selected: true }} accessibilityLabel="Pedir comida e compras">
        <Icon name="bag-handle" size={20} color="#FF6A3D" />
        <T v="title" style={s.serviceOnText} lines={1}>Pedir</T>
      </View>
      {e?.enabled ? (
        <Pressable style={({ pressed }) => [s.service, pressed && { opacity: 0.8 }]} accessibilityRole="tab"
          accessibilityLabel={`Enviar encomenda${e.paused ? ", pausado agora" : ""}`} onPress={() => router.push("/encomenda/nova")}>
          <Icon name="cube" size={20} color={theme.accent} />
          <T v="title" style={s.serviceText} lines={1}>Enviar</T>
        </Pressable>
      ) : null}
      {m?.enabled ? (
        <Pressable style={({ pressed }) => [s.service, pressed && { opacity: 0.8 }]} accessibilityRole="tab"
          accessibilityLabel={`Mototáxi${m.paused ? ", pausado agora" : ""}`} onPress={() => router.push("/moto/nova")}>
          <Icon name="bicycle" size={20} color={theme.accent} />
          <T v="title" style={s.serviceText} lines={1}>Mototáxi</T>
        </Pressable>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  services: { flexDirection: "row", gap: 8 },
  service: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 52, borderRadius: 16,
    backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.line, paddingHorizontal: 8 },
  serviceOn: { backgroundColor: theme.inverse, borderColor: theme.inverse },
  serviceText: { fontSize: 14, fontFamily: "PlusJakartaSans_800ExtraBold" },
  serviceOnText: { fontSize: 14, fontFamily: "PlusJakartaSans_800ExtraBold", color: "#fff" },
});
