// Conversa do entregador com o cliente da encomenda (ou do piloto com o passageiro). Ninguém vê telefone; a central lê.
// Recados prontos em cima do campo, para responder com um toque sem digitar pilotando. Mesmo visual do chat do pedido.
import { realtimeTopic, rideChatOpen, rideQuickReplies, type RideKind } from "@app/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BackHeader } from "../../components/form";
import { HScroll } from "../../components/hscroll";
import { ErrorText, Icon, Loading, T } from "../../components/ui";
import { friendly } from "../../lib/errors";
import { supabase } from "../../lib/supabase";
import { theme, font, fonts, radius } from "../../theme";

type Msg = { id: number; sender_role: "cliente" | "entregador"; body: string; created_at: string };
type Ride = { number: number; kind: RideKind; status: string; partner_id: string | null };
const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

export default function RideChat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [ride, setRide] = useState<Ride | null | undefined>(undefined);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);

  const load = useCallback(async () => {
    const [r, m] = await Promise.all([
      supabase.from("rides").select("number, kind, status, partner_id").eq("id", id).maybeSingle(),
      supabase.from("ride_messages").select("id, sender_role, body, created_at").eq("ride_id", id).order("created_at").limit(300),
    ]);
    setRide((r.data as Ride | null) ?? null);
    setMessages((m.data ?? []) as Msg[]);
    setTimeout(() => scroll.current?.scrollToEnd({ animated: false }), 50);
  }, [id]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => { if (active) void load(); });
    const ch = supabase.channel(realtimeTopic(`conversa-corrida-${id}-entregador`))
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "ride_messages", filter: `ride_id=eq.${id}` }, () => { void load(); })
      .subscribe();
    const t = setInterval(() => { void load(); }, 10_000);
    return () => { active = false; clearInterval(t); void supabase.removeChannel(ch); };
  }, [id, load]);

  if (ride === undefined) return <Loading />;
  if (ride === null) return <SafeAreaView style={s.screen}><View style={s.pad}><T v="h2">Conversa não encontrada</T></View></SafeAreaView>;
  const moto = ride.kind === "moto";
  const open = rideChatOpen(ride);

  const send = async (body: string) => {
    if (!body.trim()) return;
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.rpc("send_ride_message", { ride: id, body });
    setBusy(false);
    if (e) { setError(friendly(e)); return; }
    setText("");
    await load();
  };

  return (
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={s.top}>
          <BackHeader title={`${moto ? "Passageiro" : "Cliente"} · #${ride.number}`} subtitle="Ninguém vê o seu telefone. A central da cidade pode ler para ajudar." onBack={() => router.back()} />
        </View>
        <ScrollView ref={scroll} contentContainerStyle={s.list}>
          {messages.length === 0 ? <T v="muted">Nenhuma mensagem ainda.</T> : null}
          {messages.map((m) => {
            const mine = m.sender_role === "entregador";
            return (
              <View key={m.id} style={[s.bubble, mine ? s.mine : s.theirs]}>
                <T v="body" style={mine ? { color: theme.onColor } : undefined}>{m.body}</T>
                <T v="small" style={[{ alignSelf: "flex-end" }, mine && { color: theme.onColorSoft }]}>{hm.format(new Date(m.created_at))}</T>
              </View>
            );
          })}
        </ScrollView>
        {open ? (
          <View style={s.composer}>
            <HScroll contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
              {rideQuickReplies("entregador", ride.kind).map((q) => (
                <Pressable key={q} accessibilityRole="button" accessibilityLabel={`Enviar: ${q}`} disabled={busy} onPress={() => void send(q)} style={s.quick}>
                  <T v="small" style={{ color: theme.text }}>{q}</T>
                </Pressable>
              ))}
            </HScroll>
            <ErrorText>{error}</ErrorText>
            <View style={s.row}>
              <TextInput style={s.input} value={text} onChangeText={setText} placeholder="Escrever mensagem…" placeholderTextColor={theme.muted}
                multiline maxLength={500} accessibilityLabel="Mensagem" />
              <Pressable accessibilityRole="button" accessibilityLabel="Enviar" disabled={busy || !text.trim()} onPress={() => void send(text)}
                style={[s.sendBtn, (busy || !text.trim()) && { opacity: 0.5 }]}>
                <Icon name="send" color={theme.onColor} />
              </Pressable>
            </View>
          </View>
        ) : <View style={s.composer}><T v="muted">Terminou. A conversa fica só para leitura.</T></View>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  pad: { padding: 16 },
  top: { padding: 16, paddingBottom: 8 },
  list: { padding: 16, gap: 8, flexGrow: 1 },
  bubble: { maxWidth: "82%", borderRadius: radius.lg, paddingHorizontal: 12, paddingVertical: 8, gap: 2 },
  mine: { alignSelf: "flex-end", backgroundColor: theme.accent, borderBottomRightRadius: radius.xs },
  theirs: { alignSelf: "flex-start", backgroundColor: theme.surface2, borderBottomLeftRadius: radius.xs },
  composer: { borderTopWidth: 1, borderTopColor: theme.line, padding: 12, gap: 8 },
  quick: { backgroundColor: theme.surface2, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 8 },
  row: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  input: { flex: 1, backgroundColor: theme.surface2, color: theme.text, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 10, minHeight: 48, maxHeight: 120, fontFamily: fonts.regular, fontSize: font.base },
  sendBtn: { width: 48, height: 48, borderRadius: radius.pill, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
});
