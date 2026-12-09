import { ORDER_STATUS_LABEL, formatBRL } from "@app/shared";
import { useEffect, useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { T } from "../../components/ui";
import { useSession } from "../../lib/session";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

type Row = { id: string; number: number; status: keyof typeof ORDER_STATUS_LABEL; total_cents: number; created_at: string; stores: { name: string } | null };
const dateFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });

/** Meus pedidos. O acompanhamento ao vivo entra na etapa 5. */
export default function Pedidos() {
  const { session } = useSession();
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    if (!session) return;
    supabase.from("orders").select("id, number, status, total_cents, created_at, stores(name)")
      .eq("customer_id", session.user.id).order("created_at", { ascending: false }).limit(30)
      .then(({ data }) => setRows(data ?? []));
  }, [session]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={["top"]}>
      <FlatList
        data={rows ?? []}
        keyExtractor={(r) => r.id}
        contentContainerStyle={{ padding: 16, gap: 10 }}
        ListHeaderComponent={<T v="h1">Pedidos</T>}
        ListEmptyComponent={<T v="muted">{rows ? "Você ainda não fez pedidos." : "Carregando…"}</T>}
        renderItem={({ item }) => (
          <View style={s.card}>
            <View style={{ flex: 1 }}>
              <T v="title">{item.stores?.name}</T>
              <T v="small">#{item.number} · {dateFmt.format(new Date(item.created_at))}</T>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <T v="price">{formatBRL(item.total_cents)}</T>
              <T v="small">{ORDER_STATUS_LABEL[item.status]}</T>
            </View>
          </View>
        )}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({ card: { flexDirection: "row", backgroundColor: theme.surface, borderRadius: 16, padding: 14, gap: 8 } });
