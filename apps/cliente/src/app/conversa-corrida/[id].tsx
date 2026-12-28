// Conversa do cliente com o entregador da encomenda (ou do passageiro com o piloto), pelo app, sem mostrar telefone.
// Mesmo visual da conversa do pedido de comida: balões, recados prontos e campo de texto embaixo.
import { realtimeTopic, rideChatOpen, rideQuickReplies, type RideKind } from "@app/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { HScroll } from "../../components/hscroll";
import { RequireLogin } from "../../components/require-login";
import { Icon, Loading, T } from "../../components/ui";
import { supabase } from "../../lib/supabase";
import { theme, font, fonts, radius } from "../../theme";

type Msg = { id: number; sender_role: "cliente" | "entregador"; body: string; created_at: string };
type Ride = { number: number; kind: RideKind; status: string; partner_id: string | null };
const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

function RideChatScreen() {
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
    const ch = supabase.channel(realtimeTopic(`conversa-corrida-${id}`))
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "ride_messages", filter: `ride_id=eq.${id}` }, () => { void load(); })
      .subscribe();
    const t = setInterval(() => { void load(); }, 10_000);
    return () => { active = false; clearInterval(t); void supabase.removeChannel(ch); };
  }, [id, load]);

  if (ride === undefined) return <Loading />;
  if (ride === null) return <SafeAreaView style={s.screen}><View style={{ padding: 16 }}><T v="h2">Conversa não encontrada</T></View></SafeAreaView>;
  const moto = ride.kind === "moto";
  const open = rideChatOpen(ride);

  const send = async (body: string) => {
    if (!body.trim()) return;
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.rpc("send_ride_message", { ride: id, body });
    setBusy(false);
    if (e) { setError(e.message); return; }
    setText("");
    await load();
  };

  return (
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={s.top}>
          <Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={() => router.back()} style={s.back}><Icon name="arrow-back" size={22} /></Pressable>
          <View style={{ flex: 1 }}>
            <T v="h2">{moto ? "Piloto" : "Entregador"} · {moto ? "corrida" : "encomenda"} #{ride.number}</T>
            <T v="small">Ninguém vê seu telefone. A central da cidade pode ler para ajudar.</T>
          </View>
        </View>
        <ScrollView ref={scroll} contentContainerStyle={s.list}>
          {messages.length === 0 ? <T v="muted">{moto ? "Escreva para o piloto: onde você está, a roupa, um ponto de referência." : "Escreva para o entregador: portão, referência, quem vai entregar o item."}</T> : null}
          {messages.map((m) => {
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
            <HScroll contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
              {rideQuickReplies("cliente", ride.kind).map((q) => (
                <Pressable key={q} accessibilityRole="button" accessibilityLabel={`Enviar: ${q}`} disabled={busy} onPress={() => void send(q)} style={s.quick}>
                  <T v="small" style={{ color: theme.text }}>{q}</T>
                </Pressable>
              ))}
            </HScroll>
            {error ? <T v="small" style={{ color: theme.danger }}>{error}</T> : null}
            <View style={s.row}>
              <TextInput style={s.input} value={text} onChangeText={setText} placeholder="Escrever mensagem…" placeholderTextColor={theme.muted}
                multiline maxLength={500} accessibilityLabel="Mensagem" />
              <Pressable accessibilityRole="button" accessibilityLabel="Enviar" disabled={busy || !text.trim()} onPress={() => void send(text)}
                style={[s.sendBtn, (busy || !text.trim()) && { opacity: 0.5 }]}>
                <Icon name="send" size={20} color={theme.onColor} />
              </Pressable>
            </View>
          </View>
        ) : <View style={s.composer}><T v="muted">{ride.partner_id ? "Terminou. A conversa fica só para leitura." : "A conversa abre quando alguém aceitar."}</T></View>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  top: { flexDirection: "row", alignItems: "center", gap: 8, padding: 16, paddingBottom: 8 },
  back: { width: 44, height: 44, borderRadius: radius.pill, backgroundColor: theme.surface, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: theme.border },
  list: { padding: 16, gap: 8, flexGrow: 1 },
  bubble: { maxWidth: "82%", borderRadius: radius.lg, paddingHorizontal: 12, paddingVertical: 8, gap: 2 },
  mine: { alignSelf: "flex-end", backgroundColor: theme.accent, borderBottomRightRadius: radius.xs },
  theirs: { alignSelf: "flex-start", backgroundColor: theme.surface, borderBottomLeftRadius: radius.xs, borderWidth: 1, borderColor: theme.border },
  composer: { borderTopWidth: 1, borderTopColor: theme.border, padding: 12, gap: 8, backgroundColor: theme.surface },
  quick: { backgroundColor: theme.background, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: theme.border },
  row: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  input: { flex: 1, backgroundColor: theme.background, color: theme.text, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 10, minHeight: 48, maxHeight: 120, fontFamily: fonts.regular, fontSize: font.base, borderWidth: 1, borderColor: theme.border },
  sendBtn: { width: 48, height: 48, borderRadius: radius.pill, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
});

export default function RideChat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <RequireLogin next={`/conversa-corrida/${id}`}><RideChatScreen /></RequireLogin>;
}
