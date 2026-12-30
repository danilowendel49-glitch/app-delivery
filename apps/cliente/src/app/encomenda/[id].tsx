// Acompanhar a encomenda ou a corrida de mototáxi: situação, código para quem recebe, entregador (nome curto, moto e placa),
// quanto pagar e como, linha do tempo, cancelar enquanto não coletou e avaliar no fim.
import { BRAND_NAME, formatBRL, type TipInfo, packageCategoryTitle, rideActive, tripShareText, whatsappShareLink, type ShareMode, rideCollectAt, rideEventText, ridePaymentLabel, rideStatusLabel, type RideMode, type RidePayment, rideHood } from "@app/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Linking, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { RequireLogin } from "../../components/require-login";
import { Tip } from "../../components/order-review";
import { ADDRESS_SELECT, fetchRidePlaces, type Address } from "../../lib/address";
import { AddressPick } from "../../components/address-pick";
import { PilotMap } from "../../components/pilot-map";
import { RidePhoto } from "../../components/ride-photo";
import { useRideServices } from "../../components/ride-services";
import { useCity } from "../../lib/city";
import { Button, EmptyState, Field, Icon, Loading, ScreenHeader, T } from "../../components/ui";
import { COPIED_TEXT, shareText } from "../../lib/share";
import { supabase } from "../../lib/supabase";
import { theme, font, fonts, radius } from "../../theme";

type Place = { address_id?: string; label?: string | null; street?: string; number?: string | null; neighborhood?: string | null };
type Ride = {
  id: string; number: number; kind: "encomenda" | "moto"; mode: RideMode; status: string; pickup: Place; dropoff: Place; distance_km: number;
  price_cents: number; payment_method: RidePayment; change_for_cents: number | null;
  package: { description?: string; size?: string; category?: string; declared_cents?: number };
  contact_name: string | null; delivery_code: string | null;
  partner: { name: string; vehicle: string; vehicle_model: string | null; plate: string | null; rating: number | null; pix_key: string | null } | null;
  customer_rating: number | null; cancel_reason: string | null; search_until: string | null;
  arrived_pickup_at?: string | null; arrived_dropoff_at?: string | null;
  events: { status: string; note: string | null; at: string }[];
  sos_at: string | null; moto_pix_key: string | null;
  wait_cents: number; return_cents: number; total_cents: number; wait_free_minutes: number; wait_per_minute_cents: number;
  pickup_code: string | null; pickup_code_required: boolean; pickup_photo: string | null; dropoff_photo: string | null; chat_open: boolean;
  quiet?: boolean; stop_check?: boolean; blocked?: boolean | null;
  prior_fee_cents?: number; cancel_fee_cents?: number | null; cancel_free_until?: string | null; cancel_free_minutes?: number;
  stops?: (Place & { kind: "parada" | "ida"; done_at: string | null })[]; stops_cents?: number; round_trip?: boolean; round_trip_cents?: number;
  can_change_destination?: boolean; charged_fee_cents?: number | null;
  share?: { mode: ShareMode; now: boolean; contacts: { name: string; phone: string }[] } | null;
};

/** Endereço do site para o link de acompanhar (no navegador é o próprio endereço aberto). */
const siteUrl = () => process.env.EXPO_PUBLIC_SITE_URL || (Platform.OS === "web" && typeof window !== "undefined" ? window.location.origin : "https://app-delivery-demo.vercel.app");

const time = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const line = (p: Place) => `${p.label ? `${p.label} · ` : ""}${[p.street, p.number].filter(Boolean).join(", ")}${p.neighborhood ? ` · ${p.neighborhood}` : ""}`;

function Acompanhar() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [ride, setRide] = useState<Ride | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmSos, setConfirmSos] = useState(false);
  // No computador não há janela de compartilhar: o texto é copiado e a tela avisa embaixo do botão tocado
  const [copied, setCopied] = useState<"codigo" | "coleta" | "corrida" | null>(null);
  const [tip, setTip] = useState<TipInfo | null>(null);
  // "Pedir de novo" só aparece quando o serviço está ligado na cidade
  const { city } = useCity();
  const services = useRideServices(city?.id);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.rpc("ride_detail", { ride: id });
    const r = err ? null : (data as unknown as Ride);
    setRide(r);
    // Gorjeta no mototáxi (decisão de 26/12): igual à da entrega, Pix direto na chave do piloto
    if (r?.kind === "moto" && r.status === "finalizada") {
      const { data: t } = await supabase.rpc("ride_tip_info", { ride: r.id });
      setTip((t as TipInfo | null) ?? null);
    }
  }, [id]);
  const active = ride ? rideActive(ride.status) : false;
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);
  // Internet fraca: confere a cada 10 s só enquanto está em andamento
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => void load(), 10000);
    return () => clearInterval(t);
  }, [active, load]);

  if (ride === undefined) return <Loading />;
  if (ride === null) {
    return (
      <SafeAreaView style={s.screen}>
        <ScreenHeader title="Corrida ou encomenda" fallback="/pedidos" />
        <EmptyState icon="cube-outline" title="Não achamos esta corrida ou encomenda" text="Ela pode ser de outra conta ou o link pode estar antigo."
          action="Ver meus pedidos" onAction={() => router.replace("/pedidos")} />
      </SafeAreaView>
    );
  }

  async function cancel(reason = "Cliente desistiu") {
    // Depois dos minutos grátis, confirma antes: a taxa vai para quem estava indo
    if ((ride!.cancel_fee_cents ?? 0) > 0 && !confirmCancel && reason !== "sem_capacete") return setConfirmCancel(true);
    setBusy(true);
    const { error: err } = await supabase.rpc("ride_cancel", { ride: ride!.id, reason });
    setBusy(false);
    setConfirmCancel(false);
    if (err) return setError(err.message);
    await load();
  }
  async function rate() {
    if (!stars) return setError("Escolha as estrelas");
    setBusy(true);
    const { error: err } = await supabase.rpc("ride_rate", { ride: ride!.id, stars, comment: comment.trim() || undefined });
    setBusy(false);
    if (err) return setError(err.message);
    await load();
  }
  async function send(what: "codigo" | "coleta" | "corrida", message: string) {
    setCopied((await shareText(message)) === "copiado" ? what : null);
  }
  // Manda para quem recebe: o código e o link para acompanhar sem instalar o app
  async function shareCode() {
    const { data } = await supabase.rpc("ride_track_link", { ride: ride!.id });
    const link = data ? `\nAcompanhe aqui: ${siteUrl()}/acompanhar/encomenda/${data as string}` : "";
    await send("codigo", `Vou te mandar uma encomenda pelo ${BRAND_NAME}. Quando o entregador chegar, passe este código: ${ride!.delivery_code}${link}`);
  }
  // Buscar: quem vai entregar o item na coleta precisa do código de coleta
  function sharePickupCode() {
    void send("coleta", `Um entregador do ${BRAND_NAME} vai buscar ${ride!.package.description ?? "o item"} com você. Quando ele chegar, passe este código: ${ride!.pickup_code}`);
  }

  const moto = ride.kind === "moto";
  const noun = moto ? "Corrida" : "Encomenda";
  async function sos() {
    setBusy(true);
    const { error: err } = await supabase.rpc("ride_sos", { ride: ride!.id });
    setBusy(false);
    if (err) return setError(err.message);
    setConfirmSos(false);
    await load();
  }
  // Mototáxi: manda o trajeto para alguém de confiança acompanhar
  async function tripText() {
    const { data } = await supabase.rpc("ride_track_link", { ride: ride!.id });
    return tripShareText({ pilot: ride!.partner?.name, vehicle: ride!.partner?.vehicle_model, plate: ride!.partner?.plate,
      to: ride!.dropoff.neighborhood, link: data ? `${siteUrl()}/acompanhar/encomenda/${data as string}` : null });
  }
  async function shareTrip() {
    await send("corrida", await tripText());
  }
  // Contato de confiança: abre o WhatsApp do próprio passageiro já com a mensagem
  async function tellContact(phone: string) {
    void Linking.openURL(whatsappShareLink(phone, await tripText()));
  }
  async function stopAnswer(ok: boolean) {
    setBusy(true);
    const { error: err } = await supabase.rpc("ride_stop_answer", { ride: ride!.id, ok });
    setBusy(false);
    if (err) return setError(err.message);
    await load();
  }
  async function block(on: boolean) {
    setBusy(true);
    const { error: err } = on
      ? await supabase.rpc("ride_block_partner", { ride: ride!.id })
      : await supabase.rpc("ride_unblock_partner", { ride: ride!.id });
    setBusy(false);
    setConfirmBlock(false);
    if (err) return setError(err.message);
    await load();
  }

  const done = ride.status === "finalizada" || ride.status === "devolvida";
  const cancelled = ride.status === "cancelada";
  // O piloto (ou o entregador) já está no lugar de buscar, esperando
  const arrived = ride.status === "a_caminho" && !!ride.arrived_pickup_at;
  const canCancel = ride.status === "procurando" || ride.status === "a_caminho";
  const codeFor = ride.mode === "enviar" ? `Passe este código para ${ride.contact_name ?? "quem vai receber"}` : "Passe este código ao entregador quando ele chegar";

  return (
    <SafeAreaView style={s.screen} edges={["top", "bottom"]}>
      <ScreenHeader title={`${noun} #${ride.number}`} subtitle={moto ? `${rideHood(ride.pickup.neighborhood)} → ${rideHood(ride.dropoff.neighborhood)}` : [ride.package.category ? packageCategoryTitle(ride.package.category) : null, ride.package.description].filter(Boolean).join(" · ")} fallback="/pedidos" />
      <ScrollView contentContainerStyle={s.content}>
        <View style={[s.hero, cancelled && { backgroundColor: theme.dangerSoft }, done && { backgroundColor: theme.successSoft }]}>
          <Icon name={cancelled ? "close-circle" : done ? "checkmark-circle" : ride.status === "procurando" ? "search" : "bicycle"} size={28}
            color={cancelled ? theme.danger : done ? theme.success : theme.accent} />
          <View style={{ flex: 1 }}>
            <T v="h2">{rideStatusLabel(ride.status, ride.kind, arrived)}</T>
            {ride.status === "procurando" ? <T v="small">{moto ? "Chamando o piloto mais perto de você." : "Chamando o entregador mais perto da coleta."} Se ninguém aceitar{ride.search_until ? ` até ${time(ride.search_until)}` : ""}, cancelamos sem custo.</T> : null}
            {cancelled && ride.cancel_reason ? <T v="small">{ride.cancel_reason === "Cliente desistiu" ? "Você cancelou." : ride.cancel_reason}</T> : null}
            {ride.status === "devolvendo" ? <T v="small">Não deu para entregar. O entregador está voltando com o item para a coleta; a volta tem acréscimo.</T> : null}
            {arrived ? <T v="small">{moto ? "Ele está esperando você no local de embarque." : "Ele está no local da coleta."} {`A espera é grátis por ${ride.wait_free_minutes} min desde ${time(ride.arrived_pickup_at!)}; depois, ${formatBRL(ride.wait_per_minute_cents)} por minuto.`}</T>
              : ride.status === "a_caminho" || ride.status === "coletado" ? <T v="small">Espera grátis de {ride.wait_free_minutes} min {moto ? "no embarque" : "em cada ponta"}; depois {formatBRL(ride.wait_per_minute_cents)} por minuto.</T> : null}
            {ride.status === "em_viagem" ? <T v="small">Boa viagem! Compartilhar a corrida e pedir ajuda ficam logo abaixo.</T> : null}
          </View>
        </View>

        {error ? <T v="small" style={{ color: theme.danger }}>{error}</T> : null}
        {moto && ride.partner && (ride.status === "a_caminho" || ride.status === "em_viagem") ? <PilotMap rideId={ride.id} status={`${ride.status}|${ride.dropoff.address_id}`} /> : null}
        {moto && ride.stop_check && !ride.sos_at ? (
          <View style={[s.card, { borderColor: theme.accent, borderWidth: 1.5 }]}>
            <View style={s.row}><Icon name="alert-circle-outline" size={22} color={theme.accent} /><T v="title" style={{ flex: 1 }}>Está tudo bem?</T></View>
            <T v="small">A moto está parada há alguns minutos no meio do caminho.</T>
            <Button label="Está tudo bem" onPress={() => void stopAnswer(true)} disabled={busy} />
            <Button secondary label="Preciso de ajuda" onPress={() => void stopAnswer(false)} disabled={busy} />
          </View>
        ) : null}

        {moto && ride.status === "em_viagem" && ride.share?.now && ride.share.contacts.length ? (
          <View style={s.card}>
            <T v="title">Avise seus contatos de confiança</T>
            <T v="small">Abre o seu WhatsApp com o nome do piloto, a placa e o link do trajeto.</T>
            <View style={s.chips}>
              {ride.share.contacts.map((c) => (
                <Pressable key={c.phone} style={s.chip} onPress={() => void tellContact(c.phone)} accessibilityRole="button" accessibilityLabel={`Avisar ${c.name}`}>
                  <Icon name="logo-whatsapp" size={18} color={theme.success} /><T v="title" style={{ fontSize: font.md }}>{c.name}</T>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        {moto && ride.sos_at && active ? (
          <View style={[s.card, { backgroundColor: theme.dangerSoft }]}>
            <T v="title">A central foi avisada</T>
            <T v="small">Em perigo, ligue 190 (Polícia Militar).</T>
            <Button label="Ligar 190" onPress={() => void Linking.openURL("tel:190")} />
          </View>
        ) : null}

        {done && ride.customer_rating == null ? (
          <View style={s.card}>
            <T v="title">Como foi?</T>
            <View style={{ flexDirection: "row", gap: 6 }}>
              {[1, 2, 3, 4, 5].map((n) => (
                <Pressable key={n} onPress={() => setStars(n)} accessibilityRole="button" accessibilityLabel={`${n} estrelas`} hitSlop={6}>
                  <Icon name={n <= stars ? "star" : "star-outline"} size={32} color={theme.star} />
                </Pressable>
              ))}
            </View>
            <Field label="Comentário (opcional)" value={comment} onChange={setComment} maxLength={300} />
            <Button label="Enviar avaliação" onPress={() => void rate()} busy={busy} />
          </View>
        ) : null}
        {moto && tip && (tip.available || tip.tipped_cents) ? (
          <Tip tip={tip} who="o piloto" onDone={() => void load()} onDeclare={(c) => supabase.rpc("ride_tip_declare", { ride: ride.id, amount_cents: c })} />
        ) : null}
        {moto && ride.delivery_code && (ride.status === "procurando" || ride.status === "a_caminho") ? (
          <View style={s.card}>
            <T v="title">PIN de embarque</T>
            <T v="small">Confira a placa e o nome do piloto. Depois mostre este PIN: sem ele a corrida não começa.</T>
            <View style={s.codeRow}>
              {ride.delivery_code.split("").map((c, i) => <View key={i} style={s.codeBox}><T v="h1">{c}</T></View>)}
            </View>
          </View>
        ) : null}

        {!moto && ride.pickup_code && ride.status !== "coletado" ? (
          <View style={s.card}>
            <T v="title">Código de coleta</T>
            <T v="small">{ride.mode === "enviar" ? "Na coleta, passe este código ao entregador. Ele confere que é a pessoa certa antes de levar." : `Passe este código para ${ride.contact_name ?? "quem vai entregar o item"}. O entregador só pega o item com ele.`}</T>
            <View style={s.codeRow}>
              {ride.pickup_code.split("").map((c, i) => <View key={i} style={s.codeBox}><T v="h1">{c}</T></View>)}
            </View>
            {ride.mode === "buscar" ? <Button secondary label="Enviar código para quem entrega o item" onPress={sharePickupCode} /> : null}
            {copied === "coleta" ? <T v="small" style={{ color: theme.success }}>{COPIED_TEXT}</T> : null}
          </View>
        ) : null}

        {!moto && active && ride.delivery_code ? (
          <View style={s.card}>
            <T v="title">Código de entrega</T>
            <T v="small">{codeFor}. Sem ele o entregador não finaliza.</T>
            <View style={s.codeRow}>
              {ride.delivery_code.split("").map((c, i) => <View key={i} style={s.codeBox}><T v="h1">{c}</T></View>)}
            </View>
            {ride.mode === "enviar" ? <Button secondary label="Enviar código e link para quem recebe" onPress={() => void shareCode()} /> : null}
            {copied === "codigo" ? <T v="small" style={{ color: theme.success }}>{COPIED_TEXT}</T> : null}
          </View>
        ) : null}

        {ride.partner ? (
          <View style={s.card}>
            <T v="title">{moto ? "Seu piloto" : "Seu entregador"}</T>
            <View style={s.row}>
              <View style={s.avatar}><T v="title">{ride.partner.name.slice(0, 1)}</T></View>
              <View style={{ flex: 1 }}>
                <T v="title">{ride.partner.name}{ride.partner.rating ? ` · ★ ${ride.partner.rating.toLocaleString("pt-BR")}` : ""}</T>
                <T v="small">{[ride.partner.vehicle_model, ride.partner.plate].filter(Boolean).join(" · ") || "Moto"}</T>
              </View>
            </View>
            {ride.chat_open ? (
              <Button secondary label={moto ? "Conversar com o piloto" : "Conversar com o entregador"} onPress={() => router.push({ pathname: "/conversa-corrida/[id]", params: { id: ride.id } })} />
            ) : null}
          </View>
        ) : null}

        {moto && (ride.status === "a_caminho" || ride.status === "em_viagem") ? (
          <View style={s.card}>
            <View style={s.row}><Icon name="shield-checkmark-outline" size={20} color={theme.accentText} /><T v="title" style={{ flex: 1 }}>Sua segurança</T></View>
            {ride.quiet ? <T v="small">Você pediu viagem tranquila. O piloto foi avisado.</T> : null}
            <View style={s.chips}>
              {(ride.share?.contacts ?? []).map((c) => (
                <Pressable key={c.phone} style={s.chip} onPress={() => void tellContact(c.phone)} accessibilityRole="button" accessibilityLabel={`Avisar ${c.name}`}>
                  <Icon name="logo-whatsapp" size={18} color={theme.success} /><T v="title" style={{ fontSize: font.md }}>{c.name}</T>
                </Pressable>
              ))}
              <Pressable style={s.chip} onPress={() => void shareTrip()} accessibilityRole="button">
                <Icon name="share-social-outline" size={18} /><T v="title" style={{ fontSize: font.md }}>Compartilhar a corrida</T>
              </Pressable>
              <Pressable style={s.chip} onPress={() => router.push("/seguranca")} accessibilityRole="button">
                <Icon name="people-outline" size={18} /><T v="title" style={{ fontSize: font.md }}>{ride.share?.contacts.length ? "Contatos de confiança" : "Cadastrar contatos"}</T>
              </Pressable>
              <Pressable style={s.chip} onPress={() => void Linking.openURL("tel:190")} accessibilityRole="button" accessibilityLabel="Ligar 190">
                <Icon name="call-outline" size={18} /><T v="title" style={{ fontSize: font.md }}>Ligar 190</T>
              </Pressable>
            </View>
            {copied === "corrida" ? <T v="small" style={{ color: theme.success }}>{COPIED_TEXT}</T> : null}
            {/* Pede confirmação, como no app do piloto: um esbarrão não pode acionar a central */}
            {ride.sos_at ? null : confirmSos ? (
              <View style={s.sosAsk}>
                <T v="title">Avisar a central agora?</T>
                <T v="small" style={{ color: theme.text }}>A central recebe um alerta com a sua corrida e entra em contato. Se estiver em perigo, ligue 190.</T>
                {/* Falhou (sem internet, por exemplo): o aviso aparece aqui, ao lado do botão, e não só no alto da tela */}
                {error ? <T v="title" style={{ color: theme.danger }}>Não conseguimos avisar agora. Tente de novo ou ligue 190.</T> : null}
                <Button label="Sim, preciso de ajuda" onPress={() => void sos()} busy={busy} style={s.sosButton} />
                <Button secondary label="Não, foi sem querer" onPress={() => setConfirmSos(false)} />
              </View>
            ) : <Button label="Emergência: avisar a central" onPress={() => { setError(null); setConfirmSos(true); }} style={s.sosButton} />}
          </View>
        ) : null}

        <View style={s.card}>
          <View style={s.row}><Icon name="ellipse-outline" size={16} color={theme.accent} /><T v="small" style={{ flex: 1, color: theme.text }}>{line(ride.pickup)}</T></View>
          {(ride.stops ?? []).map((st, i) => (
            <View key={i} style={s.row}>
              <Icon name={st.done_at ? "checkmark-circle" : "ellipse-outline"} size={16} color={st.done_at ? theme.success : theme.muted} />
              <T v="small" style={{ flex: 1, color: theme.text }}>{st.kind === "ida" ? "Destino da ida" : `Parada ${i + 1}`} · {line(st)}</T>
            </View>
          ))}
          <View style={s.row}><Icon name="location" size={16} color={theme.accent} /><T v="small" style={{ flex: 1, color: theme.text }}>{ride.round_trip ? "Volta · " : ""}{line(ride.dropoff)}</T></View>
          <View style={s.divider} />
          {ride.wait_cents > 0 || ride.return_cents > 0 || (ride.prior_fee_cents ?? 0) > 0 || (ride.stops_cents ?? 0) > 0 || (ride.round_trip_cents ?? 0) > 0 ? (
            <>
              <View style={s.row}><T v="small" style={{ flex: 1 }}>{noun}</T><T v="small">{formatBRL(ride.price_cents - (ride.stops_cents ?? 0) - (ride.round_trip_cents ?? 0))}</T></View>
              {ride.stops_cents ? <View style={s.row}><T v="small" style={{ flex: 1 }}>Paradas a mais</T><T v="small">{formatBRL(ride.stops_cents)}</T></View> : null}
              {ride.round_trip_cents ? <View style={s.row}><T v="small" style={{ flex: 1 }}>Volta para a coleta</T><T v="small">{formatBRL(ride.round_trip_cents)}</T></View> : null}
              {ride.wait_cents > 0 ? <View style={s.row}><T v="small" style={{ flex: 1 }}>Espera (depois de {ride.wait_free_minutes} min grátis)</T><T v="small">{formatBRL(ride.wait_cents)}</T></View> : null}
              {ride.return_cents > 0 ? <View style={s.row}><T v="small" style={{ flex: 1 }}>Volta com o item</T><T v="small">{formatBRL(ride.return_cents)}</T></View> : null}
              {ride.prior_fee_cents ? <View style={s.row}><T v="small" style={{ flex: 1 }}>Taxa de um cancelamento anterior</T><T v="small">{formatBRL(ride.prior_fee_cents)}</T></View> : null}
            </>
          ) : null}
          <View style={s.row}>
            <T v="title" style={{ flex: 1 }}>{cancelled ? "Preço combinado (não cobrado)" : "Total"}</T>
            <T v="title">{formatBRL(ride.total_cents)}</T>
          </View>
          {cancelled ? null : <T v="small">{ridePaymentLabel(ride.payment_method, ride.kind)}, {moto ? "ao fim da corrida" : `na ${rideCollectAt(ride.mode)}`}{ride.change_for_cents ? ` · troco para ${formatBRL(ride.change_for_cents)}` : ""}</T>}
          {!cancelled && ride.payment_method === "pix_direto" && (ride.partner?.pix_key || ride.moto_pix_key) ? (
            <View style={s.pix}><T v="small">Chave Pix do {moto ? "piloto" : "entregador"}</T><T v="title" style={{ fontSize: font.base }}>{ride.moto_pix_key ?? ride.partner?.pix_key}</T></View>
          ) : null}
        </View>

        {!moto && (ride.pickup_photo || ride.dropoff_photo) ? (
          <View style={s.card}>
            <T v="title">Fotos do item</T>
            <View style={s.row}>
              {ride.pickup_photo ? <RidePhoto path={ride.pickup_photo} label="Na coleta" /> : null}
              {ride.dropoff_photo ? <RidePhoto path={ride.dropoff_photo} label="Na entrega" /> : <View style={{ flex: 1 }} />}
            </View>
          </View>
        ) : null}

        <View style={s.card}>
          <T v="title">Linha do tempo</T>
          {ride.events.map((e, i) => (
            <View key={i} style={s.row}>
              <T v="small" style={{ width: 44 }}>{time(e.at)}</T>
              <T v="small" style={{ flex: 1, color: theme.text }}>{rideEventText(e, ride.kind)}</T>
            </View>
          ))}
        </View>

        {ride.status === "cancelada" && ride.charged_fee_cents ? (
          <T v="small" style={{ textAlign: "center" }}>Taxa de cancelamento de {formatBRL(ride.charged_fee_cents)}: ela vai inteira para quem estava indo e entra no seu próximo pedido.</T>
        ) : null}
        {done && ride.customer_rating != null ? <T v="small" style={{ textAlign: "center" }}>Obrigado pela avaliação ({ride.customer_rating} ★)</T> : null}

        {ride.can_change_destination && city ? <ChangeDestination rideId={ride.id} cityId={city.id} current={ride.dropoff} onDone={() => void load()} /> : null}
        {done && ride.partner && ride.blocked === false ? (
          confirmBlock ? (
            <View style={s.card}>
              <T v="title">Não receber mais {ride.partner.name}?</T>
              <T v="small">{moto ? "Esse piloto" : "Esse entregador"} não vai mais aparecer nas suas corridas e encomendas. Ele não fica sabendo.</T>
              <Button label="Sim, não quero de novo" onPress={() => void block(true)} busy={busy} />
              <Button secondary label="Voltar" onPress={() => setConfirmBlock(false)} />
            </View>
          ) : (
            <Pressable style={s.textLink} onPress={() => setConfirmBlock(true)} accessibilityRole="button">
              <T v="small" style={s.linkText}>Não quero {moto ? "esse piloto" : "esse entregador"} de novo</T>
            </Pressable>
          )
        ) : null}
        {done && ride.partner && ride.blocked ? (
          <Pressable style={s.textLink} onPress={() => void block(false)} accessibilityRole="button">
            <T v="small" style={s.linkText}>Você não vai mais receber {ride.partner.name}. Desfazer</T>
          </Pressable>
        ) : null}
        {canCancel && confirmCancel ? (
          <View style={s.card}>
            <T v="title">Cancelar com taxa de {formatBRL(ride.cancel_fee_cents ?? 0)}?</T>
            <T v="small">{moto ? "O piloto" : "O entregador"} já está a caminho há mais de {ride.cancel_free_minutes ?? 2} min. A taxa vai inteira para ele e entra no seu próximo pedido.</T>
            <Button label="Sim, cancelar" onPress={() => void cancel()} busy={busy} />
            <Button secondary label="Voltar" onPress={() => setConfirmCancel(false)} />
          </View>
        ) : canCancel ? (
          <Button secondary label={busy ? "Cancelando…" : moto ? "Cancelar corrida" : "Cancelar encomenda"} onPress={() => void cancel()} disabled={busy} />
        ) : null}
        {canCancel && !confirmCancel && ride.status === "a_caminho" ? (
          <T v="small" style={{ textAlign: "center" }}>
            {(ride.cancel_fee_cents ?? 0) > 0 ? `Cancelar agora tem taxa de ${formatBRL(ride.cancel_fee_cents ?? 0)}.`
              : ride.cancel_free_until ? `Cancele sem custo até ${time(ride.cancel_free_until)}.` : "Cancele sem custo."}
          </T>
        ) : null}
        {canCancel && moto && ride.status === "a_caminho" ? (
          <Pressable style={s.textLink} onPress={() => void cancel("sem_capacete")} accessibilityRole="button" disabled={busy}>
            <T v="small" style={s.linkText}>O piloto chegou sem capacete para mim: cancelar sem custo</T>
          </Pressable>
        ) : null}
        {!active && (moto ? services.moto?.enabled : services.encomenda?.enabled) ? (
          <Button secondary label={moto ? "Pedir de novo esta corrida" : "Pedir de novo esta encomenda"}
            onPress={() => router.replace({ pathname: moto ? "/moto/nova" : "/encomenda/nova", params: { repetir: ride.id } })} />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

/** Mudar o destino da corrida (decisão de 26/12): mostra o novo preço antes de confirmar; o piloto recebe o aviso. */
function ChangeDestination({ rideId, cityId, current, onDone }: { rideId: string; cityId: string; current: Place & { address_id?: string }; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<Address[] | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [quote, setQuote] = useState<{ price_cents: number; old_price_cents: number; diff_cents: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function start() {
    setOpen(true);
    const [{ data }, places] = await Promise.all([
      supabase.from("addresses").select(ADDRESS_SELECT).eq("city_id", cityId).order("created_at", { ascending: false }),
      fetchRidePlaces(cityId),
    ]);
    setList([...((data as Address[] | null) ?? []).filter((a) => a.lat != null), ...places]);
  }
  async function choose(id: string) {
    setPick(id);
    setQuote(null);
    setError(null);
    const { data, error: err } = await supabase.rpc("ride_destination_quote", { ride: rideId, to_address: id });
    if (err) return setError(err.message);
    setQuote(data as unknown as { price_cents: number; old_price_cents: number; diff_cents: number });
  }
  async function confirm() {
    if (!pick || !quote) return;
    setBusy(true);
    const { error: err } = await supabase.rpc("ride_change_destination", { ride: rideId, to_address: pick, expected_price_cents: quote.price_cents });
    setBusy(false);
    if (err) { setError(err.message); return void choose(pick); }
    setOpen(false); setPick(null); setQuote(null);
    onDone();
  }
  const addPlace = (a: Address) => {
    setList((l) => [...(l ?? []).filter((x) => !x.one_off), a, ...(l ?? []).filter((x) => x.one_off && x.id !== a.id)]);
    void choose(a.id);
  };
  if (!open) {
    return (
      <Button secondary label="Mudar o destino" onPress={() => void start()} />
    );
  }
  return (
    <View style={{ gap: 10 }}>
      <AddressPick title="Para onde agora?" list={list} value={pick} other={current.address_id ?? null} onChange={(x) => void choose(x)} placeKind="destino" onPlace={addPlace} />
      {quote ? (
        <T v="small">Novo preço {formatBRL(quote.price_cents)} (era {formatBRL(quote.old_price_cents)}). O piloto recebe o aviso com a nova rota.</T>
      ) : null}
      {error ? <T v="small" style={{ color: theme.danger }}>{error}</T> : null}
      <Button label={quote ? `Confirmar novo destino · ${formatBRL(quote.price_cents)}` : "Escolha o novo destino"} onPress={() => void confirm()} disabled={!quote} busy={busy} />
      <Button secondary label="Voltar" onPress={() => { setOpen(false); setPick(null); setQuote(null); setError(null); }} />
    </View>
  );
}

export default function Tela() {
  return <RequireLogin next="/pedidos"><Acompanhar /></RequireLogin>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 14, paddingBottom: 32 },
  hero: { flexDirection: "row", gap: 12, alignItems: "center", backgroundColor: theme.tint, borderRadius: radius.lg, padding: 16 },
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 10, borderWidth: 1, borderColor: theme.line },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  avatar: { width: 44, height: 44, borderRadius: radius.pill, backgroundColor: theme.soft, alignItems: "center", justifyContent: "center" },
  codeRow: { flexDirection: "row", gap: 10, justifyContent: "center" },
  codeBox: { width: 58, height: 66, borderRadius: radius.md, backgroundColor: theme.soft, alignItems: "center", justifyContent: "center" },
  linkText: { color: theme.accentText, fontFamily: fonts.bold, textDecorationLine: "underline", textAlign: "center" },
  sosAsk: { gap: 8, backgroundColor: theme.dangerSoft, borderRadius: radius.md, padding: 12 },
  sosButton: { backgroundColor: theme.dangerStrong },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: theme.border },
  pix: { backgroundColor: theme.soft, borderRadius: radius.md, padding: 12, gap: 2 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, borderRadius: radius.md, paddingHorizontal: 12, backgroundColor: theme.soft },
  textLink: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  option: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 52, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: theme.soft },
  optionOn: { backgroundColor: theme.tint, borderWidth: 1.5, borderColor: theme.accent },
  radio: { width: 20, height: 20, borderRadius: radius.pill, borderWidth: 2, borderColor: theme.control },
  radioOn: { borderColor: theme.accent, borderWidth: 6 },
});
