// Avaliações da loja no celular: filtrar nota baixa e responder com uma resposta pronta (dá para ajustar).
import { isLowRating, suggestedReplies } from "@app/shared";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Chip, ErrorText, Icon, Loading, T } from "../components/ui";
import { friendly } from "../lib/errors";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";

type Review = { id: string; store_rating: number | null; comment: string | null; store_reply: string | null; hidden: boolean; created_at: string; orders: { number: number } | null };
type Filter = "todas" | "baixas" | "sem_resposta";
const dm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
/** Nota em estrelas desenhadas (ícones), não em texto. */
function Stars({ n }: { n: number | null }) {
  return (
    <View style={{ flexDirection: "row", gap: 1 }} accessibilityLabel={`${n ?? 0} de 5 estrelas`}>
      {[1, 2, 3, 4, 5].map((i) => <Icon key={i} name={i <= (n ?? 0) ? "star" : "star-outline"} size={15} color={i <= (n ?? 0) ? theme.gold : theme.border} />)}
    </View>
  );
}

export default function StoreReviews() {
  const { filtro } = useLocalSearchParams<{ filtro?: string }>();
  const { store } = useStore();
  const storeId = store?.id ?? null;
  const [rows, setRows] = useState<Review[] | null>(null);
  const [filter, setFilter] = useState<Filter>(filtro === "baixas" ? "baixas" : "todas");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  // Só uma avaliação aberta para responder por vez, para a lista não ficar enorme
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Sugestão de resposta com IA: só aparece quando a cidade ligou. Nunca envia sozinha.
  const [aiOn, setAiOn] = useState(false);
  const [aiBusy, setAiBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!storeId) return;
    let active = true;
    supabase.rpc("store_ai_enabled", { p_store: storeId }).then(({ data }) => { if (active) setAiOn(data === true); });
    return () => { active = false; };
  }, [storeId]);

  const suggest = async (r: Review) => {
    setAiBusy(r.id);
    setError(null);
    const { data, error: e } = await supabase.functions.invoke("resposta-avaliacao", { body: { review_id: r.id } });
    setAiBusy(null);
    if (e) {
      const body = await (e as { context?: Response }).context?.json?.().catch(() => null);
      setError(body?.error ?? "Não deu para preparar a sugestão agora.");
      return;
    }
    setDraft((d) => ({ ...d, [r.id]: (data as { reply: string }).reply }));
  };

  const load = useCallback(async () => {
    if (!storeId) return;
    const { data, error: e } = await supabase.from("reviews").select("id, store_rating, comment, store_reply, hidden, created_at, orders(number)")
      .eq("store_id", storeId).not("store_rating", "is", null).order("created_at", { ascending: false }).limit(100);
    if (e) setError(friendly(e));
    setRows((data ?? []) as unknown as Review[]);
  }, [storeId]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [load]);

  if (store === null) return <Redirect href="/" />;
  if (!store || rows === null) return <Loading />;
  const allowed = store.screens.includes("avaliacoes");

  const reply = async (r: Review) => {
    const text = (draft[r.id] ?? "").trim();
    if (!text) return;
    setBusyId(r.id);
    setError(null);
    const { error: e } = await supabase.from("reviews").update({ store_reply: text }).eq("id", r.id);
    setBusyId(null);
    if (e) { setError(friendly(e)); return; }
    setRows((list) => (list ?? []).map((x) => (x.id === r.id ? { ...x, store_reply: text } : x)));
    setDraft((d) => ({ ...d, [r.id]: "" }));
    setOpenId(null);
  };

  const avg = rows.length ? rows.reduce((a, r) => a + (r.store_rating ?? 0), 0) / rows.length : null;
  const counts: Record<Filter, number> = {
    todas: rows.length, baixas: rows.filter((r) => isLowRating(r.store_rating)).length, sem_resposta: rows.filter((r) => !r.store_reply).length,
  };
  const shown = rows.filter((r) => filter === "todas" || (filter === "baixas" ? isLowRating(r.store_rating) : !r.store_reply));

  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <View style={s.top}>
          <Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={() => (router.canGoBack() ? router.back() : router.replace("/loja/hoje"))} style={s.back}>
            <Icon name="chevron-back" />
          </Pressable>
          <View style={{ flex: 1 }}>
            <T v="h1">Avaliações</T>
            <T v="muted">{avg != null ? `Média ${avg.toFixed(1).replace(".", ",")} ★ de ${rows.length} avaliações` : "O que os clientes falaram"}</T>
          </View>
        </View>
        {!allowed ? <Card><T v="title">Só leitura</T><T v="muted">O dono não liberou as Avaliações para você responder.</T></Card> : null}
        <View style={s.row}>
          {([["todas", "Todas"], ["baixas", "Nota baixa"], ["sem_resposta", "Sem resposta"]] as const).map(([k, label]) => (
            <Pressable key={k} accessibilityRole="button" accessibilityState={{ selected: filter === k }} onPress={() => setFilter(k)}>
              <Chip label={`${label} · ${counts[k]}`} tone={filter === k ? "accent" : "neutral"} />
            </Pressable>
          ))}
        </View>
        <ErrorText>{error}</ErrorText>
        {rows.length === 0 ? <Card><T v="title">Ainda não há avaliações</T><T v="muted">Elas aparecem aqui depois que o cliente recebe o pedido.</T></Card> : null}
        {rows.length > 0 && shown.length === 0 ? <T v="muted">Nenhuma avaliação neste filtro.</T> : null}
        {shown.map((r) => {
          const low = isLowRating(r.store_rating) && !r.store_reply;
          return (
            <Card key={r.id} style={[{ gap: 10 }, low && s.low]}>
              <View style={s.row}>
                <Stars n={r.store_rating} />
                <T v="title">#{r.orders?.number ?? "—"}</T>
                <T v="small">{dm.format(new Date(r.created_at))}</T>
                {low ? <Chip label="nota baixa" tone="danger" /> : null}
                {r.hidden ? <Chip label="escondida pela cidade" tone="gold" /> : null}
              </View>
              <T v={r.comment ? "body" : "muted"}>{r.comment ?? "Sem comentário."}</T>
              {r.store_reply ? (
                <View style={s.reply}><T v="small">Resposta da loja</T><T v="body">{r.store_reply}</T></View>
              ) : allowed && openId !== r.id ? (
                <Pressable onPress={() => setOpenId(r.id)} accessibilityRole="button" accessibilityLabel="Responder"
                  style={({ pressed }) => [s.answer, low && s.answerLow, pressed && { opacity: 0.85 }]}>
                  <Icon name="chatbubble-ellipses-outline" size={16} color={low ? "#fff" : theme.accentSoft} />
                  <T v="title" style={{ fontSize: 14, color: low ? "#fff" : theme.accentSoft }}>Responder</T>
                </Pressable>
              ) : allowed ? (
                <>
                  <T v="small">Respostas prontas (toque para usar e ajuste se quiser)</T>
                  {suggestedReplies(r.store_rating).map((t) => (
                    <Pressable key={t} accessibilityRole="button" accessibilityLabel={`Usar resposta: ${t}`} onPress={() => setDraft((d) => ({ ...d, [r.id]: t }))}
                      style={({ pressed }) => [s.quick, draft[r.id] === t && s.quickOn, pressed && { opacity: 0.85 }]}>
                      <T v="small" style={{ color: theme.text }}>{t}</T>
                    </Pressable>
                  ))}
                  {aiOn ? (
                    <Button label={aiBusy === r.id ? "Escrevendo…" : "Sugerir resposta com IA"} kind="secondary" busy={aiBusy === r.id} onPress={() => suggest(r)} />
                  ) : null}
                  <TextInput style={s.input} multiline placeholder="Escrever a resposta…" placeholderTextColor={theme.muted}
                    accessibilityLabel={`Resposta ao pedido ${r.orders?.number ?? ""}`} value={draft[r.id] ?? ""} onChangeText={(v) => setDraft((d) => ({ ...d, [r.id]: v }))} />
                  <Button label="Enviar resposta" disabled={!(draft[r.id] ?? "").trim()} busy={busyId === r.id} onPress={() => reply(r)} />
                </>
              ) : null}
            </Card>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  answer: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, borderWidth: 1, borderColor: theme.border, paddingHorizontal: 14, minHeight: 40 },
  answerLow: { backgroundColor: theme.accent, borderColor: theme.accent },
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 14, paddingBottom: 32 },
  top: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 8 },
  back: { width: 44, height: 44, borderRadius: 22, backgroundColor: theme.surface, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  low: { borderWidth: 1, borderColor: theme.danger },
  reply: { backgroundColor: theme.surface2, borderRadius: 12, padding: 12, gap: 4 },
  quick: { backgroundColor: theme.surface2, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: theme.surface2 },
  quickOn: { borderColor: theme.accentSoft },
  input: { backgroundColor: theme.surface2, color: theme.text, borderRadius: 12, padding: 12, minHeight: 80, textAlignVertical: "top", fontFamily: "PlusJakartaSans_400Regular", fontSize: 14 },
});
