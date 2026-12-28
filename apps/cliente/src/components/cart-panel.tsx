import { formatBRL } from "@app/shared";
import { Image } from "expo-image";
import { router } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useCart } from "../lib/cart";
import { theme, font, fonts, radius } from "../theme";
import { Button, Icon, T } from "./ui";

/**
 * Sacola sempre aberta ao lado do cardápio, no computador (como nos sites de delivery grandes).
 * Mostra os itens desta loja, deixa mudar a quantidade e leva para a sacola completa, que confere o mínimo e segue para o pagamento.
 */
export function CartPanel({ storeId, storeName, minOrderCents = 0 }: { storeId: string; storeName: string; minOrderCents?: number }) {
  const { cart, subtotalCents, setQuantity, remove } = useCart();
  const mine = cart && cart.storeId === storeId ? cart : null;
  const other = cart && cart.storeId !== storeId && cart.items.length > 0 ? cart : null;

  return (
    <View style={s.panel} accessibilityLabel="Sua sacola">
      <View style={s.head}>
        <Icon name="bag-handle" size={18} color={theme.accent} />
        <T v="h2" style={{ fontSize: font.lg, flex: 1 }}>Sua sacola</T>
      </View>
      {!mine || mine.items.length === 0 ? (
        <View style={s.empty}>
          <Icon name="bag-outline" size={34} color={theme.control} />
          <T v="title" style={{ textAlign: "center" }}>Sua sacola está vazia</T>
          <T v="small" style={{ textAlign: "center" }}>
            {other ? `Você tem itens de ${other.storeName.replace(/\s*\(teste\)$/, "")}. Ao escolher um produto daqui, a sacola troca de loja.` : `Escolha os produtos de ${storeName} no cardápio ao lado.`}
          </T>
          {other ? <Pressable onPress={() => router.push("/sacola")}><T v="accent">Ver a sacola de {other.storeName.replace(/\s*\(teste\)$/, "")}</T></Pressable> : null}
        </View>
      ) : (
        <>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 2 }}>
            {mine.items.map((i) => (
              <View key={i.key} style={s.item}>
                {i.photoUrl ? <Image source={i.photoUrl} style={s.photo} contentFit="cover" /> : null}
                <View style={{ flex: 1, gap: 2 }}>
                  <T v="title" style={{ fontSize: font.md }} lines={2}>{i.name}</T>
                  {i.optionsText ? <T v="small" lines={2}>{i.optionsText}</T> : null}
                  <T v="price" style={{ fontSize: font.md }}>{formatBRL(i.unitCents * i.quantity)}</T>
                </View>
                <View style={s.qty}>
                  <Pressable onPress={() => (i.quantity > 1 ? setQuantity(i.key, i.quantity - 1) : remove(i.key))} style={s.qtyBtn}
                    accessibilityRole="button" accessibilityLabel={i.quantity > 1 ? `Tirar um ${i.name}` : `Remover ${i.name}`}>
                    <Icon name={i.quantity > 1 ? "remove" : "trash-outline"} size={15} color={theme.accent} />
                  </Pressable>
                  <T v="title" style={{ minWidth: 18, textAlign: "center", fontSize: font.md }}>{i.quantity}</T>
                  <Pressable onPress={() => setQuantity(i.key, i.quantity + 1)} style={s.qtyBtn} accessibilityRole="button" accessibilityLabel={`Mais um ${i.name}`}>
                    <Icon name="add" size={15} color={theme.accent} />
                  </Pressable>
                </View>
              </View>
            ))}
          </ScrollView>
          <View style={s.foot}>
            <View style={s.row}><T v="muted">Subtotal</T><T v="title">{formatBRL(subtotalCents)}</T></View>
            {subtotalCents < minOrderCents
              ? <T v="small" style={{ color: theme.accentText, fontFamily: fonts.bold }}>Faltam {formatBRL(minOrderCents - subtotalCents)} para o pedido mínimo de {formatBRL(minOrderCents)}</T>
              : <T v="small">Entrega e descontos aparecem no pagamento.</T>}
            <Button label="Revisar e pagar" onPress={() => router.push("/sacola")} />
          </View>
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  panel: { flex: 1, backgroundColor: theme.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: theme.line, overflow: "hidden" },
  head: { flexDirection: "row", alignItems: "center", gap: 8, padding: 16, borderBottomWidth: 1, borderBottomColor: theme.line },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8, padding: 24 },
  item: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: theme.line },
  photo: { width: 48, height: 48, borderRadius: radius.sm },
  qty: { flexDirection: "row", alignItems: "center", gap: 4, borderWidth: 1, borderColor: theme.border, borderRadius: radius.pill, padding: 2 },
  qtyBtn: { width: 30, height: 30, borderRadius: radius.pill, alignItems: "center", justifyContent: "center" },
  foot: { padding: 16, gap: 10, borderTopWidth: 1, borderTopColor: theme.line },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
});
