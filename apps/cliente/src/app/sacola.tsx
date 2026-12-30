import { formatBRL, pickBagSuggestions, priceItem, formatGrams, isValidWeight, weightPriceCents } from "@app/shared";
import { Image } from "../components/photo";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Animated, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { HScroll } from "../components/hscroll";
import { Button, Icon, T, ScreenHeader } from "../components/ui";
import { useCart } from "../lib/cart";
import { draftToCart } from "../lib/cart-draft";
import { setActiveGroup, useActiveGroup } from "../lib/group";
import { useSession } from "../lib/session";
import { GROUPS_SELECT, toMenuGroups } from "../lib/menu";
import { supabase } from "../lib/supabase";
import { theme, font, radius } from "../theme";

/** Sacola (início do protótipo 1-app-cliente/Checkout). O passo seguinte é checkout.tsx. */
export default function Sacola() {
  const { cart, subtotalCents, add, setQuantity, remove, clear } = useCart();
  const { session, loading: sessionLoading } = useSession();
  const { aviso, rascunho } = useLocalSearchParams<{ aviso?: string; rascunho?: string }>();
  const [draftResult, setDraftNotice] = useState<string | null>(null);
  const needLogin = !!rascunho && !session && !sessionLoading;
  const draftNotice = needLogin ? "Para abrir a sacola montada no WhatsApp, entre na sua conta com o mesmo celular." : draftResult;
  const [minOrder, setMinOrder] = useState(0);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState(false);
  // Altura real do rodapé (muda com aviso de login, pedido mínimo e grupo): a lista termina acima dele
  const [footH, setFootH] = useState(220);
  const [menu, setMenu] = useState<{ id: string; name: string; priceCents: number; photoUrl: string | null }[]>([]);
  const storeId = cart?.storeId;
  // Pedido em grupo: nesta loja, os itens vão para o grupo (quem abriu é que paga)
  const activeGroup = useActiveGroup();
  const group = activeGroup && activeGroup.storeId === storeId ? activeGroup : null;
  const [sending, setSending] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);
  const sendToGroup = async () => {
    if (!cart || !group) return;
    setSending(true);
    setGroupError(null);
    const { error } = await supabase.rpc("group_order_add", {
      grp: group.id,
      items: cart.items.map((i) => ({ product_id: i.productId, quantity: i.quantity, selection: i.selection, notes: i.notes, ...(i.grams ? { grams: i.grams } : {}) })),
    });
    setSending(false);
    if (error) {
      // grupo fechado ou cancelado: a sacola volta a ser um pedido comum
      if (/fechado|não existe/.test(error.message)) setActiveGroup(null);
      return setGroupError(error.message);
    }
    clear();
    router.replace({ pathname: "/grupo/[id]", params: { id: group.id } });
  };

  // Link do WhatsApp (?rascunho=...): a sacola montada pela assistente entra aqui, com o preço de agora
  useEffect(() => {
    if (!rascunho || sessionLoading) return;
    if (!session) return;
    let active = true;
    void draftToCart(rascunho, clear, add).then((r) => {
      if (!active) return;
      setDraftNotice(r.notice);
      if (r.ok) router.setParams({ rascunho: "" });
    });
    return () => { active = false; };
    // só quando o link ou o login mudam: "add" muda a cada item e repetiria a carga
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rascunho, session?.user.id, sessionLoading]);

  // Itens simples da mesma loja para completar o pedido; o toque abre o produto, onde a pessoa escolhe as opções
  useEffect(() => {
    if (!storeId) return;
    let active = true;
    void supabase.from("products").select("id, name, price_cents, photo_url, sold_out_until, stock, weight_step_grams")
      .eq("store_id", storeId).eq("active", true).gt("price_cents", 0).limit(200).then(({ data }) => {
        if (!active) return;
        const now = Date.now();
        setMenu((data ?? [])
          .filter((p) => p.weight_step_grams == null && (p.stock == null || p.stock > 0)
            && (!p.sold_out_until || new Date(p.sold_out_until).getTime() < now))
          .map((p) => ({ id: p.id, name: p.name, priceCents: p.price_cents, photoUrl: p.photo_url })));
      });
    return () => { active = false; };
  }, [storeId]);

  // Confere preços e disponibilidade de novo: o cardápio pode ter mudado desde que o item entrou na sacola.
  useEffect(() => {
    if (!cart) return;
    let active = true;
    (async () => {
      const ids = [...new Set(cart.items.map((i) => i.productId))];
      const [{ data: products }, { data: store }] = await Promise.all([
        supabase.from("products").select(`id, price_cents, active, sold_out_until, stock, weight_step_grams, weight_min_grams, ${GROUPS_SELECT}`).in("id", ids),
        supabase.from("stores").select("min_order_cents").eq("id", cart.storeId).maybeSingle(),
      ]);
      if (!active) return;
      setMinOrder(store?.min_order_cents ?? 0);
      const found: Record<string, string> = {};
      for (const item of cart.items) {
        const p = products?.find((x) => x.id === item.productId);
        if (!p || !p.active) { found[item.key] = "Não está mais no cardápio"; continue; }
        if ((p.sold_out_until && new Date(p.sold_out_until) > new Date()) || p.stock === 0) { found[item.key] = "Esgotado hoje"; continue; }
        // Produto por peso: o preço base é o do peso escolhido
        const byWeight = p.weight_step_grams != null;
        if (byWeight !== Boolean(item.grams) || (byWeight && !isValidWeight(item.grams!, p.weight_step_grams!, p.weight_min_grams))) {
          found[item.key] = "A forma de venda mudou: remova e adicione de novo";
          continue;
        }
        if (p.stock != null && p.stock < item.quantity * (item.grams ?? 1)) { found[item.key] = byWeight ? `Só restam ${formatGrams(p.stock)}` : `Só restam ${p.stock}`; continue; }
        const base = byWeight ? weightPriceCents(p.price_cents, item.grams!) : p.price_cents;
        const r = priceItem({ priceCents: base, groups: toMenuGroups(p.option_groups) }, item.selection, item.quantity);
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
        <View style={s.empty}>
          <View style={s.emptyIcon}><Icon name="bag-handle-outline" size={44} color={theme.accent} /></View>
          <T v="h2">{draftNotice ? "Sacola do WhatsApp" : "Sua sacola está vazia"}</T>
          <T v="muted" style={{ textAlign: "center" }}>{draftNotice ?? "Escolha uma loja e adicione o que der vontade."}</T>
          {needLogin
            ? <Button label="Entrar" onPress={() => router.push({ pathname: "/entrar", params: { next: "/sacola" } })} style={{ alignSelf: "stretch", marginTop: 8 }} />
            : <Button label="Ver lojas" onPress={() => router.replace("/")} style={{ alignSelf: "stretch", marginTop: 8 }} />}
        </View>
      </SafeAreaView>
    );
  }

  const blocked = Object.keys(problems).length > 0;
  const belowMin = subtotalCents < minOrder;
  const suggestions = pickBagSuggestions(menu, new Set(cart.items.map((i) => i.productId)), group ? 0 : minOrder - subtotalCents);

  return (
    <SafeAreaView style={s.screen}>
      <Header storeName={cart.storeName} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: footH + 16 }}>
        {draftNotice ?? aviso ? <View style={s.notice}><T v="body">{draftNotice ?? aviso}</T></View> : null}
        {cart.items.map((i) => (
          <View key={i.key} style={s.item}>
            {i.photoUrl ? <Image source={i.photoUrl} style={s.photo} /> : <View style={[s.photo, s.noPhoto]}><Icon name="fast-food-outline" size={28} color={theme.tintIcon} /></View>}
            <View style={{ flex: 1, gap: 2 }}>
              <T v="title" lines={2}>{i.name}</T>
              {i.optionsText ? <T v="small">{i.optionsText}</T> : null}
              {i.notes ? <T v="small">Obs.: {i.notes}</T> : null}
              <T v="price" style={{ fontSize: font.base, marginTop: 2 }}>{formatBRL(i.unitCents * i.quantity)}</T>
              {problems[i.key] && <T v="accent" style={{ fontSize: font.xs }}>{problems[i.key]}</T>}
            </View>
            <View style={s.qty}>
              <Pressable onPress={() => setQuantity(i.key, i.quantity - 1)} style={s.qtyBtn} accessibilityLabel={i.quantity === 1 ? "Tirar da sacola" : "Diminuir"}>
                <Icon name={i.quantity === 1 ? "trash-outline" : "remove"} size={18} color={theme.accent} />
              </Pressable>
              <T v="title" style={{ minWidth: 18, textAlign: "center" }}>{i.quantity}</T>
              <Pressable onPress={() => setQuantity(i.key, i.quantity + 1)} style={s.qtyBtn} accessibilityLabel="Aumentar"><Icon name="add" size={18} color={theme.accent} /></Pressable>
            </View>
          </View>
        ))}
        <Pressable onPress={() => router.replace({ pathname: "/loja/[id]", params: { id: cart.storeId } })} style={s.more} accessibilityRole="button">
          <Icon name="add-circle" size={22} color={theme.accent} />
          <T v="accent" style={{ flex: 1 }}>Adicionar mais itens</T>
          <Icon name="chevron-forward" size={18} color={theme.accent} />
        </Pressable>
        {suggestions.length > 0 ? (
          <View style={{ gap: 8, marginTop: 6 }}>
            <T v="title">{belowMin && !group ? `Falta pouco: complete com ${formatBRL(minOrder - subtotalCents)}` : "Que tal levar também?"}</T>
            <HScroll contentContainerStyle={{ gap: 10, paddingRight: 16 }}>
              {suggestions.map((p) => (
                <Pressable key={p.id} style={s.sug} accessibilityRole="button" accessibilityLabel={`Ver ${p.name}, ${formatBRL(p.priceCents)}`}
                  onPress={() => router.push({ pathname: "/produto/[id]", params: { id: p.id } })}>
                  {p.photoUrl ? <Image source={p.photoUrl} style={s.sugPhoto} /> : <View style={[s.sugPhoto, s.noPhoto]}><Icon name="fast-food-outline" size={26} color={theme.tintIcon} /></View>}
                  <T v="small" lines={2} style={{ color: theme.text, minHeight: 32 }}>{p.name}</T>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <T v="price" style={{ fontSize: font.md }}>{formatBRL(p.priceCents)}</T>
                    <View style={s.sugAdd}><Icon name="add" size={16} color={theme.onColor} /></View>
                  </View>
                </Pressable>
              ))}
            </HScroll>
          </View>
        ) : null}
        <Pressable onPress={clear} style={{ alignSelf: "center", padding: 8 }} accessibilityRole="button"><T v="small" style={{ textDecorationLine: "underline" }}>Esvaziar sacola</T></Pressable>
        {Object.entries(problems).length > 0 && (
          <Pressable onPress={() => Object.keys(problems).forEach(remove)}><T v="accent">Remover itens com problema</T></Pressable>
        )}
      </ScrollView>
      <SafeAreaView edges={["bottom"]} style={s.footer} onLayout={(e) => setFootH(e.nativeEvent.layout.height)}>
        <View style={s.line}><T v="muted">Produtos</T><T v="price" style={{ fontSize: font.lg }}>{formatBRL(subtotalCents)}</T></View>
        {minOrder > 0 && !group && <MinOrderBar subtotal={subtotalCents} min={minOrder} />}
        {!group ? <T v="small">Taxa de entrega, cupom e pagamento aparecem no próximo passo.</T> : null}
        {!session ? <T v="small">Para pagar, entre com seu celular. A sacola fica guardada.</T> : null}
        {group ? (
          <>
            <T v="small">{group.isHost ? "Seus itens entram no pedido em grupo. Você paga tudo quando fechar o grupo." : `Seus itens entram no pedido em grupo. ${group.hostName} paga o pedido inteiro.`}</T>
            {groupError ? <T v="accent" style={{ fontSize: font.sm }}>{groupError}</T> : null}
            <Button label="Mandar para o pedido em grupo" disabled={!checked || blocked} busy={sending} onPress={() => void sendToGroup()} />
            <Pressable onPress={() => setActiveGroup(null)} accessibilityRole="button" style={{ alignSelf: "center", padding: 6 }}>
              <T v="small" style={{ textDecorationLine: "underline" }}>Sair do grupo e pedir só para mim</T>
            </Pressable>
          </>
        ) : (
          <Button label="Continuar para pagamento" disabled={!checked || blocked || belowMin}
            onPress={() => (session ? router.push("/checkout") : router.push({ pathname: "/entrar", params: { next: "/checkout" } }))} />
        )}
      </SafeAreaView>
    </SafeAreaView>
  );
}

/** Barra que enche até o pedido mínimo da loja: o cliente vê quanto falta, e ela fica verde quando chega. */
function MinOrderBar({ subtotal, min }: { subtotal: number; min: number }) {
  const pct = Math.min(1, subtotal / min);
  const [w] = useState(() => new Animated.Value(pct));
  useEffect(() => {
    Animated.spring(w, { toValue: pct, useNativeDriver: false, friction: 8 }).start();
  }, [pct, w]);
  const done = pct >= 1;
  return (
    <View style={{ gap: 6 }} accessibilityLabel={done ? "Pedido mínimo atingido" : `Faltam ${formatBRL(min - subtotal)} para o pedido mínimo`}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Icon name={done ? "checkmark-circle" : "information-circle"} size={16} color={done ? theme.success : theme.accent} />
        <T v="title" style={{ fontSize: font.sm, color: done ? theme.success : theme.text }}>
          {done ? "Pedido mínimo atingido" : `Faltam ${formatBRL(min - subtotal)} para o pedido mínimo de ${formatBRL(min)}`}
        </T>
      </View>
      <View style={s.track}>
        <Animated.View style={[s.fill, { backgroundColor: done ? theme.successStrong : theme.accent, width: w.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }) }]} />
      </View>
    </View>
  );
}

function Header({ storeName }: { storeName?: string }) {
  return (
    <ScreenHeader title="Sacola" subtitle={storeName} close />
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  item: { flexDirection: "row", gap: 12, backgroundColor: theme.surface, borderRadius: radius.lg, padding: 12, alignItems: "center" },
  photo: { width: 76, height: 76, borderRadius: radius.md },
  qty: { flexDirection: "row", alignItems: "center", gap: 2, backgroundColor: theme.tint, borderRadius: radius.pill, height: 40, alignSelf: "flex-end" },
  qtyBtn: { width: 38, height: 40, alignItems: "center", justifyContent: "center" },
  sug: { width: 132, backgroundColor: theme.surface, borderRadius: radius.lg, padding: 8, gap: 6, borderWidth: 1, borderColor: theme.line },
  sugPhoto: { width: 116, height: 84, borderRadius: radius.md },
  sugAdd: { width: 26, height: 26, borderRadius: radius.pill, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
  noPhoto: { backgroundColor: theme.tintStrong, alignItems: "center", justifyContent: "center" },
  more: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14 },
  track: { height: 8, borderRadius: radius.pill, backgroundColor: theme.line, overflow: "hidden" },
  fill: { height: 8, borderRadius: radius.pill },
  empty: { alignItems: "center", gap: 8, padding: 32, paddingTop: 80 },
  emptyIcon: { width: 96, height: 96, borderRadius: radius.pill, backgroundColor: theme.tintStrong, alignItems: "center", justifyContent: "center", marginBottom: 8 },
  footer: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: theme.surface, padding: 16, gap: 10, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
    shadowColor: theme.shadow, shadowOpacity: 0.08, shadowRadius: 16, shadowOffset: { width: 0, height: -4 }, elevation: 8 },
  notice: { backgroundColor: theme.warnSoft, borderRadius: radius.md, padding: 12 },
  line: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
});
