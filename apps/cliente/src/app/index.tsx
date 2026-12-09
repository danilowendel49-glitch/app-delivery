import { BRAND_NAME } from "@app/shared";
import { Redirect } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";

type Store = { id: string; name: string; address: string | null; is_open: boolean };

/**
 * Início provisório da etapa 2: mostra quem entrou, a cidade e as lojas que o banco libera.
 * A vitrine de verdade (banners, segmentos, busca) entra na etapa 4.
 */
export default function Home() {
  const { session, loading } = useSession();
  const [name, setName] = useState<string | null>(null);
  const [city, setCity] = useState<string | null>(null);
  const [stores, setStores] = useState<Store[] | null>(null);

  useEffect(() => {
    if (!session) return;
    (async () => {
      const { data: profile } = await supabase
        .from("profiles").select("full_name, cities(name, state)").eq("id", session.user.id).single();
      setName(profile?.full_name ?? null);
      setCity(profile?.cities ? `${profile.cities.name} · ${profile.cities.state}` : null);
      const { data } = await supabase.from("stores").select("id, name, address, is_open").order("name");
      setStores(data ?? []);
    })();
  }, [session]);

  if (loading) return <ActivityIndicator style={{ flex: 1 }} color={theme.accent} />;
  if (!session) return <Redirect href="/entrar" />;

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <Text style={styles.brand}>{BRAND_NAME}</Text>
        <Pressable onPress={() => supabase.auth.signOut()}><Text style={styles.link}>Sair</Text></Pressable>
      </View>
      <Text style={styles.h1}>Olá{name ? `, ${name.split(" ")[0]}` : ""}!</Text>
      <Text style={styles.muted}>{city ? `Você está em ${city}` : "Cidade ainda não definida. O GPS entra na etapa 4."}</Text>
      <FlatList
        data={stores ?? []}
        keyExtractor={(s) => s.id}
        contentContainerStyle={{ gap: 12, paddingVertical: 16 }}
        ListEmptyComponent={stores ? <Text style={styles.muted}>Nenhuma loja na sua cidade ainda.</Text> : <ActivityIndicator color={theme.accent} />}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <Text style={styles.title}>{item.name}</Text>
            <Text style={styles.muted}>{item.address}</Text>
            <Text style={[styles.badge, { color: item.is_open ? "#12A150" : theme.muted }]}>{item.is_open ? "Aberta" : "Fechada"}</Text>
          </View>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background, paddingHorizontal: 20, paddingTop: 8 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  brand: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 24, color: theme.accent },
  link: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 14, color: theme.accent },
  h1: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 22, color: theme.text },
  title: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 16, color: theme.text },
  muted: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 14, color: theme.muted },
  card: { backgroundColor: theme.surface, borderRadius: 16, padding: 16, gap: 4 },
  badge: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 12 },
});
