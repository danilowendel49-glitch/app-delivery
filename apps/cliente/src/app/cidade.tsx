import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Icon, ScreenHeader, T } from "../components/ui";
import { useCity, type City } from "../lib/city";
import { supabase } from "../lib/supabase";
import { theme, radius } from "../theme";

const GPS_MSG = {
  denied: "Sem permissão de localização. Escolha a cidade abaixo.",
  outside: "Você está fora das cidades atendidas. Escolha uma abaixo.",
  error: "Não conseguimos achar sua localização. Escolha a cidade abaixo.",
} as const;

/** Escolha da cidade: pelo GPS ou pela lista. */
export default function Cidade() {
  const { city, chooseCity, detectByGps } = useCity();
  const [cities, setCities] = useState<City[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    supabase.rpc("list_cities").then(({ data }) => setCities(data ?? []));
  }, []);

  const done = () => (router.canGoBack() ? router.back() : router.replace("/"));

  async function gps() {
    setBusy(true);
    setMsg(null);
    const r = await detectByGps();
    setBusy(false);
    if (r === "ok") done();
    else setMsg(GPS_MSG[r]);
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
      {/* Só quem já tem cidade pode sair sem escolher */}
      {city ? <ScreenHeader title="Trocar de cidade" close /> : null}
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
        <T v="h1">Onde você está?</T>
        <T v="muted">Mostramos só as lojas da sua cidade. Os endereços e pedidos de uma cidade não aparecem em outra.</T>
        <Button label="Usar minha localização" onPress={gps} busy={busy} />
        {msg && <T v="accent">{msg}</T>}
        <T v="h2" style={{ marginTop: 8 }}>Cidades atendidas</T>
        {cities.map((c) => (
          <Pressable key={c.id} style={s.row} accessibilityRole="button"
                     onPress={async () => { await chooseCity(c); done(); }}>
            <Icon name="location-outline" color={theme.accent} />
            <View style={{ flex: 1 }}><T v="title">{c.name} · {c.state}</T></View>
            {city?.id === c.id && <Icon name="checkmark-circle" color={theme.success} />}
          </Pressable>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: theme.surface, borderRadius: radius.md, padding: 16 },
});
