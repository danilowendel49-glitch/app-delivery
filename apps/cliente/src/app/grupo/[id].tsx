// Pedido em grupo: quem abriu manda o link, cada pessoa escolhe os próprios itens e quem abriu paga tudo.
import * as Clipboard from "expo-clipboard";
import * as Linking from "expo-linking";
import { formatBRL } from "@app/shared";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { Platform, Pressable, ScrollView, Share, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Icon, Loading, LoginPrompt, ScreenHeader, T } from "../../components/ui";
import { useCart } from "../../lib/cart";
import { setActiveGroup } from "../../lib/group";
import { useSession } from "../../lib/session";
import { supabase } from "../../lib/supabase";
import { theme, font, radius } from "../../theme";

type Line = {
  id: number; product_id: string; name: string; photo_url: string | null; quantity: number; unit_cents: number; total_cents: number;
  options_text: string; selection: Record<string, string[]>; notes: string | null; grams: number | null; available: boolean;
};
type Person = { name: string; me: boolean; host: boolean; items: Line[]; total_cents: number };
type Group = {
  id: string; status: "aberto" | "fechado" | "cancelado" | "vencido"; is_host: boolean; host_name: string;
  store: { id: string; name: string; city_id: string; open: boolean; active: boolean; min_order_cents: number };
  people: Person[]; subtotal_cents: number;
};
const clean = (name: string) => name.replace(/\s*\(teste\)$/, "");

export default function Grupo() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session, loading } = useSession();
  const { clear, add } = useCart();
  const [g, setG] = useState<Group | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const load = useCallback(async () => {
    if (!session || !id) return;
    const { data, error: err } = await supabase.rpc("group_order_view", { grp: id });
    if (err) return setError(err.message);
    setError(null);
    setG(data as unknown as Group);
  }, [session, id]);
  // Enquanto a tela está aberta, atualiza sozinha: os itens dos outros aparecem sem precisar puxar
  useFocusEffect(useCallback(() => {
    void load();
    const t = setInterval(() => void load(), 6000);
    return () => clearInterval(t);
  }, [load]));

  if (loading) return <SafeAreaView style={s.screen}><Loading /></SafeAreaView>;
  if (!session) {
    return (
      <SafeAreaView style={s.screen}>
        <ScreenHeader title="Pedido em grupo" />
        <LoginPrompt icon="people-outline" title="Você foi chamado para um pedido em grupo" next={`/grupo/${id}`}
          text="Entre com seu celular para escolher seus itens. Quem abriu o grupo paga o pedido inteiro." />
      </SafeAreaView>
    );
  }
  if (error) {
    return (
      <SafeAreaView style={s.screen}>
        <ScreenHeader title="Pedido em grupo" />
        <View style={s.center}><Icon name="alert-circle-outline" size={44} color={theme.accent} /><T v="title" style={{ textAlign: "center" }}>{error}</T>
          <Button label="Ver lojas" onPress={() => router.replace("/")} style={{ alignSelf: "stretch" }} /></View>
      </SafeAreaView>
    );
  }
  if (!g) return <SafeAreaView style={s.screen}><Loading /></SafeAreaView>;

  const link = Linking.createURL(`/grupo/${g.id}`);
  const open = g.status === "aberto";
  const store = clean(g.store.name);
  const total = g.people.reduce((a, p) => a + p.items.length, 0);

  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(true);
    const { error: err } = await fn();
    setBusy(false);
    if (err) setError(err.message); else void load();
    return !err;
  };
  const share = async () => {
    const message = `Vamos pedir juntos na ${store}? Escolha o seu por este link, eu pago o pedido: ${link}`;
    if (Platform.OS === "web") {
      await Clipboard.setStringAsync(message);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } else await Share.share({ message });
  };
  const choose = () => {
    setActiveGroup({ id: g.id, storeId: g.store.id, hostName: g.host_name, isHost: g.is_host });
    router.push({ pathname: "/loja/[id]", params: { id: g.store.id } });
  };
  // Quem abriu fecha o grupo e leva tudo para a própria sacola; daí em diante é um pedido comum
  const pay = async () => {
    if (open && !(await run(() => supabase.rpc("group_order_set", { grp: g.id, action: "fechar" })))) return;
    clear();
    g.people.forEach((p) => p.items.filter((i) => i.available).forEach((i) => {
      add({ id: g.store.id, name: g.store.name, cityId: g.store.city_id }, {
        productId: i.product_id, name: i.name, photoUrl: i.photo_url, quantity: i.quantity, selection: i.selection,
        optionsText: i.options_text, unitCents: i.unit_cents, notes: [`Para ${p.name}`, i.notes].filter(Boolean).join(": ").slice(0, 140),
        ...(i.grams ? { grams: i.grams } : {}),
      }, true);
    }));
    setActiveGroup(null);
    router.push({ pathname: "/sacola", params: { aviso: "Sacola do pedido em grupo. O nome de cada pessoa vai na observação do item, para a loja separar." } });
  };

  return (
    <SafeAreaView style={s.screen}>
      <ScreenHeader title="Pedido em grupo" subtitle={store} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 200 }}>
        <View style={s.card}>
          <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
            <View style={s.badge}><Icon name="people" size={22} color={theme.accent} /></View>
            <View style={{ flex: 1, gap: 2 }}>
              <T v="title">{g.is_host ? "Você abriu este grupo" : `Grupo de ${g.host_name}`}</T>
              <T v="small">{g.status === "aberto" ? (g.is_host ? "Mande o link. Cada um escolhe o seu e você paga tudo no final." : `Escolha o seu. ${g.host_name} paga o pedido inteiro.`)
                : g.status === "fechado" ? (g.is_host ? "Grupo fechado. Falta você pagar." : `${g.host_name} fechou o grupo e vai pagar o pedido.`)
                : g.status === "cancelado" ? "Este grupo foi cancelado." : "Este grupo venceu. Abra outro na loja."}</T>
            </View>
          </View>
          {open && g.is_host ? <Button secondary label={copied ? "Convite copiado" : Platform.OS === "web" ? "Copiar o convite" : "Convidar pelo WhatsApp"} onPress={() => void share()} /> : null}
          {open && !g.store.open ? <T v="small" style={{ color: theme.accentText }}>A loja está fechada agora. Dá para ir escolhendo.</T> : null}
        </View>

        {g.people.map((p, n) => (
          <View key={n} style={s.card}>
            <View style={s.line}>
              <T v="title">{p.me ? `${p.name} (você)` : p.name}{p.host ? " · paga o pedido" : ""}</T>
              {p.total_cents > 0 ? <T v="title">{formatBRL(p.total_cents)}</T> : null}
            </View>
            {p.items.length === 0 ? <T v="small">Ainda não escolheu.</T> : p.items.map((i) => (
              <View key={i.id} style={s.item}>
                <View style={{ flex: 1, gap: 1 }}>
                  <T v="body" style={!i.available ? { textDecorationLine: "line-through", color: theme.muted } : undefined}>{i.quantity}x {i.name}</T>
                  {i.options_text ? <T v="small">{i.options_text}</T> : null}
                  {i.notes ? <T v="small">Obs.: {i.notes}</T> : null}
                  {!i.available ? <T v="small" style={{ color: theme.accentText }}>Não está mais disponível; fica de fora.</T> : null}
                </View>
                {i.available ? <T v="small">{formatBRL(i.total_cents)}</T> : null}
                {open && (p.me || g.is_host) ? (
                  <Pressable onPress={() => void run(() => supabase.rpc("group_order_remove", { item_id: i.id }))} hitSlop={8}
                    accessibilityRole="button" accessibilityLabel={`Tirar ${i.name}`} style={s.remove}>
                    <Icon name="trash-outline" size={18} color={theme.muted} />
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
        ))}

        {g.is_host && (open || g.status === "fechado") ? (
          confirmCancel ? (
            <View style={s.card}>
              <T v="title">Cancelar o grupo?</T>
              <T v="small">Os itens de todos são apagados e o link para de funcionar.</T>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Button secondary label="Voltar" onPress={() => setConfirmCancel(false)} style={{ flex: 1 }} />
                <Button label="Cancelar grupo" busy={busy} style={{ flex: 1 }}
                  onPress={() => void run(() => supabase.rpc("group_order_set", { grp: g.id, action: "cancelar" })).then((ok) => { if (ok) { setActiveGroup(null); setConfirmCancel(false); } })} />
              </View>
            </View>
          ) : (
            <Pressable onPress={() => setConfirmCancel(true)} accessibilityRole="button" style={{ alignSelf: "center", padding: 10 }}>
              <T v="small" style={{ textDecorationLine: "underline" }}>Cancelar o grupo</T>
            </Pressable>
          )
        ) : null}
      </ScrollView>

      {open || (g.status === "fechado" && g.is_host) ? (
        <SafeAreaView edges={["bottom"]} style={s.footer}>
          <View style={s.line}><T v="muted">Produtos de todos</T><T v="price" style={{ fontSize: font.lg }}>{formatBRL(g.subtotal_cents)}</T></View>
          {g.is_host && g.store.min_order_cents > g.subtotal_cents && total > 0
            ? <T v="small">Faltam {formatBRL(g.store.min_order_cents - g.subtotal_cents)} para o pedido mínimo da loja.</T> : null}
          {open ? <Button secondary={g.is_host && total > 0} label={g.people.some((p) => p.me && p.items.length) ? "Escolher mais itens" : "Escolher meus itens"} onPress={choose} /> : null}
          {g.is_host ? (
            <>
              <Button label={open ? "Fechar o grupo e ir para o pagamento" : "Ir para o pagamento"} disabled={total === 0} busy={busy} onPress={() => void pay()} />
              {!open ? <Button secondary label="Reabrir para mais itens" onPress={() => void run(() => supabase.rpc("group_order_set", { grp: g.id, action: "reabrir" }))} /> : null}
            </>
          ) : null}
        </SafeAreaView>
      ) : null}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  center: { padding: 32, gap: 14, alignItems: "center", paddingTop: 80 },
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 10 },
  badge: { width: 44, height: 44, borderRadius: radius.pill, backgroundColor: theme.tint, alignItems: "center", justifyContent: "center" },
  line: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  item: { flexDirection: "row", alignItems: "center", gap: 10, borderTopWidth: 1, borderTopColor: theme.line, paddingTop: 10 },
  remove: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  footer: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: theme.surface, padding: 16, gap: 10, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
    shadowColor: theme.shadow, shadowOpacity: 0.08, shadowRadius: 16, shadowOffset: { width: 0, height: -4 }, elevation: 8 },
});
