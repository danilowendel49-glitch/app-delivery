// "Tive um problema": o entregador avisa a central sem sair da tela da entrega.
import { HELP_TICKET_SELECT, PARTNER_HELP_KINDS, helpStatusText, helpSubjectShort, type HelpTicket } from "@app/shared";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { friendly } from "../lib/errors";
import { supabase } from "../lib/supabase";
import { theme, radius } from "../theme";
import { SosButton } from "./partner-safety";
import { Button, Card, ErrorText, T } from "./ui";

export function PartnerProblem({ orderId }: { orderId: string }) {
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
    if (e) return setError(friendly(e));
    setOpen(false);
    setKind("");
    setNote("");
    load();
  };

  return (
    <Card style={{ gap: 10 }}>
      {tickets.map((t) => (
        <View key={t.id} style={{ gap: 2 }}>
          <T v="body">{helpSubjectShort(t.subject)}</T>
          <T v="small">{helpStatusText(t)}</T>
        </View>
      ))}
      {open ? (
        <>
          <T v="title">O que aconteceu?</T>
          {PARTNER_HELP_KINDS.map(([k, label]) => (
            <Pressable key={k} onPress={() => setKind(k)} accessibilityRole="radio" accessibilityState={{ selected: kind === k }} accessibilityLabel={label}
              style={[s.option, kind === k && s.optionOn]}>
              <T v="body">{label}</T>
            </Pressable>
          ))}
          <TextInput value={note} onChangeText={setNote} maxLength={500} accessibilityLabel="Conte o que aconteceu"
            placeholder={kind === "outro" ? "Conte o que aconteceu" : "Quer contar mais? (opcional)"} placeholderTextColor={theme.muted} style={s.input} />
          <ErrorText>{error}</ErrorText>
          <Button label="Avisar a central" busy={busy} disabled={!kind || (kind === "outro" && !note.trim())} onPress={() => void send()} />
          <Button label="Voltar" kind="secondary" onPress={() => setOpen(false)} />
        </>
      ) : (
        <>
          <Button label="Tive um problema" kind="secondary" onPress={() => setOpen(true)} />
          <SosButton />
        </>
      )}
    </Card>
  );
}

const s = StyleSheet.create({
  option: { borderRadius: radius.md, borderWidth: 1, borderColor: theme.border, paddingHorizontal: 14, minHeight: 48, justifyContent: "center" },
  optionOn: { borderColor: theme.accent, backgroundColor: theme.surface2 },
  input: { backgroundColor: theme.surface2, borderRadius: radius.md, paddingHorizontal: 14, minHeight: 52, color: theme.text },
});
