// Categorias pelo celular: criar, mudar o nome, subir e descer na ordem, esconder e apagar (só vazia).
import { plural } from "@app/shared";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BackHeader, TextField } from "../components/form";
import { Button, Card, Chip, ErrorText, Icon, Loading, T } from "../components/ui";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import { theme, font, fonts, radius } from "../theme";

type Category = { id: string; name: string; position: number; active: boolean; pizza_config: unknown; products: { count: number }[] };

export default function StoreCategories() {
  const { store } = useStore();
  const storeId = store?.id ?? null;
  const [rows, setRows] = useState<Category[] | null>(null);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!storeId) return;
    const { data, error: e } = await supabase.from("menu_categories").select("id, name, position, active, pizza_config, products(count)").eq("store_id", storeId).order("position");
    if (e) { setError("Não foi possível carregar. Confira a internet."); setRows((r) => r ?? []); return; }
    setRows((data ?? []) as unknown as Category[]);
  }, [storeId]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  if (!store || rows === null) return <Loading />;
  const allowed = store.screens.includes("cardapio");

  const run = async (fn: () => PromiseLike<{ error: unknown }>, fail = "Não foi possível salvar. Confira a internet.") => {
    setBusy(true);
    setError(null);
    const { error: e } = await fn();
    setBusy(false);
    if (e) { setError(fail); return false; }
    await load();
    return true;
  };

  const add = async () => {
    const n = name.trim();
    if (n.length < 2) { setError("Escreva o nome da categoria (ex.: Salgados, Bebidas, Doces)."); return; }
    const position = rows.reduce((m, c) => Math.max(m, c.position), -1) + 1;
    if (await run(() => supabase.from("menu_categories").insert({ store_id: store.id, name: n, position }))) setName("");
  };
  const rename = async () => {
    if (!editing) return;
    const n = editing.name.trim();
    if (n.length < 2) { setError("O nome precisa de pelo menos 2 letras."); return; }
    if (await run(() => supabase.from("menu_categories").update({ name: n }).eq("id", editing.id))) setEditing(null);
  };
  // Troca de lugar com a vizinha: grava as duas posições
  const move = async (i: number, dir: -1 | 1) => {
    const a = rows[i]!;
    const b = rows[i + dir];
    if (!b) return;
    setRows(rows.map((c, j) => (j === i ? b : j === i + dir ? a : c)));
    await run(async () => {
      const r1 = await supabase.from("menu_categories").update({ position: b.position }).eq("id", a.id);
      if (r1.error) return r1;
      return supabase.from("menu_categories").update({ position: a.position }).eq("id", b.id);
    });
  };
  const remove = async (c: Category) => {
    if (armed !== c.id) { setArmed(c.id); return; }
    setArmed(null);
    await run(() => supabase.from("menu_categories").delete().eq("id", c.id), "Não foi possível apagar. Tire os produtos dela antes.");
  };

  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <BackHeader title="Categorias" subtitle="São as seções do cardápio, na ordem em que o cliente vê." fallback="/loja/cardapio" />
        {!allowed ? <Card><T v="title">Tela não liberada</T><T v="muted">Peça ao dono da loja para liberar o Cardápio para você em Equipe.</T></Card> : (
          <>
            <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
              <View style={{ flex: 1 }}><TextField label="Nome da categoria nova" value={name} onChange={setName} placeholder="Nova categoria. Ex.: Salgados" maxLength={40} /></View>
              <Button label="Criar" onPress={add} busy={busy} style={{ minWidth: 90 }} />
            </View>
            <ErrorText>{error}</ErrorText>
            {rows.length === 0 ? <Card><T v="title">Nenhuma categoria ainda</T><T v="muted">Crie a primeira acima. Ex.: Salgados, Doces, Bebidas.</T></Card> : null}
            {rows.map((c, i) => {
              const count = c.products?.[0]?.count ?? 0;
              return (
                <View key={c.id} style={[s.item, !c.active && { opacity: 0.7 }]}>
                  <View style={{ gap: 4 }}>
                    <Pressable accessibilityRole="button" accessibilityLabel={`Subir ${c.name}`} disabled={i === 0 || busy} onPress={() => move(i, -1)} style={[s.arrow, i === 0 && { opacity: 0.3 }]}>
                      <Icon name="chevron-up" size={20} />
                    </Pressable>
                    <Pressable accessibilityRole="button" accessibilityLabel={`Descer ${c.name}`} disabled={i === rows.length - 1 || busy} onPress={() => move(i, 1)} style={[s.arrow, i === rows.length - 1 && { opacity: 0.3 }]}>
                      <Icon name="chevron-down" size={20} />
                    </Pressable>
                  </View>
                  <View style={{ flex: 1, gap: 6 }}>
                    {editing?.id === c.id ? (
                      <View style={{ gap: 8 }}>
                        <TextField label="Novo nome" value={editing.name} onChange={(v) => setEditing({ id: c.id, name: v })} maxLength={40} autoFocus />
                        <View style={{ flexDirection: "row", gap: 8 }}>
                          <Button label="Cancelar" kind="secondary" onPress={() => setEditing(null)} style={{ flex: 1 }} />
                          <Button label="Salvar" onPress={rename} busy={busy} style={{ flex: 1 }} />
                        </View>
                      </View>
                    ) : (
                      <>
                        <T v="title" style={{ fontSize: font.base }}>{c.name}</T>
                        <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                          <Chip label={plural(count, "produto", "produtos")} />
                          {!c.active ? <Chip label="Escondida" tone="danger" /> : null}
                          {c.pizza_config ? <Chip label="Pizzas (no computador)" tone="gold" /> : null}
                        </View>
                        <View style={{ flexDirection: "row", gap: 14, flexWrap: "wrap" }}>
                          <Pressable accessibilityRole="button" onPress={() => setEditing({ id: c.id, name: c.name })} style={s.link}><T v="accent">Mudar nome</T></Pressable>
                          <Pressable accessibilityRole="button" onPress={() => run(() => supabase.from("menu_categories").update({ active: !c.active }).eq("id", c.id))} style={s.link}>
                            <T v="accent">{c.active ? "Esconder" : "Mostrar"}</T>
                          </Pressable>
                          {count === 0 ? (
                            <Pressable accessibilityRole="button" onPress={() => remove(c)} style={s.link}>
                              <T v="small" style={{ color: theme.danger, fontFamily: fonts.bold }}>{armed === c.id ? "Toque de novo para apagar" : "Apagar"}</T>
                            </Pressable>
                          ) : null}
                        </View>
                      </>
                    )}
                  </View>
                </View>
              );
            })}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  item: { flexDirection: "row", gap: 12, backgroundColor: theme.surface, borderRadius: radius.lg, padding: 12, alignItems: "center" },
  arrow: { width: 40, height: 36, borderRadius: radius.sm, backgroundColor: theme.surface2, alignItems: "center", justifyContent: "center" },
  link: { minHeight: 36, justifyContent: "center" },
});
