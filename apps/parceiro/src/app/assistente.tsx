// Assistente virtual do entregador: tira dúvidas de ganhos, extrato e do app com inteligência artificial.
// Não mexe em dinheiro nem em corrida; quando precisa de gente, passa o caso para a central.
// O entregador sempre sabe que é uma assistente virtual e sempre tem o caminho para falar com a central.
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Icon, Loading, T } from "../components/ui";
import { askAssistant, loadPartnerAi, loadRecentChat, type AssistantMessage, type PartnerAi } from "../lib/assistant";
import { useSession } from "../lib/session";
import { theme, font, fonts, radius } from "../theme";

const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const STARTERS = ["Quanto ganhei hoje e na semana?", "Qual foi minha última corrida?", "Como funciona o dinheiro na mão?", "Como troco minha chave Pix?"];
const PERSON = "Quero falar com a central";

/** Três pontinhos enquanto a assistente escreve. */
function Typing() {
  const [dots] = useState(() => [0, 1, 2].map(() => new Animated.Value(0.3)));
  useEffect(() => {
    const loops = dots.map((d, i) => Animated.loop(Animated.sequence([
      Animated.delay(i * 160),
      Animated.timing(d, { toValue: 1, duration: 320, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(d, { toValue: 0.3, duration: 320, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      Animated.delay((2 - i) * 160),
    ])));
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [dots]);
  return (
    <View style={[s.bubble, s.theirs, { flexDirection: "row", gap: 5, paddingVertical: 14 }]} accessibilityLabel="A assistente está escrevendo">
      {dots.map((d, i) => <Animated.View key={i} style={[s.dot, { opacity: d }]} />)}
    </View>
  );
}

export default function Assistente() {
  const { session } = useSession();
  const uid = session?.user.id;
  const [info, setInfo] = useState<PartnerAi | null>(null);
  const cityId = info?.city_id ?? null;
  const [chatId, setChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[] | null>(null);
  const [handedOff, setHandedOff] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; retry: string } | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);

  useEffect(() => {
    let on = true;
    void loadPartnerAi().then((i) => { if (on) setInfo(i); });
    return () => { on = false; };
  }, []);

  useEffect(() => {
    if (!uid || !info) return;
    if (!cityId) { Promise.resolve().then(() => setMessages([])); return; }
    let on = true;
    void loadRecentChat(uid, cityId).then((c) => {
      if (!on) return;
      setChatId(c?.id ?? null);
      setHandedOff(c?.handedOff ?? false);
      setMessages(c?.messages ?? []);
    }, () => { if (on) setMessages([]); });
    return () => { on = false; };
  }, [uid, info, cityId]);

  const count = messages?.length ?? 0;
  useEffect(() => {
    const t = setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 60);
    return () => clearTimeout(t);
  }, [count, busy]);

  if (messages === null || info === null) return <Loading />;

  const send = async (raw: string) => {
    const body = raw.trim();
    if (!body || busy) return;
    const stamp = new Date().toISOString();
    setError(null);
    setText("");
    setBusy(true);
    setMessages((m) => [...(m ?? []), { id: `u-${stamp}`, role: "user", body, created_at: stamp }]);
    try {
      if (!cityId) throw new Error("A assistente não está disponível.");
      const r = await askAssistant(cityId, chatId, body);
      setChatId(r.chat_id);
      setHandedOff(r.handed_off);
      setMessages((m) => [...(m ?? []), { id: `a-${stamp}`, role: "assistant", body: r.reply, created_at: new Date().toISOString() }]);
    } catch (e) {
      // a mensagem que não foi sai da tela e volta para o campo, para a pessoa tentar de novo
      setMessages((m) => (m ?? []).filter((x) => x.id !== `u-${stamp}`));
      setError({ text: e instanceof Error ? e.message : "Não deu para conversar agora.", retry: body });
    } finally {
      setBusy(false);
    }
  };
  const restart = () => { setChatId(null); setMessages([]); setHandedOff(false); setError(null); };

  return (
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={s.top}>
          <Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={() => router.back()} style={s.back}><Icon name="chevron-back" size={22} color={theme.text} /></Pressable>
          <View style={s.avatar}><Icon name="sparkles" size={20} color={theme.onColor} /></View>
          <View style={{ flex: 1 }}>
            <T v="title">Assistente virtual</T>
            <T v="small" lines={1}>Inteligência artificial</T>
          </View>
          {messages.length > 0 ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Começar uma conversa nova" onPress={restart} hitSlop={8} style={s.newChat}>
              <Icon name="create-outline" size={20} color={theme.text} />
            </Pressable>
          ) : null}
        </View>

        {!info.enabled ? (
          <View style={s.off}>
            <Icon name="chatbubbles-outline" size={40} color={theme.muted} />
            <T v="h2" style={{ textAlign: "center" }}>A assistente ainda não atende{info.city ? ` em ${info.city}` : ""}</T>
            <T v="muted" style={{ textAlign: "center" }}>Você pode falar com a central em Ocorrências, no Perfil. A resposta chega pelo app.</T>
            <Button label="Voltar" onPress={() => router.back()} />
          </View>
        ) : (
          <>
            <ScrollView ref={scroll} contentContainerStyle={s.list} keyboardShouldPersistTaps="handled">
              {messages.length === 0 ? (
                <View style={s.hello}>
                  <View style={[s.avatar, { width: 56, height: 56, borderRadius: radius.pill }]}><Icon name="sparkles" size={28} color={theme.onColor} /></View>
                  <T v="h2" style={{ textAlign: "center" }}>Oi! Como posso ajudar?</T>
                  <T v="muted" style={{ textAlign: "center" }}>
                    Mostro seus ganhos e suas últimas corridas e tiro dúvidas do app. Não mexo em pagamento: o que precisar de uma pessoa, eu passo para a central.
                  </T>
                  <View style={s.starters}>
                    {STARTERS.map((q) => (
                      <Pressable key={q} accessibilityRole="button" accessibilityLabel={`Perguntar: ${q}`} onPress={() => void send(q)} style={s.starter}>
                        <T v="body">{q}</T>
                        <Icon name="arrow-forward" size={16} color={theme.accentSoft} />
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : null}
              {messages.map((m) => {
                const mine = m.role === "user";
                return (
                  <View key={m.id} style={[s.bubble, mine ? s.mine : s.theirs]}>
                    <T v="body" style={mine ? { color: theme.onColor } : undefined}>{m.body}</T>
                    <T v="small" style={[{ alignSelf: "flex-end" }, mine && { color: theme.onColorSoft }]}>{hm.format(new Date(m.created_at))}</T>
                  </View>
                );
              })}
              {busy ? <Typing /> : null}
              {handedOff && !busy ? (
                <View style={s.handoff} accessibilityRole="alert">
                  <Icon name="people" size={22} color={theme.greenText} />
                  <View style={{ flex: 1 }}>
                    <T v="title">Seu caso está com a central</T>
                    <T v="small">Uma pessoa da equipe vai responder. A resposta aparece em Ocorrências, no Perfil.</T>
                  </View>
                </View>
              ) : null}
              {error ? (
                <View style={s.error} accessibilityRole="alert">
                  <T v="small" style={{ color: theme.danger, flex: 1 }}>{error.text}</T>
                  <Pressable accessibilityRole="button" onPress={() => void send(error.retry)} hitSlop={8}><T v="small" style={{ color: theme.accentSoft }}>Tentar de novo</T></Pressable>
                </View>
              ) : null}
            </ScrollView>
            <View style={s.composer}>
              {messages.length > 0 && !handedOff ? (
                <View style={{ flexDirection: "row" }}>
                  <Pressable accessibilityRole="button" disabled={busy} onPress={() => void send(PERSON)} style={s.quick}>
                    <Icon name="people-outline" size={15} color={theme.text} />
                    <T v="small" style={{ color: theme.text }}>Falar com a central</T>
                  </Pressable>
                </View>
              ) : null}
              <View style={s.row}>
                <TextInput style={s.input} value={text} onChangeText={setText} placeholder="Escreva sua dúvida…" placeholderTextColor={theme.muted}
                  multiline maxLength={1000} accessibilityLabel="Mensagem para a assistente" editable={!busy}
                  onSubmitEditing={Platform.OS === "web" ? () => void send(text) : undefined} blurOnSubmit={Platform.OS === "web"} />
                <Pressable accessibilityRole="button" accessibilityLabel="Enviar" disabled={busy || !text.trim()} onPress={() => void send(text)}
                  style={[s.sendBtn, (busy || !text.trim()) && { opacity: 0.5 }]}>
                  <Icon name="send" size={20} color={theme.onColor} />
                </Pressable>
              </View>
              <T v="small" style={{ textAlign: "center" }}>Não escreva senha, código de entrega nem número de cartão.</T>
            </View>
          </>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  top: { flexDirection: "row", alignItems: "center", gap: 10, padding: 16, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: theme.line },
  back: { width: 44, height: 44, borderRadius: radius.pill, backgroundColor: theme.surface, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: theme.border },
  avatar: { width: 40, height: 40, borderRadius: radius.pill, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
  newChat: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  off: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 32 },
  list: { padding: 16, gap: 8, flexGrow: 1 },
  hello: { alignItems: "center", gap: 10, paddingVertical: 24, paddingHorizontal: 8 },
  starters: { alignSelf: "stretch", gap: 8, marginTop: 8 },
  starter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, backgroundColor: theme.surface, borderRadius: radius.md,
    paddingHorizontal: 14, paddingVertical: 13, borderWidth: 1, borderColor: theme.border },
  bubble: { maxWidth: "84%", borderRadius: radius.lg, paddingHorizontal: 13, paddingVertical: 9, gap: 2 },
  mine: { alignSelf: "flex-end", backgroundColor: theme.accent, borderBottomRightRadius: radius.xs },
  theirs: { alignSelf: "flex-start", backgroundColor: theme.surface, borderBottomLeftRadius: radius.xs, borderWidth: 1, borderColor: theme.border },
  dot: { width: 8, height: 8, borderRadius: radius.pill, backgroundColor: theme.muted },
  handoff: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: theme.greenBg, borderRadius: radius.lg, padding: 14, marginTop: 4 },
  error: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: theme.dangerBg, borderRadius: radius.md, padding: 12 },
  composer: { borderTopWidth: 1, borderTopColor: theme.border, padding: 12, gap: 8, backgroundColor: theme.surface },
  quick: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: theme.background, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: theme.border },
  row: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  input: { flex: 1, backgroundColor: theme.background, color: theme.text, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 10, minHeight: 48, maxHeight: 120,
    fontFamily: fonts.regular, fontSize: font.base, borderWidth: 1, borderColor: theme.border },
  sendBtn: { width: 48, height: 48, borderRadius: radius.pill, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
});
