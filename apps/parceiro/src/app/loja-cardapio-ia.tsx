// Cadastrar o cardápio com inteligência artificial pelo celular: a loja tira foto (ou escolhe da galeria)
// do cardápio, ou cola o texto, confere o que foi lido e só então salva. Mesma leitura do painel da loja
// no computador (função importar-cardapio) e as mesmas regras: nada vai para o app sem a loja revisar,
// produto que já existe não é duplicado, só o preço muda.
import {
  buildImportRows, formatBRL, importBlockers, missingFromReading, normalizeImportedMenu, planMenuImport, shrinkSize,
  type ExistingCategory, type ExistingProduct, type PlannedProduct,
} from "@app/shared";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { Redirect, router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BackHeader, Field, MoneyField, SwitchRow, TextField } from "../components/form";
import { Button, Card, Chip, ErrorText, Icon, Loading, T } from "../components/ui";
import { newId } from "../lib/ids";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import { theme, font, fonts, radius } from "../theme";

const MAX_FILES = 8;
type Photo = { uri: string; width: number; height: number };
type Row = PlannedProduct & { key: string; checked: boolean };

/** Foto diminuída no aparelho (lado maior 2000 px), em JPEG base64: rápida no 4G e ainda legível para a leitura. */
async function photoBase64(p: Photo): Promise<string> {
  const ctx = ImageManipulator.manipulate(p.uri);
  const size = shrinkSize(p.width, p.height, 2000);
  if (size) ctx.resize(size);
  const image = await ctx.renderAsync();
  const out = await image.saveAsync({ compress: 0.75, format: SaveFormat.JPEG, base64: true });
  if (!out.base64) throw new Error("Não foi possível preparar a foto.");
  return out.base64;
}

export default function StoreMenuAI() {
  const { store } = useStore();
  const storeId = store?.id ?? null;
  const [categories, setCategories] = useState<ExistingCategory[] | null>(null);
  const [products, setProducts] = useState<(ExistingProduct & { active: boolean })[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [doubts, setDoubts] = useState<string[]>([]);
  const [simulated, setSimulated] = useState(false);
  const [publish, setPublish] = useState(true);
  const [gone, setGone] = useState<{ id: string; name: string; pause: boolean }[]>([]);

  const load = useCallback(async () => {
    if (!storeId) return;
    const [c, p] = await Promise.all([
      supabase.from("menu_categories").select("id, name").eq("store_id", storeId).order("position"),
      supabase.from("products").select("id, name, price_cents, active").eq("store_id", storeId),
    ]);
    setCategories((c.data ?? []) as ExistingCategory[]);
    setProducts(((p.data ?? []) as { id: string; name: string; price_cents: number; active: boolean }[]).map((x) => ({ id: x.id, name: x.name, priceCents: x.price_cents, active: x.active })));
  }, [storeId]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  if (store === null) return <Redirect href="/" />;
  if (!store || categories === null) return <Loading />;
  if (!store.screens.includes("cardapio")) {
    return (
      <SafeAreaView style={s.screen}><View style={s.content}>
        <BackHeader title="Cadastrar com IA" fallback="/loja/cardapio" />
        <Card><T v="title">Tela não liberada</T><T v="muted">Peça ao dono da loja para liberar o Cardápio para você em Equipe.</T></Card>
      </View></SafeAreaView>
    );
  }

  const pick = async (fromCamera: boolean) => {
    setError(null);
    try {
      if (fromCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) { setError("Permita o uso da câmera para tirar a foto (nas configurações do celular)."); return; }
      }
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.9, exif: false, allowsMultipleSelection: !fromCamera, selectionLimit: MAX_FILES - photos.length };
      const res = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      if (res.canceled) return;
      const next = [...photos, ...res.assets.map((a) => ({ uri: a.uri, width: a.width, height: a.height }))];
      if (next.length > MAX_FILES) setError(`São no máximo ${MAX_FILES} fotos por vez. Fiquei com as primeiras.`);
      setPhotos(next.slice(0, MAX_FILES));
    } catch {
      setError("Não foi possível abrir as fotos. Tente de novo.");
    }
  };

  const read = async () => {
    if (photos.length === 0 && !text.trim()) { setError("Tire uma foto do cardápio ou cole o texto."); return; }
    setError(null);
    setBusy(true);
    try {
      const files: { media_type: string; data: string }[] = [];
      for (const p of photos) files.push({ media_type: "image/jpeg", data: await photoBase64(p) });
      const { data, error: e } = await supabase.functions.invoke("importar-cardapio", { body: { store_id: store.id, files, text: text.trim(), link: "" } });
      if (e) {
        const detail = await (e as { context?: Response }).context?.json?.().catch(() => null);
        throw new Error(typeof detail?.error === "string" ? detail.error : "Não foi possível ler o cardápio. Confira a internet e tente de novo.");
      }
      const menu = normalizeImportedMenu(data?.menu);
      const plan = planMenuImport(menu, products);
      if (plan.length === 0) throw new Error(menu.doubts[0] ?? "Não achei produtos nesse material. Tente uma foto mais nítida ou cole o texto.");
      setRows(plan.map((p, i) => ({ ...p, key: String(i), checked: p.action !== "igual" && importBlockers(p).length === 0 })));
      setDoubts(menu.doubts);
      setGone(missingFromReading(menu, products).map((p) => ({ id: p.id, name: p.name, pause: false })));
      setSimulated(data?.simulated === true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível ler o cardápio.");
    } finally {
      setBusy(false);
    }
  };

  const patch = (key: string, change: Partial<Row>) => setRows((cur) => cur!.map((r) => (r.key === key ? { ...r, ...change } : r)));

  const save = async () => {
    const selected = rows!.filter((r) => r.checked);
    const built = buildImportRows({ storeId: store.id, selected, categories, publish, newId });
    setError(null);
    setBusy(true);
    try {
      if (built.categories.length) { const { error: e } = await supabase.from("menu_categories").insert(built.categories as never); if (e) throw e; }
      if (built.products.length) { const { error: e } = await supabase.from("products").insert(built.products as never); if (e) throw e; }
      if (built.groups.length) { const { error: e } = await supabase.from("option_groups").insert(built.groups as never); if (e) throw e; }
      if (built.options.length) { const { error: e } = await supabase.from("options").insert(built.options as never); if (e) throw e; }
      for (const u of built.priceUpdates) { const { error: e } = await supabase.from("products").update({ price_cents: u.price_cents }).eq("id", u.id); if (e) throw e; }
      const toPause = gone.filter((g) => g.pause).map((g) => g.id);
      if (toPause.length) { const { error: e } = await supabase.from("products").update({ active: false }).in("id", toPause).eq("store_id", store.id); if (e) throw e; }
      router.replace("/loja/cardapio");
    } catch {
      setError("Não foi possível salvar tudo. Confira a internet e veja o Cardápio antes de tentar de novo.");
      setBusy(false);
    }
  };

  // ---------------- Passo 1: enviar ----------------
  if (!rows) {
    return (
      <SafeAreaView style={s.screen}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <BackHeader title="Cadastrar com IA" subtitle="Tire foto do cardápio. Você confere tudo antes de salvar." fallback="/loja/cardapio" />
          <Card style={{ gap: 12 }}>
            <T v="title">Fotos do cardápio</T>
            <View style={s.row}>
              <Button label="Tirar foto" style={{ flex: 1 }} disabled={busy || photos.length >= MAX_FILES} onPress={() => { void pick(true); }} />
              <Button label="Da galeria" kind="secondary" style={{ flex: 1 }} disabled={busy || photos.length >= MAX_FILES} onPress={() => { void pick(false); }} />
            </View>
            <T v="small">Até {MAX_FILES} fotos. Uma página por foto, com boa luz.</T>
            {photos.length ? (
              <View style={s.row}>
                {photos.map((p, i) => (
                  <View key={`${p.uri}-${i}`} style={s.thumbWrap}>
                    <Image source={{ uri: p.uri }} style={s.thumb} accessibilityLabel={`Foto ${i + 1} do cardápio`} />
                    <Pressable accessibilityRole="button" accessibilityLabel={`Tirar a foto ${i + 1}`} disabled={busy} onPress={() => setPhotos(photos.filter((_, j) => j !== i))} style={s.thumbX}>
                      <Icon name="close" size={16} color={theme.onColor} />
                    </Pressable>
                  </View>
                ))}
              </View>
            ) : null}
          </Card>
          <Field label="Ou cole o texto do cardápio">
            <TextField label="Texto do cardápio" multiline value={text} onChange={setText} placeholder={"Ex.:\nX-Salada 18,00\nX-Bacon 22,00\nRefrigerante lata 6,00"} />
          </Field>
          <ErrorText>{error}</ErrorText>
          <Button label={busy ? "Lendo o cardápio…" : "Ler cardápio"} busy={busy} onPress={() => { void read(); }} />
          {busy ? <T v="small" style={{ textAlign: "center" }}>Cardápio grande pode levar um ou dois minutos.</T> : null}
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ---------------- Passo 2: revisar e salvar ----------------
  const selected = rows.filter((r) => r.checked);
  const newCount = selected.filter((r) => r.action === "novo").length;
  const priceCount = selected.filter((r) => r.action === "preco").length;
  const pauseCount = gone.filter((g) => g.pause).length;
  const shown = rows.filter((r) => r.action !== "igual");
  const sameCount = rows.length - shown.length;
  const categoryNames = [...new Set(shown.map((r) => r.categoryName))];
  const saveLabel = selected.length + pauseCount === 0 ? "Nada para salvar"
    : [newCount ? `Cadastrar ${newCount}` : null, priceCount ? `atualizar ${priceCount} ${priceCount === 1 ? "preço" : "preços"}` : null,
       pauseCount ? `pausar ${pauseCount}` : null].filter(Boolean).join(" e ").replace(/^[ap]/, (c) => c.toUpperCase());

  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <BackHeader title="Confira antes de salvar" subtitle={`Li ${rows.length} ${rows.length === 1 ? "produto" : "produtos"}. Corrija e desmarque o que não quer.`}
          fallback="/loja/cardapio" onBack={() => { if (!busy) { setRows(null); setError(null); } }} />
        {simulated ? (
          <Card style={s.tip}><T v="title" style={{ color: theme.tipText }}>Leitura de exemplo</T>
            <T v="small" style={{ color: theme.tipText }}>A chave da inteligência artificial ainda não foi colocada, então estes produtos são só um exemplo para você ver como funciona.</T></Card>
        ) : null}
        {doubts.length ? (
          <Card style={s.tip}><T v="title" style={{ color: theme.tipText }}>Pontos para conferir</T>
            {doubts.map((d) => <T key={d} v="small" style={{ color: theme.tipText }}>{d}</T>)}</Card>
        ) : null}
        {sameCount ? <T v="small">{sameCount} {sameCount === 1 ? "produto já está" : "produtos já estão"} no app com o mesmo preço. Nada muda neles.</T> : null}
        {shown.length === 0 ? <T v="muted">Nada novo nem preço diferente nesta leitura.</T> : null}

        {categoryNames.map((category) => (
          <View key={category} style={{ gap: 8 }}>
            <Field label="Categoria">
              <TextField label="Nome da categoria" value={category} onChange={(v) => setRows(rows.map((r) => (r.categoryName === category ? { ...r, categoryName: v } : r)))} />
            </Field>
            {shown.filter((r) => r.categoryName === category).map((r) => {
              const blockers = r.action === "novo" ? importBlockers(r) : [];
              const notes = r.action !== "novo" ? [] : [
                ...r.doubts.filter((d) => !(r.priceCents > 0 && d.startsWith("Não achei o preço"))),
                ...(blockers.length > 0 && !r.doubts.some((d) => d.startsWith("Não achei o preço")) ? [`Falta corrigir: ${blockers.join(", ")}.`] : []),
              ];
              return (
                <Card key={r.key} style={[{ gap: 8 }, !r.checked && blockers.length === 0 && { opacity: 0.6 }]}>
                  <View style={s.line}>
                    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: r.checked, disabled: blockers.length > 0 }} accessibilityLabel={`Cadastrar ${r.name}`}
                      disabled={blockers.length > 0} onPress={() => patch(r.key, { checked: !r.checked })} style={[s.check, r.checked && s.checkOn]} hitSlop={8}>
                      {r.checked ? <Icon name="checkmark" size={18} color={theme.onColor} /> : null}
                    </Pressable>
                    {r.action === "novo"
                      ? <TextInput style={s.name} value={r.name} accessibilityLabel="Nome do produto" onChangeText={(v) => patch(r.key, { name: v })} />
                      : <T v="title" style={{ flex: 1 }}>{r.name}</T>}
                  </View>
                  <MoneyField label={`Preço de ${r.name}`} value={r.priceCents || null} onChange={(v) => {
                    const priceCents = v ?? 0;
                    if (r.action === "novo") return patch(r.key, { priceCents, checked: importBlockers({ ...r, priceCents }).length === 0 ? r.checked || blockers.length > 0 : false });
                    const action = priceCents === 0 || priceCents === r.existingPriceCents ? "igual" : "preco";
                    patch(r.key, { priceCents: priceCents || (r.existingPriceCents ?? 0), action, checked: action === "preco" });
                  }} />
                  <View style={s.row}>
                    {r.action === "novo" ? <Chip label="Novo" tone="green" /> : null}
                    {r.action === "preco" ? <Chip label={`Já existe: de ${formatBRL(r.existingPriceCents ?? 0)} para ${formatBRL(r.priceCents)}`} tone="gold" /> : null}
                    {r.isDrink ? <Chip label="Bebida" /> : null}
                  </View>
                  {r.description && r.action === "novo" ? <T v="small">{r.description}</T> : null}
                  {r.groups.length > 0 && r.action === "novo" ? <T v="small">Escolhas: {r.groups.map((g) => `${g.name} (${g.options.length})`).join(" · ")}</T> : null}
                  {notes.map((d) => <T key={d} v="small" style={s.warn}>{d}</T>)}
                </Card>
              );
            })}
          </View>
        ))}

        {gone.length ? (
          <Card style={{ gap: 8 }}>
            <T v="title">Não apareceram nesta leitura</T>
            <T v="small">Estão no app, mas não vieram no cardápio enviado. Se saíram do cardápio, marque para pausar (dá para voltar depois).</T>
            {gone.map((g) => <SwitchRow key={g.id} label={`Pausar ${g.name}`} value={g.pause} onChange={(v) => setGone(gone.map((x) => (x.id === g.id ? { ...x, pause: v } : x)))} />)}
          </Card>
        ) : null}

        <SwitchRow label="Mostrar os produtos novos no app assim que salvar" value={publish} onChange={setPublish} />
        <T v="small">Produto que já existe não é duplicado nem perde os complementos: só o preço muda. Depois, abra cada produto novo para colocar a foto.</T>
        <ErrorText>{error}</ErrorText>
        <Button label={saveLabel} busy={busy} disabled={selected.length + pauseCount === 0} onPress={() => { void save(); }} />
        <Button label="Voltar e ler de novo" kind="secondary" disabled={busy} onPress={() => { setRows(null); setError(null); }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  row: { flexDirection: "row", gap: 8, flexWrap: "wrap", alignItems: "center" },
  line: { flexDirection: "row", alignItems: "center", gap: 12 },
  thumbWrap: { width: 76, height: 76 },
  thumb: { width: 76, height: 76, borderRadius: radius.sm, backgroundColor: theme.surface2 },
  thumbX: { position: "absolute", top: 4, right: 4, width: 24, height: 24, borderRadius: radius.pill, backgroundColor: theme.scrim, alignItems: "center", justifyContent: "center" },
  check: { width: 28, height: 28, borderRadius: radius.xs, borderWidth: 2, borderColor: theme.border, alignItems: "center", justifyContent: "center" },
  checkOn: { backgroundColor: theme.accent, borderColor: theme.accent },
  name: { flex: 1, minWidth: 0, minHeight: 44, color: theme.text, fontFamily: fonts.bold, fontSize: font.base, borderBottomWidth: 1, borderBottomColor: theme.border },
  tip: { backgroundColor: theme.tipBg, gap: 4 },
  warn: { color: theme.tipText, backgroundColor: theme.tipBg, borderRadius: radius.sm, paddingHorizontal: 8, paddingVertical: 6 },
});
