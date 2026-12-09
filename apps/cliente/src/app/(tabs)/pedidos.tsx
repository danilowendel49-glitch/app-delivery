import { ORDER_STATUS_LABEL, formatBRL, isActive, type OrderStatus } from "@app/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { T } from "../../components/ui";
import { useSession } from "../../lib/session";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

type Row = { id: string; number: number; status: OrderStatus; total_cents: number; created_at: string; stores: { name: string } | null };
const dateFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });

/** Meus pedidos: em andamento primeiro. Tocar abre o acompanhamento ao vivo. */
export default function Pedidos() {
  const { session } = useSession();
  const [rows, setRows] = useState<Row[] | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      let active = true;
      supabase.from("orders").select("id, number, status, total_cents, created_at, stores(name)")
        .eq("customer_id", session.user.id).order("created_at", { ascending: false }).limit(30)
        .then(({ data }) => {
          if (!active) return;
          const list = (data as Row[] | null) ?? [];
          setRows([...list.filter((r) => isActive(r.status)), ...list.filter((r) => !isActive(r.status))]);
        });
      return () => {
        active = false;
      };
    }, [session]),
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={["top"]}>
      <FlatList
        data={rows ?? []}
        keyExtractor={(r) => r.id}
        contentContainerStyle={{ padding: 16, gap: 10 }}
        ListHeaderComponent={<T v="h1">Pedidos</T>}
        ListEmptyComponent={<T v="muted">{rows ? "Você ainda não fez pedidos." : "Carregando…"}</T>}
        renderItem={({ item }) => (
          <Pressable style={s.card} onPress={() => router.push({ pathname: "/pedido/[id]", params: { id: item.id } })}
            accessibilityRole="button" accessibilityLabel={`Pedido ${item.number}, ${item.stores?.name}`}>
            <View style={{ flex: 1 }}>
              <T v="title">{item.stores?.name}</T>
              <T v="small">#{item.number} · {dateFmt.format(new Date(item.created_at))}</T>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <T v="price">{formatBRL(item.total_cents)}</T>
              <T v={isActive(item.status) ? "accent" : "small"} style={{ fontSize: 12 }}>{ORDER_STATUS_LABEL[item.status]}</T>
            </View>
          </Pressable>
        )}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({ card: { flexDirection: "row", backgroundColor: theme.surface, borderRadius: 16, padding: 14, gap: 8 } });
