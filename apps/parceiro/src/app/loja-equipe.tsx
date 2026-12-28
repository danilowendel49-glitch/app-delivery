// Equipe da loja pelo celular (só o dono): pôr e tirar funcionário e escolher as telas de cada um.
// As mesmas funções do banco do painel da loja no computador (store_team, store_add_staff,
// store_remove_staff, store_set_staff_screens). Equipe e chave Pix ficam sempre só com o dono.
import { STORE_SCREENS, storeScreensText } from "@app/shared";
import { Redirect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BackHeader, Field, SwitchRow, TextField } from "../components/form";
import { Button, Card, Chip, ErrorText, Loading, T } from "../components/ui";
import { friendly } from "../lib/errors";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";

type Member = { role_id: string; name: string | null; phone: string | null; role: string; since: string; screens: string[] };
const cleanName = (n: string | null) => (n ?? "Sem nome").replace(/\s*\(teste\)\s*/i, "").trim();
const dmy = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" });

export default function StoreTeam() {
  const { store } = useStore();
  const storeId = store?.id ?? null;
  const [rows, setRows] = useState<Member[] | null>(null);
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!storeId) return;
    void supabase.rpc("store_team", { store: storeId }).then(({ data, error: e }) => {
      if (e) { setError(friendly(e)); setRows([]); } else setRows(data as unknown as Member[]);
    });
  }, [storeId]);
  useEffect(() => { load(); }, [load]);

  if (store === null) return <Redirect href="/" />;
  if (!store || rows === null) return <Loading />;
  if (!store.isOwner) {
    return (
      <SafeAreaView style={s.screen}><View style={s.content}>
        <BackHeader title="Equipe" />
        <Card><T v="title">Só o dono da loja</T><T v="muted">Quem cuida da equipe é o dono da loja.</T></Card>
      </View></SafeAreaView>
    );
  }

  const say = (text: string | null, err: string | null = null) => { setOk(text); setError(err); };
  const add = async () => {
    setBusy("add");
    const { data, error: e } = await supabase.rpc("store_add_staff", { store: store.id, phone });
    setBusy(null);
    if (e) return say(null, friendly(e));
    say(`${cleanName((data as { name: string | null }).name)} entrou na equipe, com Pedidos e Cardápio. Escolha as outras telas abaixo.`);
    setPhone("");
    load();
  };
  const remove = async (m: Member) => {
    setBusy(m.role_id);
    const { error: e } = await supabase.rpc("store_remove_staff", { role_id: m.role_id });
    setBusy(null);
    setConfirm(null);
    if (e) return say(null, friendly(e));
    say(`${cleanName(m.name)} saiu da equipe.`);
    load();
  };
  const toggle = async (m: Member, screen: string) => {
    const next = m.screens.includes(screen) ? m.screens.filter((x) => x !== screen) : [...m.screens, screen];
    setRows((list) => list?.map((x) => (x.role_id === m.role_id ? { ...x, screens: next } : x)) ?? list);
    const { error: e } = await supabase.rpc("store_set_staff_screens", { role_id: m.role_id, screens: next });
    if (e) { say(null, friendly(e)); load(); } else say(`Telas de ${cleanName(m.name)}: ${storeScreensText(next)}.`);
  };

  const owners = rows.filter((m) => m.role === "loja_dono");
  const staff = rows.filter((m) => m.role === "loja_funcionario");
  const digits = phone.replace(/\D/g, "");

  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <BackHeader title="Equipe" subtitle="Quem pode entrar nesta loja e o que cada um usa" />
        {ok ? <Card style={s.ok}><T v="body" style={{ color: theme.greenSoft }}>{ok}</T></Card> : null}
        <ErrorText>{error}</ErrorText>

        <Card style={{ gap: 12 }}>
          <T v="h2">Adicionar funcionário</T>
          <Field label="Telefone do funcionário" hint="A pessoa precisa ter entrado no app pelo menos uma vez com o telefone dela.">
            <TextField label="Telefone do funcionário" keyboard="phone-pad" maxLength={16} placeholder="(64) 99999-9999" value={phone} onChange={setPhone} />
          </Field>
          <Button label="Adicionar" busy={busy === "add"} disabled={digits.length < 10} onPress={() => { void add(); }} />
        </Card>

        {owners.map((m) => (
          <Card key={m.role_id} style={s.member}>
            <View style={{ flex: 1, gap: 2 }}>
              <T v="title">{cleanName(m.name)}</T>
              <T v="small">{m.phone ?? "—"} · desde {dmy.format(new Date(m.since))}</T>
            </View>
            <Chip label="Dono · todas as telas" tone="accent" />
          </Card>
        ))}
        {staff.length === 0 ? <T v="muted">Nenhum funcionário ainda.</T> : null}
        {staff.map((m) => (
          <Card key={m.role_id} style={{ gap: 10 }}>
            <View style={s.member}>
              <View style={{ flex: 1, gap: 2 }}>
                <T v="title">{cleanName(m.name)}</T>
                <T v="small">{m.phone ?? "—"} · desde {dmy.format(new Date(m.since))}</T>
              </View>
              <Chip label="Funcionário" />
            </View>
            <T v="small">Marque o que esta pessoa pode usar. Equipe e chave Pix ficam sempre só com o dono, e falar com a central é de todos.</T>
            {STORE_SCREENS.map(([key, label, hint]) => (
              <SwitchRow key={key} label={label} hint={hint} value={m.screens.includes(key)} onChange={() => { void toggle(m, key); }} />
            ))}
            {confirm === m.role_id ? (
              <View style={{ gap: 8 }}>
                <T v="body">Tirar {cleanName(m.name)} da equipe? A pessoa deixa de entrar nesta loja.</T>
                <Button label="Sim, tirar da equipe" busy={busy === m.role_id} onPress={() => { void remove(m); }} />
                <Button label="Cancelar" kind="secondary" onPress={() => setConfirm(null)} />
              </View>
            ) : <Button label="Tirar da equipe" kind="secondary" onPress={() => setConfirm(m.role_id)} />}
          </Card>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  member: { flexDirection: "row", alignItems: "center", gap: 12 },
  ok: { borderWidth: 1, borderColor: theme.green },
});
