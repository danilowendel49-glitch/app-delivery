// Extrato da loja no celular: pedidos entregues do período com a parte da loja, devoluções e descontos.
// Mesma conta do repasse (store_statement no banco), igual ao painel do computador.
import {
  PAYMENT_METHOD_LABEL, RECEIVED_BY_LABEL, REFUND_STATUS_LABEL, STATEMENT_CHARGE_LINES, STATEMENT_PAID_LINES, dayBR, formatBRL,
  type PaymentMethod, type StorePayout, type StoreStatementData,
} from "@app/shared";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Card, Chip, ErrorText, Icon, Loading, T } from "../components/ui";
import { friendly } from "../lib/errors";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";

export default function StoreStatement() {
  const { from, to, payout: payoutId } = useLocalSearchParams<{ from: string; to: string; payout?: string }>();
  const { store } = useStore();
  const storeId = store?.id ?? null;
  const [d, setD] = useState<StoreStatementData | null>(null);
  const [payout, setPayout] = useState<StorePayout | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!storeId || !from || !to) return;
    let active = true;
    supabase.rpc("store_statement", { store: storeId, p_from: from, p_to: to }).then(({ data, error: e }) => {
      if (!active) return;
      if (e) setError(friendly(e)); else setD(data as unknown as StoreStatementData);
    });
    if (payoutId) {
      supabase.from("payouts").select("id, week, period_end, amount_cents, status, due_date, details").eq("id", payoutId).maybeSingle()
        .then(({ data }) => { if (active) setPayout((data as StorePayout | null) ?? null); });
    }
    return () => { active = false; };
  }, [storeId, from, to, payoutId]);

  if (store === null) return <Redirect href="/" />;
  if (!store) return <Loading />;

  const details = payout?.details ?? null;
  const sum = (k: "subtotal_cents" | "commission_cents" | "store_cents") => (d?.orders ?? []).reduce((a, o) => a + o[k], 0);
  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.content}>
        <View style={s.top}>
          <Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={() => (router.canGoBack() ? router.back() : router.replace("/loja/repasses"))} style={s.back}>
            <Icon name="chevron-back" />
          </Pressable>
          <View style={{ flex: 1 }}>
            <T v="h1">Extrato</T>
            <T v="muted">{from ? dayBR(from) : ""} a {to ? dayBR(to) : ""}{payoutId ? "" : " · ainda não fechado"}</T>
          </View>
        </View>
        <ErrorText>{error}</ErrorText>

        {payout && details ? (
          <Card style={{ gap: 8 }}>
            <T v="title">Resumo do fechamento</T>
            <Line label="Pedidos entregues" value={String(details.orders ?? 0)} />
            <T v="small" style={s.section}>Onde o cliente pagou</T>
            {STATEMENT_PAID_LINES.filter(([k]) => (details[k] ?? 0) !== 0).map(([k, label]) => <Line key={k} label={label} value={formatBRL(details[k] ?? 0)} />)}
            <T v="small" style={s.section}>Sai da parte da loja</T>
            {STATEMENT_CHARGE_LINES.filter(([k]) => (details[k] ?? 0) !== 0).map(([k, label]) => <Line key={k} label={label} value={`− ${formatBRL(details[k] ?? 0)}`} />)}
            <View style={s.total}>
              <T v="title" style={{ flex: 1 }}>{payout.amount_cents >= 0 ? "A loja recebe" : "A loja paga à cidade"}</T>
              <T v="h2">{formatBRL(Math.abs(payout.amount_cents))}</T>
            </View>
            <T v="small">O saldo é a parte da loja nos pedidos menos o que ela já recebeu direto do cliente.</T>
          </Card>
        ) : !payoutId ? (
          <Card><T v="title">Prévia</T><T v="muted">O valor final sai no fechamento. Aqui estão os pedidos entregues até agora neste período.</T></Card>
        ) : null}

        {!d ? (error ? null : <Loading />) : (
          <>
            <Card style={{ gap: 4 }}>
              <T v="title">Pedidos entregues · {d.orders.length}</T>
              <Line label="Produtos" value={formatBRL(sum("subtotal_cents"))} />
              <Line label="Comissão do app" value={`− ${formatBRL(sum("commission_cents"))}`} />
              <Line label="Parte da loja" value={formatBRL(sum("store_cents"))} strong />
            </Card>
            {d.orders.length === 0 ? <T v="muted">Nenhum pedido entregue no período.</T> : null}
            {d.orders.map((o) => (
              <Card key={o.id} style={{ gap: 4 }}>
                <View style={s.row}>
                  <T v="title">#{o.number}</T>
                  <T v="small">{dayBR(o.day, true)}</T>
                  {o.source !== "app" ? <Chip label="lançado" /> : null}
                  {o.own_delivery ? <Chip label="Motoboy da loja" tone="gold" /> : null}
                  <View style={{ flex: 1 }} />
                  <T v="title">{formatBRL(o.store_cents)}</T>
                </View>
                <T v="small">{PAYMENT_METHOD_LABEL[o.payment_method as PaymentMethod] ?? o.payment_method} · recebeu: {RECEIVED_BY_LABEL[o.received_by]}</T>
                <T v="small">Produtos {formatBRL(o.subtotal_cents)} · comissão − {formatBRL(o.commission_cents)}
                  {o.discount_store_cents + o.free_delivery_store_cents > 0 ? ` · desconto da loja − ${formatBRL(o.discount_store_cents + o.free_delivery_store_cents)}` : ""}
                  {o.own_delivery && o.delivery_fee_cents > 0 ? ` · entrega + ${formatBRL(o.delivery_fee_cents)}` : ""}</T>
              </Card>
            ))}
            <T v="small">Parte da loja = produtos − comissão − desconto pago pela loja. A taxa de entrega fica com o app, menos nos pedidos com motoboy da loja, em que ela é da loja.</T>

            {d.refunds.length + d.issues.length + d.unattended.length > 0 ? (
              <Card style={{ gap: 8 }}>
                <T v="title">Devoluções e descontos</T>
                {d.issues.map((i) => <Line key={i.id} label={`#${i.number} · item que faltou (${i.resolution === "estorno" ? "valor devolvido" : "mandado de novo"})`} value={`− ${formatBRL(i.store_charge_cents)}`} />)}
                {d.unattended.map((u) => <Line key={`u${u.number}`} label={`#${u.number} · taxa de não atendido`} value={`− ${formatBRL(u.fee_cents)}`} />)}
                {d.refunds.map((r) => <Line key={r.id} label={`#${r.number} · devolução ao cliente: ${r.reason} (${REFUND_STATUS_LABEL[r.status] ?? r.status})`} value={formatBRL(r.amount_cents)} muted />)}
                <T v="small">Os valores com “−” saem do repasse da loja. A devolução ao cliente aparece para conferência: o que a loja paga dela já está no item que faltou.</T>
              </Card>
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Line({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <View style={s.lineRow}>
      <T v={muted ? "small" : "body"} style={{ flex: 1 }}>{label}</T>
      <T v={strong ? "title" : muted ? "small" : "body"}>{value}</T>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  top: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 8 },
  back: { width: 44, height: 44, borderRadius: 22, backgroundColor: theme.surface, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  lineRow: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  section: { marginTop: 6, textTransform: "uppercase", letterSpacing: 0.5 },
  total: { flexDirection: "row", alignItems: "center", borderTopWidth: 1, borderTopColor: theme.line, paddingTop: 10, marginTop: 4 },
});
