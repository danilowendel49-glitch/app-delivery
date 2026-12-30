// "Minha loja" pelo celular: fotos, nome, horários, pedido mínimo, tempo de preparo, como entrega, como recebe e Pix.
// O que é raro (endereço, frete grátis) fica em "Mais opções". Segmentos e repasse ficam no computador ou com a central.
import {
  APP_PAYMENT_METHODS, MOBILE_PHOTO_MAX_SIDE, WEEKDAYS_LONG, WEEKDAYS_SHORT, copyDayToWeek, weekHoursProblems, weekHoursRows, weekHoursSummary,
  type AppPaymentMethod, type WeekHours, clipToCityHours, outsideCityHours, outsideCityText, weekHoursText, type StoreHour,
} from "@app/shared";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Image } from "../components/photo";
import { SafeAreaView } from "react-native-safe-area-context";
import { PreviewFrame, PreviewStoreHead } from "../components/customer-preview";
import { BackHeader, Choice, Field, HourField, MoneyField, SwitchRow, TextField } from "../components/form";
import { Button, Card, Icon, Loading, T } from "../components/ui";
import { pickPhoto, uploadStorePhoto } from "../lib/menu-photo";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import { theme, font, fonts, radius } from "../theme";

type Data = {
  name: string; logo_url: string | null; cover_url: string | null; address: string | null; min_order_cents: number; prep_minutes: number;
  free_delivery_above_cents: number | null; accepts_delivery: boolean; accepts_pickup: boolean; payment_methods: AppPaymentMethod[]; own_delivery: boolean;
};
const PREP: [string, string][] = [["15", "15 min"], ["20", "20 min"], ["30", "30 min"], ["45", "45 min"], ["60", "1 hora"]];
/** As opções prontas, mais o tempo que a loja já usa (se for outro). */
const prepOptions = (current: number): [string, string][] =>
  PREP.some(([k]) => Number(k) === current) || !(current > 0) ? PREP : [...PREP, [String(current), `${current} min`] as [string, string]].sort((a, b) => Number(a[0]) - Number(b[0]));
const EMPTY_WEEK: WeekHours = [[], [], [], [], [], [], []];

export default function StoreData() {
  const { store, refresh } = useStore();
  const [data, setData] = useState<Data | null>(null);
  const [week, setWeek] = useState<WeekHours>(EMPTY_WEEK);
  const [pix, setPix] = useState<{ key: string; canEdit: boolean }>({ key: "", canEdit: false });
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState<null | "logo_url" | "cover_url" | "save">(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const storeId = store?.id ?? null;
  // Horário do app na cidade (a central define): a loja vê e ajusta o dela para não ficar diferente
  const [cityInfo, setCityInfo] = useState<{ city: string; city_hours: StoreHour[] } | null>(null);
  useEffect(() => {
    if (!storeId) return;
    let active = true;
    void supabase.rpc("store_hours_info", { store: storeId }).then(({ data: d }) => { if (active && d) setCityInfo(d as unknown as { city: string; city_hours: StoreHour[] }); });
    return () => { active = false; };
  }, [storeId]);

  useEffect(() => {
    if (!storeId) return;
    let active = true;
    Promise.all([
      supabase.from("stores").select("name, logo_url, cover_url, address, min_order_cents, prep_minutes, free_delivery_above_cents, accepts_delivery, accepts_pickup, payment_methods, own_delivery").eq("id", storeId).single(),
      supabase.from("store_hours").select("weekday, opens_at, closes_at").eq("store_id", storeId).order("opens_at"),
      // A chave Pix é reservada: vem por uma função que confere se quem pede é da loja
      supabase.rpc("store_private", { store: storeId }),
    ]).then(([s, h, priv]) => {
      if (!active) return;
      if (s.data) setData(s.data as unknown as Data);
      setWeek(EMPTY_WEEK.map((_, d) => (h.data ?? []).filter((x) => x.weekday === d).map((x) => ({ opens_at: x.opens_at.slice(0, 5), closes_at: x.closes_at.slice(0, 5) }))));
      const r = (priv.data ?? {}) as { pix_key?: string | null; can_edit_pix?: boolean };
      setPix({ key: r.pix_key ?? "", canEdit: r.can_edit_pix === true });
    });
    return () => { active = false; };
  }, [storeId]);

  if (!store || !data) return <Loading />;
  if (!store.screens.includes("dados")) {
    return <SafeAreaView style={s.screen}><View style={s.content}><BackHeader title="Minha loja" /><Card><T v="title">Tela não liberada</T><T v="muted">Peça ao dono da loja para liberar “Horários e loja” para você em Equipe.</T></Card></View></SafeAreaView>;
  }
  const set = (patch: Partial<Data>) => { setData({ ...data, ...patch }); setMsg(null); };

  // Logo e capa: salva na hora, sem esperar o botão Salvar
  const photo = async (field: "logo_url" | "cover_url", fromCamera: boolean) => {
    setMsg(null);
    try {
      const p = await pickPhoto(fromCamera, field === "logo_url" ? [1, 1] : [16, 9]);
      if (!p) return;
      setBusy(field);
      const url = await uploadStorePhoto(store.id, p, field === "logo_url" ? MOBILE_PHOTO_MAX_SIDE.logo : MOBILE_PHOTO_MAX_SIDE.cover);
      const { error } = await supabase.from("stores").update(field === "logo_url" ? { logo_url: url } : { cover_url: url }).eq("id", store.id);
      if (error) throw new Error("Não foi possível salvar a foto. Confira a internet.");
      setData((d) => (d ? { ...d, [field]: url } : d));
      setMsg({ ok: true, text: field === "logo_url" ? "Logo salva. Já aparece no app." : "Foto de capa salva. Já aparece no app." });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message || "Não foi possível usar a foto." });
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (!data.name.trim()) { setMsg({ ok: false, text: "A loja precisa de um nome." }); return; }
    if (!(data.prep_minutes > 0)) { setMsg({ ok: false, text: "Escolha o tempo de preparo." }); return; }
    const problems = weekHoursProblems(week, WEEKDAYS_LONG);
    if (problems.length) { setMsg({ ok: false, text: problems[0]! }); return; }
    setBusy("save");
    setMsg(null);
    const { logo_url: _l, cover_url: _c, ...rest } = data;
    void _l; void _c;
    const up = await supabase.from("stores").update({ ...rest, name: data.name.trim(), address: data.address?.trim() || null, ...(pix.canEdit ? { pix_key: pix.key.trim() || null } : {}) }).eq("id", store.id);
    let err = up.error;
    if (!err) {
      const del = await supabase.from("store_hours").delete().eq("store_id", store.id);
      const rows = weekHoursRows(store.id, week);
      err = del.error ?? (rows.length ? (await supabase.from("store_hours").insert(rows)).error : null);
    }
    setBusy(null);
    setMsg(err ? { ok: false, text: "Não foi possível salvar. Confira a internet e tente de novo." } : { ok: true, text: "Tudo salvo. Já vale no app do cliente." });
    if (!err) refresh();
  };

  const setDay = (d: number, i: number, patch: { opens_at?: string; closes_at?: string }) =>
    setWeek((w) => w.map((day, x) => (x === d ? day.map((p, y) => (y === i ? { ...p, ...patch } : p)) : day)));
  const toggleDay = (d: number, open: boolean) =>
    setWeek((w) => w.map((day, x) => (x === d ? (open ? [{ opens_at: "08:00", closes_at: "18:00" }] : []) : day)));
  const firstOpen = [1, 2, 3, 4, 5, 6, 0].find((d) => week[d]!.length > 0) ?? -1;
  const togglePay = (k: AppPaymentMethod, on: boolean) =>
    set({ payment_methods: on ? [...data.payment_methods, k] : data.payment_methods.filter((x) => x !== k) });

  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <BackHeader title="Minha loja" subtitle="O que o cliente vê sobre a sua loja" />

        <PreviewFrame label="Topo da loja no app do cliente">
          <PreviewStoreHead name={data.name || "Nome da loja"} logo={data.logo_url} cover={data.cover_url} minOrder={data.min_order_cents} prep={data.prep_minutes} open={store.is_open} />
        </PreviewFrame>

        {/* Fotos */}
        <View style={{ flexDirection: "row", gap: 10 }}>
          {(["logo_url", "cover_url"] as const).map((field) => (
            <View key={field} style={s.photoCard}>
              {data[field]
                ? <Image source={{ uri: data[field]! }} style={field === "logo_url" ? s.logo : s.cover} accessibilityIgnoresInvertColors />
                : <View style={[field === "logo_url" ? s.logo : s.cover, s.empty]}><Icon name="image-outline" color={theme.muted} /></View>}
              <T v="title" style={{ fontSize: font.md }}>{field === "logo_url" ? "Logo" : "Foto de capa"}</T>
              <View style={{ flexDirection: "row", gap: 6 }}>
                <Pressable accessibilityRole="button" accessibilityLabel={`${field === "logo_url" ? "Logo" : "Capa"}: tirar foto`} onPress={() => photo(field, true)} disabled={busy !== null} style={s.iconBtn}><Icon name="camera-outline" size={18} /></Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={`${field === "logo_url" ? "Logo" : "Capa"}: escolher da galeria`} onPress={() => photo(field, false)} disabled={busy !== null} style={s.iconBtn}><Icon name="images-outline" size={18} /></Pressable>
              </View>
              {busy === field ? <T v="small">Enviando…</T> : null}
            </View>
          ))}
        </View>

        <Field label="Nome da loja"><TextField label="Nome da loja" value={data.name} onChange={(v) => set({ name: v })} maxLength={60} /></Field>

        {/* Horários */}
        <Card style={{ gap: 10 }}>
          <T v="h2">Horário de funcionamento</T>
          <T v="small">{weekHoursSummary(week, WEEKDAYS_SHORT)}</T>
          {cityInfo ? (() => {
            const rows: StoreHour[] = week.flatMap((day, weekday) => day.filter((p) => p.opens_at && p.closes_at).map((p) => ({ weekday, ...p })));
            const outside = outsideCityText(outsideCityHours(rows, cityInfo.city_hours));
            return (
              <View style={[s.copy, { flexDirection: "column", alignItems: "flex-start", gap: 4 }]}>
                <T v="title" style={{ fontSize: font.md }}>Horário do app em {cityInfo.city}</T>
                <T v="small">{weekHoursText(cityInfo.city_hours)}</T>
                {outside.length ? <>
                  <T v="small" style={{ color: theme.gold }}>O seu horário passa do horário do app: {outside.join("; ")}. Nesses trechos o cliente vê a loja fechada.</T>
                  <Pressable accessibilityRole="button" onPress={() => setWeek(EMPTY_WEEK.map((_, d) => clipToCityHours(rows, cityInfo.city_hours).filter((x) => x.weekday === d).map((x) => ({ opens_at: x.opens_at, closes_at: x.closes_at }))) as WeekHours)}>
                    <T v="small" style={{ color: theme.accentSoft, fontFamily: fonts.bold }}>Ajustar ao horário do app</T>
                  </Pressable>
                </> : <T v="small" style={{ color: theme.muted }}>Quem define é a central da cidade.</T>}
              </View>
            );
          })() : null}
          {firstOpen >= 0 ? (
            <Pressable accessibilityRole="button" onPress={() => setWeek((w) => copyDayToWeek(w, firstOpen))} style={s.copy}>
              <Icon name="copy-outline" size={18} color={theme.accentSoft} />
              <T v="title" style={{ fontSize: font.md, flex: 1 }}>Usar o horário de {WEEKDAYS_LONG[firstOpen]!.toLowerCase()} em todos os dias</T>
            </Pressable>
          ) : <T v="small">Ligue os dias em que a loja abre.</T>}
          {WEEKDAYS_LONG.map((name, d) => {
            const day = week[d]!;
            const openDay = day.length > 0;
            return (
              <View key={name} style={s.day}>
                <Pressable accessibilityRole="switch" accessibilityState={{ checked: openDay }} accessibilityLabel={`${name}: ${openDay ? "aberto" : "fechado"}`}
                  onPress={() => toggleDay(d, !openDay)} style={s.dayHead}>
                  <T v="title" style={{ flex: 1, fontSize: font.base }}>{name}</T>
                  <T v="small" style={{ color: openDay ? theme.greenSoft : theme.muted }}>{openDay ? "Aberto" : "Fechado"}</T>
                  <View style={[s.miniSwitch, { backgroundColor: openDay ? theme.green : theme.control }]}><View style={[s.miniKnob, { left: openDay ? 21 : 3 }]} /></View>
                </Pressable>
                {day.map((p, i) => (
                  <View key={i} style={s.period}>
                    <HourField label={`${name} abre`} value={p.opens_at} onChange={(v) => setDay(d, i, { opens_at: v })} />
                    <T v="muted">até</T>
                    <HourField label={`${name} fecha`} value={p.closes_at} onChange={(v) => setDay(d, i, { closes_at: v })} />
                    {i > 0 ? <Pressable accessibilityRole="button" accessibilityLabel="Tirar este horário" onPress={() => setWeek((w) => w.map((x, j) => (j === d ? x.filter((_, k) => k !== i) : x)))} style={s.iconBtn}><Icon name="close" size={18} /></Pressable> : null}
                  </View>
                ))}
                {openDay && day.length < 2 ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={`${name}: pôr segundo horário`} onPress={() => setWeek((w) => w.map((x, j) => (j === d ? [...x, { opens_at: "18:00", closes_at: "23:00" }] : x)))} style={s.link}>
                    <T v="small" style={{ color: theme.accentSoft }}>+ Segundo horário (ex.: almoço e janta)</T>
                  </Pressable>
                ) : null}
              </View>
            );
          })}
          <T v="small">Digite só os números: 1830 vira 18:30. Se fecha depois da meia-noite, a hora de fechar fica menor que a de abrir.</T>
        </Card>

        <Field label="Tempo de preparo" hint="Quanto tempo leva para o pedido ficar pronto. O cliente vê a previsão com a entrega.">
          <Choice label="Tempo de preparo" value={String(data.prep_minutes)} onChange={(v) => set({ prep_minutes: Number(v) })} options={prepOptions(data.prep_minutes)} />
        </Field>
        <Field label="Pedido mínimo" hint="Deixe vazio se aceita pedido de qualquer valor.">
          <MoneyField label="Pedido mínimo" placeholder="sem mínimo" value={data.min_order_cents || null} onChange={(v) => set({ min_order_cents: v ?? 0 })} />
        </Field>

        <Card style={{ gap: 8 }}>
          <T v="h2">Como o cliente recebe</T>
          <SwitchRow label="Entrega" value={data.accepts_delivery} disabled={data.accepts_delivery && !data.accepts_pickup} onChange={(v) => set({ accepts_delivery: v })}
            hint={data.own_delivery ? "Com o seu motoboy" : "Com os entregadores do app"} />
          <SwitchRow label="Retirada no balcão" value={data.accepts_pickup} disabled={data.accepts_pickup && !data.accepts_delivery} onChange={(v) => set({ accepts_pickup: v })} hint="O cliente busca na loja" />
        </Card>

        <Card style={{ gap: 8 }}>
          <T v="h2">Como o cliente paga</T>
          {APP_PAYMENT_METHODS.map(([k, label]) => {
            const on = data.payment_methods.includes(k);
            return <SwitchRow key={k} label={label} value={on} disabled={on && data.payment_methods.length === 1} onChange={(v) => togglePay(k, v)} />;
          })}
        </Card>

        <Field label="Chave Pix da loja" hint={pix.canEdit ? "Para receber os repasses." : "Só o dono da loja muda a chave Pix."}>
          {pix.canEdit ? <TextField label="Chave Pix" value={pix.key} onChange={(v) => setPix({ ...pix, key: v })} placeholder="CPF, CNPJ, telefone, e-mail ou chave aleatória" maxLength={120} />
            : <T v="body">{pix.key ? "Chave cadastrada" : "Sem chave"}</T>}
        </Field>

        <Pressable accessibilityRole="button" accessibilityState={{ expanded: more }} onPress={() => setMore(!more)} style={s.link}>
          <T v="accent">{more ? "Menos opções" : "Mais opções (endereço, frete grátis)"}</T>
        </Pressable>
        {more ? (
          <View style={{ gap: 14 }}>
            <Field label="Endereço da loja" hint="Aparece para o cliente que vai retirar.">
              <TextField label="Endereço da loja" value={data.address ?? ""} onChange={(v) => set({ address: v })} maxLength={160} placeholder="Rua, número e bairro" />
            </Field>
            <Field label="Frete grátis a partir de" hint="Nesses pedidos o valor da entrega sai do seu repasse. Deixe vazio para não ter.">
              <MoneyField label="Frete grátis a partir de" placeholder="não tem" value={data.free_delivery_above_cents} onChange={(v) => set({ free_delivery_above_cents: v })} />
            </Field>
          </View>
        ) : null}

        {msg ? <Card style={{ backgroundColor: msg.ok ? theme.greenBg : theme.dangerBg }}><T v="body" style={{ color: msg.ok ? theme.greenSoft : theme.danger }}>{msg.text}</T></Card> : null}
        <Button label="Salvar" onPress={save} busy={busy === "save"} disabled={busy !== null && busy !== "save"} />
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 16, paddingBottom: 40 },
  photoCard: { flex: 1, backgroundColor: theme.surface, borderRadius: radius.lg, padding: 12, gap: 8, alignItems: "flex-start" },
  logo: { width: 64, height: 64, borderRadius: radius.lg },
  cover: { width: "100%", height: 64, borderRadius: radius.md },
  empty: { backgroundColor: theme.surface2, alignItems: "center", justifyContent: "center" },
  iconBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: theme.surface2, alignItems: "center", justifyContent: "center" },
  day: { gap: 8, borderTopWidth: 1, borderTopColor: theme.line, paddingTop: 10 },
  dayHead: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 },
  miniSwitch: { width: 44, height: 26, borderRadius: radius.pill },
  miniKnob: { position: "absolute", top: 3, width: 20, height: 20, borderRadius: radius.pill, backgroundColor: theme.onColor },
  period: { flexDirection: "row", alignItems: "center", gap: 10 },
  link: { minHeight: 40, justifyContent: "center" },
  copy: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.surface2, borderRadius: radius.md, paddingHorizontal: 12, minHeight: 48 },
});
