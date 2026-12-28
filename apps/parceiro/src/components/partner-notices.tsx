// Janela com os avisos da central que o entregador ainda não leu. Fecha com "Entendi".
// É só informação: o aviso não impede ninguém de ficar online nem de receber pedidos.
import { useEffect, useState } from "react";
import { Modal, ScrollView, View } from "react-native";
import { supabase } from "../lib/supabase";
import { theme, radius } from "../theme";
import { Button, ErrorText, T } from "./ui";

type Notice = { id: string; title: string; body: string; created_at: string };

export function PartnerNotices() {
  const [list, setList] = useState<Notice[]>([]);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = () => void supabase.rpc("partner_pending_notices").then(({ data }) => {
      if (active) setList((data ?? []) as unknown as Notice[]);
    });
    load();
    const t = setInterval(load, 5 * 60_000);
    return () => { active = false; clearInterval(t); };
  }, [version]);

  const n = list[0];
  if (!n) return null;
  const read = async () => {
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.rpc("partner_read_notice", { notice_id: n.id });
    setBusy(false);
    if (e) return setError(e.message);
    setVersion((v) => v + 1);
  };
  return (
    <Modal transparent animationType="fade" visible onRequestClose={() => void read()}>
      <View style={{ flex: 1, backgroundColor: theme.scrim, justifyContent: "center", padding: 20 }}>
        <View style={{ backgroundColor: theme.surface, borderRadius: radius.lg, padding: 20, gap: 12, maxHeight: "85%" }} accessibilityViewIsModal>
          <T v="small">Aviso da central{list.length > 1 ? ` · 1 de ${list.length}` : ""}</T>
          <T v="title">{n.title}</T>
          <ScrollView style={{ maxHeight: 360 }}><T>{n.body}</T></ScrollView>
          {error ? <ErrorText>{error}</ErrorText> : null}
          <Button label="Entendi" onPress={() => void read()} busy={busy} />
        </View>
      </View>
    </Modal>
  );
}
