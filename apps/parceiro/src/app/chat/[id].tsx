// Chat do pedido no app empresarial. A loja conversa com o cliente e com o entregador;
// o entregador conversa com o cliente e com a loja. Ninguém vê telefone. A central lê tudo.
import { CHAT_QUICK_REPLIES, chatChannelsFor, isChatOpen, type ChatChannel, type ChatMessage, type ChatRole, type OrderStatus } from "@app/shared";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Chip, ErrorText, Icon, Loading, T } from "../../components/ui";
import { chatSeenKey } from "../../lib/chat";
import { friendly } from "../../lib/errors";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

export default function OrderChat() {
  const { id, como, canal } = useLocalSearchParams<{ id: string; como: ChatRole; canal?: ChatChannel }>();
  const me: ChatRole = como === "entregador" ? "entregador" : "loja";
  const [order, setOrder] = useState<{ number: number; status: OrderStatus; partner_id: string | null } | null | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [channel, setChannel] = useState<ChatChannel | null>(canal ?? null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);

  const load = useCallback(async () => {
    const [o, m] = await Promise.all([
      supabase.from("orders").select("number, status, partner_id").eq("id", id).maybeSingle(),
      supabase.from("order_messages").select("id, channel, sender_role, body, created_at").eq("order_id", id).order("created_at").limit(300),
    ]);
    setOrder((o.data as { number: number; status: OrderStatus; partner_id: string | null } | null) ?? null);
    setMessages((m.data ?? []) as ChatMessage[]);
  }, [id]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => { if (active) void load(); });
    const ch = supabase.channel(`chat-${id}-${me}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "order_messages", filter: `order_id=eq.${id}` }, () => { void load(); })
      .subscribe();
    // conferência a cada 10 s para internet fraca
    const t = setInterval(() => { void load(); }, 10_000);
    return () => { active = false; clearInterval(t); void supabase.removeChannel(ch); };
  }, [id, me, load]);

  const channels = order ? chatChannelsFor(me, !!order.partner_id) : [];
  const current = channel && channels.some((c) => c.channel === channel) ? channel : channels[0]?.channel ?? null;
  const shown = messages.filter((m) => m.channel === current);

  // marca como vista a conversa aberta
  const lastAt = shown.at(-1)?.created_at ?? null;
  useEffect(() => {
    if (!current) return;
    void AsyncStorage.setItem(chatSeenKey(id, current), lastAt ?? new Date().toISOString()).catch(() => {});
    setTimeout(() => scroll.current?.scrollToEnd({ animated: false }), 50);
  }, [id, current, lastAt]);

  if (order === undefined) return <Loading />;
  if (order === null) {
    return <SafeAreaView style={s.screen}><View style={s.pad}><T v="h2">Pedido não encontrado</T></View></SafeAreaView>;
  }
  const open = isChatOpen(order.status);

  const send = async (body: string) => {
    if (!current || !body.trim()) return;
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.rpc("send_order_message", { order_id: id, channel: current, body });
    setBusy(false);
    if (e) { setError(friendly(e)); return; }
    setText("");
    await load();
  };

  return (
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={s.top}>
          <Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={() => router.back()} style={s.back}><Icon name="chevron-back" /></Pressable>
          <View style={{ flex: 1 }}>
            <T v="h2">Conversa · #{order.number}</T>
            <T v="small">Ninguém vê o seu telefone. A central da cidade pode ler para ajudar.</T>
          </View>
        </View>
        {channels.length > 1 ? (
          <View style={s.tabs}>
            {channels.map((c) => (
              <Pressable key={c.channel} accessibilityRole="tab" accessibilityState={{ selected: current === c.channel }} onPress={() => setChannel(c.channel)}>
                <Chip label={`Com ${c.with.toLowerCase()}`} tone={current === c.channel ? "accent" : "neutral"} />
              </Pressable>
            ))}
          </View>
        ) : null}
        <ScrollView ref={scroll} contentContainerStyle={s.list}>
          {channels.length === 0 ? <T v="muted">Ainda não há conversa para você neste pedido.</T> : null}
          {current && shown.length === 0 ? <T v="muted">Nenhuma mensagem ainda.</T> : null}
          {shown.map((m) => {
            const mine = m.sender_role === me;
            return (
              <View key={m.id} style={[s.bubble, mine ? s.mine : s.theirs]}>
                <T v="body" style={mine ? { color: "#fff" } : undefined}>{m.body}</T>
                <T v="small" style={[{ alignSelf: "flex-end" }, mine && { color: "#FFE4D9" }]}>{hm.format(new Date(m.created_at))}</T>
              </View>
            );
          })}
        </ScrollView>
        {current ? (
          open ? (
            <View style={s.composer}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
                {CHAT_QUICK_REPLIES[me].map((q) => (
                  <Pressable key={q} accessibilityRole="button" accessibilityLabel={`Enviar: ${q}`} disabled={busy} onPress={() => send(q)} style={s.quick}>
                    <T v="small" style={{ color: theme.text }}>{q}</T>
                  </Pressable>
                ))}
              </ScrollView>
              <ErrorText>{error}</ErrorText>
              <View style={s.row}>
                <TextInput style={s.input} value={text} onChangeText={setText} placeholder="Escrever mensagem…" placeholderTextColor={theme.muted}
                  multiline maxLength={500} accessibilityLabel="Mensagem" />
                <Pressable accessibilityRole="button" accessibilityLabel="Enviar" disabled={busy || !text.trim()} onPress={() => send(text)}
                  style={[s.sendBtn, (busy || !text.trim()) && { opacity: 0.5 }]}>
                  <Icon name="send" color="#fff" />
                </Pressable>
              </View>
            </View>
          ) : <View style={s.composer}><T v="muted">O pedido terminou. A conversa fica só para leitura.</T></View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  pad: { padding: 16 },
  top: { flexDirection: "row", alignItems: "center", gap: 8, padding: 16, paddingBottom: 8 },
  back: { width: 44, height: 44, borderRadius: 22, backgroundColor: theme.surface, alignItems: "center", justifyContent: "center" },
  tabs: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
  list: { padding: 16, gap: 8, flexGrow: 1 },
  bubble: { maxWidth: "82%", borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8, gap: 2 },
  mine: { alignSelf: "flex-end", backgroundColor: theme.accent, borderBottomRightRadius: 4 },
  theirs: { alignSelf: "flex-start", backgroundColor: theme.surface2, borderBottomLeftRadius: 4 },
  composer: { borderTopWidth: 1, borderTopColor: theme.line, padding: 12, gap: 8 },
  quick: { backgroundColor: theme.surface2, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  row: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  input: { flex: 1, backgroundColor: theme.surface2, color: theme.text, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, minHeight: 48, maxHeight: 120, fontFamily: "PlusJakartaSans_400Regular", fontSize: 15 },
  sendBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
});
