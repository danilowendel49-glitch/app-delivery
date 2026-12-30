// Produto pelo celular, pensado para a loja pequena (quem faz em casa, sem computador).
// Na frente só o que importa: foto, nome, preço e categoria. O resto fica em "Mais opções".
// Escolhas do cliente (adicionais, sabor, tamanho) usam os complementos prontos da loja: cria uma vez e marca em cada produto.
// Pizza por tamanho e combo são feitos no computador; aqui eles mudam só foto, descrição e se aparecem.
import { MOBILE_PHOTO_MAX_SIDE, SALE_UNIT_LABEL, formatBRL, promoDayEnd, promoEnded, promoEndText, type MenuOptionGroup, type OptionPricing, type SaleUnit } from "@app/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Image } from "../components/photo";
import { SafeAreaView } from "react-native-safe-area-context";
import { PreviewFrame, PreviewProductPage, PreviewProductRow } from "../components/customer-preview";
import { BackHeader, Choice, Field, MoneyField, SwitchRow, TextField } from "../components/form";
import { Button, Card, Chip, ErrorText, Icon, Loading, T } from "../components/ui";
import { pickPhoto, uploadStorePhoto } from "../lib/menu-photo";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import { theme, font, radius } from "../theme";

type Category = { id: string; name: string; position: number; pizza_config: unknown };
type SetItem = { id: string; name: string; price_cents: number; active: boolean; position: number };
type OptionSet = { id: string; name: string; min_choices: number; max_choices: number; required: boolean; pricing: OptionPricing; position: number; option_set_items: SetItem[] };
type DbGroup = {
  id: string; name: string; min_choices: number; max_choices: number; required: boolean; pricing: OptionPricing; position: number; set_id: string | null; source_key: string | null;
  options: { id: string; name: string; price_cents: number; active: boolean; position: number }[];
};
type Draft = {
  name: string; description: string; price_cents: number | null; original_price_cents: number | null; promo_ends_at: string | null; category_id: string | null;
  photo_url: string | null; active: boolean; stock: number | null; unit: SaleUnit;
};
type NewSet = { name: string; kind: "varios" | "um"; items: { name: string; price_cents: number | null }[] };

const UNITS: SaleUnit[] = ["unidade", "kg", "porcao"];
const EMPTY: Draft = { name: "", description: "", price_cents: null, original_price_cents: null, promo_ends_at: null, category_id: null, photo_url: null, active: true, stock: null, unit: "unidade" };
const NEW_SET: NewSet = { name: "", kind: "varios", items: [{ name: "", price_cents: null }, { name: "", price_cents: null }] };

const setToGroup = (s: OptionSet): MenuOptionGroup => ({
  id: s.id, name: s.name, min: s.min_choices, max: s.max_choices, required: s.required, pricing: s.pricing,
  options: [...s.option_set_items].sort((a, b) => a.position - b.position).map((i) => ({ id: i.id, name: i.name, priceCents: i.price_cents, active: i.active })),
});
const dbToGroup = (g: DbGroup): MenuOptionGroup => ({
  id: g.id, name: g.name, min: g.min_choices, max: g.max_choices, required: g.required, pricing: g.pricing,
  options: [...g.options].sort((a, b) => a.position - b.position).map((o) => ({ id: o.id, name: o.name, priceCents: o.price_cents, active: o.active })),
});

function confirmWeb(text: string) {
  // No celular a confirmação é o segundo toque no botão; no navegador do computador, a caixa padrão
  return Platform.OS === "web" && typeof window !== "undefined" ? window.confirm(text) : true;
}

export default function StoreProduct() {
  const { id, categoria } = useLocalSearchParams<{ id?: string; categoria?: string }>();
  const { store } = useStore();
  const storeId = store?.id ?? null;
  const [draft, setDraft] = useState<Draft | null>(id ? null : { ...EMPTY, category_id: categoria ?? null });
  const [categories, setCategories] = useState<Category[]>([]);
  const [sets, setSets] = useState<OptionSet[]>([]);
  const [ownGroups, setOwnGroups] = useState<DbGroup[]>([]);
  const [appliedSets, setAppliedSets] = useState<string[]>([]);
  const [chosenSets, setChosenSets] = useState<string[]>([]);
  const [lock, setLock] = useState<null | "pizza" | "combo">(null);
  const [more, setMore] = useState(false);
  const [preview, setPreview] = useState(false);
  const [newCat, setNewCat] = useState<string | null>(null);
  const [newSet, setNewSet] = useState<NewSet | null>(null);
  const [busy, setBusy] = useState<null | "photo" | "save" | "cat" | "set" | "delete">(null);
  const [armedDelete, setArmedDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!storeId) return;
    const [c, s] = await Promise.all([
      supabase.from("menu_categories").select("id, name, position, pizza_config").eq("store_id", storeId).order("position"),
      supabase.from("option_sets").select("id, name, min_choices, max_choices, required, pricing, position, option_set_items(id, name, price_cents, active, position)").eq("store_id", storeId).order("position"),
    ]);
    setCategories((c.data ?? []) as Category[]);
    setSets((s.data ?? []) as OptionSet[]);
    if (!id) return;
    const { data, error: e } = await supabase.from("products")
      .select("name, description, price_cents, original_price_cents, promo_ends_at, category_id, photo_url, active, stock, unit, pizza_size, product_components!product_components_product_id_fkey(component_id), option_groups(id, name, min_choices, max_choices, required, pricing, position, set_id, source_key, options(id, name, price_cents, active, position))")
      .eq("id", id).eq("store_id", storeId).single();
    if (e || !data) { setError("Não encontramos este produto. Ele pode ter sido apagado."); return; }
    const groups = [...(data.option_groups as DbGroup[])].sort((a, b) => a.position - b.position);
    const applied = groups.map((g) => g.set_id).filter((x): x is string => Boolean(x));
    setAppliedSets(applied);
    setChosenSets(applied);
    setOwnGroups(groups.filter((g) => !g.set_id));
    setLock(data.pizza_size ? "pizza" : (data.product_components as unknown[]).length > 0 ? "combo" : null);
    setDraft({
      name: data.name, description: data.description ?? "", price_cents: data.price_cents, original_price_cents: data.original_price_cents, promo_ends_at: data.promo_ends_at,
      category_id: data.category_id, photo_url: data.photo_url, active: data.active, stock: data.stock,
      unit: (UNITS as string[]).includes(data.unit) ? (data.unit as SaleUnit) : "unidade",
    });
  }, [id, storeId]);

  // Carrega uma vez (não a cada volta para a tela, para não apagar o que está sendo digitado)
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  if (!store || !draft) return error ? <SafeAreaView style={s.screen}><View style={s.content}><BackHeader title="Produto" fallback="/loja/cardapio" /><ErrorText>{error}</ErrorText></View></SafeAreaView> : <Loading />;
  if (!store.screens.includes("cardapio")) {
    return <SafeAreaView style={s.screen}><View style={s.content}><BackHeader title="Produto" fallback="/loja/cardapio" /><Card><T v="title">Tela não liberada</T><T v="muted">Peça ao dono da loja para liberar o Cardápio para você em Equipe.</T></Card></View></SafeAreaView>;
  }

  const set = (patch: Partial<Draft>) => { setDraft({ ...draft, ...patch }); setSaved(null); setError(null); };
  // Dia marcado no computador (com hora própria) aparece como uma quinta opção
  const promoChoice: string = !draft.promo_ends_at ? "sem" : (["0", "1", "7"].find((d) => promoDayEnd(Number(d)) === new Date(draft.promo_ends_at!).toISOString()) ?? "outra");
  const pizzaCats = new Set(categories.filter((c) => c.pizza_config).map((c) => c.id));
  const choosable = categories.filter((c) => !pizzaCats.has(c.id) || c.id === draft.category_id);

  const photo = async (fromCamera: boolean) => {
    setError(null);
    try {
      const p = await pickPhoto(fromCamera, [1, 1]);
      if (!p) return;
      setBusy("photo");
      set({ photo_url: await uploadStorePhoto(store.id, p, MOBILE_PHOTO_MAX_SIDE.product) });
    } catch (e) {
      setError((e as Error).message || "Não foi possível usar a foto.");
    } finally {
      setBusy(null);
    }
  };

  const addCategory = async () => {
    const name = (newCat ?? "").trim();
    if (name.length < 2) { setError("Escreva o nome da categoria (ex.: Lanches, Bebidas, Doces)."); return; }
    setBusy("cat");
    setError(null);
    const position = categories.reduce((m, c) => Math.max(m, c.position), -1) + 1;
    const { data, error: e } = await supabase.from("menu_categories").insert({ store_id: store.id, name, position }).select("id, name, position, pizza_config").single();
    setBusy(null);
    if (e || !data) { setError("Não foi possível criar a categoria. Confira a internet."); return; }
    setCategories([...categories, data as Category]);
    setNewCat(null);
    set({ category_id: data.id });
  };

  const saveNewSet = async () => {
    if (!newSet) return;
    const items = newSet.items.filter((i) => i.name.trim());
    if (newSet.name.trim().length < 2) { setError("Dê um nome para a escolha (ex.: Adicionais, Sabor, Tamanho)."); return; }
    if (items.length === 0) { setError("Escreva pelo menos uma opção."); return; }
    setBusy("set");
    setError(null);
    const one = newSet.kind === "um";
    const { data, error: e } = await supabase.rpc("store_save_option_set", {
      data: {
        id: null, store_id: store.id, name: newSet.name.trim(), required: one, min_choices: one ? 1 : 0,
        max_choices: one ? 1 : Math.max(1, items.length), pricing: "soma",
        items: items.map((i) => ({ id: null, name: i.name.trim(), description: null, price_cents: i.price_cents ?? 0, active: true })),
      },
    });
    setBusy(null);
    if (e || !data) { setError(e?.message && /complemento|escolha|opç/i.test(e.message) ? e.message : "Não foi possível salvar a escolha. Confira a internet."); return; }
    const sid = data as unknown as string;
    const { data: fresh } = await supabase.from("option_sets").select("id, name, min_choices, max_choices, required, pricing, position, option_set_items(id, name, price_cents, active, position)").eq("store_id", store.id).order("position");
    setSets((fresh ?? []) as OptionSet[]);
    setChosenSets((c) => [...c, sid]);
    setNewSet(null);
  };

  const hasOffer = draft.original_price_cents != null && draft.price_cents != null && draft.original_price_cents > draft.price_cents;
  const problem = (): string | null => {
    if (!draft.name.trim()) return "Escreva o nome do produto.";
    if (!lock && draft.price_cents == null) return "Escreva o preço.";
    if (draft.original_price_cents != null && draft.price_cents != null && draft.original_price_cents <= draft.price_cents) return "O preço de antes precisa ser maior que o preço de agora (ou deixe vazio).";
    if (hasOffer && promoEnded(draft.promo_ends_at)) return "A hora para a oferta acabar já passou. Escolha outra ou apague o preço de antes.";
    return null;
  };

  const save = async () => {
    const p = problem();
    if (p) { setError(p); return; }
    setBusy("save");
    setError(null);
    try {
      const base = {
        description: draft.description.trim() || null, category_id: draft.category_id, photo_url: draft.photo_url, active: draft.active,
      };
      // Pizza e combo: nome e preço vêm do assistente/combo do computador
      const simple = {
        ...base, name: draft.name.trim(), price_cents: draft.price_cents!, original_price_cents: draft.original_price_cents,
        promo_ends_at: hasOffer ? draft.promo_ends_at : null,
        stock: draft.stock, unit: draft.unit,
      };
      const full = lock ? base : simple;
      let pid = id ?? null;
      if (pid) {
        const { error: e } = await supabase.from("products").update(full).eq("id", pid).eq("store_id", store.id);
        if (e) throw e;
      } else {
        const { data: last } = await supabase.from("products").select("position").eq("store_id", store.id).order("position", { ascending: false }).limit(1);
        const position = ((last?.[0]?.position as number | undefined) ?? -1) + 1;
        const { data, error: e } = await supabase.from("products").insert({ ...simple, store_id: store.id, position }).select("id").single();
        if (e || !data) throw e ?? new Error();
        pid = data.id as string;
      }
      // Escolhas do cliente: liga e desliga os complementos prontos neste produto
      for (const sid of chosenSets.filter((x) => !appliedSets.includes(x))) {
        const { error: e } = await supabase.rpc("store_apply_option_set", { set_id: sid, product_ids: [pid] });
        if (e) throw e;
      }
      for (const sid of appliedSets.filter((x) => !chosenSets.includes(x))) {
        const { error: e } = await supabase.rpc("store_remove_option_set", { set_id: sid, product_ids: [pid] });
        if (e) throw e;
      }
      setAppliedSets(chosenSets);
      if (!id) {
        // Produto novo: volta para o cardápio, que já mostra o produto na lista
        router.replace({ pathname: "/loja/cardapio", params: { salvo: draft.name.trim() } });
        return;
      }
      setSaved("Salvo. Já aparece assim para o cliente.");
    } catch (e) {
      const msg = e && typeof e === "object" && "message" in e ? String((e as { message: string }).message) : "";
      setError(/combo|categoria|complemento|estoque/i.test(msg) ? msg : "Não foi possível salvar. Confira a internet e tente de novo.");
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!id) return;
    if (!armedDelete) { setArmedDelete(true); return; }
    if (!confirmWeb(`Apagar "${draft.name}"?`)) { setArmedDelete(false); return; }
    setBusy("delete");
    const { error: e } = await supabase.from("products").delete().eq("id", id).eq("store_id", store.id);
    setBusy(null);
    if (e) { setError("Não foi possível apagar. Você pode desligar \"Aparece no cardápio\" em vez de apagar."); setArmedDelete(false); return; }
    router.replace("/loja/cardapio");
  };

  // Prévia ao vivo, com as escolhas marcadas (complementos prontos) e as feitas no computador
  const previewGroups = [
    ...ownGroups.map(dbToGroup),
    ...chosenSets.map((sid) => sets.find((x) => x.id === sid)).filter((x): x is OptionSet => Boolean(x)).map(setToGroup),
  ];
  const previewProduct = { ...draft, groups: previewGroups };

  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <BackHeader title={id ? "Editar produto" : "Novo produto"} subtitle={id ? undefined : "Foto, nome e preço. O resto é opcional."} fallback="/loja/cardapio" />

        {lock ? (
          <Card style={{ backgroundColor: theme.goldBg }}>
            <T v="title" style={{ color: theme.gold }}>{lock === "pizza" ? "Pizza feita no assistente de pizzas" : "Combo"}</T>
            <T v="small" style={{ color: theme.text }}>Aqui você muda a foto, a descrição, a categoria e se ele aparece. Nome, preço e sabores mudam no painel da loja, no computador.</T>
          </Card>
        ) : null}

        {/* 1. Foto */}
        <View style={s.photoRow}>
          <Pressable accessibilityRole="button" accessibilityLabel={draft.photo_url ? "Trocar a foto" : "Tirar foto do produto"} onPress={() => photo(true)} disabled={busy !== null} style={s.photoBox}>
            {draft.photo_url
              ? <Image source={{ uri: draft.photo_url }} style={s.photoImg} accessibilityIgnoresInvertColors />
              : <View style={{ alignItems: "center", gap: 6 }}><Icon name="camera-outline" size={34} color={theme.accentSoft} /><T v="title" style={{ textAlign: "center" }}>{busy === "photo" ? "Enviando…" : "Tirar foto"}</T></View>}
          </Pressable>
          <View style={{ flex: 1, gap: 8 }}>
            <T v="small">Foto de perto, com luz do dia, faz vender mais. Produto sem foto aparece com um espaço vazio.</T>
            <Pressable accessibilityRole="button" onPress={() => photo(true)} disabled={busy !== null} style={s.smallBtn}><Icon name="camera-outline" size={18} /><T v="title" style={{ fontSize: font.md }}>Câmera</T></Pressable>
            <Pressable accessibilityRole="button" onPress={() => photo(false)} disabled={busy !== null} style={s.smallBtn}><Icon name="images-outline" size={18} /><T v="title" style={{ fontSize: font.md }}>Galeria</T></Pressable>
            {draft.photo_url ? <Pressable accessibilityRole="button" onPress={() => set({ photo_url: null })} style={s.linkBtn}><T v="small" style={{ color: theme.danger }}>Tirar a foto</T></Pressable> : null}
          </View>
        </View>

        {/* 2. Nome e preço */}
        <Field label="Nome do produto">
          {lock ? <T v="body" style={{ fontSize: font.base }}>{draft.name}</T>
            : <TextField label="Nome do produto" value={draft.name} onChange={(v) => set({ name: v })} placeholder="Ex.: Pão de queijo (unidade)" maxLength={80} autoFocus={!id} />}
        </Field>
        {!lock ? (
          <Field label={draft.unit === "kg" ? "Preço do quilo" : "Preço"} hint="Digite só os números: 1250 vira R$ 12,50.">
            <MoneyField label="Preço" value={draft.price_cents} onChange={(v) => set({ price_cents: v })} />
          </Field>
        ) : null}

        {/* 3. Categoria */}
        <Field label="Categoria" hint="É a seção do cardápio onde o produto aparece.">
          <View style={s.wrap}>
            {choosable.map((c) => (
              <Pressable key={c.id} accessibilityRole="radio" accessibilityState={{ checked: draft.category_id === c.id }} onPress={() => set({ category_id: c.id })}>
                <Chip label={c.name} tone={draft.category_id === c.id ? "accent" : "neutral"} />
              </Pressable>
            ))}
            <Pressable accessibilityRole="button" onPress={() => setNewCat(newCat == null ? "" : null)}>
              <Chip label="Nova categoria" icon="add" tone="neutral" />
            </Pressable>
          </View>
          {newCat != null ? (
            <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
              <View style={{ flex: 1 }}><TextField label="Nome da categoria nova" value={newCat} onChange={setNewCat} placeholder="Ex.: Salgados, Bebidas" maxLength={40} autoFocus /></View>
              <Button label="Criar" onPress={addCategory} busy={busy === "cat"} style={{ minWidth: 90 }} />
            </View>
          ) : null}
        </Field>

        {/* Prévia ao vivo */}
        <PreviewFrame label="Assim aparece na lista da loja">
          <PreviewProductRow p={previewProduct} last />
        </PreviewFrame>
        <Pressable accessibilityRole="button" onPress={() => setPreview(!preview)} style={s.toggle}>
          <Icon name={preview ? "eye-off-outline" : "eye-outline"} size={18} color={theme.accentSoft} />
          <T v="accent">{preview ? "Fechar a página do produto" : "Ver a página do produto como o cliente"}</T>
        </Pressable>
        {preview ? <PreviewFrame label="Página do produto no app do cliente"><PreviewProductPage p={previewProduct} /></PreviewFrame> : null}

        {/* Escolhas do cliente */}
        {lock !== "pizza" ? (
          <Card style={{ gap: 10 }}>
            <T v="h2">O cliente pode escolher?</T>
            <T v="small">Ex.: adicionais (bacon + R$ 2), sabor, tamanho, ponto da carne. Crie uma vez e use em vários produtos.</T>
            {sets.map((st) => {
              const on = chosenSets.includes(st.id);
              const items = [...st.option_set_items].sort((a, b) => a.position - b.position).map((i) => i.name).join(", ");
              return (
                <SwitchRow key={st.id} label={st.name} value={on} hint={`${st.required ? "Obrigatório, escolhe 1" : `Pode marcar até ${st.max_choices}`} · ${items}`}
                  onChange={(v) => setChosenSets((c) => (v ? [...c, st.id] : c.filter((x) => x !== st.id)))} />
              );
            })}
            {ownGroups.length ? <T v="small">Feitas no computador (mudam lá): {ownGroups.map((g) => g.name).join(", ")}</T> : null}
            {newSet ? (
              <View style={s.newSet}>
                <Field label="Nome da escolha"><TextField label="Nome da escolha" value={newSet.name} onChange={(v) => setNewSet({ ...newSet, name: v })} placeholder="Ex.: Adicionais" maxLength={40} /></Field>
                <Choice label="Como o cliente escolhe" value={newSet.kind} onChange={(k) => setNewSet({ ...newSet, kind: k })}
                  options={[["varios", "Pode marcar vários"], ["um", "Escolhe só 1 (obrigatório)"]] as const} />
                <T v="title">Opções</T>
                {newSet.items.map((it, i) => (
                  <View key={i} style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                    <View style={{ flex: 1.3, minWidth: 0 }}><TextField label={`Opção ${i + 1}`} value={it.name} placeholder={i === 0 ? "Ex.: Bacon" : "Outra opção"} maxLength={60}
                      onChange={(v) => setNewSet({ ...newSet, items: newSet.items.map((x, j) => (j === i ? { ...x, name: v } : x)) })} /></View>
                    <View style={{ flex: 1, minWidth: 0 }}><MoneyField label={`Preço a mais da opção ${i + 1}`} placeholder="grátis" value={it.price_cents}
                      onChange={(v) => setNewSet({ ...newSet, items: newSet.items.map((x, j) => (j === i ? { ...x, price_cents: v } : x)) })} /></View>
                  </View>
                ))}
                {newSet.items.length < 15 ? (
                  <Pressable accessibilityRole="button" onPress={() => setNewSet({ ...newSet, items: [...newSet.items, { name: "", price_cents: null }] })} style={s.linkBtn}>
                    <T v="accent">+ Mais uma opção</T>
                  </Pressable>
                ) : null}
                <T v="small">Deixe o preço vazio quando não cobra a mais.</T>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Button label="Cancelar" kind="secondary" onPress={() => setNewSet(null)} style={{ flex: 1 }} />
                  <Button label="Salvar escolha" onPress={saveNewSet} busy={busy === "set"} style={{ flex: 1 }} />
                </View>
              </View>
            ) : (
              <Pressable accessibilityRole="button" onPress={() => setNewSet({ ...NEW_SET, items: NEW_SET.items.map((x) => ({ ...x })) })} style={s.smallBtn}>
                <Icon name="add" size={18} /><T v="title" style={{ fontSize: font.md }}>Criar escolha nova</T>
              </Pressable>
            )}
          </Card>
        ) : null}

        {/* Mais opções */}
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: more }} onPress={() => setMore(!more)} style={s.toggle}>
          <Icon name={more ? "chevron-up" : "chevron-down"} size={18} color={theme.accentSoft} />
          <T v="accent">{more ? "Menos opções" : "Mais opções (descrição, promoção, estoque)"}</T>
        </Pressable>
        {more ? (
          <View style={{ gap: 14 }}>
            <Field label="Descrição" hint="O que vem, tamanho ou peso. Ex.: 10 unidades, feito na hora.">
              <TextField label="Descrição" value={draft.description} onChange={(v) => set({ description: v })} multiline maxLength={400} placeholder="Opcional" />
            </Field>
            {!lock ? (
              <>
                <Field label="Vende por">
                  <Choice label="Vende por" value={draft.unit} onChange={(u) => set({ unit: u })} options={UNITS.map((u) => [u, SALE_UNIT_LABEL[u]] as const)} />
                </Field>
                <Field label="Preço de antes (promoção)" hint="Aparece riscado ao lado do preço. Deixe vazio se não está em promoção.">
                  <MoneyField label="Preço de antes" placeholder="sem promoção" value={draft.original_price_cents} onChange={(v) => set({ original_price_cents: v })} />
                </Field>
                {hasOffer ? (
                  <Field label="A oferta acaba quando?" hint={`Com dia marcado, o cliente vê até quando vale e o preço volta sozinho para ${formatBRL(draft.original_price_cents!)}.`}>
                    <Choice label="A oferta acaba quando?" value={promoChoice} options={[["sem", "Sem dia"], ["0", "Hoje"], ["1", "Amanhã"], ["7", "Em 7 dias"], ...(promoChoice === "outra" ? [["outra", promoEndText(draft.promo_ends_at) ?? "Já passou"] as const] : [])]}
                      onChange={(k) => { if (k !== "outra") set({ promo_ends_at: k === "sem" ? null : promoDayEnd(Number(k)) }); }} />
                  </Field>
                ) : null}
                <Field label="Quantos tem para vender hoje" hint="Vazio = sem controle. Quando chega a zero, o produto some sozinho.">
                  <TextField label="Estoque" keyboard="number-pad" maxLength={5} placeholder="sem controle" value={draft.stock == null ? "" : String(draft.stock)}
                    onChange={(v) => { const d = v.replace(/\D/g, ""); set({ stock: d === "" ? null : Number(d) }); }} />
                </Field>
              </>
            ) : null}
            <SwitchRow label="Aparece no cardápio" hint="Desligado, o produto fica guardado e o cliente não vê." value={draft.active} onChange={(v) => set({ active: v })} />
            {id ? (
              <Pressable accessibilityRole="button" onPress={remove} disabled={busy !== null} style={[s.delete, armedDelete && { backgroundColor: theme.dangerBg }]}>
                <Icon name="trash-outline" size={18} color={theme.danger} />
                <T v="title" style={{ color: theme.danger }}>{armedDelete ? "Toque de novo para apagar de vez" : "Apagar produto"}</T>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        <ErrorText>{error}</ErrorText>
        {saved ? <Card style={{ backgroundColor: theme.greenBg }}><T v="body" style={{ color: theme.greenSoft }}>{saved}</T></Card> : null}
        <Button label={id ? "Salvar" : "Salvar produto"} onPress={save} busy={busy === "save"} disabled={busy !== null && busy !== "save"} />
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 16, paddingBottom: 40 },
  photoRow: { flexDirection: "row", gap: 14, alignItems: "flex-start" },
  photoBox: { width: 140, height: 140, borderRadius: radius.lg, backgroundColor: theme.surface, borderWidth: 2, borderColor: theme.border, borderStyle: "dashed", alignItems: "center", justifyContent: "center", overflow: "hidden" },
  photoImg: { width: "100%", height: "100%" },
  smallBtn: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.surface2, borderRadius: radius.md, paddingHorizontal: 12, minHeight: 44 },
  linkBtn: { minHeight: 36, justifyContent: "center" },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  toggle: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 },
  newSet: { gap: 10, backgroundColor: theme.surface2, borderRadius: radius.lg, padding: 12 },
  delete: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 52, borderRadius: radius.md, borderWidth: 1, borderColor: theme.dangerBg },
});

