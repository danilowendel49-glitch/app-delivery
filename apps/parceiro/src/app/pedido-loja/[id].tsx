// Detalhe do pedido para a loja: itens, cliente, pagamento e as ações (aceitar, recusar, avançar, cancelar).
import { ORDER_STATUS_LABEL, RUSH_DONE_TEXT, deliveryCodeResult, canRushOrder, OTHER_CANCEL_REASON, STORE_CANCEL_REASONS, cancelReasonText, formatBRL, formatPhoneBR, scheduleText, storeColumnOf, storePaymentText, storePrimaryAction } from "@app/shared";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Chip, ErrorText, Icon, Loading, T } from "../../components/ui";
import { friendly } from "../../lib/errors";
import { STORE_ORDER_SELECT, useStore, type StoreOrder } from "../../lib/store";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

type Customer = { name: string; phone: string | null; orders_here: number };
const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

export default function StoreOrderDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { store } = useStore();
  const [order, setOrder] = useState<StoreOrder | null | undefined>(undefined);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [mode, setMode] = useState<"none" | "reason" | "code">("none");
  const [choice, setChoice] = useState("");
  const [other, setOther] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [rushed, setRushed] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from("orders").select(STORE_ORDER_SELECT).eq("id", id).maybeSingle();
    setOrder((data as unknown as StoreOrder | null) ?? null);
  }, [id]);

  useEffect(() => {
    let active = true;
    supabase.from("orders").select(STORE_ORDER_SELECT).eq("id", id).maybeSingle()
      .then(({ data }) => { if (active) setOrder((data as unknown as StoreOrder | null) ?? null); });
    supabase.rpc("order_customer", { order_id: id }).then(({ data }) => { if (active && data) setCustomer(data as unknown as Customer); });
    const channel = supabase.channel(`loja-pedido-${id}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "orders", filter: `id=eq.${id}` }, () => { void load(); })
      .subscribe();
    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [id, load]);

  if (store === null) return <Redirect href="/" />;
  if (order === undefined || store === undefined) return <Loading />;
  if (order === null) {
    return (
      <SafeAreaView style={s.screen}>
        <View style={s.content}><T v="h2">Pedido não encontrado</T><Button label="Voltar" kind="secondary" onPress={() => router.back()} /></View>
      </SafeAreaView>
    );
  }

  const action = storePrimaryAction(order);
  const pay = storePaymentText(order);
  const col = storeColumnOf(order.status);
  const isNew = order.status === "enviado_loja";
  const canCancel = ["aceito", "em_preparo", "pronto"].includes(order.status);
  const addr = order.address_snapshot;
  const cancelNote = [...order.order_events].reverse().find((e) => e.note)?.note;
  const reason = cancelReasonText(choice, other);

  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(true);
    setError(null);
    const { error: e } = await fn();
    setBusy(false);
    if (e) { setError(friendly(e)); return; }
    setMode("none");
    setChoice("");
    setOther("");
    setCode("");
    await load();
  };
  const rush = () => {
    setBusy(true);
    void supabase.rpc("store_rush_order", { order_id: order.id }).then(({ data, error: err }) => {
      setBusy(false);
      setError(err ? err.message : null);
      setRushed(err ? null : RUSH_DONE_TEXT[String(data)] ?? "Pressa pedida.");
    });
  };
  const primary = () => {
    if (!action) return;
    if (action.kind === "complete") { setMode("code"); return; }
    void run(() => action.kind === "accept"
      ? supabase.rpc("store_accept_order", { order_id: order.id })
      : supabase.rpc("store_advance_order", { order_id: order.id }));
  };

  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <View style={s.row}>
          <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Voltar" style={s.back}><Icon name="chevron-back" /></Pressable>
          <View style={{ flex: 1 }}>
            <T v="h1">#{order.number}</T>
            <T v="muted">{order.scheduled_for ? `Agendado para ${scheduleText(order.scheduled_for)}` : `Feito às ${hm.format(new Date(order.created_at))}`} · {order.type === "entrega" ? "Entrega" : "Retirada no balcão"}</T>
          </View>
          <Chip label={ORDER_STATUS_LABEL[order.status]} tone={col === null ? "danger" : isNew ? "accent" : "neutral"} />
        </View>
        {col === null && cancelNote ? <Card><T v="title">Motivo</T><T v="muted">{cancelNote}</T></Card> : null}

        <Card style={{ gap: 4 }}>
          <T v="title">{customer?.name ?? "Cliente"}</T>
          {customer ? <T v="small">{customer.orders_here <= 1 ? "Primeiro pedido aqui" : `${customer.orders_here}º pedido aqui`}</T> : null}
          {order.type === "entrega" && addr ? (
            <T v="muted">{addr.street}{addr.number ? `, ${addr.number}` : ""}{addr.complement ? ` (${addr.complement})` : ""} · {addr.neighborhood ?? ""}{addr.reference ? ` · ${addr.reference}` : ""}</T>
          ) : null}
          {customer?.phone ? (
            <Pressable onPress={() => { void Linking.openURL(`https://wa.me/${customer.phone!.replace(/\D/g, "")}`); }} accessibilityRole="link">
              <T v="accent">{formatPhoneBR(customer.phone)} · abrir WhatsApp</T>
            </Pressable>
          ) : null}
        </Card>

        <Card style={{ gap: 10 }}>
          {order.order_items.map((i) => (
            <View key={i.id} style={s.item}>
              <T v="title">{i.quantity}×</T>
              <View style={{ flex: 1, gap: 2 }}>
                <T v="body">{i.product_snapshot?.name ?? "Item"}</T>
                {i.options_snapshot?.length ? <T v="small">{i.options_snapshot.map((o) => o.name).join(", ")}</T> : null}
                {i.product_snapshot?.notes ? <T v="small" style={{ color: theme.gold }}>Obs.: {i.product_snapshot.notes}</T> : null}
              </View>
              <T v="body">{formatBRL(i.total_cents)}</T>
            </View>
          ))}
          {order.notes ? <T v="small" style={{ color: theme.gold }}>Obs. do pedido: {order.notes}</T> : null}
          <View style={s.line} />
          <View style={s.item}><T v="muted" style={{ flex: 1 }}>Subtotal</T><T v="body">{formatBRL(order.subtotal_cents)}</T></View>
          {order.type === "entrega" ? <View style={s.item}><T v="muted" style={{ flex: 1 }}>Entrega</T><T v="body">{order.delivery_fee_cents ? formatBRL(order.delivery_fee_cents) : "Grátis"}</T></View> : null}
          {order.discount_cents > 0 ? <View style={s.item}><T v="muted" style={{ flex: 1 }}>Desconto</T><T v="body">− {formatBRL(order.discount_cents)}</T></View> : null}
          <View style={s.item}><T v="title" style={{ flex: 1 }}>Total</T><T v="title">{formatBRL(order.total_cents)}</T></View>
          <T v="small" style={{ color: pay.paid ? theme.greenSoft : theme.gold }}>{pay.long}</T>
        </Card>

        <ErrorText>{error}</ErrorText>

        {mode === "code" ? (
          <Card style={{ gap: 10 }}>
            <T v="title">Código de entrega</T>
            <T v="muted">São os 4 números que o cliente tem no app.</T>
            <TextInput value={code} onChangeText={(v) => setCode(v.replace(/\D/g, "").slice(0, 4))} keyboardType="number-pad" autoFocus
              accessibilityLabel="Código de entrega" placeholder="0000" placeholderTextColor={theme.muted} style={s.input} />
            <Button label="Confirmar entrega" kind="green" busy={busy} disabled={code.length !== 4}
              onPress={() => run(async () => deliveryCodeResult(await supabase.rpc("complete_order", { order_id: order.id, code })))} />
            <Button label="Voltar" kind="secondary" onPress={() => setMode("none")} />
          </Card>
        ) : null}

        {mode === "reason" ? (
          <Card style={{ gap: 10 }}>
            <T v="title">{isNew ? "Por que recusar? (o cliente vê)" : "Por que cancelar? (o cliente vê)"}</T>
            <View style={s.reasons}>
              {STORE_CANCEL_REASONS.map((r) => (
                <Pressable key={r} onPress={() => setChoice(r)} accessibilityRole="radio" accessibilityState={{ selected: choice === r }} accessibilityLabel={r}
                  style={[s.reason, choice === r && s.reasonOn]}>
                  <T v="body">{r}</T>
                </Pressable>
              ))}
            </View>
            {choice === OTHER_CANCEL_REASON ? (
              <TextInput value={other} onChangeText={setOther} maxLength={140} accessibilityLabel="Outro motivo" placeholder="Escreva o motivo"
                placeholderTextColor={theme.muted} style={s.input} />
            ) : null}
            {!isNew && pay.paid ? <T v="small">O reembolso do cliente vai para a aprovação da cidade.</T> : null}
            <Button label={isNew ? "Recusar pedido" : "Cancelar pedido"} busy={busy} disabled={!reason} style={{ backgroundColor: theme.danger }}
              onPress={() => run(() => isNew
                ? supabase.rpc("store_reject_order", { order_id: order.id, reason })
                : supabase.rpc("store_cancel_order", { order_id: order.id, reason }))} />
            <Button label="Voltar" kind="secondary" onPress={() => setMode("none")} />
          </Card>
        ) : null}

        {mode === "none" ? (
          <View style={{ gap: 10 }}>
            {action ? <Button label={action.label} kind={isNew ? "green" : "primary"} busy={busy} onPress={primary} /> : null}
            {isNew ? <Button label="Recusar" kind="secondary" disabled={busy} onPress={() => setMode("reason")} /> : null}
            {canRushOrder(order) ? <Button label={rushed ? "Pressa pedida" : "Pedir pressa ao entregador"} kind="secondary" disabled={busy || !!rushed} onPress={rush} /> : null}
            {rushed ? <T v="small">{rushed}</T> : null}
            {canCancel ? <Button label="Problema com o pedido" kind="secondary" disabled={busy} onPress={() => setMode("reason")} /> : null}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  back: { width: 40, height: 40, borderRadius: 20, backgroundColor: theme.surface, alignItems: "center", justifyContent: "center" },
  item: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  line: { height: 1, backgroundColor: theme.line },
  input: { backgroundColor: theme.surface2, borderRadius: 14, paddingHorizontal: 14, minHeight: 52, color: theme.text, fontFamily: "PlusJakartaSans_700Bold", fontSize: 16 },
  reasons: { gap: 8 },
  reason: { borderRadius: 14, borderWidth: 1, borderColor: theme.border, paddingHorizontal: 14, paddingVertical: 12 },
  reasonOn: { borderColor: theme.accent, backgroundColor: theme.surface2 },
});
