// Atalhos de Encomenda (e, quando a cidade ligar, Mototáxi) no início: aparecem só onde o serviço está ligado.
import { formatBRL } from "@app/shared";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";
import { Icon, T } from "./ui";

type Service = { enabled: boolean; paused: boolean; pause_note: string | null; min_cents: number; women_option?: boolean };
export type RideServices = { encomenda?: Service; moto?: Service };

export function useRideServices(cityId: string | undefined) {
  const [services, setServices] = useState<RideServices>({});
  useEffect(() => {
    if (!cityId) return;
    let active = true;
    void supabase.rpc("ride_services", { city: cityId }).then(({ data }) => { if (active) setServices((data ?? {}) as RideServices); });
    return () => { active = false; };
  }, [cityId]);
  return services;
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
