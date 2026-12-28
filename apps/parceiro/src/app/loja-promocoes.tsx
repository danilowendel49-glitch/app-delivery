// Cupons e promoções da loja no celular: modelos prontos, cupom do zero e edição dos que já existem.
// As mesmas opções do painel da loja no computador (Cupons). O desconto sai sempre da parte da loja e o
// cupom aparece em "Meus cupons" no app do cliente quando a loja deixa.
import {
  APP_PAYMENT_METHODS, PROMO_TEMPLATES, WEEKDAYS_SHORT, blankStoreCoupon, couponDefaultValue, couponDiscountCents, couponDraftFromTemplate,
  formatBRL, promoValidTo, promoValueText, storeCouponError, storeCouponRow, storeCouponRulesText, type PromoTemplate, type StoreCouponDraft,
} from "@app/shared";
import { Redirect, useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Chip, ErrorText, Icon, Loading, T } from "../components/ui";
import { LostCustomers } from "../components/store-growth";
import { BackHeader, Choice, Field, HourField, MoneyField, SwitchRow, TextField } from "../components/form";
import { friendly } from "../lib/errors";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import { theme, font, radius } from "../theme";

type Coupon = Required<Omit<StoreCouponDraft, "id">> & { id: string };
const VALIDITY: Record<PromoTemplate["validity"], string> = { hoje: "Só hoje", fim_de_semana: "Até domingo", "7_dias": "Por 7 dias", "30_dias": "Por 30 dias", sem_prazo: "Sem prazo" };
const TYPES = [["percentual", "Porcentagem"], ["valor", "Valor em R$"], ["frete_gratis", "Frete grátis"]] as const;
const ORDER_TYPES = [["todos", "Entrega e retirada"], ["entrega", "Só entrega"], ["retirada", "Só retirada"]] as const;
const dm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
const dmy = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" });
const EXAMPLE_SUBTOTAL = 6000;
const EXAMPLE_FEE = 600;

/** "31122026" ou "31/12/2026" vira o fim do dia em Brasília; null se a data não existe. */
function typedDate(text: string): string | null {
  const d = text.replace(/\D/g, "");
  if (d.length !== 8) return null;
  const [dd, mm, yyyy] = [Number(d.slice(0, 2)), Number(d.slice(2, 4)), Number(d.slice(4))];
  const t = new Date(Date.UTC(yyyy, mm - 1, dd));
  if (yyyy < 2000 || t.getUTCFullYear() !== yyyy || t.getUTCMonth() !== mm - 1 || t.getUTCDate() !== dd) return null;
  return `${d.slice(4)}-${d.slice(2, 4)}-${d.slice(0, 2)}T23:59:59-03:00`;
}

export default function StorePromos() {
  const { store } = useStore();
  const storeId = store?.id ?? null;
  const scroll = useRef<ScrollViewInstance>(null);
  const [coupons, setCoupons] = useState<Coupon[] | null>(null);
  const [draft, setDraft] = useState<StoreCouponDraft | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [now] = useState(() => Date.now());

  const load = useCallback(async () => {
    if (!storeId) return;
    // cupons pessoais (de volta para quem parou de pedir) ficam fora: são criados um por cliente
    const { data, error: e } = await supabase.from("coupons").select("id, code, title, type, value, rules, valid_to, usage_limit, active")
      .eq("store_id", storeId).is("profile_id", null).order("created_at", { ascending: false }).limit(50);
    if (e) setError(friendly(e));
    setCoupons((data ?? []) as unknown as Coupon[]);
  }, [storeId]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  if (store === null) return <Redirect href="/" />;
  if (!store || coupons === null) return <Loading />;
  const allowed = store.screens.includes("cupons");

  const open = (d: StoreCouponDraft) => { setDraft(d); setError(null); setDone(null); scroll.current?.scrollTo({ y: 0, animated: false }); };

  const save = async () => {
    if (!draft) return;
    const problem = storeCouponError(draft);
    if (problem) { setError(problem); return; }
    setBusy("salvar");
    setError(null);
    const row = storeCouponRow(draft);
    const { error: e } = draft.id
      ? await supabase.from("coupons").update(row as never).eq("id", draft.id)
      : await supabase.from("coupons").insert({ ...row, city_id: store.city_id, store_id: store.id } as never);
    setBusy(null);
    if (e) { setError(e.code === "23505" ? "Já existe um cupom com esse código na cidade. Mude o código." : friendly(e)); return; }
    setDone(draft.id ? `Cupom ${row.code} salvo.` : `Cupom publicado. O cliente usa o código ${row.code}${row.rules.show_in_app ? ' ou acha em "Meus cupons"' : ""}.`);
    setDraft(null);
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

  return (
    <SafeAreaView style={s.screen}>
      <ScrollView ref={scroll} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <BackHeader title={draft ? (draft.id ? "Editar cupom" : "Novo cupom") : "Cupons e promoções"} subtitle="O desconto sai da parte da loja"
          fallback="/loja/conta" onBack={draft ? () => { setDraft(null); setError(null); } : undefined} />
        {!allowed ? <Card><T v="title">Tela não liberada</T><T v="muted">Peça ao dono da loja para liberar os Cupons para você em Equipe.</T></Card> : null}
        {done ? <Card style={s.ok}><T v="body" style={{ color: theme.greenSoft }}>{done}</T></Card> : null}

        {draft ? (
          <CouponEditor draft={draft} onChange={setDraft} error={error} busy={busy === "salvar"} allowed={allowed} onSave={save} onCancel={() => { setDraft(null); setError(null); }} />
        ) : (
          <>
            <ErrorText>{error}</ErrorText>
            <Button label="Criar cupom do zero" disabled={!allowed} onPress={() => open(blankStoreCoupon())} />
            <T v="h2">Cupons da loja · {live.length} no ar</T>
            {coupons.length === 0 ? <T v="muted">Nenhum cupom ainda. Crie do zero ou use um modelo pronto abaixo.</T> : null}
            {coupons.map((c) => {
              const expired = c.valid_to != null && new Date(c.valid_to).getTime() <= now;
              const rules = storeCouponRulesText(c, formatBRL);
              return (
                <Card key={c.id} style={{ gap: 10 }}>
                  <View style={s.line}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <T v="title">{c.title ?? c.code}</T>
                      <T v="small">{c.code} · {promoValueText(c, formatBRL)}{c.valid_to ? ` · ${expired ? "venceu" : "até"} ${dm.format(new Date(c.valid_to))}` : " · sem prazo"}</T>
                      {rules.length > 0 ? <T v="small" lines={3}>{rules.join(" · ")}</T> : null}
                    </View>
                    {expired ? <Chip label="Vencido" /> : (
                      <Pressable accessibilityRole="switch" accessibilityState={{ checked: c.active, busy: busy === c.id }} accessibilityLabel={`${c.code}: ${c.active ? "no ar" : "desligado"}`}
                        disabled={!allowed || busy === c.id} onPress={() => toggle(c)} hitSlop={8}>
                        <Chip label={c.active ? "No ar" : "Desligado"} tone={c.active ? "green" : "neutral"} />
                      </Pressable>
                    )}
                  </View>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Editar ${c.code}`} disabled={!allowed} onPress={() => open({ ...c, rules: { ...c.rules } })}
                    style={({ pressed }) => [s.edit, pressed && { opacity: 0.85 }, !allowed && { opacity: 0.5 }]}>
                    <Icon name="create-outline" size={18} color={theme.accentSoft} />
                    <T v="accent">{expired ? "Editar e renovar" : "Editar"}</T>
                  </Pressable>
                </Card>
              );
            })}
            <LostCustomers storeId={store.id} allowed={allowed} onCreated={() => { void load(); }} />
            <View style={{ gap: 10 }}>
              <T v="h2">Modelos prontos</T>
              <T v="small">Toque em um modelo, confira e mude o que quiser antes de publicar.</T>
              {PROMO_TEMPLATES.map((t) => (
                <Card key={t.key} onPress={allowed ? () => open(couponDraftFromTemplate(t, store.name)) : undefined} style={s.line}>
                  <View style={{ flex: 1, gap: 4 }}>
                    <T v="title">{t.title}</T>
                    <T v="small">{t.description}{t.description.toLowerCase().includes(VALIDITY[t.validity].toLowerCase()) ? "" : ` ${VALIDITY[t.validity]}.`}</T>
                  </View>
                  <Icon name="add-circle-outline" color={theme.accentSoft} size={26} />
                </Card>
              ))}
            </View>

          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function CouponEditor({ draft: d, onChange, error, busy, allowed, onSave, onCancel }: {
  draft: StoreCouponDraft; onChange: (d: StoreCouponDraft) => void; error: string | null; busy: boolean; allowed: boolean; onSave: () => void; onCancel: () => void;
}) {
  const r = d.rules;
  const [pctText, setPctText] = useState(() => (d.type === "percentual" ? String(d.value / 100).replace(".", ",") : "10"));
  const [dateText, setDateText] = useState(() => (d.valid_to ? dmy.format(new Date(d.valid_to)) : ""));
  const [more, setMore] = useState(() => Boolean(r.payment_methods || r.order_types || r.weekdays || r.from_time));
  const set = (patch: Partial<StoreCouponDraft>) => onChange({ ...d, ...patch });
  const setRule = (k: string, v: unknown) => {
    const next = { ...d.rules };
    if (v == null || v === false || v === "" || (Array.isArray(v) && v.length === 0)) delete next[k]; else next[k] = v;
    onChange({ ...d, rules: next });
  };
  const toggleIn = <X,>(key: string, item: X) => {
    const list = (r[key] as X[] | undefined) ?? [];
    setRule(key, list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  };
  const setValidity = (v: PromoTemplate["validity"]) => { const iso = promoValidTo(v); set({ valid_to: iso }); setDateText(iso ? dmy.format(new Date(iso)) : ""); };

  const min = Number(r.min_order_cents ?? 0);
  const example = couponDiscountCents({ type: d.type, value: d.value, maxDiscountCents: (r.max_discount_cents as number | undefined) ?? null }, EXAMPLE_SUBTOTAL, EXAMPLE_FEE);
  const orderType = ((r.order_types as string[] | undefined)?.length === 1 ? (r.order_types as string[])[0] : "todos") as (typeof ORDER_TYPES)[number][0];
  const pays = (r.payment_methods as string[] | undefined) ?? [];
  const days = (r.weekdays as number[] | undefined) ?? [];
  const perCustomer = Number(r.per_customer_limit ?? 0);

  return (
    <View style={{ gap: 14 }}>
      <Field label="Código do cupom" hint="De 3 a 20 letras ou números. É o que o cliente digita.">
        <TextField label="Código do cupom" value={d.code} maxLength={20} onChange={(v) => set({ code: v.toUpperCase().replace(/[^A-Z0-9]/g, "") })} placeholder="Ex.: BEMVINDO10" />
      </Field>
      <Field label="Nome para o cliente (opcional)">
        <TextField label="Nome para o cliente" value={d.title ?? ""} maxLength={60} onChange={(v) => set({ title: v })} placeholder="Ex.: 10% no primeiro pedido" />
      </Field>
      <Field label="Tipo de desconto">
        <Choice label="Tipo de desconto" value={d.type} options={TYPES} onChange={(t) => { set({ type: t, value: couponDefaultValue(t) }); setPctText("10"); }} />
      </Field>
      {d.type === "percentual" ? (
        <Field label="Desconto (%)">
          <TextField label="Desconto em porcentagem" keyboard="decimal-pad" maxLength={5} value={pctText}
            onChange={(v) => { const t = v.replace(/[^0-9,]/g, ""); setPctText(t); set({ value: Math.round(Number(t.replace(",", ".")) * 100) || 0 }); }} />
        </Field>
      ) : d.type === "valor" ? (
        <Field label="Desconto (R$)"><MoneyField label="Desconto em reais" value={d.value || null} onChange={(v) => set({ value: v ?? 0 })} /></Field>
      ) : <T v="small">O cliente não paga a entrega. A loja paga o valor da entrega do bairro.</T>}

      <Field label="Pedido mínimo (opcional)"><MoneyField label="Pedido mínimo" value={min || null} onChange={(v) => setRule("min_order_cents", v)} /></Field>
      {d.type === "percentual" ? (
        <Field label="Desconto máximo (opcional)" hint="Teto em reais para pedidos grandes."><MoneyField label="Desconto máximo" value={(r.max_discount_cents as number | undefined) ?? null} onChange={(v) => setRule("max_discount_cents", v)} /></Field>
      ) : null}

      <Field label="Validade" hint={d.valid_to ? `Vale até ${dmy.format(new Date(d.valid_to))}.` : "Sem prazo: vale até você desligar."}>
        <View style={s.row}>
          {(["hoje", "fim_de_semana", "7_dias", "30_dias", "sem_prazo"] as const).map((v) => (
            <Toggle key={v} label={VALIDITY[v]} on={false} onPress={() => setValidity(v)} />
          ))}
        </View>
        <TextField label="Ou digite a data final" keyboard="number-pad" maxLength={10} placeholder="Ou digite a data: dd/mm/aaaa" value={dateText}
          onChange={(v) => { setDateText(v); const iso = typedDate(v); if (iso) set({ valid_to: iso }); else if (!v.trim()) set({ valid_to: null }); }} />
      </Field>

      <View style={s.fields2}>
        <View style={{ flex: 1 }}>
          <Field label="Usos no total"><TextField label="Usos no total" keyboard="number-pad" maxLength={6} placeholder="sem limite" value={d.usage_limit ? String(d.usage_limit) : ""}
            onChange={(v) => set({ usage_limit: Number(v.replace(/\D/g, "")) || null })} /></Field>
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Por cliente"><TextField label="Usos por cliente" keyboard="number-pad" maxLength={3} placeholder="1 vez" value={perCustomer ? String(perCustomer) : ""}
            onChange={(v) => setRule("per_customer_limit", Number(v.replace(/\D/g, "")) || null)} /></Field>
        </View>
      </View>
      <SwitchRow label="Só no primeiro pedido do cliente" value={Boolean(r.first_order_only)} onChange={(v) => setRule("first_order_only", v)} />
      <SwitchRow label="Mostrar em “Meus cupons” no app" hint="Desligado, só quem sabe o código usa." value={Boolean(r.show_in_app)} onChange={(v) => setRule("show_in_app", v)} />
      <SwitchRow label="Cupom no ar" value={d.active} onChange={(v) => set({ active: v })} />

      <Pressable accessibilityRole="button" accessibilityState={{ expanded: more }} onPress={() => setMore(!more)} style={s.moreHead}>
        <View style={{ flex: 1, gap: 2 }}>
          <T v="title">Onde e quando vale (opcional)</T>
          <T v="small">Forma de pagamento, entrega ou retirada, dias e horário.</T>
        </View>
        <Icon name={more ? "chevron-up" : "chevron-down"} color={theme.muted} />
      </Pressable>
      {more ? (
        <View style={{ gap: 14 }}>
          <Field label="Formas de pagamento" hint="Nenhuma marcada = vale em todas.">
            <View style={s.row}>{APP_PAYMENT_METHODS.map(([k, label]) => <Toggle key={k} label={label} on={pays.includes(k)} onPress={() => toggleIn("payment_methods", k)} />)}</View>
          </Field>
          <Field label="Tipo de pedido">
            <Choice label="Tipo de pedido" value={orderType} options={ORDER_TYPES} onChange={(k) => setRule("order_types", k === "todos" ? null : [k])} />
          </Field>
          <Field label="Dias da semana" hint="Nenhum marcado = todos os dias.">
            <View style={s.row}>{WEEKDAYS_SHORT.map((name, i) => <Toggle key={name} label={name} on={days.includes(i)} onPress={() => toggleIn("weekdays", i)} />)}</View>
          </Field>
          <SwitchRow label="Só em um horário" hint="Se termina depois da meia-noite, a hora final fica menor que a inicial." value={Boolean(r.from_time)}
            onChange={(v) => onChange({ ...d, rules: v ? { ...d.rules, from_time: "18:00", to_time: "23:00" } : (({ from_time: _f, to_time: _t, ...rest }) => rest)(d.rules) })} />
          {r.from_time ? (
            <View style={[s.row, { alignItems: "center" }]}>
              <T v="title">Das</T><HourField label="Cupom vale a partir das" value={String(r.from_time)} onChange={(v) => setRule("from_time", v || "00:00")} />
              <T v="title">até</T><HourField label="Cupom vale até as" value={String(r.to_time ?? "")} onChange={(v) => setRule("to_time", v || "00:00")} />
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={s.preview}>
        <T v="small">Exemplo: pedido de {formatBRL(EXAMPLE_SUBTOTAL)} com entrega de {formatBRL(EXAMPLE_FEE)}</T>
        <T v="title">{min && EXAMPLE_SUBTOTAL < min ? "Não vale (abaixo do mínimo)" : `Cliente ganha ${formatBRL(example)}, que sai da parte da loja`}</T>
        <T v="small">{perCustomer > 1 ? `Cada cliente usa até ${perCustomer} vezes.` : "Cada cliente usa uma vez."}</T>
      </View>
      <ErrorText>{error}</ErrorText>
      <Button label={d.id ? "Salvar cupom" : "Publicar cupom"} busy={busy} disabled={!allowed} onPress={onSave} />
      <Button label="Cancelar" kind="secondary" onPress={onCancel} />
    </View>
  );
}

/** Opção que liga e desliga (formas de pagamento, dias) ou atalho de validade. */
function Toggle({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => [s.toggle, on && s.toggleOn, pressed && { opacity: 0.85 }]}>
      <T v="title" style={{ fontSize: font.sm, color: on ? theme.onColor : theme.text }}>{label}</T>
    </Pressable>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  row: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  line: { flexDirection: "row", alignItems: "center", gap: 12 },
  fields2: { flexDirection: "row", gap: 12 },
  ok: { borderWidth: 1, borderColor: theme.green },
  edit: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 44, borderRadius: radius.md, backgroundColor: theme.surface2 },
  moreHead: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, backgroundColor: theme.surface, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 10 },
  toggle: { minHeight: 40, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border, alignItems: "center", justifyContent: "center" },
  toggleOn: { backgroundColor: theme.accent, borderColor: theme.accent },
  preview: { backgroundColor: theme.surface2, borderRadius: radius.md, padding: 12, gap: 4 },
});
