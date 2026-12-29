// Detalhe do pedido para a loja: itens, cliente, pagamento e as ações (aceitar, recusar, avançar, cancelar).
import { ORDER_STATUS_LABEL, RUSH_DONE_TEXT, canReportMissingItem, issueTextForStore, itemExtraLines, missingOptionText, openMissingItems, type MissingResolution, deliveryCodeResult, canRushOrder, OTHER_CANCEL_REASON, STORE_CANCEL_REASONS, cancelReasonText, formatBRL, isChatOpen, scheduleText, storeColumnOf, storePaymentText, storePrimaryAction, storeCourierLine, listenLive, liveTopic, lockedAcceptAction, storeAcceptStep, storeArrivedAt, clockBR } from "@app/shared";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Icon, Button, Card, Chip, ErrorText, Loading, T } from "../../components/ui";
import { BackHeader } from "../../components/form";
import { TrackLinkButton } from "../../components/track-link";
import { useChatUnread } from "../../lib/chat";
import { friendly } from "../../lib/errors";
import { printStoreOrder } from "../../lib/receipt";
import { STORE_ORDER_SELECT, useAcceptMinutes, useStore, waitsCourier, withCouriers, type StoreOrder } from "../../lib/store";
import { supabase } from "../../lib/supabase";
import { theme, font, fonts, radius } from "../../theme";

// A loja não recebe o telefone do cliente: quem fala com o cliente é a central.
type Customer = { name: string; orders_here: number };
const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

export default function StoreOrderDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { store } = useStore();
  const [order, setOrder] = useState<StoreOrder | null | undefined>(undefined);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [noCourier, setNoCourier] = useState(false);
  const [mode, setMode] = useState<"none" | "reason" | "code" | "missing">("none");
  const [picked, setPicked] = useState<string[]>([]);
  const [resolution, setResolution] = useState<MissingResolution>("estorno");
  const [choice, setChoice] = useState("");
  const [other, setOther] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [rushed, setRushed] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const [printMsg, setPrintMsg] = useState<string | null>(null);
  const unread = useChatUnread(id ?? null, "loja");
  const [error, setError] = useState<string | null>(null);
  const [askedMsg, setAskedMsg] = useState<string | null>(null);
  const minutes = useAcceptMinutes(store?.id);
  // O tempo de aceite anda sozinho na tela: passou, o "Aceitar" vira "Perguntar ao cliente"
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  const load = useCallback(async () => {
    const { data } = await supabase.from("orders").select(STORE_ORDER_SELECT).eq("id", id).maybeSingle();
    const o = (data as unknown as StoreOrder | null) ?? null;
    setOrder(o && store ? (await withCouriers(store.id, [o]))[0]! : o);
  }, [id, store]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => (active ? load() : undefined));
    supabase.rpc("order_waiting_courier", { p_order: id }).then(({ data }) => { if (active) setNoCourier(data === true); });
    supabase.rpc("order_customer", { order_id: id }).then(({ data }) => { if (active && data) setCustomer(data as unknown as Customer); });
    const stop = listenLive(supabase, liveTopic.order(id), () => { void load(); });
    return () => {
      active = false;
      stop();
    };
  }, [id, load]);
  // O entregador muda sem o pedido mudar de etapa (aceitou, chegou na loja): confere a cada 20 s
  useEffect(() => { const t = setInterval(() => { void load(); }, 20_000); return () => clearInterval(t); }, [load]);

  if (store === null) return <Redirect href="/" />;
  if (order === undefined || store === undefined) return <Loading />;
  if (order === null) {
    return (
      <SafeAreaView style={s.screen}>
        <View style={s.content}><T v="h2">Pedido não encontrado</T><Button label="Voltar" kind="secondary" onPress={() => router.back()} /></View>
      </SafeAreaView>
    );
  }

  const step = order.status === "enviado_loja" && !order.scheduled_for
    ? storeAcceptStep(order, storeArrivedAt(order), minutes, order.order_reconfirms, now) : null;
  // Pronto para o entregador do app, mas ninguém aceitou ainda: não há a quem entregar
  const noCourierYet = waitsCourier(order);
  const action = noCourierYet ? null : lockedAcceptAction(storePrimaryAction(order), step);
  const courierLine = storeCourierLine(order, now);
  // Quem leva é o entregador do app: a loja só confirma a entrega se precisar ajudar
  const helpOnly = order.status === "coletado" && order.type === "entrega" && !order.own_delivery;
  const pay = storePaymentText(order);
  const col = storeColumnOf(order.status);
  const isNew = order.status === "enviado_loja";
  const canCancel = ["aceito", "em_preparo", "pronto"].includes(order.status);
  const addr = order.address_snapshot;
  const cancelNote = [...order.order_events].reverse().find((e) => e.note)?.note;
  const reason = cancelReasonText(choice, other);

  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    const { error: e } = await fn();
    setBusy(false);
    if (e) { setError(friendly(e)); return false; }
    setMode("none");
    setChoice("");
    setOther("");
    setCode("");
    await load();
    return true;
  };
  const rush = () => {
    setBusy(true);
    void supabase.rpc("store_rush_order", { order_id: order.id }).then(({ data, error: err }) => {
      setBusy(false);
      setError(err ? err.message : null);
      setRushed(err ? null : RUSH_DONE_TEXT[String(data)] ?? "Pressa pedida.");
    });
  };
  // Motoboy não chegou: o servidor confere os minutos combinados e avisa a central com prioridade
  const courierLate = () => {
    setBusy(true);
    void supabase.rpc("store_courier_late", { order_id: order.id }).then(({ error: err }) => {
      setBusy(false);
      setError(err ? err.message : null);
      setRushed(err ? null : "Central avisada com prioridade. Se preferir não esperar, você pode cancelar sem taxa.");
    });
  };
  const openItems = openMissingItems(order);
  const missingAmount = openItems.filter((i) => picked.includes(i.id)).reduce((n, i) => n + i.total_cents, 0);
  const sendMissing = () => {
    setBusy(true);
    setError(null);
    void supabase.rpc("store_missing_item", { order_id: order.id, item_ids: picked, resolution }).then(async ({ data, error: err }) => {
      setBusy(false);
      if (err) { setError(friendly(err)); return; }
      const r = data as { resend_number?: number; refund_cents?: number; amount_cents?: number };
      setRushed(resolution === "reenvio"
        ? `Reenvio aberto no pedido #${r.resend_number}. Ele já está em preparo.`
        : r.refund_cents ? `${formatBRL(r.refund_cents)} vão voltar para o cliente.` : `Registrado. Devolva ${formatBRL(r.amount_cents ?? 0)} direto ao cliente.`);
      setMode("none");
      setPicked([]);
      await load();
    });
  };
  const primary = () => {
    if (!action) return;
    // Pedido sem código (regra da cidade): finaliza direto
    if (action.kind === "complete" && order.delivery_code_required) { setMode("code"); return; }
    if (action.kind === "complete") {
      void run(async () => deliveryCodeResult(await supabase.rpc("complete_order", { order_id: order.id, code: "" })));
      return;
    }
    if (action.kind === "ask") {
      setBusy(true);
      setError(null);
      void supabase.rpc("store_ask_customer", { order_id: order.id }).then(async ({ data, error: e }) => {
        setBusy(false);
        if (e) { setError(friendly(e)); return; }
        setAskedMsg(`Pergunta enviada. O cliente tem até ${data ? clockBR(String(data)) : "alguns minutos"} para responder.`);
        await load();
      });
      return;
    }
    const accepting = action.kind === "accept";
    void run(() => accepting
      ? supabase.rpc("store_accept_order", { order_id: order.id })
      : supabase.rpc("store_advance_order", { order_id: order.id }))
      .then((ok) => { if (ok && accepting) void printNow(true); });
  };
  // Comanda na impressora Bluetooth deste celular (sozinha ao aceitar, se a loja ligou; ou pelo botão)
  const printNow = async (onlyAuto = false) => {
    if (!onlyAuto) { setPrinting(true); setPrintMsg(null); }
    try {
      const r = await printStoreOrder(order.id, store.name, { onlyAuto });
      if (r === "sem_impressora" && !onlyAuto) { router.push("/loja-impressora"); return; }
      if (r === "impresso") setPrintMsg("Comanda enviada para a impressora.");
      if (r === "nada_aqui" && !onlyAuto) setPrintMsg("Nenhum item deste pedido sai na impressora deste celular.");
    } catch (e) {
      setPrintMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setPrinting(false);
    }
  };

  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <BackHeader title={`#${order.number}`} subtitle={`${order.scheduled_for ? `Agendado para ${scheduleText(order.scheduled_for)}` : `Feito às ${hm.format(new Date(order.created_at))}`} · ${order.type === "entrega" ? "Entrega" : "Retirada no balcão"}`} onBack={() => router.back()}
          right={<Chip label={ORDER_STATUS_LABEL[order.status]} tone={col === null ? "danger" : isNew ? "accent" : "neutral"} />} />
        {noCourier ? (
          <Card style={{ gap: 4, borderWidth: 1, borderColor: theme.accent }}>
            <T v="title">Sem entregador online agora</T>
            <T v="muted">{isNew ? "Você pode aceitar, mas a entrega pode demorar. Se precisar, fale com a central." : "A entrega pode demorar. Se o pedido ficar pronto e ninguém chegar, use \"Motoboy não chegou\"."}</T>
          </Card>
        ) : null}
        {courierLine ? (
          <Card style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Icon name="bicycle-outline" size={20} color={courierLine.tone === "wait" ? theme.gold : courierLine.tone === "ok" ? theme.greenSoft : theme.text} />
            <T v="title" style={{ flex: 1, fontSize: font.base }}>{courierLine.text}</T>
          </Card>
        ) : null}
        {col === null && cancelNote ? <Card><T v="title">Motivo</T><T v="muted">{cancelNote}</T></Card> : null}

        <Card style={{ gap: 4 }}>
          <T v="title">{customer?.name ?? "Cliente"}</T>
          {customer ? <T v="small">{customer.orders_here <= 1 ? "Primeiro pedido aqui" : `${customer.orders_here}º pedido aqui`}</T> : null}
          {order.type === "entrega" && addr ? (
            <T v="muted">{addr.street}{addr.number ? `, ${addr.number}` : ""}{addr.complement ? ` (${addr.complement})` : ""} · {addr.neighborhood ?? ""}{addr.reference ? ` · ${addr.reference}` : ""}</T>
          ) : null}
          <T v="small">{isChatOpen(order.status) ? "Fale com o cliente pelo botão Conversar, sem telefone." : "Precisa falar com o cliente? Chame a central."}</T>
        </Card>

        <Card style={{ gap: 10 }}>
          {order.order_items.map((i) => (
            <View key={i.id} style={s.item}>
              <T v="title">{i.quantity}×</T>
              <View style={{ flex: 1, gap: 2 }}>
                <T v="body">{i.product_snapshot?.name ?? "Item"}</T>
                {i.options_snapshot?.length ? <T v="small">{i.options_snapshot.map((o) => o.name).join(", ")}</T> : null}
                {itemExtraLines(i.product_snapshot).map((l) => <T key={l} v="small">{l}</T>)}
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
          {order.cashback_used_cents > 0 ? <View style={s.item}><T v="muted" style={{ flex: 1 }}>Saldo do cliente no app</T><T v="body">− {formatBRL(order.cashback_used_cents)}</T></View> : null}
          <View style={s.item}><T v="title" style={{ flex: 1 }}>Total</T><T v="title">{formatBRL(order.total_cents)}</T></View>
          <T v="small" style={{ color: pay.paid ? theme.greenSoft : theme.gold }}><Icon name={pay.paid ? "checkmark-circle" : "cash-outline"} size={13} color={pay.paid ? theme.greenSoft : theme.gold} />{" "}{pay.long.replace(/^[✓$]\s*/, "")}</T>
        </Card>

        {order.order_issues?.map((i) => <Card key={i.id}><T v="title">Item que faltou</T><T v="muted">{issueTextForStore(i)}</T></Card>)}
        <ErrorText>{error}</ErrorText>
        {rushed ? <T v="small">{rushed}</T> : null}

        {mode === "missing" ? (
          <Card style={{ gap: 10 }}>
            <T v="title">O que faltou?</T>
            <View style={s.reasons}>
              {openItems.map((i) => {
                const on = picked.includes(i.id);
                return (
                  <Pressable key={i.id} onPress={() => setPicked((p) => (on ? p.filter((x) => x !== i.id) : [...p, i.id]))}
                    accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`${i.quantity}× ${i.product_snapshot?.name ?? "Item"}`}
                    style={[s.reason, on && s.reasonOn]}>
                    <T v="body">{on ? <><Icon name="checkmark" size={16} color={theme.accentSoft} />{" "}</> : null}{i.quantity}× {i.product_snapshot?.name ?? "Item"} · {formatBRL(i.total_cents)}</T>
                  </Pressable>
                );
              })}
            </View>
            <T v="title">Como resolver?</T>
            <View style={s.reasons}>
              {(["estorno", "reenvio"] as const).filter((r) => r === "estorno" || order.type === "entrega").map((r) => (
                <Pressable key={r} onPress={() => setResolution(r)} accessibilityRole="radio" accessibilityState={{ selected: resolution === r }}
                  accessibilityLabel={r === "estorno" ? "Devolver o valor" : "Mandar de novo"} style={[s.reason, resolution === r && s.reasonOn]}>
                  <T v="body">{r === "estorno" ? "Devolver o valor" : "Mandar de novo"}</T>
                </Pressable>
              ))}
            </View>
            <T v="small">{missingOptionText(resolution, order, missingAmount)}</T>
            <Button label={resolution === "reenvio" ? "Mandar de novo" : `Devolver ${formatBRL(missingAmount)}`} busy={busy} disabled={picked.length === 0} onPress={sendMissing} />
            <Button label="Voltar" kind="secondary" onPress={() => setMode("none")} />
          </Card>
        ) : null}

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
            {step ? <Chip label={step.text} tone={step.level === "ok" ? "neutral" : step.level === "risk" ? "gold" : "danger"} icon="hourglass-outline" /> : null}
            {step?.kind === "ask" ? <T v="small">O cliente recebe no app a pergunta “Você ainda quer?”. Se disser Sim, o pedido entra direto em preparo e imprime. Se disser Não ou não responder, cancela e o dinheiro volta para ele.</T> : null}
            {askedMsg ? <T v="small">{askedMsg}</T> : null}
            {action ? <Button label={action.label} kind={isNew && action.kind === "accept" ? "green" : helpOnly ? "secondary" : "primary"} busy={busy} onPress={primary} /> : null}
            {noCourierYet ? <T v="small">Ainda procurando entregador. Quando um aceitar, aparece aqui o nome dele e o botão para entregar o pedido.</T> : null}
            {isNew ? <Button label="Recusar" kind="secondary" disabled={busy} onPress={() => setMode("reason")} /> : null}
            {canRushOrder(order) ? <Button label={rushed ? "Pressa pedida" : "Pedir pressa ao entregador"} kind="secondary" disabled={busy || !!rushed} onPress={rush} /> : null}
            {order.status === "pronto" && order.type === "entrega" && !order.own_delivery && order.courier && !order.courier.atStoreAt ? (
              <Button label="Motoboy não chegou" kind="secondary" disabled={busy || !!rushed} onPress={courierLate} />
            ) : null}
            {canReportMissingItem(order) ? <Button label="Faltou item" kind="secondary" disabled={busy}
              onPress={() => { setPicked(openItems.length === 1 ? [openItems[0]!.id] : []); setResolution("estorno"); setMode("missing"); }} /> : null}
            {canCancel ? <Button label="Problema com o pedido" kind="secondary" disabled={busy} onPress={() => setMode("reason")} /> : null}
            {col !== null && store.canOrders ? <Button label={unread ? `Conversar · ${unread} nova${unread > 1 ? "s" : ""}` : isChatOpen(order.status) ? "Conversar com o cliente ou o entregador" : "Ver a conversa do pedido"} kind={unread ? "primary" : "secondary"}
              onPress={() => router.push({ pathname: "/chat/[id]", params: { id: order.id, como: "loja" } })} /> : null}
            {col !== null && order.source !== "app" ? <TrackLinkButton orderId={order.id} number={order.number} /> : null}
            {!isNew && col !== null ? <Button label="Imprimir comanda" kind="secondary" busy={printing} disabled={busy} onPress={() => { void printNow(); }} /> : null}
            {printMsg ? <T v="small" style={{ color: printMsg.startsWith("Comanda enviada") ? theme.greenSoft : theme.danger }}>{printMsg}</T> : null}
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
  item: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  line: { height: 1, backgroundColor: theme.line },
  input: { backgroundColor: theme.surface2, borderRadius: radius.md, paddingHorizontal: 14, minHeight: 52, color: theme.text, fontFamily: fonts.bold, fontSize: font.base },
  reasons: { gap: 8 },
  reason: { borderRadius: radius.md, borderWidth: 1, borderColor: theme.border, paddingHorizontal: 14, paddingVertical: 12 },
  reasonOn: { borderColor: theme.accent, backgroundColor: theme.surface2 },
});
