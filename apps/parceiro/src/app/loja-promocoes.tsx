// Promoções da loja no celular: escolher um modelo pronto, conferir e publicar. Vira um cupom da loja
// (o desconto sai da parte da loja) e aparece em "Meus cupons" no app do cliente.
import { PROMO_TEMPLATES, couponDiscountCents, formatBRL, isValidCouponCode, promoCode, promoValidTo, promoValueText, type PromoTemplate } from "@app/shared";
import { Redirect, router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Chip, ErrorText, Icon, Loading, T } from "../components/ui";
import { friendly } from "../lib/errors";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";

type Coupon = { id: string; code: string; title: string | null; type: PromoTemplate["type"]; value: number; valid_to: string | null; active: boolean; rules: Record<string, unknown> };
const VALIDITY: Record<PromoTemplate["validity"], string> = { hoje: "Só hoje", fim_de_semana: "Até domingo", "7_dias": "Por 7 dias", "30_dias": "Por 30 dias", sem_prazo: "Sem prazo" };
const dm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
const EXAMPLE_SUBTOTAL = 6000;
const EXAMPLE_FEE = 600;

export default function StorePromos() {
  const { store } = useStore();
  const storeId = store?.id ?? null;
  const [coupons, setCoupons] = useState<Coupon[] | null>(null);
  const [picked, setPicked] = useState<PromoTemplate | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [now] = useState(() => Date.now());

  const load = useCallback(async () => {
    if (!storeId) return;
    const { data, error: e } = await supabase.from("coupons").select("id, code, title, type, value, valid_to, active, rules")
      .eq("store_id", storeId).order("created_at", { ascending: false }).limit(50);
    if (e) setError(friendly(e));
    setCoupons((data ?? []) as Coupon[]);
  }, [storeId]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  if (store === null) return <Redirect href="/" />;
  if (!store || coupons === null) return <Loading />;
  const allowed = store.screens.includes("cupons");

  const pick = (t: PromoTemplate) => { setPicked(t); setCode(promoCode(store.name, t.codeSuffix)); setError(null); setDone(null); };

  const publish = async () => {
    if (!picked) return;
    const c = code.trim().toUpperCase();
    if (!isValidCouponCode(c)) { setError("O código precisa ter de 3 a 20 letras ou números, sem espaço."); return; }
    setBusy("novo");
    setError(null);
    const { error: e } = await supabase.from("coupons").insert({
      city_id: store.city_id, store_id: store.id, code: c, title: picked.title, type: picked.type, value: picked.value,
      rules: picked.rules as never, valid_to: promoValidTo(picked.validity), active: true,
    });
    setBusy(null);
    if (e) { setError(e.code === "23505" ? "Já existe um cupom com esse código na cidade. Mude o código." : friendly(e)); return; }
    setDone(`Promoção publicada. O cliente usa o código ${c} ou acha em "Meus cupons".`);
    setPicked(null);
    await load();
  };

  const toggle = async (c: Coupon) => {
    setBusy(c.id);
    setError(null);
    const { error: e } = await supabase.from("coupons").update({ active: !c.active }).eq("id", c.id);
    setBusy(null);
    if (e) { setError(friendly(e)); return; }
    setCoupons((list) => (list ?? []).map((x) => (x.id === c.id ? { ...x, active: !c.active } : x)));
  };

  const live = coupons.filter((c) => c.active && (!c.valid_to || new Date(c.valid_to).getTime() > now));
  const example = picked ? couponDiscountCents({ type: picked.type, value: picked.value, maxDiscountCents: picked.rules.max_discount_cents }, EXAMPLE_SUBTOTAL, EXAMPLE_FEE) : 0;

  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <View style={s.top}>
          <Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={() => (router.canGoBack() ? router.back() : router.replace("/loja/conta"))} style={s.back}>
            <Icon name="chevron-back" />
          </Pressable>
          <View style={{ flex: 1 }}>
            <T v="h1">Promoções</T>
            <T v="muted">O desconto sai da parte da loja</T>
          </View>
        </View>
        {!allowed ? <Card><T v="title">Tela não liberada</T><T v="muted">Peça ao dono da loja para liberar os Cupons para você em Equipe.</T></Card> : null}
        {done ? <Card style={s.ok}><T v="body" style={{ color: theme.greenSoft }}>{done}</T></Card> : null}
        <ErrorText>{error}</ErrorText>

        {picked ? (
          <Card style={[{ gap: 10 }, s.pickedCard]}>
            <T v="h2">{picked.title}</T>
            <T v="muted">{picked.description}</T>
            <View style={s.row}>
              <Chip label={promoValueText(picked, formatBRL)} tone="accent" />
              <Chip label={VALIDITY[picked.validity]} icon="calendar-outline" />
              {picked.rules.first_order_only ? <Chip label="só 1º pedido" /> : null}
              {picked.rules.min_order_cents ? <Chip label={`mínimo ${formatBRL(picked.rules.min_order_cents)}`} /> : null}
            </View>
            <T v="small">Código do cupom</T>
            <TextInput style={s.input} value={code} autoCapitalize="characters" autoCorrect={false} maxLength={20} accessibilityLabel="Código do cupom"
              onChangeText={(v) => setCode(v.toUpperCase().replace(/[^A-Z0-9]/g, ""))} />
            <View style={s.preview}>
              <T v="small">Exemplo: pedido de {formatBRL(EXAMPLE_SUBTOTAL)} com entrega de {formatBRL(EXAMPLE_FEE)}</T>
              <T v="title">{picked.rules.min_order_cents && EXAMPLE_SUBTOTAL < picked.rules.min_order_cents ? "Não vale (abaixo do mínimo)" : `Cliente ganha ${formatBRL(example)}, que sai da parte da loja`}</T>
              <T v="small">Cada cliente usa uma vez.</T>
            </View>
            <Button label="Publicar promoção" busy={busy === "novo"} disabled={!allowed} onPress={publish} />
            <Button label="Escolher outro modelo" kind="secondary" onPress={() => setPicked(null)} />
          </Card>
        ) : (
          <View style={{ gap: 10 }}>
            <T v="h2">Modelos prontos</T>
            {PROMO_TEMPLATES.map((t) => (
              <Card key={t.key} onPress={allowed ? () => pick(t) : undefined} style={s.line}>
                <View style={{ flex: 1, gap: 4 }}>
                  <T v="title">{t.title}</T>
                  <T v="small">{t.description} {VALIDITY[t.validity]}.</T>
                </View>
                <Icon name="add-circle-outline" color={theme.accentSoft} size={26} />
              </Card>
            ))}
          </View>
        )}

        <T v="h2">Promoções da loja · {live.length} no ar</T>
        {coupons.length === 0 ? <T v="muted">Nenhuma promoção ainda.</T> : null}
        {coupons.map((c) => {
          const expired = c.valid_to != null && new Date(c.valid_to).getTime() <= now;
          return (
            <Card key={c.id} style={s.line}>
              <View style={{ flex: 1, gap: 4 }}>
                <T v="title">{c.title ?? c.code}</T>
                <T v="small">{c.code} · {promoValueText(c, formatBRL)}{c.valid_to ? ` · ${expired ? "venceu" : "até"} ${dm.format(new Date(c.valid_to))}` : ""}</T>
              </View>
              {expired ? <Chip label="Vencida" /> : (
                <Pressable accessibilityRole="switch" accessibilityState={{ checked: c.active, busy: busy === c.id }} accessibilityLabel={`${c.code}: ${c.active ? "no ar" : "desligada"}`}
                  disabled={!allowed || busy === c.id} onPress={() => toggle(c)}>
                  <Chip label={c.active ? "No ar" : "Desligada"} tone={c.active ? "green" : "neutral"} />
                </Pressable>
              )}
            </Card>
          );
        })}
        <T v="small">Cupons com mais regras (limite de usos, dias certos, valores próprios) ficam em Cupons, no painel da loja no computador.</T>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  top: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 8 },
  back: { width: 44, height: 44, borderRadius: 22, backgroundColor: theme.surface, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  line: { flexDirection: "row", alignItems: "center", gap: 12 },
  pickedCard: { borderWidth: 1, borderColor: theme.accent },
  ok: { borderWidth: 1, borderColor: theme.green },
  input: { backgroundColor: theme.surface2, color: theme.text, borderRadius: 12, paddingHorizontal: 12, minHeight: 48, fontFamily: "PlusJakartaSans_700Bold", fontSize: 16, letterSpacing: 1 },
  preview: { backgroundColor: theme.surface2, borderRadius: 12, padding: 12, gap: 4 },
});
