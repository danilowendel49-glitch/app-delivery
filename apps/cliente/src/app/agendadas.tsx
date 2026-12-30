// Encomendas e corridas agendadas: quando sai, a estimativa e cancelar sem custo antes de chamar.
import { formatBRL, rideHood, rideScheduleLabel } from "@app/shared";
import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { RequireLogin } from "../components/require-login";
import { Button, Icon, Loading, ScreenHeader, T } from "../components/ui";
import { supabase } from "../lib/supabase";
import { theme, radius } from "../theme";

type Schedule = {
  id: string; kind: "encomenda" | "moto"; scheduled_for: string; estimate_cents: number;
  pickup_neighborhood: string | null; dropoff_neighborhood: string | null;
  status: "agendada" | "chamada" | "cancelada" | "falhou"; ride_id: string | null; fail_reason: string | null; description: string | null;
};

function Agendadas() {
  const [list, setList] = useState<Schedule[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data } = await supabase.rpc("my_ride_schedules");
    setList((data ?? []) as unknown as Schedule[]);
  }, []);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const t = setInterval(() => void load(), 30000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [load]);

  if (!list) return <Loading />;
  async function cancel(id: string) {
    setBusy(id);
    const { error: err } = await supabase.rpc("ride_schedule_cancel", { schedule: id });
    setBusy(null);
    if (err) return setError(err.message);
    await load();
  }

  return (
    <SafeAreaView style={s.screen} edges={["top", "bottom"]}>
      <ScreenHeader title="Agendados" subtitle="Encomendas e corridas marcadas" fallback="/pedidos" />
      <ScrollView contentContainerStyle={s.content}>
        {list.length === 0 ? (
          <View style={s.card}>
            <T v="title">Nada agendado</T>
            <T v="small">Na encomenda ou no mototáxi, toque em Agendar para marcar um horário de até 7 dias.</T>
          </View>
        ) : null}
        {list.map((x) => (
          <View key={x.id} style={s.card}>
            <View style={s.row}>
              <View style={s.icon}><Icon name={x.kind === "moto" ? "bicycle" : "cube-outline"} size={20} color={theme.accentText} /></View>
              <View style={{ flex: 1 }}>
                <T v="title">{x.kind === "moto" ? "Mototáxi" : "Encomenda"} · {rideScheduleLabel(x.scheduled_for)}</T>
                <T v="small">{rideHood(x.pickup_neighborhood)} → {rideHood(x.dropoff_neighborhood)}{x.description ? ` · ${x.description}` : ""}</T>
              </View>
            </View>
            {x.status === "agendada" ? (
              <>
                <T v="small">Cerca de {formatBRL(x.estimate_cents)}. Chamamos 15 minutos antes, com o preço da tabela nesse momento.</T>
                <Button secondary label={busy === x.id ? "Cancelando…" : "Cancelar agendamento"} onPress={() => void cancel(x.id)} disabled={busy != null} />
              </>
            ) : null}
            {x.status === "chamada" && x.ride_id ? (
              <Button label="Acompanhar" onPress={() => router.push({ pathname: "/encomenda/[id]", params: { id: x.ride_id! } })} />
            ) : null}
            {x.status === "cancelada" ? <T v="small">Cancelado por você.</T> : null}
            {x.status === "falhou" ? <T v="small" style={{ color: theme.danger }}>Não deu para chamar: {x.fail_reason ?? "tente pedir de novo"}</T> : null}
          </View>
        ))}
        {error ? <T v="small" style={{ color: theme.danger }}>{error}</T> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

export default function Tela() {
  return <RequireLogin next="/agendadas"><Agendadas /></RequireLogin>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 14, paddingBottom: 32 },
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 10, borderWidth: 1, borderColor: theme.line },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  icon: { width: 44, height: 44, borderRadius: radius.pill, backgroundColor: theme.tint, alignItems: "center", justifyContent: "center" },
});
