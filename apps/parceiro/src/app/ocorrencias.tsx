// Ocorrências fora do pedido (acidente, veículo, roubo, app...): vão para o Suporte da cidade, e a resposta aparece aqui.
// Problema com um pedido em andamento continua no botão "Tive um problema" da tela da entrega.
import { HELP_TICKET_SELECT, PARTNER_OCCURRENCE_KINDS, helpStatusText, helpSubjectShort, occurrenceNeedsNote, occurrenceStopsDeliveries, type HelpTicket } from "@app/shared";
import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Chip, ErrorText, Icon, T } from "../components/ui";
import { SosButton } from "../components/partner-safety";
import { friendly } from "../lib/errors";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";

const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export default function Ocorrencias() {
  const { session } = useSession();
  const uid = session?.user.id;
  const [list, setList] = useState<HelpTicket[] | null>(null);
  const [kind, setKind] = useState<string>("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!uid) return;
    void supabase.from("support_tickets").select(HELP_TICKET_SELECT).eq("author_id", uid).or("order_id.is.null,assistant_chat_id.not.is.null")
      .order("created_at", { ascending: false }).limit(20).then(({ data }) => setList((data ?? []) as HelpTicket[]));
  }, [uid]);
  useEffect(load, [load]);

  const send = async () => {
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.rpc("partner_occurrence", { kind, note });
    setBusy(false);
    if (e) return setError(friendly(e));
    setSent(occurrenceStopsDeliveries(kind)
      ? "A central foi avisada e vai passar suas entregas em andamento para outro entregador. Se precisar, fique offline no início."
      : "A central foi avisada e responde aqui.");
    setKind("");
    setNote("");
    load();
  };

  return (
    <SafeAreaView style={s.screen}>
      <View style={s.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={() => (router.canGoBack() ? router.back() : router.replace("/perfil"))} style={s.back}>
          <Icon name="chevron-back" />
        </Pressable>
        <T v="h2" style={{ flex: 1 }}>Ocorrências</T>
      </View>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        <SosButton />
        <Card style={{ gap: 10 }}>
          <T v="title">O que aconteceu?</T>
          <T v="small">Problema com um pedido? Use “Tive um problema” na tela da entrega. Em emergência, ligue 192 (SAMU) ou 190 (Polícia).</T>
          {PARTNER_OCCURRENCE_KINDS.map(([k, label]) => (
            <Pressable key={k} onPress={() => { setKind(k); setSent(null); }} accessibilityRole="radio" accessibilityState={{ selected: kind === k }}
              accessibilityLabel={label} style={[s.option, kind === k && s.optionOn]}>
              <T v="body">{label}</T>
            </Pressable>
          ))}
          {kind ? (
            <>
              <TextInput value={note} onChangeText={setNote} maxLength={1000} multiline accessibilityLabel="Conte o que aconteceu"
                placeholder={occurrenceNeedsNote(kind) ? "Conte o que aconteceu" : "Quer contar mais? (opcional)"} placeholderTextColor={theme.muted} style={s.input} />
              <Button label="Avisar a central" busy={busy} disabled={occurrenceNeedsNote(kind) && !note.trim()} onPress={() => void send()} />
            </>
          ) : null}
          <ErrorText>{error}</ErrorText>
          {sent ? <T v="small" style={{ color: theme.greenSoft }}>{sent}</T> : null}
        </Card>

        <T v="title">Suas ocorrências</T>
        {list && list.length === 0 ? <T v="muted">Nenhuma ocorrência registrada.</T> : null}
        {(list ?? []).map((t) => (
          <Card key={t.id} style={{ gap: 4 }}>
            <View style={s.between}>
              <T v="title" style={{ flex: 1 }}>{helpSubjectShort(t.subject)}</T>
              <Chip label={t.status === "aberto" ? "Aberta" : t.status === "respondido" ? "Respondida" : "Encerrada"}
                tone={t.status === "aberto" ? "gold" : t.status === "respondido" ? "green" : "neutral"} />
            </View>
            <T v="small">{when(t.created_at)}{t.body ? ` · ${t.body}` : ""}</T>
            <T v="body">{helpStatusText(t)}</T>
          </Card>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background, paddingHorizontal: 16, gap: 10 },
  top: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 8 },
  back: { width: 40, height: 40, borderRadius: 20, backgroundColor: theme.surface, alignItems: "center", justifyContent: "center" },
  option: { borderRadius: 14, borderWidth: 1, borderColor: theme.border, paddingHorizontal: 14, minHeight: 48, justifyContent: "center" },
  optionOn: { borderColor: theme.accent, backgroundColor: theme.surface2 },
  input: { backgroundColor: theme.surface2, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, minHeight: 72, color: theme.text, textAlignVertical: "top" },
  between: { flexDirection: "row", alignItems: "center", gap: 8 },
});
