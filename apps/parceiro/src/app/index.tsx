import { formatBRL } from "@app/shared";
import { Redirect } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";

const STATUS_TEXT: Record<string, string> = {
  em_analise: "Cadastro em análise pela cidade",
  aprovado: "Cadastro aprovado",
  suspenso: "Cadastro suspenso. Fale com a cidade.",
  recusado: "Cadastro recusado",
};

type Partner = { status: string; vehicle: string; plate: string | null; cities: { name: string; state: string } | null };

/** Início provisório da etapa 2 no app do parceiro. Ofertas, rota e carteira entram na etapa 7. */
export default function Home() {
  const { session, loading } = useSession();
  const [partner, setPartner] = useState<Partner | null | undefined>(undefined);
  const [name, setName] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    (async () => {
      const { data: profile } = await supabase.from("profiles").select("full_name").eq("id", session.user.id).single();
      setName(profile?.full_name ?? null);
      const { data } = await supabase
        .from("partners").select("status, vehicle, plate, cities(name, state)").eq("id", session.user.id).maybeSingle();
      setPartner(data);
    })();
  }, [session]);

  if (loading) return <ActivityIndicator style={{ flex: 1, backgroundColor: theme.background }} color={theme.accent} />;
  if (!session) return <Redirect href="/entrar" />;

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="light" />
      <View style={styles.header}>
        <Text style={styles.brand}>{theme.title}</Text>
        <Pressable onPress={() => supabase.auth.signOut()}><Text style={styles.link}>Sair</Text></Pressable>
      </View>
      <Text style={styles.h1}>Olá{name ? `, ${name.split(" ")[0]}` : ""}!</Text>
      <View style={styles.card}>
        {partner === undefined ? (
          <ActivityIndicator color={theme.accent} />
        ) : partner === null ? (
          <>
            <Text style={styles.title}>Você ainda não é parceiro</Text>
            <Text style={styles.muted}>O cadastro com fotos dos documentos entra na etapa 7.</Text>
          </>
        ) : (
          <>
            <Text style={styles.title}>{STATUS_TEXT[partner.status] ?? partner.status}</Text>
            <Text style={styles.muted}>
              {partner.cities ? `${partner.cities.name} · ${partner.cities.state}` : ""} · {partner.vehicle}
              {partner.plate ? ` · placa ${partner.plate}` : ""}
            </Text>
            <Text style={styles.muted}>Ganhos hoje: {formatBRL(0)}</Text>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background, paddingHorizontal: 20, paddingTop: 8, gap: 12 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  brand: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 24, color: theme.accent },
  link: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 14, color: theme.accent },
  h1: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 22, color: theme.text },
  title: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 18, color: theme.text },
  muted: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 14, color: theme.muted },
  card: { backgroundColor: theme.surface, borderRadius: 16, padding: 16, gap: 6 },
});
