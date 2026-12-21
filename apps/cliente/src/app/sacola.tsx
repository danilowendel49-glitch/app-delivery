import { formatBRL, priceItem } from "@app/shared";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Icon, Placeholder, T } from "../components/ui";
import { useCart } from "../lib/cart";
import { useSession } from "../lib/session";
import { GROUPS_SELECT, toMenuGroups } from "../lib/menu";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";

/** Sacola (início do protótipo 1-app-cliente/Checkout). O passo seguinte é checkout.tsx. */
export default function Sacola() {
  const { cart, subtotalCents, setQuantity, remove, clear } = useCart();
  const { session } = useSession();
  const { aviso } = useLocalSearchParams<{ aviso?: string }>();
  const [minOrder, setMinOrder] = useState(0);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState(false);

  // Confere preços e disponibilidade de novo: o cardápio pode ter mudado desde que o item entrou na sacola.
  useEffect(() => {
    if (!cart) return;
    let active = true;
    (async () => {
      const ids = [...new Set(cart.items.map((i) => i.productId))];
      const [{ data: products }, { data: store }] = await Promise.all([
        supabase.from("products").select(`id, price_cents, active, sold_out_until, stock, ${GROUPS_SELECT}`).in("id", ids),
        supabase.from("stores").select("min_order_cents").eq("id", cart.storeId).maybeSingle(),
      ]);
      if (!active) return;
      setMinOrder(store?.min_order_cents ?? 0);
      const found: Record<string, string> = {};
      for (const item of cart.items) {
        const p = products?.find((x) => x.id === item.productId);
        if (!p || !p.active) { found[item.key] = "Não está mais no cardápio"; continue; }
        if ((p.sold_out_until && new Date(p.sold_out_until) > new Date()) || p.stock === 0) { found[item.key] = "Esgotado hoje"; continue; }
        const r = priceItem({ priceCents: p.price_cents, groups: toMenuGroups(p.option_groups) }, item.selection, item.quantity);
        if (r.errors.length) found[item.key] = "Opções mudaram: remova e adicione de novo";
        else if (r.unitCents !== item.unitCents) found[item.key] = `Preço mudou para ${formatBRL(r.unitCents)}: remova e adicione de novo`;
      }
      setProblems(found);
      setChecked(true);
    })();
    return () => {
      active = false;
    };
  }, [cart]);

  if (!cart) {
    return (
      <SafeAreaView style={s.screen}>
        <Header />
        <View style={{ padding: 20, gap: 12 }}>
          <T v="h2">Sua sacola está vazia</T>
          <Button label="Ver lojas" onPress={() => router.replace("/")} />
        </View>
      </SafeAreaView>
    );
  }

  const blocked = Object.keys(problems).length > 0;
  const belowMin = subtotalCents < minOrder;

  return (
    <SafeAreaView style={s.screen}>
      <Header storeName={cart.storeName} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 180 }}>
        {aviso ? <View style={s.notice}><T v="body">{aviso}</T></View> : null}
        {cart.items.map((i) => (
          <View key={i.key} style={s.item}>
            {i.photoUrl ? <Image source={i.photoUrl} style={s.photo} /> : <Placeholder label="Foto" style={s.photo} />}
            <View style={{ flex: 1, gap: 2 }}>
              <T v="title">{i.name}</T>
              {i.optionsText ? <T v="small">{i.optionsText}</T> : null}
              {i.notes ? <T v="small">Obs.: {i.notes}</T> : null}
              <T v="price">{formatBRL(i.unitCents * i.quantity)}</T>
              {problems[i.key] && <T v="accent" style={{ fontSize: 12 }}>{problems[i.key]}</T>}
            </View>
            <View style={s.qty}>
              <Pressable onPress={() => setQuantity(i.key, i.quantity - 1)} style={s.qtyBtn} accessibilityLabel="Diminuir">
                {i.quantity === 1 ? <Icon name="trash-outline" size={16} /> : <T v="title">−</T>}
              </Pressable>
              <T v="title">{i.quantity}</T>
              <Pressable onPress={() => setQuantity(i.key, i.quantity + 1)} style={s.qtyBtn} accessibilityLabel="Aumentar"><T v="title">+</T></Pressable>
            </View>
          </View>
        ))}
        <Pressable onPress={() => router.replace({ pathname: "/loja/[id]", params: { id: cart.storeId } })}>
          <T v="accent">+ Adicionar mais itens</T>
        </Pressable>
        <Pressable onPress={clear}><T v="small">Limpar sacola</T></Pressable>
        {Object.entries(problems).length > 0 && (
          <Pressable onPress={() => Object.keys(problems).forEach(remove)}><T v="accent">Remover itens com problema</T></Pressable>
        )}
      </ScrollView>
      <SafeAreaView edges={["bottom"]} style={s.footer}>
        <View style={s.line}><T v="muted">Produtos</T><T v="title">{formatBRL(subtotalCents)}</T></View>
        <T v="small">Taxa de entrega, cupom e pagamento aparecem no próximo passo.</T>
        {belowMin && <T v="accent">Pedido mínimo da loja: {formatBRL(minOrder)}. Faltam {formatBRL(minOrder - subtotalCents)}.</T>}
        {!session ? <T v="small">Para pagar, entre com seu celular. A sacola fica guardada.</T> : null}
        <Button label="Continuar para pagamento" disabled={!checked || blocked || belowMin}
          onPress={() => (session ? router.push("/checkout") : router.push({ pathname: "/entrar", params: { next: "/checkout" } }))} />
      </SafeAreaView>
    </SafeAreaView>
  );
}

function Header({ storeName }: { storeName?: string }) {
  return (
    <View style={s.header}>
      <Pressable onPress={() => router.back()} accessibilityLabel="Fechar"><Icon name="close" /></Pressable>
      <View style={{ flex: 1 }}>
        <T v="h2">Sacola</T>
        {storeName ? <T v="small">{storeName}</T> : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: theme.surface },
  item: { flexDirection: "row", gap: 12, backgroundColor: theme.surface, borderRadius: 16, padding: 12, alignItems: "center" },
  photo: { width: 56, height: 56, borderRadius: 12 },
  qty: { flexDirection: "row", alignItems: "center", gap: 4, borderWidth: 1, borderColor: theme.border, borderRadius: 12, height: 40 },
  qtyBtn: { width: 34, height: 38, alignItems: "center", justifyContent: "center" },
  footer: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: theme.surface, padding: 16, gap: 8, borderTopWidth: 1, borderTopColor: theme.border },
  notice: { backgroundColor: "#FFF4DB", borderRadius: 14, padding: 12 },
  line: { flexDirection: "row", justifyContent: "space-between" },
});
