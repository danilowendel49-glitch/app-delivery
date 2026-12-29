import {
  ORDER_ISSUES_SELECT, ORDER_STATUS_LABEL, PAYMENT_METHOD_LABEL, paymentWithKind, customerCanCancel, formatBRL, isChatOpen, isActive, isOnlinePayment, issueTextForCustomer, orderEtaWindow, orderTracking, scheduleText,
  type OrderIssue, type OrderStatus, type PaymentMethod, type TrackingStageKey, formatGrams, listenLive, liveTopic, dedupeOrderEvents, customerEventNote,
} from "@app/shared";
import * as Clipboard from "expo-clipboard";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState, type ComponentProps } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CardOnDeliveryAlert } from "../../components/card-on-delivery";
import { MoneySplit } from "../../components/money-split";
import { ShareLocation } from "../../components/share-location";
import { CourierMap } from "../../components/courier-map";
import { PushAsk } from "../../components/push-ask";
import { ReconfirmAsk, type Reconfirm } from "../../components/reconfirm-ask";
import { RequireLogin } from "../../components/require-login";
import { RidePhoto } from "../../components/ride-photo";
import { OrderHelp } from "../../components/order-help";
import { useChatUnread } from "../../lib/chat";
import { liveInputFrom, syncLiveOrder } from "../../lib/live-order";
import { LivePreview } from "../../components/live-preview";
import { SaveHomeList } from "../../components/home-list";
import { OrderReview } from "../../components/order-review";
import { Confetti } from "../../components/game-fx";
import { Button, EmptyState, Icon, Loading, T, ScreenHeader } from "../../components/ui";
import { Pulse } from "../../components/vitrine";
import { useBusyExtra } from "../../lib/busy";
import { useCart } from "../../lib/cart";
import { reorderToCart } from "../../lib/reorder";
import { cancelOrder, getPayment, type PaymentInfo } from "../../lib/orders";
import { supabase } from "../../lib/supabase";
import { theme, font, fonts, radius, fs } from "../../theme";

type Payment = { refunds: { id: string; amount_cents: number; status: "aguardando_aprovacao" | "pendente" | "feito" | "falhou"; updated_at: string }[] };
type OrderRow = {
  id: string; number: number; status: OrderStatus; type: "entrega" | "retirada"; payment_method: PaymentMethod; card_kind?: string | null;
  subtotal_cents: number; delivery_fee_cents: number; discount_cents: number; total_cents: number;
  change_for_cents: number | null; notes: string | null; created_at: string; scheduled_for: string | null;
  address_snapshot: { street?: string; number?: string; neighborhood?: string } | null;
  partner_at_customer_at: string | null;
  own_delivery: boolean;
  delivery_code_required: boolean;
  dropoff_photo: string | null;
  cashback_used_cents: number; cashback_earn_cents: number;
  payments: Payment | Payment[] | null;
  stores: { name: string; prep_minutes: number } | null;
  order_items: { id: string; quantity: number; total_cents: number; product_snapshot: { name?: string; grams?: number | null }; options_snapshot: { name: string }[] }[];
  order_events: { id: number; status: OrderStatus; at: string; note: string | null }[];
  order_issues: OrderIssue[];
  order_reconfirms?: Reconfirm;
};

const SELECT = `id, number, status, type, payment_method, card_kind, subtotal_cents, delivery_fee_cents, discount_cents, total_cents,
  change_for_cents, notes, created_at, scheduled_for, address_snapshot, partner_at_customer_at, own_delivery, delivery_code_required, dropoff_photo, cashback_used_cents, cashback_earn_cents,
  payments(refunds(id, amount_cents, status, updated_at)), stores(name, prep_minutes),
  order_items(id, quantity, total_cents, product_snapshot, options_snapshot), order_events(id, status, at, note), order_reconfirms(asked_at, expires_at, answer), ${ORDER_ISSUES_SELECT}`;

const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const ddmm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
const REFUND_TEXT = {
  aguardando_aprovacao: "Esperando a central aprovar",
  pendente: "Devolução pedida ao banco",
  feito: "Devolvido",
  falhou: "Não deu certo ainda. A central vai resolver",
} as const;
const CANCELLED: OrderStatus[] = ["cancelado_cliente", "cancelado_loja", "cancelado_sistema", "recusado"];

/** Acompanhar pedido (protótipo 1-app-cliente/Pedido), atualizado ao vivo. */
function PedidoScreen() {
  const busy = useBusyExtra();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [order, setOrder] = useState<OrderRow | null>(null);
  const [version, setVersion] = useState(0);
  const [deliveryCode, setDeliveryCode] = useState<string | null>(null);
  const [noCourier, setNoCourier] = useState(false);
  // Link antigo, de outra conta ou pedido apagado: explica em vez de girar para sempre
  const [missing, setMissing] = useState(false);
  // Festa quando o pedido chega com a tela aberta (não ao reabrir um pedido antigo)
  const [, setSeen] = useState<OrderStatus | null>(null);
  const [party, setParty] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const unread = useChatUnread(id ?? null, version);

  useEffect(() => {
    let active = true;
    supabase.from("orders").select(SELECT).eq("id", id).maybeSingle().then(({ data, error }) => {
      if (active && !data && !error) setMissing(true);
      if (!active || !data) return;
      const next = data as unknown as OrderRow;
      setSeen((prev) => {
        if (prev && prev !== "entregue" && next.status === "entregue") setParty((n) => n + 1);
        return next.status;
      });
      setOrder(next);
    });
    // O código de entrega só o próprio cliente consegue ler
    supabase.rpc("my_order_code", { order_id: id }).then(({ data }) => {
      if (active && typeof data === "string") setDeliveryCode(data);
    });
    // Sem entregador online na cidade: o cliente fica sabendo, em vez de o pedido parecer parado
    supabase.rpc("order_waiting_courier", { p_order: id }).then(({ data }) => {
      if (active) setNoCourier(data === true);
    });
    return () => {
      active = false;
    };
  }, [id, version]);

  // Ao vivo: qualquer mudança no pedido recarrega. Com 4G fraco, confere também a cada 20 s.
  const live = order ? isActive(order.status) : true;
  useEffect(() => {
    if (!live) return;
    // O aviso do banco chega quando o pedido muda ou ganha um passo novo na linha do tempo
    const stop = listenLive(supabase, liveTopic.order(id), reload);
    const timer = setInterval(reload, 20_000);
    return () => {
      clearInterval(timer);
      stop();
    };
  }, [id, live, reload]);

  // Ilha dinâmica do iPhone: acompanha cada mudança enquanto a tela está aberta (no resto, o servidor atualiza)
  useEffect(() => {
    if (order) void syncLiveOrder(liveInputFrom(order));
  }, [order]);

  if (!order && missing) {
    return (
      <SafeAreaView style={s.screen}>
        <ScreenHeader title="Pedido" fallback="/pedidos" />
        <EmptyState icon="receipt-outline" title="Não achamos este pedido" text="Ele pode ser de outra conta ou o link pode estar antigo."
          action="Ver meus pedidos" onAction={() => router.replace("/pedidos")} />
      </SafeAreaView>
    );
  }
  if (!order) return <Loading />;

  const cancelled = CANCELLED.includes(order.status);
  const events = dedupeOrderEvents(order.order_events);
  const at = (st: OrderStatus) => events.find((e) => e.status === st)?.at;
  // Pedido que acabou de ser criado já está na primeira etapa (senão a tela dizia "Etapa 1" sem nenhuma acesa)
  const tracking = orderTracking(order.status === "criado" ? { ...order, status: "enviado_loja" } : order);
  const accepted = at("aceito");
  const prep = order.stores?.prep_minutes ?? 30;
  // Pedido agendado: vale a hora que o cliente marcou
  // A janela anda junto com o pedido: depois de pronto ou coletado, conta a partir dessa hora (não mais da aceitação)
  const etaWin = orderEtaWindow({
    type: order.type, status: order.status, prepMinutes: prep,
    acceptedAt: accepted ?? order.created_at, readyAt: at("pronto") ?? null, pickedUpAt: at("coletado") ?? null,
    // Movimento alto (faltam entregadores): o prazo sobe enquanto o entregador não pegou
    busyExtraMinutes: busy,
  });
  const eta = order.scheduled_for
    ? hm.format(new Date(order.scheduled_for))
    : `${hm.format(etaWin.from)} – ${hm.format(etaWin.to)}`;
  const held = order.status === "aguardando_pagamento" || order.status === "agendado";
  const lastNote = [...events].reverse().find((e) => e.note)?.note;
  // Cada pedido tem um pagamento só, então o banco devolve um objeto (não uma lista)
  const payments = Array.isArray(order.payments) ? order.payments : order.payments ? [order.payments] : [];
  const refunds = payments.flatMap((p) => p.refunds ?? []);

  return (
    <SafeAreaView style={s.screen}>
      {party > 0 ? <Confetti burst={party} count={40} /> : null}
      <ScreenHeader title={`Pedido #${order.number}`} subtitle={order.stores?.name} fallback="/pedidos" />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
        {order.status === "enviado_loja" ? <ReconfirmAsk orderId={order.id} reconfirm={order.order_reconfirms} onAnswered={reload} /> : null}
        <View style={s.hero}>
          {cancelled ? (
            <>
              <T v="h1">{ORDER_STATUS_LABEL[order.status]}</T>
              {lastNote ? <T v="muted">{lastNote}</T> : null}
              {isOnlinePayment(order.payment_method) ? <T v="small">Se você já tinha pago, o valor volta sozinho para você.</T> : null}
              {order.cashback_used_cents > 0
                ? <T v="small">Os {formatBRL(order.cashback_used_cents)} de saldo que você usou voltaram para a sua carteira.</T> : null}
              {/* Como nos apps grandes: depois de um pedido recusado ou cancelado, um caminho para pedir de novo */}
              <Button label="Ver outras lojas" onPress={() => router.replace("/")} style={{ marginTop: 8 }} />
            </>
          ) : order.status === "entregue" ? (
            <>
              <T v="h1">{order.type === "entrega" ? "Pedido entregue. Bom apetite!" : "Pedido retirado. Bom apetite!"}</T>
              <AgainButton orderId={order.id} />
            </>
          ) : order.status === "aguardando_pagamento" ? (
            <T v="h1">Falta pagar</T>
          ) : order.status === "agendado" && order.scheduled_for ? (
            <>
              <T v="muted">{order.type === "entrega" ? "Entrega agendada para" : "Retirada agendada para"}</T>
              <T v="h1" style={{ fontSize: font.x2 }}>{scheduleText(order.scheduled_for)}</T>
              <T v="small">A loja recebe o pedido perto da hora e começa a preparar. Você pode cancelar até a loja aceitar.</T>
            </>
          ) : (
            <>
              <T v="muted">{order.scheduled_for
                ? (order.type === "entrega" ? "Agendado para chegar por volta de" : "Agendado para retirar por volta de")
                : order.type === "entrega" ? "Chega entre" : "Pronto para retirar entre"}</T>
              <T v="h1" style={{ fontSize: font.x3 }}>{eta}</T>
              <T v="accent">{tracking.stages[tracking.current]?.label ?? ORDER_STATUS_LABEL[order.status]}</T>
              <T v="small">{tracking.now}{tracking.next ? ` ${tracking.next}` : ""}</T>
            </>
          )}
          {!cancelled && !held && (
            <T v="small">Etapa {Math.max(tracking.current, 0) + 1} de {tracking.stages.length}</T>
          )}
          {!cancelled && !held && (
            <View style={s.steps}>
              {tracking.stages.map((st, i) => {
                const done = i < tracking.current;
                const now = i === tracking.current;
                const dot = (
                  <View style={[s.step, (done || now) && s.stepOn]}>
                    <Icon name={done ? "checkmark" : STEP_ICON[st.key]} size={now ? 16 : 14} color={done || now ? theme.onColor : theme.muted} />
                  </View>
                );
                return (
                  <View key={st.key} style={s.stepCell} accessibilityLabel={`${st.label}${now ? ", etapa atual" : done ? ", concluída" : ""}`}>
                    <View style={s.stepTop}>
                      <View style={[s.stepLine, i === 0 && s.stepLineHide, i > 0 && i <= tracking.current && s.stepLineOn]} />
                      {now ? <Pulse>{dot}</Pulse> : dot}
                      <View style={[s.stepLine, i === tracking.stages.length - 1 && s.stepLineHide, i < tracking.current && s.stepLineOn]} />
                    </View>
                    <T v="small" lines={2} style={[s.stepLabel, now && s.stepLabelNow, done && { color: theme.text }]}>{st.key === "entregue" ? st.label : STEP_SHORT[st.key] ?? st.label}</T>
                  </View>
                );
              })}
            </View>
          )}
        </View>

        {/* Entregue: a avaliação vem logo depois, sem precisar rolar a tela inteira */}
        {order.status === "entregue" ? <OrderReview orderId={order.id} storeName={order.stores?.name ?? "Loja"} delivery={order.type === "entrega" && !order.own_delivery} /> : null}

        {/* Pedido a caminho: o mapa com o entregador logo abaixo das etapas */}
        {order.type === "entrega" && !order.own_delivery ? <CourierMap orderId={order.id} enRoute={order.status === "coletado" && !order.partner_at_customer_at} /> : null}

        {order.order_issues?.map((i) => (
          <View key={i.id} style={s.hero}>
            <T v="title">Faltou item neste pedido</T>
            <T v="muted">{issueTextForCustomer(i)}</T>
            {i.resend_order_id ? (
              <Pressable onPress={() => router.push(`/pedido/${i.resend_order_id}`)} accessibilityRole="link">
                <T v="accent">Acompanhar o reenvio</T>
              </Pressable>
            ) : null}
          </View>
        ))}

        {/* Só com o pedido pronto: durante o preparo ainda dá tempo de um entregador ficar disponível, e o aviso assustava cedo */}
        {noCourier && order.status === "pronto" ? (
          <View style={[s.hero, { gap: 4 }]}>
            <T v="title">Procurando entregador</T>
            <T v="muted">No momento não há entregador disponível na cidade. A entrega pode demorar um pouco mais. Avisamos você assim que alguém aceitar.</T>
          </View>
        ) : null}
        {order.status === "aguardando_pagamento" && <PaymentBox orderId={order.id} onChange={reload} />}

        {order.type === "entrega" && order.delivery_code_required && !cancelled && order.status !== "entregue" && !held && (
          <View style={[s.card, s.row]}>
            <View style={{ flex: 1 }}>
              <T v="title">Código de entrega</T>
              <T v="small">{order.own_delivery ? "Informe ao motoboy da loja ao receber" : "Informe ao entregador ao receber"}</T>
            </View>
            <T v="h1" style={{ letterSpacing: 4 }}>{deliveryCode ?? "····"}</T>
          </View>
        )}

        {isActive(order.status) ? <PushAsk /> : null}
        {/* Antes de pagar não há previsão de entrega: a prévia do aviso só aparece depois do pagamento */}
        {order.status !== "aguardando_pagamento" ? <LivePreview input={liveInputFrom(order)} /> : null}

        {order.type === "entrega" && !order.own_delivery ? <ShareLocation orderId={order.id} enRoute={order.status === "coletado"} /> : null}

        {order.payment_method === "cartao_entrega" && order.type === "entrega" && isActive(order.status) ? (
          <CardOnDeliveryAlert totalCents={order.total_cents} ownDelivery={order.own_delivery} />
        ) : null}

        <View style={s.card}>
          <T v="title">Detalhes do pedido</T>
          {order.order_items.map((i) => (
            <View key={i.id} style={s.lineRow}>
              <View style={{ flex: 1 }}>
                <T v="body">{i.quantity}× {i.product_snapshot?.name}{i.product_snapshot?.grams ? ` (${formatGrams(i.product_snapshot.grams)})` : ""}</T>
                {i.options_snapshot?.length ? <T v="small">{i.options_snapshot.map((o) => o.name).join(" · ")}</T> : null}
              </View>
              <T v="body">{formatBRL(i.total_cents)}</T>
            </View>
          ))}
          <View style={s.divider} />
          <Line label="Produtos" value={formatBRL(order.subtotal_cents)} />
          {order.type === "entrega" && <Line label="Entrega" value={order.delivery_fee_cents ? formatBRL(order.delivery_fee_cents) : "Grátis"} />}
          {order.discount_cents > 0 && <Line label="Cupom" value={`− ${formatBRL(order.discount_cents)}`} />}
          {order.cashback_used_cents > 0 && <Line label="Cashback usado" value={`− ${formatBRL(order.cashback_used_cents)}`} />}
          <View style={s.lineRow}><T v="title">Total</T><T v="title">{formatBRL(order.total_cents)}</T></View>
          <T v="small">
            {paymentWithKind(order.type === "retirada" ? PAYMENT_METHOD_LABEL[order.payment_method].replace("na entrega", "na retirada") : PAYMENT_METHOD_LABEL[order.payment_method], order.card_kind)}
            {order.change_for_cents ? ` · troco para ${formatBRL(order.change_for_cents)}` : ""}
          </T>
          {order.address_snapshot ? (
            <T v="small">Entregar em {order.address_snapshot.street}{order.address_snapshot.number ? `, ${order.address_snapshot.number}` : ""} · {order.address_snapshot.neighborhood}</T>
          ) : <T v="small">Retirada no balcão</T>}
          {order.scheduled_for ? <T v="small">Agendado para {scheduleText(order.scheduled_for)}</T> : null}
          {order.notes ? <T v="small">Obs.: {order.notes}</T> : null}
          {order.cashback_earn_cents > 0 && !cancelled ? (
            <T v="small" style={{ color: theme.success }}>{order.status === "entregue" ? "Você ganhou" : "Você ganha"} {formatBRL(order.cashback_earn_cents)} de cashback{order.status === "entregue" ? "" : " quando o pedido for entregue"}</T>
          ) : null}
        </View>

        {!cancelled && order.status !== "aguardando_pagamento" ? (
          <MoneySplit orderId={order.id} version={version} storeName={order.stores?.name ?? "Loja"}
            paid={isOnlinePayment(order.payment_method) || order.status === "entregue"} />
        ) : null}

        {refunds.length ? (
          <View style={s.card}>
            <T v="title">Devolução do dinheiro</T>
            {refunds.map((r) => (
              <View key={r.id} style={s.lineRow}>
                <T v="body" style={{ flex: 1 }}>{REFUND_TEXT[r.status]}{r.status === "feito" ? ` em ${ddmm.format(new Date(r.updated_at))}` : ""}</T>
                <T v="title">{formatBRL(r.amount_cents)}</T>
              </View>
            ))}
            <T v="small">O valor volta pela mesma forma que você pagou.</T>
          </View>
        ) : null}

        <View style={s.card}>
          <T v="title">Linha do tempo</T>
          {timelineRows(events).map((e) => (
            <View key={e.id} style={s.lineRow}>
              <T v="body" style={{ flex: 1 }}>{e.text}</T>
              <T v="small">{hm.format(new Date(e.at))}</T>
            </View>
          ))}
        </View>

        {isChatOpen(order.status) ? (
          <Button secondary={!unread} label={unread ? `Conversar · ${unread} nova${unread > 1 ? "s" : ""}` : "Conversar com a loja ou o entregador"}
            onPress={() => router.push({ pathname: "/conversa/[id]", params: { id: order.id } })} />
        ) : null}
        {order.dropoff_photo ? (
          <View style={s.card}>
            <T v="title">Foto da entrega</T>
            <T v="small">O entregador tirou esta foto ao deixar o seu pedido.</T>
            <View style={{ flexDirection: "row" }}>
              <RidePhoto path={order.dropoff_photo} label="Na entrega" bucket="delivery-photos" />
              <View style={{ flex: 1 }} />
            </View>
          </View>
        ) : null}
        {order.status === "entregue" ? <SaveHomeList orderId={order.id} storeName={order.stores?.name ?? "a loja"} /> : null}
        {customerCanCancel(order.status) && <CancelButton orderId={order.id} onDone={reload} />}
        {order.status !== "aguardando_pagamento" ? <OrderHelp orderId={order.id} /> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function PaymentBox({ orderId, onChange }: { orderId: string; onChange: () => void }) {
  const [info, setInfo] = useState<PaymentInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);

  // "attempt" muda a cada "Tentar de novo" e faz buscar o pagamento outra vez
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    getPayment(orderId).then((p) => { if (active) { setInfo(p); setError(null); } }, (e: Error) => { if (active) setError(e.message); });
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, [orderId, attempt]);

  if (error) return (
    <View style={[s.card, { gap: 12 }]}>
      <T v="accent">{error}</T>
      <Button label="Tentar de novo" onPress={() => { setError(null); setAttempt((n) => n + 1); }} />
    </View>
  );
  if (!info) return <View style={s.card}><T v="muted">Gerando o pagamento…</T></View>;

  const left = info.expires_at ? Math.max(0, new Date(info.expires_at).getTime() - now) : 0;
  const mm = String(Math.floor(left / 60_000)).padStart(2, "0");
  const ss = String(Math.floor((left % 60_000) / 1000)).padStart(2, "0");

  const copy = async () => {
    if (!info.pix_payload) return;
    await Clipboard.setStringAsync(info.pix_payload);
    setCopied(true);
  };
  const simulate = async () => {
    setBusy(true);
    try { await getPayment(orderId, true); onChange(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <View style={s.card}>
      {info.method === "pix_online" ? (
        <>
          <T v="title">Pague com Pix: {formatBRL(info.amount_cents)}</T>
          <T v="small">Abra o app do seu banco, escolha Pix e use o código abaixo. O pedido vai para a loja assim que o pagamento cair.</T>
          {info.pix_image ? (
            <Image source={{ uri: `data:image/png;base64,${info.pix_image}` }} style={s.qr} contentFit="contain" accessibilityLabel="QR Code do Pix" />
          ) : null}
          <View style={s.pixCode}><T v="small" lines={2}>{info.pix_payload}</T></View>
          <Button label={copied ? "Código copiado ✓" : "Copiar código Pix"} onPress={copy} />
          <T v="small" style={{ textAlign: "center" }}>{left > 0 ? `O código vale por mais ${mm}:${ss}` : "O prazo para pagar acabou"}</T>
        </>
      ) : (
        <>
          <T v="title">Pague com cartão: {formatBRL(info.amount_cents)}</T>
          <T v="small">Você vai para a página segura de pagamento. Depois de pagar, volte aqui: o pedido segue sozinho.</T>
          {info.invoice_url ? <Button label="Pagar com cartão" onPress={() => Linking.openURL(info.invoice_url!)} /> : null}
        </>
      )}
      {info.simulated ? (
        <Button secondary label="Simular pagamento (só no teste)" onPress={simulate} busy={busy} />
      ) : null}
    </View>
  );
}

function CancelButton({ orderId, onDone }: { orderId: string; onDone: () => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!asking) return <Button secondary label="Cancelar pedido" onPress={() => setAsking(true)} />;
  const confirm = async () => {
    setBusy(true);
    try { await cancelOrder(orderId); onDone(); } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  return (
    <View style={s.card}>
      <T v="title">Cancelar este pedido?</T>
      <T v="small">O pedido acaba aqui e a loja não prepara. Se você já pagou, o valor volta sozinho.</T>
      {error ? <T v="accent">{error}</T> : null}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button secondary label="Não cancelar" onPress={() => setAsking(false)} style={{ flex: 1 }} />
        <Button label="Sim, cancelar" onPress={confirm} busy={busy} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

/** Pedir de novo direto da tela do pedido entregue: monta a sacola com o preço de hoje. */
function AgainButton({ orderId }: { orderId: string }) {
  const { cart, add } = useCart();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const again = async () => {
    setBusy(true);
    setNotice(null);
    const r = await reorderToCart(orderId, cart, add);
    setBusy(false);
    if (!r.ok) return setNotice(r.notice);
    router.push({ pathname: "/sacola", params: r.notice ? { aviso: r.notice } : {} });
  };
  return (
    <>
      <Button secondary label="Pedir de novo" onPress={() => void again()} busy={busy} style={{ marginTop: 6, marginBottom: 6 }} />
      {notice ? <T v="accent">{notice}</T> : null}
    </>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return <View style={s.lineRow}><T v="muted">{label}</T><T v="body">{value}</T></View>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  hero: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 16, gap: 6 },
  progress: { flexDirection: "row", gap: 6, marginTop: 10 },
  bar: { height: 5, borderRadius: radius.pill, backgroundColor: theme.border },
  steps: { flexDirection: "row", alignItems: "flex-start", marginTop: 6 },
  // Cada etapa: bolinha com a linha dos dois lados e o nome embaixo, para a pessoa saber o que cada desenho quer dizer
  stepCell: { flex: 1, alignItems: "center", gap: 6 },
  stepTop: { flexDirection: "row", alignItems: "center", alignSelf: "stretch" },
  stepLine: { flex: 1, height: 3, backgroundColor: theme.border },
  stepLineHide: { backgroundColor: "transparent" },
  // O nome passa um pouco da largura da etapa, para "Recebido" caber inteiro mesmo com a letra maior
  stepLabel: { fontSize: Math.min(font.xs, 12), lineHeight: fs(15), textAlign: "center", width: 68, maxWidth: 68, letterSpacing: -0.3 },
  stepLabelNow: { color: theme.accentText, fontFamily: fonts.bold },
  stepLineOn: { backgroundColor: theme.accent },
  step: { width: 30, height: 30, borderRadius: radius.pill, backgroundColor: theme.soft, alignItems: "center", justifyContent: "center" },
  stepOn: { backgroundColor: theme.accent },
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  lineRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 8 },
  divider: { height: 1, backgroundColor: theme.border, marginVertical: 4 },
  qr: { width: 200, height: 200, alignSelf: "center" },
  pixCode: { borderWidth: 1, borderColor: theme.border, borderRadius: radius.md, padding: 10, backgroundColor: theme.soft },
});

/** Ícone de cada etapa do acompanhamento (a atual pulsa). */
// Nome curto de cada etapa, para caber embaixo da bolinha em tela estreita (o nome inteiro vai para o leitor de tela)
const STEP_SHORT: Partial<Record<string, string>> = { recebido: "Na\nloja", preparando: "Preparo", pronto: "Pronto", saiu: "A\ncaminho", na_porta: "Na\nporta", entregue: "Entregue" };
const STEP_ICON: Record<TrackingStageKey, ComponentProps<typeof Icon>["name"]> = {
  recebido: "receipt-outline", preparando: "flame-outline", pronto: "bag-check-outline",
  saiu: "bicycle-outline", na_porta: "location-outline", entregue: "home-outline",
};

export default function Pedido() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <RequireLogin next={`/pedido/${id}`}><PedidoScreen /></RequireLogin>;
}

/**
 * Linha do tempo para o cliente: um passo por linha. "Aceito" e "Em preparo" são o mesmo "Preparando";
 * os avisos do entregador ("chegou na loja", "chegou no seu endereço") aparecem com o próprio texto.
 */
function timelineRows(events: { id: number; status: OrderStatus; at: string; note?: string | null }[]) {
  const rows: { id: number; text: string; at: string }[] = [];
  for (const e of events) {
    const label = ORDER_STATUS_LABEL[e.status];
    const text = !e.note || e.status === "criado" ? label : CANCELLED.includes(e.status) ? `${label} · ${e.note}` : customerEventNote(e.note);
    if (!text) continue;
    if (rows.length && rows[rows.length - 1]!.text === text) continue;
    rows.push({ id: e.id, text, at: e.at });
  }
  return rows;
}
