// Encomenda do entregador: para onde ir agora (coleta ou entrega), o que levar, quanto receber e onde,
// as 4 etapas e o código de quem recebe em 4 quadradinhos. Mesmo jeito da rota do pedido de loja.
import { RIDE_PROBLEMS, RIDE_STEPS, formatBRL, packageCategoryTitle, rideCollectText, rideStep, type RideMode, type RidePayment } from "@app/shared";
import * as ImagePicker from "expo-image-picker";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BackHeader } from "../../components/form";
import { Breathe, Confetti, Ring, SlideUp, SwipeButton, buzz } from "../../components/motion";
import { Button, Card, CountUp, ErrorText, FadeIn, Icon, Loading, T } from "../../components/ui";
import { friendly } from "../../lib/errors";
import { usePartner } from "../../lib/partner";
import { supabase } from "../../lib/supabase";
import { theme, font, fonts, radius } from "../../theme";

type Place = { label?: string | null; street?: string; number?: string | null; complement?: string | null; reference?: string | null; neighborhood?: string | null; lat?: number | null; lng?: number | null };
type Ride = {
  id: string; number: number; mode: RideMode; status: string; pickup: Place; dropoff: Place; distance_km: number;
  price_cents: number; partner_cents: number; commission_cents: number; payment_method: RidePayment; change_for_cents: number | null;
  package: { description?: string; size?: string; category?: string; declared_cents?: number }; notes: string | null;
  contact_name: string | null; contact_phone: string | null; code_attempts: number;
  customer: { name: string; phone: string | null };
  partner: { pix_key: string | null } | null;
  arrived_pickup_at: string | null; arrived_dropoff_at: string | null;
  wait_cents: number; return_cents: number; total_cents: number; prior_fee_cents?: number; wait_free_minutes: number;
  pickup_code_required: boolean; photo_required: boolean; pickup_photo: string | null; dropoff_photo: string | null; chat_open: boolean;
  stops?: (Place & { kind: "parada" | "ida"; done_at: string | null })[]; next_stop?: number | null; round_trip?: boolean;
};

function mapsLinks(p: Place) {
  const dest = p.lat != null && p.lng != null ? `${p.lat},${p.lng}` : encodeURIComponent(`${p.street ?? ""} ${p.number ?? ""}, ${p.neighborhood ?? ""}`);
  return {
    google: `https://www.google.com/maps/dir/?api=1&destination=${dest}`,
    waze: p.lat != null && p.lng != null ? `https://waze.com/ul?ll=${dest}&navigate=yes` : `https://waze.com/ul?q=${dest}&navigate=yes`,
  };
}
const line = (p: Place) => `${[p.street, p.number].filter(Boolean).join(", ")}${p.neighborhood ? ` · ${p.neighborhood}` : ""}`;

export default function EncomendaDoEntregador() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { refresh: refreshHome } = usePartner();
  const [ride, setRide] = useState<Ride | null | undefined>(undefined);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [problem, setProblem] = useState(false);
  const codeRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [pickupCode, setPickupCode] = useState("");
  const [sending, setSending] = useState(false);
  const pickupRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.rpc("ride_detail", { ride: id });
    setRide(err ? null : (data as unknown as Ride));
  }, [id]);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const t = setInterval(() => void load(), 15000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [load]);

  if (ride === undefined) return <Loading />;
  if (ride === null) {
    return (
      <SafeAreaView style={s.screen}>
        <T v="h2">Encomenda não encontrada</T>
        <Button label="Voltar ao início" kind="secondary" onPress={() => router.replace("/")} />
      </SafeAreaView>
    );
  }

  const cancelled = ride.status === "cancelada";
  const returning = ride.status === "devolvendo";
  const finished = done || ride.status === "finalizada" || ride.status === "devolvida";
  const step = rideStep(ride);
  // Na volta o caminho é para a coleta (quem enviou)
  const atPickup = step < 2 || returning;
  // Paradas (e o destino da ida, na ida e volta) vêm antes da entrega final
  const stopIdx = !returning && step === 2 && ride.next_stop != null ? ride.next_stop : null;
  const stop = stopIdx != null ? ride.stops![stopIdx]! : null;
  const place = atPickup ? ride.pickup : stop ?? ride.dropoff;
  const maps = mapsLinks(place);
  const who = ride.mode === "enviar"
    ? (atPickup ? { name: ride.customer.name, phone: ride.customer.phone, role: "Quem envia" } : { name: ride.contact_name, phone: ride.contact_phone, role: "Quem recebe" })
    : (atPickup ? { name: ride.contact_name, phone: ride.contact_phone, role: "Quem entrega o item" } : { name: ride.customer.name, phone: ride.customer.phone, role: "Quem recebe" });
  if (ride.round_trip && !atPickup && !stop) Object.assign(who, { name: ride.customer.name, phone: ride.customer.phone, role: "Quem recebe na volta" });
  else if (stop && stop.kind === "parada") Object.assign(who, { name: null, phone: null, role: "Parada no caminho" });
  const collectHere = (ride.mode === "enviar") === atPickup;
  const needPhoto = !returning && ride.photo_required && ((step === 1 && !ride.pickup_photo) || (step === 3 && !ride.dropoff_photo));
  const needPickupCode = !returning && step === 1 && ride.pickup_code_required && pickupCode.length < 4;

  async function report(kind: string) {
    setError(null);
    setBusy(true);
    const { error: err } = await supabase.rpc("partner_ride_problem", { ride: ride!.id, kind });
    setBusy(false);
    if (err) return setError(friendly(err));
    setProblem(false);
    await load();
    await refreshHome();
  }

  // Foto do item: câmera no celular (no navegador abre a galeria); sobe para o Storage e grava na encomenda
  async function takePhoto(stage: "coleta" | "entrega") {
    setError(null);
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.4, exif: false };
    let res: ImagePicker.ImagePickerResult;
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      res = perm.granted ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    } catch {
      res = await ImagePicker.launchImageLibraryAsync(opts);
    }
    const asset = res.canceled ? null : res.assets[0];
    if (!asset) return;
    setSending(true);
    try {
      const mime = asset.mimeType ?? "image/jpeg";
      const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
      const path = `${ride!.id}/${stage}-${Date.now().toString(36)}.${ext}`;
      const body = await (await fetch(asset.uri)).arrayBuffer();
      const { error: up } = await supabase.storage.from("ride-photos").upload(path, body, { contentType: mime });
      if (up) throw new Error("Não conseguimos enviar a foto. Confira a internet e tente de novo.");
      const { error: err } = await supabase.rpc("partner_ride_photo", { ride: ride!.id, stage, path });
      if (err) throw new Error(friendly(err));
      buzz("leve");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não conseguimos enviar a foto.");
    } finally {
      setSending(false);
    }
  }

  async function act() {
    setError(null);
    setBusy(true);
    if (returning) {
      const { error: err } = await supabase.rpc("partner_ride_step", { ride: ride!.id, step: ride!.arrived_dropoff_at ? "devolvi" : "cheguei_entrega" });
      setBusy(false);
      if (err) return setError(friendly(err));
      if (ride!.arrived_dropoff_at) { setDone(true); buzz("sucesso"); }
      await load();
      await refreshHome();
      return;
    }
    if (stopIdx != null) {
      const { error: err } = await supabase.rpc("partner_ride_stop", { ride: ride!.id });
      setBusy(false);
      if (err) return setError(friendly(err));
      await load();
      return;
    }
    const steps = ["cheguei_coleta", "coletei", "cheguei_entrega", "entreguei"] as const;
    if (step === 3 && !/^\d{4}$/.test(code)) { setBusy(false); return setError("Digite os 4 números do código de quem recebe"); }
    if (step === 1 && ride!.pickup_code_required && !/^\d{4}$/.test(pickupCode)) { setBusy(false); return setError("Digite os 4 números do código de coleta"); }
    const { data, error: err } = await supabase.rpc("partner_ride_step", { ride: ride!.id, step: steps[step], code: step === 3 ? code : step === 1 && ride!.pickup_code_required ? pickupCode : undefined });
    setBusy(false);
    if (err) return setError(friendly(err));
    const res = data as { ok: boolean; attempts_left?: number };
    if (!res.ok) {
      if (step === 1) {
        setPickupCode("");
        return setError(res.attempts_left && res.attempts_left > 0 ? `Código de coleta errado. Mais ${res.attempts_left} tentativas.` : "Código de coleta errado muitas vezes. Ligue para a central.");
      }
      setCode("");
      return setError(res.attempts_left && res.attempts_left > 0 ? `Código errado. Mais ${res.attempts_left} tentativas.` : "Código errado muitas vezes. Ligue para a central confirmar a entrega.");
    }
    if (step === 3) { setDone(true); buzz("sucesso"); }
    await load();
    await refreshHome();
  }

  async function drop(reason: string) {
    setBusy(true);
    const { error: err } = await supabase.rpc("partner_ride_drop", { ride: ride!.id, reason });
    setBusy(false);
    if (err) return setError(friendly(err));
    await refreshHome();
    router.replace("/");
  }

  if (finished) {
    return (
      <SafeAreaView style={[s.screen, { justifyContent: "center" }]}>
        <Confetti />
        <SlideUp style={{ alignItems: "center", gap: 14 }}>
          <Ring size={150} stroke={10} progress={1} color={theme.greenText}>
            <Icon name="checkmark" size={64} color={theme.greenText} />
          </Ring>
          <T v="h1">{ride.status === "devolvida" ? "Encomenda devolvida" : "Encomenda entregue!"}</T>
          <T v="muted">Encomenda #{ride.number}</T>
          <View style={s.earned}>
            <T v="small" style={{ color: theme.greenSoft, fontFamily: fonts.bold }}>SEU GANHO</T>
            <CountUp value={ride.partner_cents + ride.wait_cents + ride.return_cents} format={(n) => `+ ${formatBRL(n)}`} style={{ color: theme.greenText }} />
            <T v="small" style={{ textAlign: "center" }}>Você recebeu {formatBRL(ride.total_cents)} do cliente{ride.wait_cents + ride.return_cents > 0 ? ` (com ${formatBRL(ride.wait_cents + ride.return_cents)} de espera e volta)` : ""}. A parte do app ({formatBRL(ride.commission_cents)}) sai do seu repasse da semana.{ride.prior_fee_cents ? ` A taxa de cancelamento (${formatBRL(ride.prior_fee_cents)}) que veio junto também sai do repasse e vai para quem estava indo.` : ""}</T>
          </View>
        </SlideUp>
        <View style={{ marginTop: 28 }}>
          <Button label="Voltar e receber mais pedidos" kind="green" onPress={() => router.replace("/")} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.screen}>
      <View style={s.top}>
        <BackHeader title={`Encomenda #${ride.number}`} subtitle={`Etapa ${step + 1} de 4 · você ganha ${formatBRL(ride.partner_cents)}`} onBack={() => router.replace("/")} />
      </View>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 16 }}>
        {cancelled ? (
          <Card><T v="title" style={{ color: theme.danger }}>Encomenda cancelada</T><T v="muted">Não precisa mais ir. Se já pegou o item, fale com a central.</T></Card>
        ) : (
          <FadeIn key={step}>
            <View style={s.now}>
              <View style={s.nowHead}>
                <Breathe><View style={s.nowIcon}><Icon name={atPickup ? "cube" : "home"} size={24} color={theme.onColor} /></View></Breathe>
                <View style={{ flex: 1 }}>
                  <T v="small" style={{ color: theme.accentSoft, fontFamily: fonts.bold }}>{returning ? "VOLTAR COM O ITEM" : stop ? (stop.kind === "ida" ? "DESTINO DA IDA" : `PARADA ${stopIdx! + 1}`) : ride.round_trip && step >= 2 ? "VOLTAR PARA A COLETA" : RIDE_STEPS[step].title.toUpperCase()}</T>
                  <T v="h2" lines={1}>{place.label || (atPickup ? "Coleta" : stop ? "Parada" : "Entrega")}</T>
                  <T v="small" lines={2}>{line(place)}</T>
                </View>
              </View>
              {step === 0 || step === 2 || (returning && !ride.arrived_dropoff_at) ? (
                <View style={s.nav}>
                  <Pressable style={s.navBtn} onPress={() => Linking.openURL(maps.google)} accessibilityRole="link">
                    <Icon name="map-outline" size={18} /><T v="title" style={{ fontSize: font.md }}>Google Maps</T>
                  </Pressable>
                  <Pressable style={s.navBtn} onPress={() => Linking.openURL(maps.waze)} accessibilityRole="link">
                    <Icon name="navigate-outline" size={18} /><T v="title" style={{ fontSize: font.md }}>Waze</T>
                  </Pressable>
                </View>
              ) : null}
              {place.complement ? <T v="small">Complemento: {place.complement}</T> : null}
              {place.reference ? <T v="small">Referência: {place.reference}</T> : null}
              <View style={s.row}>
                <Icon name="person-outline" size={18} color={theme.muted} />
                <T v="small" style={{ flex: 1, color: theme.text }}>{who.role}: {who.name ?? "—"}{who.phone ? ` · ${who.phone}` : ""}</T>
                {ride.chat_open ? (
                  <Pressable style={s.chatBtn} onPress={() => router.push({ pathname: "/conversa-corrida/[id]", params: { id: ride.id } })} accessibilityRole="button" accessibilityLabel="Conversar com o cliente">
                    <Icon name="chatbubble-ellipses-outline" size={18} /><T v="title" style={{ fontSize: font.sm }}>Conversar</T>
                  </Pressable>
                ) : null}
              </View>
              <View style={s.row}>
                <Icon name="cube-outline" size={18} color={theme.muted} />
                <T v="small" style={{ flex: 1, color: theme.text }}>{ride.package.category ? `${packageCategoryTitle(ride.package.category)}: ` : ""}{ride.package.description ?? "Encomenda"}{ride.package.size ? ` · tamanho ${ride.package.size}` : ""}</T>
              </View>
              {ride.notes ? <T v="small">Obs.: {ride.notes}</T> : null}
              <View style={s.pay}>
                <Icon name="cash-outline" size={18} color={collectHere ? theme.gold : theme.muted} />
                <T v="small" style={{ color: theme.text, flex: 1 }}>
                  {returning ? `Receber a volta: ${formatBRL(ride.total_cents)} no total (encomenda, espera e volta)` : rideCollectText(ride, formatBRL)}
                  {ride.payment_method === "pix_direto" && ride.partner?.pix_key ? `. Sua chave: ${ride.partner.pix_key}` : ""}
                </T>
              </View>
            </View>
          </FadeIn>
        )}

        {returning ? (
          <Card style={{ gap: 6 }}>
            <T v="title">Devolva o item para quem enviou</T>
            <T v="small">A volta soma {formatBRL(ride.return_cents)} ao valor. Entregue na mão de quem enviou e deslize para finalizar.</T>
          </Card>
        ) : null}

        {!cancelled && !returning && (step === 1 || step === 3) && ride.photo_required ? (
          <Card style={{ gap: 10 }}>
            <View style={s.row}>
              <Icon name={(step === 1 ? ride.pickup_photo : ride.dropoff_photo) ? "checkmark-circle" : "camera-outline"} size={22}
                color={(step === 1 ? ride.pickup_photo : ride.dropoff_photo) ? theme.greenText : theme.text} />
              <T v="title" style={{ flex: 1 }}>{step === 1 ? "Foto do item na coleta" : "Foto do item entregue"}</T>
            </View>
            <T v="small">{step === 1 ? "Mostre o item e a embalagem. Protege você se disserem que veio diferente." : "Mostre o item na mão de quem recebe ou no local. Protege você se disserem que não chegou."}</T>
            <Button label={sending ? "Enviando a foto…" : (step === 1 ? ride.pickup_photo : ride.dropoff_photo) ? "Tirar outra foto" : "Tirar foto"}
              kind={(step === 1 ? ride.pickup_photo : ride.dropoff_photo) ? "secondary" : undefined} onPress={() => void takePhoto(step === 1 ? "coleta" : "entrega")} busy={sending} />
          </Card>
        ) : null}

        {step === 1 && !cancelled && !returning && ride.pickup_code_required ? (
          <Card style={{ gap: 10 }}>
            <T v="title">Peça o código de coleta</T>
            <T v="small">São 4 números que {ride.mode === "enviar" ? "aparecem no app de quem envia" : "o cliente passou para quem entrega o item"}. Confere que você pegou o item certo.</T>
            <Pressable onPress={() => pickupRef.current?.focus()} style={s.codeRow} accessibilityRole="button" accessibilityLabel="Digitar o código de coleta">
              {[0, 1, 2, 3].map((i) => (
                <View key={i} style={[s.codeBox, pickupCode.length === i && s.codeBoxOn, pickupCode[i] ? s.codeBoxFilled : null]}>
                  <T v="h1" style={{ fontSize: font.x3 }}>{pickupCode[i] ?? ""}</T>
                </View>
              ))}
            </Pressable>
            <TextInput ref={pickupRef} value={pickupCode} onChangeText={(v) => setPickupCode(v.replace(/\D/g, "").slice(0, 4))} keyboardType="number-pad"
              maxLength={4} style={s.hiddenInput} accessibilityLabel="Código de coleta" />
          </Card>
        ) : null}

        {step === 3 && !cancelled && !returning ? (
          <Card style={{ gap: 10 }}>
            <T v="title">Peça o código a quem recebe</T>
            <T v="small">São 4 números que {ride.mode === "enviar" ? "quem enviou passou para quem recebe" : "aparecem no app do cliente"}</T>
            <Pressable onPress={() => codeRef.current?.focus()} style={s.codeRow} accessibilityRole="button" accessibilityLabel="Digitar o código">
              {[0, 1, 2, 3].map((i) => (
                <View key={i} style={[s.codeBox, code.length === i && s.codeBoxOn, code[i] ? s.codeBoxFilled : null]}>
                  <T v="h1" style={{ fontSize: font.x3 }}>{code[i] ?? ""}</T>
                </View>
              ))}
            </Pressable>
            <TextInput ref={codeRef} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, "").slice(0, 4))} keyboardType="number-pad" autoFocus
              maxLength={4} style={s.hiddenInput} accessibilityLabel="Código de entrega" />
          </Card>
        ) : null}

        <Card style={{ gap: 0 }}>
          {RIDE_STEPS.map((st, i) => {
            const isDone = i < step, isNow = i === step && !cancelled;
            return (
              <View key={i} style={s.tl}>
                <View style={s.tlRail}>
                  <View style={[s.tlDot, isDone && { backgroundColor: theme.greenText, borderColor: theme.greenText }, isNow && { borderColor: theme.accent, backgroundColor: theme.accent }]}>
                    {isDone ? <Icon name="checkmark" size={12} color={theme.background} /> : null}
                  </View>
                  {i < 3 ? <View style={[s.tlLine, isDone && { backgroundColor: theme.greenText }]} /> : null}
                </View>
                <T v={isNow ? "title" : "body"} style={[{ paddingBottom: 14, flex: 1 }, !isNow && !isDone && { color: theme.muted }]}>{st.title}</T>
              </View>
            );
          })}
        </Card>

        {!cancelled && !returning && (step === 1 || step === 3) ? (
          problem ? (
            <Card style={{ gap: 8 }}>
              <T v="title">O que aconteceu?</T>
              {(step === 1 ? RIDE_PROBLEMS.coleta : RIDE_PROBLEMS.entrega).map((x) => (
                <Pressable key={x.key} style={s.problem} onPress={() => void report(x.key)} disabled={busy} accessibilityRole="button">
                  <T v="title" style={{ fontSize: font.md }}>{x.title}</T>
                  <T v="small">{x.hint}</T>
                </Pressable>
              ))}
              <T v="small">Espere pelo menos {ride.wait_free_minutes} minutos antes de marcar que não tem ninguém.</T>
              <Button label="Voltar" kind="secondary" onPress={() => setProblem(false)} />
            </Card>
          ) : (
            <Button label="Tive um imprevisto" kind="secondary" onPress={() => setProblem(true)} />
          )
        ) : null}

        {!cancelled && ride.status === "a_caminho" ? (
          dropping ? (
            <Card style={{ gap: 8 }}>
              <T v="title">Por que vai desistir?</T>
              {["Moto com problema", "Longe demais", "Não consigo achar o endereço"].map((r) => (
                <Button key={r} label={r} kind="secondary" onPress={() => void drop(r)} disabled={busy} />
              ))}
              <Button label="Voltar" kind="secondary" onPress={() => setDropping(false)} />
            </Card>
          ) : (
            <Pressable onPress={() => setDropping(true)} style={s.dropLink} accessibilityRole="button">
              <T v="small" style={{ color: theme.muted }}>Não vou conseguir fazer esta encomenda</T>
            </Pressable>
          )
        ) : null}
        <ErrorText>{error}</ErrorText>
      </ScrollView>

      {!cancelled ? (
        returning ? (
          <SwipeButton label={ride.arrived_dropoff_at ? "Deslize: devolvi o item" : "Deslize: cheguei para devolver"}
            color={ride.arrived_dropoff_at ? theme.green : theme.accent} onConfirm={() => void act()} busy={busy} />
        ) : (
          <SwipeButton label={needPhoto ? "Tire a foto acima" : needPickupCode ? "Digite o código de coleta" : step === 3 ? (code.length === 4 ? "Deslize para entregar" : "Digite o código acima") : stop ? (stop.kind === "ida" ? "Deslize: entreguei na ida, voltando" : `Deslize: passei na parada ${stopIdx! + 1}`) : `Deslize: ${RIDE_STEPS[step].button.toLowerCase()}`}
            color={step === 3 ? theme.green : theme.accent} onConfirm={() => void act()} busy={busy} disabled={needPhoto || needPickupCode || (step === 3 && code.length < 4)} />
        )
      ) : (
        <Button label="Voltar ao início" kind="secondary" onPress={() => router.replace("/")} />
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background, paddingHorizontal: 16, paddingBottom: 12, gap: 10 },
  top: { paddingTop: 8 },
  now: { backgroundColor: theme.surface, borderRadius: radius.xl, padding: 16, gap: 12, borderWidth: 1.5, borderColor: theme.accent },
  nowHead: { flexDirection: "row", gap: 14, alignItems: "center" },
  nowIcon: { width: 52, height: 52, borderRadius: radius.lg, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
  nav: { flexDirection: "row", gap: 8 },
  navBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 48, borderRadius: radius.md, backgroundColor: theme.surface2 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  pay: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.surface2, borderRadius: radius.md, padding: 12 },
  codeRow: { flexDirection: "row", gap: 10, justifyContent: "center" },
  codeBox: { width: 62, height: 72, borderRadius: radius.lg, backgroundColor: theme.surface2, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "transparent" },
  codeBoxOn: { borderColor: theme.accent },
  codeBoxFilled: { borderColor: theme.green },
  hiddenInput: { position: "absolute", opacity: 0, width: 1, height: 1 },
  tl: { flexDirection: "row", gap: 12 },
  tlRail: { alignItems: "center", width: 20 },
  tlDot: { width: 20, height: 20, borderRadius: radius.pill, borderWidth: 2, borderColor: theme.border, alignItems: "center", justifyContent: "center" },
  tlLine: { flex: 1, width: 2, backgroundColor: theme.border, marginVertical: 2 },
  problem: { backgroundColor: theme.surface2, borderRadius: radius.md, padding: 12, gap: 2 },
  chatBtn: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40, paddingHorizontal: 12, borderRadius: radius.md, backgroundColor: theme.surface2 },
  dropLink: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  earned: { alignItems: "center", gap: 4, backgroundColor: theme.greenBg, borderRadius: radius.xl, paddingVertical: 16, paddingHorizontal: 28, marginTop: 6 },
});
