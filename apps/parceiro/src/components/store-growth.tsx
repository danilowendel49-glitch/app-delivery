// Vender mais, no celular da loja: a nota de saúde da loja e os clientes sumidos com cupom de volta.
// As mesmas funções do banco do painel da loja no computador (store_health, store_lost_customers, store_winback_coupon).
import { plural, storeHealthLevel, storeHealthLines, type HealthTone, type StoreHealth } from "@app/shared";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { friendly } from "../lib/errors";
import { supabase } from "../lib/supabase";
import { theme, font, radius } from "../theme";
import { Button, Card, Chip, ErrorText, T } from "./ui";

const TONE: Record<HealthTone, "green" | "gold" | "danger"> = { ok: "green", warn: "gold", bad: "danger" };
const TONE_TEXT: Record<HealthTone, string> = { ok: "bom", warn: "atenção", bad: "ruim" };

/** Nota da loja nos últimos 30 dias, com cada número e uma dica do que fazer. */
export function StoreHealthCard({ storeId }: { storeId: string }) {
  const [h, setH] = useState<StoreHealth | null>(null);
  useEffect(() => {
    let active = true;
    void supabase.rpc("store_health", { store: storeId }).then(({ data }) => { if (active && data) setH(data as unknown as StoreHealth); });
    return () => { active = false; };
  }, [storeId]);
  if (!h) return null;
  const level = storeHealthLevel(h.score);
  return (
    <Card style={{ gap: 12 }}>
      <View style={s.head}>
        <View style={{ flex: 1, gap: 2 }}>
          <T v="title">Saúde da loja</T>
          <T v="small">Últimos 30 dias · {plural(h.orders, "pedido", "pedidos")}</T>
        </View>
        {level ? (
          <View style={{ alignItems: "flex-end", gap: 4 }}>
            <T v="h2">{h.score}<T v="small"> de 100</T></T>
            <Chip label={level.label} tone={TONE[level.tone]} />
          </View>
        ) : <Chip label="Sem nota ainda" />}
      </View>
      {!level ? <T v="muted">A nota aparece depois de 5 pedidos em 30 dias.</T> : storeHealthLines(h).map((l) => (
        <View key={l.key} style={s.line}>
          <View style={s.head}>
            <T v="body" style={{ flex: 1 }}>{l.label}</T>
            <T v="title">{l.value}</T>
            <Chip label={TONE_TEXT[l.tone]} tone={TONE[l.tone]} />
          </View>
          <T v="small">{l.tip}</T>
        </View>
      ))}
    </Card>
  );
}

type Bucket = { bucket: number; customers: number; reachable: number; with_coupon: number; top: { name: string; orders: number; last_at: string }[] };
const PERCENTS = [5, 10, 15, 20, 30];

/** Quem parou de pedir há 30, 60 ou 90 dias, com cupom de volta pago pela loja (vale um pedido, por 7 dias). */
export function LostCustomers({ storeId, allowed, onCreated }: { storeId: string; allowed: boolean; onCreated?: () => void }) {
  const [rows, setRows] = useState<Bucket[] | null>(null);
  const [percent, setPercent] = useState(10);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  const load = useCallback(() => {
    void supabase.rpc("store_lost_customers", { store: storeId }).then(({ data }) => setRows((data ?? []) as unknown as Bucket[]));
  }, [storeId]);
  useEffect(() => { load(); }, [load]);
  if (!rows) return null;

  const send = async (b: Bucket) => {
    setBusy(b.bucket);
    setMsg(null);
    setError(null);
    const { data, error: e } = await supabase.rpc("store_winback_coupon", { store: storeId, bucket: b.bucket, percent, valid_days: 7 });
    setBusy(null);
    if (e) { setError(friendly(e)); return; }
    const n = Number((data as { created?: number } | null)?.created ?? 0);
    setMsg(n > 0 ? `${plural(n, "cupom criado", "cupons criados")} de ${percent}%, válidos por 7 dias. Cada cliente vê o seu na carteira do app.` : "Nenhum cupom novo: esses clientes já têm um cupom valendo ou não aceitam promoções.");
    load();
    onCreated?.();
  };

  const total = rows.reduce((a, b) => a + b.customers, 0);
  return (
    <Card style={{ gap: 12 }}>
      <View style={{ gap: 2 }}>
        <T v="title">Clientes sumidos</T>
        <T v="small">Quem já comprou aqui e parou de pedir. O cupom de volta sai da parte da loja e vale um pedido.</T>
      </View>
      {total === 0 ? <T v="muted">Ninguém sumiu: todos os seus clientes pediram nos últimos 30 dias.</T> : (
        <>
          <View style={{ gap: 6 }}>
            <T v="small">Desconto do cupom de volta</T>
            <View style={s.row} accessibilityRole="radiogroup" accessibilityLabel="Desconto do cupom de volta">
              {PERCENTS.map((p) => (
                <Pressable key={p} accessibilityRole="radio" accessibilityState={{ checked: percent === p }} onPress={() => setPercent(p)}
                  style={[s.pct, percent === p && s.pctOn]}>
                  <T v="title" style={{ fontSize: font.sm, color: percent === p ? theme.onColor : theme.text }}>{p}%</T>
                </Pressable>
              ))}
            </View>
          </View>
          {rows.map((b) => {
            const can = b.reachable - b.with_coupon;
            return (
              <View key={b.bucket} style={s.bucket}>
                <View style={s.head}>
                  <T v="title" style={{ flex: 1 }}>{b.bucket === 90 ? "90 dias ou mais" : `${b.bucket} a ${b.bucket + 29} dias`}</T>
                  <T v="small">{plural(b.customers, "cliente", "clientes")}</T>
                </View>
                <T v="small">{b.reachable} aceitam promoções{b.with_coupon ? ` · ${b.with_coupon} já com cupom` : ""}</T>
                {b.top.length ? <T v="small" lines={2}>Quem mais comprava: {b.top.slice(0, 4).map((t) => `${t.name} (${t.orders})`).join(", ")}</T> : null}
                {can > 0 ? <Button label={`Mandar cupom para ${can}`} busy={busy === b.bucket} disabled={!allowed || busy !== null} onPress={() => { void send(b); }} /> : null}
              </View>
            );
          })}
        </>
      )}
      {msg ? <T v="body" style={{ color: theme.greenSoft }}>{msg}</T> : null}
      <ErrorText>{error}</ErrorText>
      <T v="small">Só recebe quem ligou “receber promoções” no app. A loja vê apenas o primeiro nome.</T>
    </Card>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: 10 },
  line: { gap: 4, paddingTop: 10, borderTopWidth: 1, borderTopColor: theme.line },
  row: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  pct: { minHeight: 40, minWidth: 56, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: theme.surface2, borderWidth: 1, borderColor: theme.border, alignItems: "center", justifyContent: "center" },
  pctOn: { backgroundColor: theme.accent, borderColor: theme.accent },
  bucket: { gap: 6, padding: 12, borderRadius: radius.md, backgroundColor: theme.surface2 },
});
