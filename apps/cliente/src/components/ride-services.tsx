// Serviços da cidade (Encomenda e, quando a cidade ligar, Mototáxi) no início: aparecem só onde o serviço está ligado.
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { supabase } from "../lib/supabase";
import { theme, font, fonts, radius } from "../theme";
import { Button, Icon, T } from "./ui";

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

/** Serviço desligado na cidade: no lugar do formulário inteiro com o botão apagado, uma tela curta que diz isso
 *  e leva de volta às lojas (achado 8 da revisão do app do cliente). */
export function ServiceOff({ title, text }: { title: string; text: string }) {
  return (
    <View style={s.off} accessibilityRole="summary">
      <View style={s.offIcon}><Icon name="moon-outline" size={28} color={theme.muted} /></View>
      <T v="h2" style={{ textAlign: "center" }}>{title}</T>
      <T v="muted" style={{ textAlign: "center" }}>{text}</T>
      <Button label="Ver as lojas" onPress={() => router.replace("/")} style={{ alignSelf: "stretch", marginTop: 8 }} />
    </View>
  );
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
        <Icon name="bag-handle" size={20} color={theme.accentBright} />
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
  off: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8, padding: 24 },
  offIcon: { width: 64, height: 64, borderRadius: radius.pill, backgroundColor: theme.soft, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  services: { flexDirection: "row", gap: 8 },
  service: { flexGrow: 1, flexShrink: 1, flexBasis: "auto", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 52, borderRadius: radius.lg,
    backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.line, paddingHorizontal: 8 },
  serviceOn: { backgroundColor: theme.inverse, borderColor: theme.inverse },
  serviceText: { fontSize: font.md, fontFamily: fonts.heavy },
  serviceOnText: { fontSize: font.md, fontFamily: fonts.heavy, color: theme.onColor },
});
