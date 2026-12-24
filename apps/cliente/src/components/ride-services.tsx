// Atalhos de Encomenda (e, quando a cidade ligar, Mototáxi) no início: aparecem só onde o serviço está ligado.
import { formatBRL } from "@app/shared";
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

export function RideShortcuts({ cityId }: { cityId: string | undefined }) {
  const services = useRideServices(cityId);
  const e = services.encomenda;
  const m = services.moto;
  if (!e?.enabled && !m?.enabled) return null;
  return (
    <View style={s.row}>
      {m?.enabled ? (
        <Pressable style={s.card} accessibilityRole="button" accessibilityLabel="Mototáxi"
          onPress={() => router.push("/moto/nova")}>
          <View style={s.icon}><Icon name="bicycle" size={22} color={theme.accent} /></View>
          <View style={{ flex: 1 }}>
            <T v="title">Mototáxi</T>
            <T v="small" lines={2}>{m.paused ? m.pause_note ?? "Pausado agora" : `Um piloto leva você, a partir de ${formatBRL(m.min_cents)}`}</T>
          </View>
          <Icon name="chevron-forward" size={18} color={theme.muted} />
        </Pressable>
      ) : null}
      {e?.enabled ? (
      <Pressable style={s.card} accessibilityRole="button" accessibilityLabel="Encomenda: levar ou buscar"
        onPress={() => router.push("/encomenda/nova")}>
        <View style={s.icon}><Icon name="cube" size={22} color={theme.accent} /></View>
        <View style={{ flex: 1 }}>
          <T v="title">Encomenda</T>
          <T v="small" lines={2}>{e.paused ? e.pause_note ?? "Pausado agora" : `Levar ou buscar na cidade, a partir de ${formatBRL(e.min_cents)}`}</T>
        </View>
        <Icon name="chevron-forward" size={18} color={theme.muted} />
      </Pressable>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  row: { gap: 10 },
  card: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: theme.surface, borderRadius: 18, padding: 14,
    borderWidth: 1, borderColor: theme.line },
  icon: { width: 44, height: 44, borderRadius: 14, backgroundColor: theme.tint, alignItems: "center", justifyContent: "center" },
});
