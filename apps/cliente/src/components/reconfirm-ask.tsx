// A loja demorou para aceitar e perguntou se o cliente ainda quer o pedido (decisão do Danilo de 29/12).
// Sim: o pedido entra direto em preparo. Não, ou sem resposta até a hora: cancela e o dinheiro volta.
import { clockBR } from "@app/shared";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { supabase } from "../lib/supabase";
import { theme, radius } from "../theme";
import { Button, Icon, T } from "./ui";

export type Reconfirm = { asked_at: string; expires_at: string; answer: "sim" | "nao" | null } | null | undefined;

export function ReconfirmAsk({ orderId, reconfirm, onAnswered }: { orderId: string; reconfirm: Reconfirm; onAnswered: () => void }) {
  const [busy, setBusy] = useState<"sim" | "nao" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const until = reconfirm?.expires_at;
  // Some sozinho quando a hora de responder passa
  useEffect(() => {
    if (!until) return;
    const t = setTimeout(() => setExpired(true), Math.max(0, new Date(until).getTime() - Date.now()));
    return () => clearTimeout(t);
  }, [until]);
  if (!reconfirm || reconfirm.answer || expired) return null;

  const answer = async (wants: boolean) => {
    setBusy(wants ? "sim" : "nao");
    setError(null);
    const { error: e } = await supabase.rpc("customer_answer_reconfirm", { order_id: orderId, wants });
    setBusy(null);
    if (e) { setError(e.message); return; }
    onAnswered();
  };
  return (
    <View style={s.card} accessibilityRole="alert">
      <View style={s.icon}><Icon name="help-circle" size={22} color={theme.accent} /></View>
      <View style={{ flex: 1, gap: 6 }}>
        <T v="title">Você ainda quer este pedido?</T>
        <T v="muted">A loja demorou para aceitar. Se você disser Sim, ela começa a preparar agora. Se disser Não, o pedido é cancelado e, se já pagou, o dinheiro volta para você.</T>
        <T v="small">Responda até {clockBR(reconfirm.expires_at)}. Sem resposta, o pedido é cancelado.</T>
        <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
          <Button label="Sim, quero" onPress={() => void answer(true)} busy={busy === "sim"} disabled={busy !== null} style={{ flex: 1, minHeight: 44 }} />
          <Button label="Não quero" secondary onPress={() => void answer(false)} busy={busy === "nao"} disabled={busy !== null} style={{ flex: 1, minHeight: 44 }} />
        </View>
        {error ? <T v="small" style={{ color: theme.danger }}>{error}</T> : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { flexDirection: "row", gap: 12, backgroundColor: theme.tint, borderRadius: radius.lg, padding: 14, borderWidth: 1, borderColor: theme.accent },
  icon: { width: 40, height: 40, borderRadius: radius.pill, backgroundColor: theme.surface, alignItems: "center", justifyContent: "center" },
});
