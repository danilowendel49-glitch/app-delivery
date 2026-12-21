import { formatBRL } from "@app/shared";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Animated, Platform, Pressable, StyleSheet, View } from "react-native";
import { useCart } from "../lib/cart";
import { theme } from "../theme";
import { T } from "./ui";

const native = Platform.OS !== "web";

/**
 * Barra "Ver sacola" no rodapé quando há itens.
 * Sobe ao aparecer e dá um pulo cada vez que um item entra, para o cliente ver que funcionou.
 */
export function CartBar({ storeId }: { storeId?: string }) {
  const { cart, count, subtotalCents } = useCart();
  const visible = !!cart && count > 0 && (!storeId || cart.storeId === storeId);
  const [enter] = useState(() => new Animated.Value(0));
  const [bump] = useState(() => new Animated.Value(0));
  const last = useRef(count);

  useEffect(() => {
    if (visible) Animated.spring(enter, { toValue: 1, friction: 7, tension: 80, useNativeDriver: native }).start();
    else enter.setValue(0);
  }, [visible, enter]);

  useEffect(() => {
    if (count > last.current) {
      bump.setValue(0);
      Animated.sequence([
        Animated.timing(bump, { toValue: 1, duration: 120, useNativeDriver: native }),
        Animated.spring(bump, { toValue: 0, friction: 4, tension: 160, useNativeDriver: native }),
      ]).start();
    }
    last.current = count;
  }, [count, bump]);

  if (!visible) return null;
  const scale = bump.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] });
  const badge = bump.interpolate({ inputRange: [0, 1], outputRange: [1, 1.35] });
  return (
    <View style={s.wrap} pointerEvents="box-none">
      <Animated.View style={{ opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [80, 0] }) }, { scale }] }}>
        <Pressable onPress={() => router.push("/sacola")} accessibilityRole="button" accessibilityLabel={`Ver sacola, ${count} itens`}
          style={({ pressed }) => [s.bar, pressed && { opacity: 0.92 }]}>
          <Animated.View style={[s.count, { transform: [{ scale: badge }] }]}>
            <Ionicons name="bag-handle" size={14} color="#fff" />
            <T v="title" style={{ color: "#fff", fontSize: 13 }}>{count}</T>
          </Animated.View>
          <T v="title" style={{ color: "#fff", flex: 1, fontSize: 16 }}>Ver sacola</T>
          <T v="title" style={{ color: "#fff", fontSize: 16 }}>{formatBRL(subtotalCents)}</T>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: "absolute", left: 16, right: 16, bottom: 16 },
  bar: {
    backgroundColor: theme.accent, borderRadius: 18, minHeight: 58, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12,
    shadowColor: theme.accent, shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 6,
  },
  count: { flexDirection: "row", gap: 4, backgroundColor: "rgba(0,0,0,0.18)", borderRadius: 10, minWidth: 28, height: 28, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
});
