// Conversa do cliente com a loja e com o entregador do pedido, pelo app, sem mostrar telefone.
import { CHAT_QUICK_REPLIES, chatChannelsFor, isChatOpen, type ChatChannel, type ChatMessage, type OrderStatus, realtimeTopic } from "@app/shared";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type ScrollViewInstance } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { RequireLogin } from "../../components/require-login";
import { EmptyState, Icon, Loading, ScreenHeader, T } from "../../components/ui";
import { chatSeenKey } from "../../lib/chat";
import { supabase } from "../../lib/supabase";
import { theme, font, fonts, radius } from "../../theme";

const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

function CustomerChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [order, setOrder] = useState<{ number: number; status: OrderStatus; partner_id: string | null; own_delivery: boolean; stores: { name: string } | null } | null | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [channel, setChannel] = useState<ChatChannel | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);

  const load = useCallback(async () => {
    const [o, m] = await Promise.all([
      supabase.from("orders").select("number, status, partner_id, own_delivery, stores(name)").eq("id", id).maybeSingle(),
      supabase.from("order_messages").select("id, channel, sender_role, body, created_at").eq("order_id", id).order("created_at").limit(300),
    ]);
    setOrder((o.data as never) ?? null);
    setMessages((m.data ?? []) as ChatMessage[]);
  }, [id]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => { if (active) void load(); });
    const ch = supabase.channel(realtimeTopic(`conversa-${id}`))
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "order_messages", filter: `order_id=eq.${id}` }, () => { void load(); })
      .subscribe();
    const t = setInterval(() => { void load(); }, 10_000);
    return () => { active = false; clearInterval(t); void supabase.removeChannel(ch); };
  }, [id, load]);

  // pedido com motoboy da loja: o motoboy não usa o app, então a conversa é só com a loja
  const channels = order ? chatChannelsFor("cliente", !!order.partner_id && !order.own_delivery) : [];
  const current = channel && channels.some((c) => c.channel === channel) ? channel : channels[0]?.channel ?? null;
  const shown = messages.filter((m) => m.channel === current);
  const lastAt = shown.at(-1)?.created_at ?? null;
  useEffect(() => {
    if (!current) return;
    void AsyncStorage.setItem(chatSeenKey(id, current), lastAt ?? new Date().toISOString()).catch(() => {});
    setTimeout(() => scroll.current?.scrollToEnd({ animated: false }), 50);
  }, [id, current, lastAt]);

  if (order === undefined) return <Loading />;
  if (order === null) return <SafeAreaView style={s.screen}><ScreenHeader title="Conversa" fallback="/pedidos" /><EmptyState icon="chatbubbles-outline" title="Não achamos esta conversa" text="Ela pode ser de outra conta ou o link pode estar antigo." action="Ver meus pedidos" onAction={() => router.replace("/pedidos")} /></SafeAreaView>;
  const open = isChatOpen(order.status);

  const send = async (body: string) => {
    if (!current || !body.trim()) return;
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.rpc("send_order_message", { order_id: id, channel: current, body });
    setBusy(false);
    if (e) { setError(e.message); return; }
    setText("");
    await load();
  };

  return (
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScreenHeader title={current === "loja_cliente" || !current ? order.stores?.name ?? "Loja" : "Entregador"} subtitle={`Conversa do pedido #${order.number}`} fallback={`/pedido/${id}`} />
        {channels.length > 1 ? (
          <View style={s.tabs}>
            {channels.map((c) => {
              const on = current === c.channel;
              return (
                <Pressable key={c.channel} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setChannel(c.channel)} style={[s.tab, on && s.tabOn]}>
                  <Text style={[s.tabText, on && { color: theme.onColor }]}>{c.channel === "loja_cliente" ? order.stores?.name ?? "Loja" : "Entregador"}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
        <ScrollView ref={scroll} contentContainerStyle={s.list}>
          <View style={s.about}>
            <Icon name="shield-checkmark-outline" size={16} color={theme.muted} />
            <T v="small" style={{ flex: 1 }}>Ninguém vê seu telefone. A central da cidade pode ler para ajudar.</T>
          </View>
          {shown.length === 0 && open ? (
            <View style={s.hello}>
              <View style={s.helloIcon}><Icon name={current === "loja_cliente" ? "storefront-outline" : "bicycle-outline"} size={32} color={theme.accent} /></View>
              <T v="title" style={{ textAlign: "center" }}>{current === "loja_cliente" ? `Fale com ${order.stores?.name ?? "a loja"}` : "Fale com o entregador"}</T>
              <T v="muted" style={{ textAlign: "center" }}>{current === "loja_cliente" ? "Troca de item, ponto da carne ou uma dúvida. A resposta chega aqui e também como aviso." : "Portão, ponto de referência ou quem vai receber. A resposta chega aqui e também como aviso."}</T>
            </View>
          ) : null}
          {shown.map((m) => {
            const mine = m.sender_role === "cliente";
            return (
              <View key={m.id} style={[s.bubble, mine ? s.mine : s.theirs]}>
                <T v="body" style={mine ? { color: theme.onColor } : undefined}>{m.body}</T>
                <T v="small" style={[{ alignSelf: "flex-end" }, mine && { color: theme.tint }]}>{hm.format(new Date(m.created_at))}</T>
              </View>
            );
          })}
        </ScrollView>
        {open ? (
          <View style={s.composer}>
            <View style={s.quicks}>
              {CHAT_QUICK_REPLIES.cliente.map((q) => (
                <Pressable key={q} accessibilityRole="button" accessibilityLabel={`Enviar: ${q}`} disabled={busy} onPress={() => send(q)} style={s.quick}>
                  <T v="small" style={{ color: theme.text }}>{q}</T>
                </Pressable>
              ))}
            </View>
            {error ? <T v="small" style={{ color: theme.danger }}>{error}</T> : null}
            <View style={s.row}>
              <TextInput style={s.input} value={text} onChangeText={setText} placeholder="Escrever mensagem…" placeholderTextColor={theme.muted}
                multiline maxLength={500} accessibilityLabel="Mensagem" />
              <Pressable accessibilityRole="button" accessibilityLabel="Enviar" disabled={busy || !text.trim()} onPress={() => send(text)}
                style={[s.sendBtn, (busy || !text.trim()) && { opacity: 0.5 }]}>
                <Icon name="send" size={20} color={theme.onColor} />
              </Pressable>
            </View>
          </View>
        ) : <View style={s.composer}><T v="muted">{order.status === "criado" ? "A conversa abre quando o pagamento for confirmado e o pedido chegar à loja." : "O pedido terminou. A conversa fica só para leitura."}</T></View>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  about: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 },
  hello: { alignItems: "center", gap: 8, paddingVertical: 48, paddingHorizontal: 16 },
  helloIcon: { width: 72, height: 72, borderRadius: radius.pill, backgroundColor: theme.tintStrong, alignItems: "center", justifyContent: "center" },
  tabs: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingTop: 12 },
  tab: { borderRadius: radius.lg, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
  tabOn: { backgroundColor: theme.accent, borderColor: theme.accent },
  tabText: { fontFamily: fonts.bold, fontSize: font.sm, color: theme.text },
  list: { padding: 16, gap: 8, flexGrow: 1 },
  bubble: { maxWidth: "82%", borderRadius: radius.lg, paddingHorizontal: 12, paddingVertical: 8, gap: 2 },
  mine: { alignSelf: "flex-end", backgroundColor: theme.accent, borderBottomRightRadius: radius.xs },
  theirs: { alignSelf: "flex-start", backgroundColor: theme.surface, borderBottomLeftRadius: radius.xs, borderWidth: 1, borderColor: theme.border },
  composer: { borderTopWidth: 1, borderTopColor: theme.border, padding: 12, gap: 8, backgroundColor: theme.surface },
  // Todas inteiras à vista, sem frase cortada na borda
  quicks: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  quick: { backgroundColor: theme.background, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: theme.border },
  row: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  input: { flex: 1, backgroundColor: theme.background, color: theme.text, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 10, minHeight: 48, maxHeight: 120, fontFamily: fonts.regular, fontSize: font.base, borderWidth: 1, borderColor: theme.border },
  sendBtn: { width: 48, height: 48, borderRadius: radius.pill, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
});

export default function CustomerChat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <RequireLogin next={`/conversa/${id}`}><CustomerChatScreen /></RequireLogin>;
}
