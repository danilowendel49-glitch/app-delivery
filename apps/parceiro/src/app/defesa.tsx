// Casos da central sobre o entregador: o que aconteceu, prazo e defesa com fotos, e a decisão do franqueado com o motivo.
// Enquanto se defende, o entregador continua trabalhando (só caso grave para na hora).
import { caseDateText, caseStatusText, type PartnerCase } from "@app/shared";
import * as ImagePicker from "expo-image-picker";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BackHeader } from "../components/form";
import { buzz } from "../components/motion";
import { Button, Card, Chip, ErrorText, Loading, T } from "../components/ui";
import { friendly } from "../lib/errors";
import { supabase } from "../lib/supabase";
import { theme, font, fonts, radius } from "../theme";

const DECISION_TONE = { arquivado: "green", advertencia: "gold", suspensao: "gold", desligamento: "neutral" } as const;

export default function Defesa() {
  const [list, setList] = useState<PartnerCase[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    void supabase.rpc("partner_my_cases").then(({ data, error: e }) => {
      if (e) { setError(friendly(e)); setList((l) => l ?? []); return; }
      setList((data ?? []) as unknown as PartnerCase[]);
    });
  }, []);
  useEffect(load, [load]);

  return (
    <SafeAreaView style={s.screen}>
      <View style={s.top}><BackHeader title="Casos e defesa" fallback="/perfil" /></View>
      {list === null ? <Loading /> : (
        <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
          <T v="small">Quando a central recebe uma reclamação sobre você, ela abre um caso com o motivo. Você tem um prazo para explicar o seu lado, e só depois o franqueado decide.</T>
          <ErrorText>{error}</ErrorText>
          {list.length === 0 ? <Card><T v="muted">Nenhum caso aberto sobre você. Continue assim!</T></Card> : null}
          {list.map((c) => <CaseCard key={c.id} c={c} onChange={load} />)}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function CaseCard({ c, onChange }: { c: PartnerCase; onChange: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editing = c.defense_open && !c.defense_at;

  const send = async () => {
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.rpc("partner_case_defense", { case_id: c.id, defense: text });
    setBusy(false);
    if (e) return setError(friendly(e));
    buzz("sucesso");
    onChange();
  };

  // Foto da defesa (print, comprovante): câmera ou galeria; sobe para o Storage e entra no caso
  const addPhoto = async () => {
    setError(null);
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.5, exif: false });
    const asset = res.canceled ? null : res.assets[0];
    if (!asset) return;
    setSending(true);
    try {
      const mime = asset.mimeType ?? "image/jpeg";
      const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
      const path = `${c.id}/defesa-${Date.now().toString(36)}.${ext}`;
      const body = await (await fetch(asset.uri)).arrayBuffer();
      const { error: up } = await supabase.storage.from("partner-cases").upload(path, body, { contentType: mime });
      if (up) throw new Error("Não conseguimos enviar a foto. Confira a internet e tente de novo.");
      const { error: e } = await supabase.rpc("case_add_photo", { case_id: c.id, path });
      if (e) throw new Error(friendly(e));
      onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não conseguimos enviar a foto.");
    } finally {
      setSending(false);
    }
  };

  return (
    <Card style={{ gap: 10 }}>
      <View style={s.between}>
        <T v="title" style={{ flex: 1 }}>{c.reason_label}</T>
        {c.decision ? <Chip label={c.decision === "arquivado" ? "Arquivado" : c.decision === "advertencia" ? "Advertência" : c.decision === "suspensao" ? "Suspensão" : "Desligado"} tone={DECISION_TONE[c.decision]} />
          : <Chip label={c.held ? "Parado" : "Em aberto"} tone="gold" />}
      </View>
      <T v="small">Aberto em {caseDateText(c.opened_at)}{c.order_number ? ` · pedido #${c.order_number}` : ""}</T>
      <T v="body">{c.details}</T>
      {c.evidence.length ? <T v="small">A central juntou {c.evidence.length} foto(s) como prova.</T> : null}
      {c.held && c.hold_note ? <T v="small" style={{ color: theme.gold }}>Parado até a decisão: {c.hold_note}</T> : null}
      <T v="title" style={{ fontSize: font.md }}>{caseStatusText(c)}</T>

      {c.decision ? (
        <View style={s.box}>
          <T v="small" style={{ fontFamily: fonts.bold }}>Motivo da decisão</T>
          <T v="body">{c.decision_note}</T>
        </View>
      ) : null}

      {c.defense_at ? (
        <View style={s.box}>
          <T v="small" style={{ fontFamily: fonts.bold }}>Sua defesa · {caseDateText(c.defense_at)}</T>
          <T v="body">{c.defense}</T>
          {c.defense_evidence.length ? <T v="small">{c.defense_evidence.length} foto(s) enviada(s)</T> : null}
        </View>
      ) : null}

      {editing ? (
        <>
          <TextInput value={text} onChangeText={setText} maxLength={2000} multiline accessibilityLabel="Sua defesa"
            placeholder="Conte o seu lado: o que aconteceu, horário, com quem falou" placeholderTextColor={theme.muted} style={s.input} />
          {c.defense_evidence.length ? <T v="small">{c.defense_evidence.length} foto(s) junto da defesa</T> : null}
          <Button label={sending ? "Enviando a foto…" : "Juntar foto ou print"} kind="secondary" busy={sending} disabled={c.defense_evidence.length >= 5} onPress={() => void addPhoto()} />
          <Button label="Mandar minha defesa" busy={busy} disabled={text.trim().length < 10} onPress={() => void send()} />
        </>
      ) : null}
      <ErrorText>{error}</ErrorText>
    </Card>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background, paddingHorizontal: 16, gap: 10 },
  top: { paddingTop: 8 },
  between: { flexDirection: "row", alignItems: "center", gap: 8 },
  box: { backgroundColor: theme.surface2, borderRadius: radius.md, padding: 12, gap: 4 },
  input: { backgroundColor: theme.surface2, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12, minHeight: 96, color: theme.text, textAlignVertical: "top" },
});
