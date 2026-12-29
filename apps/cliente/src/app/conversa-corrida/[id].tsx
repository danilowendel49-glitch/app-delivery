// Conversa do cliente com o entregador da encomenda (ou do passageiro com o piloto), pelo app, sem mostrar telefone.
// Mesmo visual da conversa do pedido de comida: balões, recados prontos e campo de texto embaixo.
import { realtimeTopic, rideChatOpen, rideQuickReplies, type RideKind } from "@app/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { RequireLogin } from "../../components/require-login";
import { EmptyState, Icon, Loading, ScreenHeader, T } from "../../components/ui";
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
  if (ride === null) return <SafeAreaView style={s.screen}><ScreenHeader title="Conversa" fallback="/pedidos" /><EmptyState icon="chatbubbles-outline" title="Não achamos esta conversa" text="Ela pode ser de outra conta ou o link pode estar antigo." action="Ver meus pedidos" onAction={() => router.replace("/pedidos")} /></SafeAreaView>;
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
        <ScreenHeader title={moto ? "Piloto" : "Entregador"} subtitle={`Conversa da ${moto ? "corrida" : "encomenda"} #${ride.number}`} fallback={`/encomenda/${id}`} />
        <ScrollView ref={scroll} contentContainerStyle={s.list}>
          <View style={s.about}>
            <Icon name="shield-checkmark-outline" size={16} color={theme.muted} />
            <T v="small" style={{ flex: 1 }}>Ninguém vê seu telefone. A central da cidade pode ler para ajudar.</T>
          </View>
          {messages.length === 0 && open ? (
            <View style={s.hello}>
              <View style={s.helloIcon}><Icon name="bicycle-outline" size={32} color={theme.accent} /></View>
              <T v="title" style={{ textAlign: "center" }}>{moto ? "Fale com o piloto" : "Fale com o entregador"}</T>
              <T v="muted" style={{ textAlign: "center" }}>{moto ? "Conte onde você está, a roupa que usa ou um ponto de referência." : "Portão, ponto de referência ou quem vai entregar o item."}</T>
            </View>
          ) : null}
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
            <View style={s.quicks}>
              {rideQuickReplies("cliente", ride.kind).map((q) => (
                <Pressable key={q} accessibilityRole="button" accessibilityLabel={`Enviar: ${q}`} disabled={busy} onPress={() => void send(q)} style={s.quick}>
                  <T v="small" style={{ color: theme.text }}>{q}</T>
                </Pressable>
              ))}
            </View>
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
  about: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 },
  hello: { alignItems: "center", gap: 8, paddingVertical: 48, paddingHorizontal: 16 },
  helloIcon: { width: 72, height: 72, borderRadius: radius.pill, backgroundColor: theme.tintStrong, alignItems: "center", justifyContent: "center" },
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

export default function RideChat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <RequireLogin next={`/conversa-corrida/${id}`}><RideChatScreen /></RequireLogin>;
}
