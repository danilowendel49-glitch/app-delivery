// Fidelidade (briefing seção 6, item 9): abre sem login e mostra o benefício.
// Depois do login: saldo, indique e ganhe, cupons e extrato (a carteira).
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Icon, LoginPrompt, T } from "../../components/ui";
import { useSession } from "../../lib/session";
import { supabase } from "../../lib/supabase";
import { theme, radius } from "../../theme";
import Carteira from "../carteira";

export default function Fidelidade() {
  const { session } = useSession();
  if (session) return <Carteira tab />;
  return <Visitor />;
}

function Visitor() {
  const [stores, setStores] = useState<{ id: string; name: string; cashback_bp: number }[]>([]);
  useFocusEffect(useCallback(() => {
    void supabase.from("stores").select("id, name, cashback_bp").eq("status", "ativa").gt("cashback_bp", 0)
      .order("cashback_bp", { ascending: false }).limit(10)
      .then(({ data }) => setStores(data ?? []));
  }, []));

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
        <T v="h1">Fidelidade</T>
        <View style={s.card}>
          <View style={s.row}><Icon name="wallet-outline" color={theme.success} /><T v="h2" style={{ flex: 1 }}>Cashback</T></View>
          <T v="body">Lojas com cashback devolvem parte do que você gasta. O valor vira saldo para usar nos próximos pedidos.</T>
        </View>
        <View style={s.card}>
          <View style={s.row}><Icon name="gift-outline" color={theme.accent} /><T v="h2" style={{ flex: 1 }}>Indique e ganhe</T></View>
          <T v="body">Mande seu código para um amigo. Quando o primeiro pedido dele for entregue, vocês dois ganham saldo.</T>
        </View>
        {stores.length ? (
          <View style={s.card}>
            <T v="h2">Lojas com cashback</T>
            {stores.map((st) => (
              <View key={st.id} style={s.row}>
                <T v="body" style={{ flex: 1 }}>{st.name}</T>
                <T v="title" style={{ color: theme.success }}>{(st.cashback_bp / 100).toLocaleString("pt-BR")}% de volta</T>
              </View>
            ))}
          </View>
        ) : null}
        <LoginPrompt icon="wallet-outline" title="Veja seu saldo" text="Entre com seu celular para ver seu saldo, seus cupons e seu código de indicação." next="/fidelidade" />
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 16, gap: 10, borderWidth: 1, borderColor: theme.line },
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 32 },
});
