import { formatBRL } from "@app/shared";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { useCart } from "../lib/cart";
import { theme } from "../theme";
import { T } from "./ui";

/** Barra "Ver sacola" que aparece no rodapé quando há itens. */
export function CartBar({ storeId }: { storeId?: string }) {
  const { cart, count, subtotalCents } = useCart();
  if (!cart || count === 0 || (storeId && cart.storeId !== storeId)) return null;
  return (
    <View style={s.wrap} pointerEvents="box-none">
      <Pressable onPress={() => router.push("/sacola")} style={s.bar} accessibilityRole="button" accessibilityLabel={`Ver sacola, ${count} itens`}>
          <View style={s.count}><T v="title" style={{ color: "#fff", fontSize: 13 }}>{count}</T></View>
          <T v="title" style={{ color: "#fff", flex: 1 }}>Ver sacola</T>
          <T v="title" style={{ color: "#fff" }}>{formatBRL(subtotalCents)}</T>
        </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: "absolute", left: 16, right: 16, bottom: 16 },
  bar: { backgroundColor: theme.accent, borderRadius: 16, minHeight: 56, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12 },
  count: { backgroundColor: "rgba(0,0,0,0.18)", borderRadius: 10, minWidth: 28, height: 28, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
});
