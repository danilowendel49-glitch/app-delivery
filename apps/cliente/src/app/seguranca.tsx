// Contatos de confiança (até 3) e quando o app lembra de avisá-los na corrida de mototáxi.
// Espelha o "Contatos de confiança" do Uber: o aviso sai do WhatsApp do próprio passageiro.
import { SHARE_MODES, type ShareMode } from "@app/shared";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { RequireLogin } from "../components/require-login";
import { Button, Field, Icon, Loading, ScreenHeader, T } from "../components/ui";
import { supabase } from "../lib/supabase";
import { theme, font, radius } from "../theme";

type Contact = { name: string; phone: string };

function maskPhone(v: string) {
  const d = v.replace(/\D/g, "").slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}`;
}

function Seguranca() {
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [mode, setMode] = useState<ShareMode>("nunca");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase.rpc("my_safety");
    const d = (data ?? {}) as { share_mode?: ShareMode; contacts?: Contact[] };
    setContacts((d.contacts ?? []).map((c) => ({ name: c.name, phone: maskPhone(c.phone) })));
    setMode(d.share_mode ?? "nunca");
  }, []);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);

  if (!contacts) return <Loading />;

  function edit(i: number, patch: Partial<Contact>) {
    setSaved(false);
    setContacts((list) => list!.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  }
  async function save() {
    setBusy(true);
    setError(null);
    const list = contacts!.filter((c) => c.name.trim() || c.phone.trim());
    const { error: err } = await supabase.rpc("trusted_contacts_save", { contacts: list, share_mode: mode });
    setBusy(false);
    if (err) return setError(err.message);
    setSaved(true);
    await load();
  }

  return (
    <SafeAreaView style={s.screen} edges={["top", "bottom"]}>
      <ScreenHeader title="Segurança nas corridas" subtitle="Contatos de confiança" fallback="/perfil" />
      <ScrollView contentContainerStyle={s.content}>
        <View style={s.card}>
          <T v="title">Contatos de confiança</T>
          <T v="small">Até 3 pessoas para acompanhar sua corrida de mototáxi. O aviso sai do seu WhatsApp, com o nome do piloto, a placa e o link do trajeto.</T>
          {contacts.map((c, i) => (
            <View key={i} style={s.contact}>
              <View style={s.contactHead}>
                <T v="title" style={{ fontSize: font.md, flex: 1 }}>Contato {i + 1}</T>
                <Pressable onPress={() => { setSaved(false); setContacts((l) => l!.filter((_, j) => j !== i)); }} accessibilityRole="button"
                  accessibilityLabel={`Tirar contato ${i + 1}`} hitSlop={8} style={s.remove}>
                  <Icon name="trash-outline" size={18} color={theme.muted} />
                </Pressable>
              </View>
              <Field label="Nome" value={c.name} onChange={(v) => edit(i, { name: v })} placeholder="Ex.: Mãe" maxLength={60} />
              <Field label="Celular" value={c.phone} onChange={(v) => edit(i, { phone: maskPhone(v) })} placeholder="(62) 99999-0000" keyboard="numeric" maxLength={16} />
            </View>
          ))}
          {contacts.length < 3 ? (
            <Button secondary label={contacts.length ? "Adicionar outro contato" : "Adicionar contato"} onPress={() => { setSaved(false); setContacts((l) => [...l!, { name: "", phone: "" }]); }} />
          ) : null}
        </View>

        <View style={s.card}>
          <T v="title">Quando lembrar de avisar</T>
          {SHARE_MODES.map((m) => (
            <Pressable key={m.key} style={[s.option, mode === m.key && s.optionOn]} onPress={() => { setSaved(false); setMode(m.key); }}
              accessibilityRole="radio" accessibilityState={{ checked: mode === m.key }}>
              <View style={[s.radio, mode === m.key && s.radioOn]} />
              <View style={{ flex: 1 }}>
                <T v="title" style={{ fontSize: font.md }}>{m.title}</T>
                <T v="small">{m.hint}</T>
              </View>
            </Pressable>
          ))}
        </View>

        <View style={[s.card, { gap: 6 }]}>
          <View style={s.row}><Icon name="shield-checkmark-outline" size={18} color={theme.accentText} /><T v="title">Na corrida você também tem</T></View>
          <T v="small">• PIN de embarque: só sobe na moto quando o piloto digita o seu PIN.</T>
          <T v="small">• Botão de emergência, que avisa a central na hora, e o 190.</T>
          <T v="small">• Se a moto ficar parada muito tempo no caminho, o app pergunta se está tudo bem.</T>
          <T v="small">• Depois da corrida, dá para pedir para não receber mais aquele piloto.</T>
        </View>

        {error ? <T v="small" style={{ color: theme.danger }}>{error}</T> : null}
        {saved ? <T v="small" style={{ color: theme.success }}>Salvo.</T> : null}
        <Button label="Salvar" onPress={() => void save()} busy={busy} />
      </ScrollView>
    </SafeAreaView>
  );
}

export default function Tela() {
  return <RequireLogin next="/seguranca"><Seguranca /></RequireLogin>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 14, paddingBottom: 32 },
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 10, borderWidth: 1, borderColor: theme.line },
  contact: { gap: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border, paddingTop: 10 },
  contactHead: { flexDirection: "row", alignItems: "center" },
  remove: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  option: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 52, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: theme.soft },
  optionOn: { backgroundColor: theme.tint, borderWidth: 1.5, borderColor: theme.accent },
  radio: { width: 20, height: 20, borderRadius: radius.pill, borderWidth: 2, borderColor: theme.control },
  radioOn: { borderColor: theme.accent, borderWidth: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40 },
});
