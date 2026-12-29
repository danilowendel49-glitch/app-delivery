// "Ajuda com este pedido": o cliente escolhe o assunto e abre um chamado no Suporte da cidade.
import { CUSTOMER_HELP_KINDS, HELP_TICKET_SELECT, helpStatusText, helpSubjectShort, type HelpTicket } from "@app/shared";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { supabase } from "../lib/supabase";
import { theme, radius } from "../theme";
import { Button, T } from "./ui";

export function OrderHelp({ orderId }: { orderId: string }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<string>("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tickets, setTickets] = useState<HelpTicket[]>([]);

  const load = useCallback(() => {
    supabase.from("support_tickets").select(HELP_TICKET_SELECT).eq("order_id", orderId).order("created_at", { ascending: false })
      .then(({ data }) => setTickets((data ?? []) as HelpTicket[]));
  }, [orderId]);
  useEffect(load, [load]);

  const send = async () => {
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.rpc("order_help", { order_id: orderId, kind, note });
    setBusy(false);
    if (e) return setError(e.message);
    setOpen(false);
    setKind("");
    setNote("");
    load();
  };

  return (
    <View style={s.box}>
      <T v="title">Ajuda com este pedido</T>
      {tickets.map((t) => (
        <View key={t.id} style={s.ticket}>
          <T v="body">{helpSubjectShort(t.subject)}</T>
          <T v="small">{helpStatusText(t)}</T>
        </View>
      ))}
      {open ? (
        <>
          <T v="muted">O que aconteceu?</T>
          {CUSTOMER_HELP_KINDS.map(([k, label]) => (
            <Pressable key={k} onPress={() => setKind(k)} accessibilityRole="radio" accessibilityState={{ selected: kind === k }} accessibilityLabel={label}
              style={[s.option, kind === k && s.optionOn]}>
              <T v="body">{label}</T>
            </Pressable>
          ))}
          <TextInput value={note} onChangeText={setNote} maxLength={500} multiline accessibilityLabel="Conte o que aconteceu"
            placeholder={kind === "outro" ? "Conte o que aconteceu" : "Quer contar mais? (opcional)"} placeholderTextColor={theme.muted} style={s.input} />
          {error ? <T v="accent">{error}</T> : null}
          {!kind ? <T v="small">Escolha um assunto acima para enviar.</T> : kind === "outro" && !note.trim() ? <T v="small">Escreva o que aconteceu para enviar.</T> : null}
          <Button label="Pedir ajuda" busy={busy} disabled={!kind || (kind === "outro" && !note.trim())} onPress={() => void send()} />
          <Button secondary label="Voltar" onPress={() => setOpen(false)} />
        </>
      ) : (
        <>
          {tickets.length === 0 ? <T v="muted">Algo deu errado? A central da sua cidade responde por aqui.</T> : null}
          <Button secondary label="Preciso de ajuda" onPress={() => setOpen(true)} />
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  box: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 16, gap: 10 },
  ticket: { borderRadius: radius.md, borderWidth: 1, borderColor: theme.border, padding: 12, gap: 4 },
  option: { borderRadius: radius.md, borderWidth: 1, borderColor: theme.border, paddingHorizontal: 14, minHeight: 48, justifyContent: "center" },
  optionOn: { borderColor: theme.accent, borderWidth: 2 },
  input: { borderRadius: radius.md, borderWidth: 1, borderColor: theme.border, padding: 12, minHeight: 72, color: theme.text, textAlignVertical: "top" },
});
