import { ORDER_STATUS_LABEL, isActive, orderStepNotice, rideActive, rideStatusLabel, type OrderStatus, type OrderType, type RideKind, listenLive, liveTopic } from "@app/shared";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Animated, Platform, Pressable, StyleSheet, View } from "react-native";
import { useCart } from "../lib/cart";
import { useCity } from "../lib/city";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { theme, radius } from "../theme";
import { T } from "./ui";

const native = Platform.OS !== "web";
type Ride = { id: string; number: number; kind: RideKind; status: string; created_at: string; city_id: string; arrived: boolean };
type Active = { created_at: string; id: string; number: number; status: OrderStatus; type: OrderType; stores: { name: string } | null };

/**
 * Aviso de pedido em andamento, ao vivo, no rodapé das abas.
 * Cada vez que o pedido muda de etapa a barra pula e mostra o aviso daquela etapa
 * (o mesmo texto do push que vai para o celular quando o app está instalado).
 */
export function ActiveOrderBar() {
  const { session } = useSession();
  const uid = session?.user.id ?? null;
  const { city } = useCity();
  const cityId = city?.id ?? null;
  const [ride, setRide] = useState<Ride | null>(null);
  const { cart, count } = useCart();
  const cartVisible = !!cart && count > 0;
  const [order, setOrder] = useState<Active | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [bump] = useState(() => new Animated.Value(0));
  const last = useRef<string | null>(null);

  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!uid || !cityId) return;
    let active = true;
    // Encomenda ou corrida em andamento também aparece aqui: quem saiu da tela volta com um toque
    void supabase.rpc("my_rides")
      .then(({ data }) => { if (active) setRide(((data ?? []) as unknown as Ride[]).find((r) => r.city_id === cityId && rideActive(r.status)) ?? null); });
    supabase.from("orders").select("id, number, status, type, created_at, stores(name)")
      .eq("customer_id", uid).eq("city_id", cityId).order("created_at", { ascending: false }).limit(5)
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
  }, [uid, cityId, version, bump]);

  // Ao vivo: qualquer mudança nos pedidos do cliente recarrega; com pedido em andamento e 4G fraco,
  // confere também a cada 30 s.
  const hasOrder = !!order || !!ride;
  useEffect(() => {
    if (!uid) return;
    const reload = () => setVersion((v) => v + 1);
    const stop = listenLive(supabase, liveTopic.customer(uid), reload);
    const timer = hasOrder ? setInterval(reload, 30_000) : null;
    return () => { if (timer) clearInterval(timer); stop(); };
  }, [uid, hasOrder]);

  if (!uid || (!order && !ride)) return null;
  // Com os dois em andamento, mostra o mais novo
  const showRide = !!ride && (!order || ride.created_at > order.created_at);
  const scale = bump.interpolate({ inputRange: [0, 1], outputRange: [1, 1.05] });
  const what = showRide ? (ride.kind === "moto" ? "Mototáxi" : "Encomenda") : "Pedido";
  const label = showRide ? rideStatusLabel(ride.status, ride.kind, ride.arrived) : notice ?? ORDER_STATUS_LABEL[order!.status];
  const number = showRide ? ride.number : order!.number;
  const store = showRide ? null : order!.stores?.name;
  return (
    <View style={[s.wrap, { bottom: cartVisible ? 84 : 16 }]} pointerEvents="box-none">
      <Animated.View style={{ transform: [{ scale }] }}>
        <Pressable onPress={() => router.push(showRide ? `/encomenda/${ride.id}` : `/pedido/${order!.id}`)} accessibilityRole="button"
          accessibilityLabel={`${what} ${number}: ${label}. Abrir acompanhamento`}
          style={({ pressed }) => [s.bar, pressed && { opacity: 0.92 }]}>
          <View style={s.dot}><Ionicons name={showRide ? (ride.kind === "moto" ? "bicycle" : "cube") : order!.status === "coletado" ? "bicycle" : "bag-handle"} size={18} color={theme.onColor} /></View>
          <View style={{ flex: 1 }}>
            <T v="small" style={{ color: "rgba(255,255,255,0.75)" }} lines={1}>{`${what} #${number}${store ? ` · ${store}` : ""}`}</T>
            <T v="title" style={{ color: theme.onColor }} lines={2}>{label}</T>
          </View>
          <Ionicons name="chevron-forward" size={18} color={theme.onColor} />
        </Pressable>
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: "absolute", left: 16, right: 16 },
  bar: {
    backgroundColor: theme.dark ? theme.inkSoft : theme.ink, borderRadius: radius.lg, minHeight: 58, paddingHorizontal: 14, paddingVertical: 10,
    flexDirection: "row", alignItems: "center", gap: 12,
    shadowColor: theme.shadow, shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 6,
  },
  dot: { width: 34, height: 34, borderRadius: radius.pill, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
});
