// Falar com a central da cidade pelo celular (mesmos chamados do painel da loja no computador).
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BackHeader, Choice, Field, TextField } from "../components/form";
import { Button, Card, Chip, ErrorText, Loading, T } from "../components/ui";
import { useSession } from "../lib/session";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import { theme, radius } from "../theme";

type Ticket = { id: string; category: string; subject: string; body: string | null; status: string; reply: string | null; created_at: string };
const KINDS = [["duvida", "Dúvida"], ["problema", "Problema"], ["sugestao", "Sugestão"]] as const;
type Kind = (typeof KINDS)[number][0];
const STATUS: Record<string, { label: string; tone: "gold" | "green" | "neutral" }> = {
  aberto: { label: "Esperando a central", tone: "gold" }, respondido: { label: "Respondido", tone: "green" }, fechado: { label: "Encerrado", tone: "neutral" },
};
const when = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export default function StoreSupport() {
  const { session } = useSession();
  const { store } = useStore();
  const storeId = store?.id ?? null;
  const [rows, setRows] = useState<Ticket[] | null>(null);
  const [kind, setKind] = useState<Kind>("duvida");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);

  const load = useCallback(async () => {
    if (!storeId) return;
    const { data } = await supabase.from("support_tickets").select("id, category, subject, body, status, reply, created_at").eq("store_id", storeId).order("created_at", { ascending: false }).limit(30);
    setRows((data ?? []) as Ticket[]);
  }, [storeId]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  if (!store || rows === null) return <Loading />;

  const send = async () => {
    if (subject.trim().length < 3) { setError("Escreva o assunto em poucas palavras."); return; }
    if (!session) return;
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.from("support_tickets").insert({
      city_id: store.city_id, store_id: store.id, author_id: session.user.id, category: kind, subject: subject.trim(), body: body.trim(),
    });
    setBusy(false);
    if (e) { setError("Não foi possível enviar. Confira a internet."); return; }
    setSubject(""); setBody(""); setOk(true);
    await load();
  };

  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <BackHeader title="Falar com a central" subtitle="A central da cidade responde aqui mesmo" />
        <Card style={{ gap: 12 }}>
          <Choice label="Tipo" value={kind} onChange={setKind} options={KINDS} />
          <Field label="Assunto"><TextField label="Assunto" value={subject} onChange={(v) => { setSubject(v); setOk(false); }} placeholder="Ex.: não consigo colocar foto" maxLength={120} /></Field>
          <Field label="Conte o que aconteceu"><TextField label="Mensagem" value={body} onChange={setBody} multiline maxLength={2000} placeholder="Opcional" /></Field>
          <ErrorText>{error}</ErrorText>
          {ok ? <T v="body" style={{ color: theme.greenSoft }}>Enviado. Você recebe a resposta aqui.</T> : null}
          <Button label="Enviar" onPress={send} busy={busy} />
        </Card>
        {rows.length ? <T v="h2">Seus chamados</T> : null}
        {rows.map((t) => {
          const st = STATUS[t.status] ?? STATUS.aberto!;
          return (
            <Card key={t.id} style={{ gap: 6 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <T v="title" style={{ flex: 1 }}>{t.subject}</T>
                <Chip label={st.label} tone={st.tone} />
              </View>
              <T v="small">{when.format(new Date(t.created_at))}</T>
              {t.body ? <T v="body">{t.body}</T> : null}
              {t.reply ? <View style={s.reply}><T v="small">Resposta da central</T><T v="body">{t.reply}</T></View> : null}
            </Card>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  reply: { backgroundColor: theme.surface2, borderRadius: radius.md, padding: 10, gap: 2 },
});
