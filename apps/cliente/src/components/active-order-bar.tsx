import { ORDER_STATUS_LABEL, isActive, orderStepNotice, type OrderStatus, type OrderType, realtimeTopic } from "@app/shared";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Animated, Platform, Pressable, StyleSheet, View } from "react-native";
import { useCart } from "../lib/cart";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";
import { T } from "./ui";

const native = Platform.OS !== "web";
type Active = { id: string; number: number; status: OrderStatus; type: OrderType; stores: { name: string } | null };

/**
 * Aviso de pedido em andamento, ao vivo, no rodapé das abas.
 * Cada vez que o pedido muda de etapa a barra pula e mostra o aviso daquela etapa
 * (o mesmo texto do push que vai para o celular quando o app está instalado).
 */
export function ActiveOrderBar() {
  const { session } = useSession();
  const uid = session?.user.id ?? null;
  const { cart, count } = useCart();
  const cartVisible = !!cart && count > 0;
  const [order, setOrder] = useState<Active | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [bump] = useState(() => new Animated.Value(0));
  const last = useRef<string | null>(null);

  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!uid) return;
    let active = true;
    supabase.from("orders").select("id, number, status, type, stores(name)")
      .eq("customer_id", uid).order("created_at", { ascending: false }).limit(5)
      .then(({ data }) => {
        if (!active) return;
        const found = ((data ?? []) as unknown as Active[]).find((o) => isActive(o.status) && o.status !== "criado") ?? null;
        setOrder(found);
        const key = found ? `${found.id}:${found.status}` : null;
        if (found && last.current && key !== last.current && last.current.startsWith(found.id)) {
          setNotice(orderStepNotice(found.status, found.type, found.stores?.name ?? "A loja"));
          bump.setValue(0);
          Animated.sequence([
            Animated.timing(bump, { toValue: 1, duration: 140, useNativeDriver: native }),
            Animated.spring(bump, { toValue: 0, friction: 4, tension: 160, useNativeDriver: native }),
          ]).start();
        }
        last.current = key;
      });
    return () => { active = false; };
  }, [uid, version, bump]);

  // Ao vivo: qualquer mudança nos pedidos do cliente recarrega; com pedido em andamento e 4G fraco,
  // confere também a cada 30 s.
  const hasOrder = !!order;
  useEffect(() => {
    if (!uid) return;
    const reload = () => setVersion((v) => v + 1);
    const channel = supabase.channel(realtimeTopic(`pedidos-ativos-${uid}`))
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `customer_id=eq.${uid}` }, reload)
      .subscribe();
    const timer = hasOrder ? setInterval(reload, 30_000) : null;
    return () => { if (timer) clearInterval(timer); void supabase.removeChannel(channel); };
  }, [uid, hasOrder]);

  if (!order || !uid) return null;
  const scale = bump.interpolate({ inputRange: [0, 1], outputRange: [1, 1.05] });
  const label = ORDER_STATUS_LABEL[order.status];
  return (
    <View style={[s.wrap, { bottom: cartVisible ? 84 : 16 }]} pointerEvents="box-none">
      <Animated.View style={{ transform: [{ scale }] }}>
        <Pressable onPress={() => router.push(`/pedido/${order.id}`)} accessibilityRole="button"
          accessibilityLabel={`Pedido ${order.number}: ${notice ?? label}. Abrir acompanhamento`}
          style={({ pressed }) => [s.bar, pressed && { opacity: 0.92 }]}>
          <View style={s.dot}><Ionicons name="bicycle" size={18} color="#fff" /></View>
          <View style={{ flex: 1 }}>
            <T v="small" style={{ color: "rgba(255,255,255,0.75)" }} lines={1}>Pedido #{order.number} · {order.stores?.name ?? ""}</T>
            <T v="title" style={{ color: "#fff" }} lines={2}>{notice ?? label}</T>
          </View>
          <Ionicons name="chevron-forward" size={18} color="#fff" />
        </Pressable>
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: "absolute", left: 16, right: 16 },
  bar: {
    backgroundColor: theme.dark ? "#2A2B31" : "#1B1B1F", borderRadius: 18, minHeight: 58, paddingHorizontal: 14, paddingVertical: 10,
    flexDirection: "row", alignItems: "center", gap: 12,
    shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 6,
  },
  dot: { width: 34, height: 34, borderRadius: 17, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
});
