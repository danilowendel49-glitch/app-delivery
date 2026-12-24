// Acompanhar a encomenda: situação, código para quem recebe, entregador (nome curto, moto e placa),
// quanto pagar e como, linha do tempo, cancelar enquanto não coletou e avaliar no fim.
import { formatBRL, rideActive, rideCollectAt, ridePaymentLabel, rideStatusLabel, type RideMode, type RidePayment } from "@app/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Platform, Pressable, ScrollView, Share, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { RequireLogin } from "../../components/require-login";
import { Button, Field, Icon, Loading, ScreenHeader, T } from "../../components/ui";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

type Place = { label?: string | null; street?: string; number?: string | null; neighborhood?: string | null };
type Ride = {
  id: string; number: number; mode: RideMode; status: string; pickup: Place; dropoff: Place; distance_km: number;
  price_cents: number; payment_method: RidePayment; change_for_cents: number | null;
  package: { description?: string; size?: string; declared_cents?: number };
  contact_name: string | null; delivery_code: string | null;
  partner: { name: string; vehicle: string; vehicle_model: string | null; plate: string | null; rating: number | null; pix_key: string | null } | null;
  customer_rating: number | null; cancel_reason: string | null; search_until: string | null;
  events: { status: string; note: string | null; at: string }[];
  wait_cents: number; return_cents: number; total_cents: number; wait_free_minutes: number; wait_per_minute_cents: number;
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

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.rpc("ride_detail", { ride: id });
    setRide(err ? null : (data as unknown as Ride));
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
        <ScreenHeader title="Encomenda" />
        <View style={s.content}><T v="h2">Encomenda não encontrada</T></View>
      </SafeAreaView>
    );
  }

  async function cancel() {
    setBusy(true);
    const { error: err } = await supabase.rpc("ride_cancel", { ride: ride!.id, reason: "Cliente desistiu" });
    setBusy(false);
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
  // Manda para quem recebe: o código e o link para acompanhar sem instalar o app
  async function shareCode() {
    const { data } = await supabase.rpc("ride_track_link", { ride: ride!.id });
    const link = data ? `\nAcompanhe aqui: ${siteUrl()}/acompanhar/encomenda/${data as string}` : "";
    void Share.share({ message: `Vou te mandar uma encomenda pelo [MARCA]. Quando o entregador chegar, passe este código: ${ride!.delivery_code}${link}` });
  }

  const done = ride.status === "finalizada" || ride.status === "devolvida";
  const cancelled = ride.status === "cancelada";
  const canCancel = ride.status === "procurando" || ride.status === "a_caminho";
  const codeFor = ride.mode === "enviar" ? `Passe este código para ${ride.contact_name ?? "quem vai receber"}` : "Passe este código ao entregador quando ele chegar";

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScreenHeader title={`Encomenda #${ride.number}`} subtitle={ride.package.description ?? null} fallback="/pedidos" />
      <ScrollView contentContainerStyle={s.content}>
        <View style={[s.hero, cancelled && { backgroundColor: theme.dangerSoft }, done && { backgroundColor: theme.successSoft }]}>
          <Icon name={cancelled ? "close-circle" : done ? "checkmark-circle" : ride.status === "procurando" ? "search" : "bicycle"} size={28}
            color={cancelled ? "#B91C1C" : done ? theme.success : theme.accent} />
          <View style={{ flex: 1 }}>
            <T v="h2">{rideStatusLabel(ride.status)}</T>
            {ride.status === "procurando" ? <T v="small">Chamando o entregador mais perto da coleta. Se ninguém aceitar{ride.search_until ? ` até ${time(ride.search_until)}` : ""}, cancelamos sem custo.</T> : null}
            {cancelled && ride.cancel_reason ? <T v="small">{ride.cancel_reason}</T> : null}
            {ride.status === "devolvendo" ? <T v="small">Não deu para entregar. O entregador está voltando com o item para a coleta; a volta tem acréscimo.</T> : null}
            {active && ride.status !== "procurando" ? <T v="small">Espera grátis de {ride.wait_free_minutes} min em cada ponta; depois {formatBRL(ride.wait_per_minute_cents)} por minuto.</T> : null}
          </View>
        </View>

        {active && ride.delivery_code ? (
          <View style={s.card}>
            <T v="title">Código de entrega</T>
            <T v="small">{codeFor}. Sem ele o entregador não finaliza.</T>
            <View style={s.codeRow}>
              {ride.delivery_code.split("").map((c, i) => <View key={i} style={s.codeBox}><T v="h1">{c}</T></View>)}
            </View>
            {ride.mode === "enviar" ? <Button secondary label="Enviar código e link para quem recebe" onPress={() => void shareCode()} /> : null}
          </View>
        ) : null}

        {ride.partner ? (
          <View style={s.card}>
            <T v="title">Seu entregador</T>
            <View style={s.row}>
              <View style={s.avatar}><T v="title">{ride.partner.name.slice(0, 1)}</T></View>
              <View style={{ flex: 1 }}>
                <T v="title">{ride.partner.name}{ride.partner.rating ? ` · ★ ${ride.partner.rating.toLocaleString("pt-BR")}` : ""}</T>
                <T v="small">{[ride.partner.vehicle_model, ride.partner.plate].filter(Boolean).join(" · ") || "Moto"}</T>
              </View>
            </View>
          </View>
        ) : null}

        <View style={s.card}>
          <View style={s.row}><Icon name="ellipse-outline" size={16} color={theme.accent} /><T v="small" style={{ flex: 1, color: theme.text }}>{line(ride.pickup)}</T></View>
          <View style={s.row}><Icon name="location" size={16} color={theme.accent} /><T v="small" style={{ flex: 1, color: theme.text }}>{line(ride.dropoff)}</T></View>
          <View style={s.divider} />
          {ride.wait_cents > 0 || ride.return_cents > 0 ? (
            <>
              <View style={s.row}><T v="small" style={{ flex: 1 }}>Encomenda</T><T v="small">{formatBRL(ride.price_cents)}</T></View>
              {ride.wait_cents > 0 ? <View style={s.row}><T v="small" style={{ flex: 1 }}>Espera (depois de {ride.wait_free_minutes} min grátis)</T><T v="small">{formatBRL(ride.wait_cents)}</T></View> : null}
              {ride.return_cents > 0 ? <View style={s.row}><T v="small" style={{ flex: 1 }}>Volta com o item</T><T v="small">{formatBRL(ride.return_cents)}</T></View> : null}
            </>
          ) : null}
          <View style={s.row}>
            <T v="title" style={{ flex: 1 }}>Total</T>
            <T v="title">{formatBRL(ride.total_cents)}</T>
          </View>
          <T v="small">{ridePaymentLabel(ride.payment_method)}, na {rideCollectAt(ride.mode)}{ride.change_for_cents ? ` · troco para ${formatBRL(ride.change_for_cents)}` : ""}</T>
          {ride.payment_method === "pix_direto" && ride.partner?.pix_key ? (
            <View style={s.pix}><T v="small">Chave Pix do entregador</T><T v="title" style={{ fontSize: 15 }}>{ride.partner.pix_key}</T></View>
          ) : null}
        </View>

        <View style={s.card}>
          <T v="title">Linha do tempo</T>
          {ride.events.map((e, i) => (
            <View key={i} style={s.row}>
              <T v="small" style={{ width: 44 }}>{time(e.at)}</T>
              <T v="small" style={{ flex: 1, color: theme.text }}>{e.note ?? rideStatusLabel(e.status)}</T>
            </View>
          ))}
        </View>

        {done && ride.customer_rating == null ? (
          <View style={s.card}>
            <T v="title">Como foi?</T>
            <View style={{ flexDirection: "row", gap: 6 }}>
              {[1, 2, 3, 4, 5].map((n) => (
                <Pressable key={n} onPress={() => setStars(n)} accessibilityRole="button" accessibilityLabel={`${n} estrelas`} hitSlop={6}>
                  <Icon name={n <= stars ? "star" : "star-outline"} size={32} color="#F59E0B" />
                </Pressable>
              ))}
            </View>
            <Field label="Comentário (opcional)" value={comment} onChange={setComment} maxLength={300} />
            <Button label="Enviar avaliação" onPress={() => void rate()} busy={busy} />
          </View>
        ) : null}
        {done && ride.customer_rating != null ? <T v="small" style={{ textAlign: "center" }}>Obrigado pela avaliação ({ride.customer_rating} ★)</T> : null}

        {error ? <T v="small" style={{ color: "#B91C1C" }}>{error}</T> : null}
        {canCancel ? <Button secondary label={busy ? "Cancelando…" : "Cancelar encomenda"} onPress={() => void cancel()} disabled={busy} /> : null}
        {!active ? <Button secondary label="Nova encomenda" onPress={() => router.replace("/encomenda/nova")} /> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

export default function Tela() {
  return <RequireLogin next="/pedidos"><Acompanhar /></RequireLogin>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 14, paddingBottom: 32 },
  hero: { flexDirection: "row", gap: 12, alignItems: "center", backgroundColor: theme.tint, borderRadius: 18, padding: 16 },
  card: { backgroundColor: theme.surface, borderRadius: 18, padding: 14, gap: 10, borderWidth: 1, borderColor: theme.line },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: theme.soft, alignItems: "center", justifyContent: "center" },
  codeRow: { flexDirection: "row", gap: 10, justifyContent: "center" },
  codeBox: { width: 58, height: 66, borderRadius: 14, backgroundColor: theme.soft, alignItems: "center", justifyContent: "center" },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: theme.border },
  pix: { backgroundColor: theme.soft, borderRadius: 12, padding: 12, gap: 2 },
});
