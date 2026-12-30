// Pedir uma encomenda (como o Uber Flash e o 99Entrega): levar ou buscar, de onde e para onde,
// o que é e o tamanho, quem entrega ou recebe, preço fechado antes de pedir e pagamento direto ao entregador.
import { PACKAGE_CATEGORIES, PACKAGE_SIZES, PROHIBITED_ITEMS, formatBRL, normalizeContactPhone, parseBRLOrNull, rideCollectAt, type PackageCategory, type PackageSize, type RideMode, type RidePayment } from "@app/shared";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AddressPick } from "../../components/address-pick";
import { RequireLogin } from "../../components/require-login";
import { SchedulePicker } from "../../components/schedule-picker";
import { StopsPicker } from "../../components/stops-picker";
import { ServiceOff, useRideServices } from "../../components/ride-services";
import { Button, Field, Icon, ScreenHeader, T } from "../../components/ui";
import { ADDRESS_SELECT, getChosenAddress, type Address } from "../../lib/address";
import { useCity } from "../../lib/city";
import { supabase } from "../../lib/supabase";
import { theme, font, fonts, radius } from "../../theme";

type Quote = { price_cents: number; km: number; minutes: number; surcharge_bp: number; prior_fee_cents?: number; flat?: boolean; stops_cents?: number; stop_count?: number; stop_cents?: number; pix_direto_ok?: boolean; round_trip_cents?: number; round_trip_bp?: number; size_cents: number; max_declared_cents: number; loss_paid_by: "operacao" | "entregador" };

function NovaEncomenda() {
  const { city } = useCity();
  const services = useRideServices(city?.id);
  const [mode, setMode] = useState<RideMode>("enviar");
  const [addresses, setAddresses] = useState<Address[] | null>(null);
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [size, setSize] = useState<PackageSize>("P");
  const [category, setCategory] = useState<PackageCategory | null>(null);
  const [declared, setDeclared] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [payment, setPayment] = useState<RidePayment>("dinheiro");
  const [change, setChange] = useState("");
  const [rulesOk, setRulesOk] = useState(false);
  const [when, setWhen] = useState<string | null>(null);
  const [stops, setStops] = useState<string[]>([]);
  const [roundTrip, setRoundTrip] = useState(false);
  // Com paradas ou ida e volta o pedido é para agora (o agendamento guarda só origem e destino)
  const extras = stops.length > 0 || roundTrip;
  // Pedir de novo: mesmos endereços, mesmo item e mesmo contato de uma encomenda antiga
  const { repetir } = useLocalSearchParams<{ repetir?: string }>();
  useEffect(() => {
    if (!repetir) return;
    let active = true;
    void supabase.rpc("ride_repeat", { ride: repetir }).then(({ data }) => {
      const d = (data ?? {}) as {
        mode?: RideMode; from_address?: string | null; to_address?: string | null; payment_method?: RidePayment;
        package?: { description?: string | null; size?: PackageSize | null; category?: PackageCategory | null } | null;
        contact_name?: string | null; contact_phone?: string | null;
      };
      if (!active) return;
      if (d.mode) setMode(d.mode);
      if (d.from_address) setFrom(d.from_address);
      if (d.to_address) setTo(d.to_address);
      if (d.payment_method) setPayment(d.payment_method);
      if (d.package?.description) setDescription(d.package.description);
      if (d.package?.size) setSize(d.package.size);
      if (d.package?.category) setCategory(d.package.category);
      if (d.contact_name) setContactName(d.contact_name);
      if (d.contact_phone) setContactPhone(d.contact_phone);
    });
    return () => { active = false; };
  }, [repetir]);
  const [showRules, setShowRules] = useState(false);
  // Cotação guardada junto com o caminho dela: mudou o caminho, a antiga deixa de valer sozinha
  const [quoted, setQuoted] = useState<{ key: string; quote: Quote | null; error: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Pede a cotação de novo quando o preço mudou no servidor (chuva, noite) ou o serviço pausou/voltou
  const [quoteTick, setQuoteTick] = useState(0);
  const svc = services.encomenda;
  const off = services.loaded && !svc?.enabled;

  // Recarrega os endereços ao voltar da tela de endereços (cadastrou um novo)
  useFocusEffect(useCallback(() => {
    if (!city) return;
    let active = true;
    // Começa pelo endereço escolhido para as entregas (o de casa, quase sempre)
    void Promise.all([
      supabase.from("addresses").select(ADDRESS_SELECT).eq("city_id", city.id).order("created_at", { ascending: false }),
      getChosenAddress(city.id),
    ]).then(([{ data }, chosen]) => {
      if (!active) return;
      const list = (data as Address[] | null) ?? [];
      setAddresses(list);
      setFrom((f) => f ?? list.find((a) => a.id === chosen)?.id ?? list[list.length - 1]?.id ?? null);
    });
    return () => { active = false; };
  }, [city]));

  // Cotação sempre que muda o caminho, o tamanho ou a situação do serviço na cidade
  const key = `${from}|${to}|${size}|${stops.join(",")}|${roundTrip}`;
  const svcState = `${svc?.enabled ?? false}|${svc?.paused ?? false}`;
  useEffect(() => {
    if (!from || !to || off) return;
    let active = true;
    void supabase.rpc("ride_quote", { kind: "encomenda", from_address: from, to_address: to, size, stops: stops.length ? stops : undefined, round_trip: roundTrip }).then(({ data, error: err }) => {
      if (active) setQuoted({ key, quote: err ? null : (data as unknown as Quote), error: err?.message ?? null });
    });
    return () => { active = false; };
  }, [from, to, size, key, stops, roundTrip, svcState, quoteTick, off]);
  const quote = quoted?.key === key ? quoted.quote : null;
  const quoteError = quoted?.key === key ? quoted.error : null;
  // Pix direto só aparece com entregador online que tenha chave (agendado: decide na hora da corrida)
  const pixOk = !!when || quote?.pix_direto_ok !== false;
  const pay: RidePayment = pixOk ? payment : "dinheiro";

  const pickup = mode === "enviar" ? "Retirar em" : "Buscar em";
  const dropoff = mode === "enviar" ? "Entregar em" : "Trazer para";
  const contactLabel = mode === "enviar" ? "Quem vai receber" : "Quem vai entregar o item";
  // Enquanto a pessoa digita ("80,") o valor ainda não fecha: não pode derrubar a tela.
  const declaredCents = declared.trim() ? parseBRLOrNull(declared) : 0;
  const changeCents = change.trim() ? parseBRLOrNull(change) : null;
  const paused = svc?.paused;

  // Mudou alguma resposta: a mensagem da tentativa anterior já não vale
  const answers = JSON.stringify([from, to, mode, description, size, category, declared, contactName, contactPhone, payment, change, rulesOk, when, stops, roundTrip]);
  const [answered, setAnswered] = useState(answers);
  if (answered !== answers) { setAnswered(answers); setError(null); }

  async function send() {
    setError(null);
    if (!quote || !from || !to) return setError("Escolha de onde e para onde");
    if (!category) return setError("Escolha o tipo do item");
    if (description.trim().length < 3) return setError("Diga o que vai ser levado");
    if (contactName.trim().length < 2) return setError(`Informe o nome de ${mode === "enviar" ? "quem vai receber" : "quem vai entregar o item"}`);
    const phone = contactPhone.trim() ? normalizeContactPhone(contactPhone) : null;
    if (contactPhone.trim() && !phone) return setError("Telefone do contato com DDD, só números");
    if (declaredCents === null) return setError("Valor do item em reais, por exemplo 80,00");
    if (pay === "dinheiro" && change.trim() && changeCents === null) return setError("Troco em reais, por exemplo 50,00");
    if (!rulesOk) return setError("Confirme que o item não é proibido e cabe na bag");
    setBusy(true);
    if (when && !extras) {
      const { error: err } = await supabase.rpc("ride_schedule", {
        kind: "encomenda", scheduled_for: when,
        args: {
          mode, from_address: from, to_address: to,
          package: { description: description.trim(), size, category, declared_cents: declaredCents, rules_ok: rulesOk },
          contact_name: contactName.trim(), contact_phone: phone ?? "", payment_method: pay,
          change_for_cents: pay === "dinheiro" && changeCents ? changeCents : null, notes: notes.trim() || null,
        },
      });
      setBusy(false);
      if (err) return setError(err.message);
      return router.replace("/agendadas");
    }
    const { data, error: err } = await supabase.rpc("ride_request", {
      kind: "encomenda", mode, from_address: from, to_address: to,
      package: { description: description.trim(), size, category, declared_cents: declaredCents, rules_ok: rulesOk },
      contact_name: contactName.trim(), contact_phone: phone ?? "", payment_method: pay,
      expected_price_cents: quote.price_cents, change_for_cents: pay === "dinheiro" && changeCents ? changeCents : undefined,
      notes: notes.trim() || undefined,
      stops: stops.length ? stops : undefined, round_trip: roundTrip,
    });
    setBusy(false);
    if (err) {
      // Preço mudou ou o serviço pausou/desligou entre a cotação e o toque: atualiza a cotação e o botão já mostra o novo valor
      setQuoteTick((t) => t + 1);
      return setError(err.message);
    }
    router.replace({ pathname: "/encomenda/[id]", params: { id: data as string } });
  }

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScreenHeader title="Encomenda" subtitle="Um entregador leva ou busca para você" />
      {off ? <ServiceOff title="Encomendas desligadas na cidade" text="Se você já pediu uma, ela continua normalmente em Pedidos." /> : (
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        {!off && paused ? <View style={s.warn}><Icon name="pause-circle-outline" color={theme.accentText} /><T v="small" style={{ flex: 1 }}>{services.encomenda?.pause_note ?? "Encomendas pausadas agora. Tente daqui a pouco."}</T></View> : null}

        <View style={s.segment}>
          {([["enviar", "Levar uma coisa", "arrow-up-circle-outline"], ["buscar", "Buscar para mim", "arrow-down-circle-outline"]] as const).map(([k, label, icon]) => (
            <Pressable key={k} style={[s.segBtn, mode === k && s.segOn]} onPress={() => setMode(k)} accessibilityRole="button" accessibilityState={{ selected: mode === k }}>
              <Icon name={icon} size={18} color={mode === k ? theme.onColor : theme.text} />
              <T v="title" style={{ color: mode === k ? theme.onColor : theme.text, fontSize: font.md, flexShrink: 1 }}>{label}</T>
            </Pressable>
          ))}
        </View>

        <AddressPick title={pickup} list={addresses} value={from} other={to} onChange={setFrom} />
        <AddressPick title={dropoff} list={addresses} value={to} other={from} onChange={setTo} />
        <Pressable onPress={() => router.push("/enderecos")} accessibilityRole="link" style={s.link}>
          <Icon name="add-circle-outline" size={18} color={theme.accentText} />
          <T v="accent">Cadastrar outro endereço (ex.: Casa da Maria)</T>
        </Pressable>

        <StopsPicker list={addresses} from={from} to={to} stops={stops} onChange={setStops} stopCents={quote?.stop_cents}
          roundTrip={roundTrip} onRoundTrip={setRoundTrip} roundTripBp={quote?.round_trip_bp} />

        {extras ? <T v="small">Com paradas ou ida e volta, a encomenda sai agora.</T> : <SchedulePicker value={when} onChange={setWhen} noun="o entregador" />}

        <View style={s.card}>
          <T v="title">O que vai ser levado</T>
          <View style={s.cats} accessibilityRole="radiogroup">
            {PACKAGE_CATEGORIES.map((c) => {
              const on = category === c.key;
              return (
                <Pressable key={c.key} style={[s.cat, on && s.optionOn]} onPress={() => setCategory(c.key)} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={c.title}>
                  <Icon name={c.icon as never} size={22} color={on ? theme.accentText : theme.text} />
                  <T v="small" style={{ color: theme.text, fontFamily: fonts.bold }} lines={1}>{c.title}</T>
                </Pressable>
              );
            })}
          </View>
          <Field label="Descrição" value={description} onChange={setDescription} placeholder="Ex.: bolo, chave, documento" maxLength={120} />
          <View style={{ gap: 8 }}>
            {PACKAGE_SIZES.map((x) => (
              <Pressable key={x.key} style={[s.option, size === x.key && s.optionOn]} onPress={() => setSize(x.key)} accessibilityRole="radio" accessibilityState={{ checked: size === x.key }}>
                <View style={[s.radio, size === x.key && s.radioOn]} />
                <View style={{ flex: 1 }}><T v="title" style={{ fontSize: font.md }}>{x.title}</T><T v="small">{x.hint}</T></View>
              </Pressable>
            ))}
          </View>
          <Field label={`Valor do item, se quiser declarar (até ${formatBRL(quote?.max_declared_cents ?? 50000)})`} value={declared} onChange={setDeclared} placeholder="0,00" keyboard="numeric" />
          <T v="small">Se o item se perder ou quebrar por culpa do entregador, a operação devolve até o valor declarado.</T>
        </View>

        <View style={s.card}>
          <T v="title">{contactLabel}</T>
          <Field label="Nome" value={contactName} onChange={setContactName} placeholder="Nome da pessoa" maxLength={60} />
          <Field label="Telefone (opcional)" value={contactPhone} onChange={setContactPhone} placeholder="(62) 99999-0000" keyboard="numeric" maxLength={16} />
          <Field label="Recado para o entregador (opcional)" value={notes} onChange={setNotes} placeholder="Ex.: chamar no portão" maxLength={200} />
          {mode === "buscar" ? <T v="small">O entregador não compra nada: o item já precisa estar pago e separado.</T> : null}
        </View>

        <View style={s.card}>
          <T v="title">Pagamento direto ao entregador, na {rideCollectAt(mode)}</T>
          {([["dinheiro", "Dinheiro", "cash-outline"], ["pix_direto", "Pix na chave do entregador", "qr-code-outline"]] as const).filter(([k]) => k !== "pix_direto" || pixOk).map(([k, label, icon]) => (
            <Pressable key={k} style={[s.option, pay === k && s.optionOn]} onPress={() => setPayment(k)} accessibilityRole="radio" accessibilityState={{ checked: pay === k }}>
              <View style={[s.radio, pay === k && s.radioOn]} />
              <Icon name={icon} size={18} />
              <T v="title" style={{ fontSize: font.md, flex: 1 }}>{label}</T>
            </Pressable>
          ))}
          {!pixOk ? <T v="small">Pix direto volta quando houver entregador online com chave Pix.</T> : null}
          {pay === "dinheiro" ? <Field label="Troco para (opcional)" value={change} onChange={setChange} placeholder="0,00" keyboard="numeric" /> : null}
        </View>

        <Pressable style={s.rules} onPress={() => setRulesOk((v) => !v)} accessibilityRole="checkbox" accessibilityState={{ checked: rulesOk }}>
          <View style={[s.check, rulesOk && s.checkOn]}>{rulesOk ? <Icon name="checkmark" size={14} color={theme.onColor} /> : null}</View>
          <T v="small" style={{ flex: 1, color: theme.text }}>Confirmo que o item não é proibido, pesa até 10 kg e cabe na bag.</T>
        </Pressable>
        <Pressable onPress={() => setShowRules((v) => !v)} accessibilityRole="button" style={s.link}>
          <T v="accent">{showRules ? "Esconder o que não pode" : "Ver o que não pode ser levado"}</T>
        </Pressable>
        {showRules ? <View style={{ gap: 4 }}>{PROHIBITED_ITEMS.map((x) => <T key={x} v="small">• {x}</T>)}</View> : null}
      </ScrollView>
      )}

      {off ? null : <SafeAreaView edges={["bottom"]} style={s.bottom}>
        {!off && quoteError && quoteError !== error ? <T v="small" style={{ color: theme.danger }}>{quoteError}</T> : null}
        {!off && error ? <T v="small" style={{ color: theme.danger }}>{error}</T> : null}
        {quote && !off ? (
          <View style={s.total}>
            <View style={{ flex: 1 }}>
              <T v="small">{quote.km.toLocaleString("pt-BR")} km · uns {quote.minutes} min{quote.flat ? " · preço único da cidade" : ""}{quote.surcharge_bp > 0 ? ` · inclui acréscimo de ${quote.surcharge_bp / 100}%` : ""}</T>
              {quote.stops_cents ? <T v="small">Inclui {quote.stop_count} parada{quote.stop_count === 1 ? "" : "s"} ({formatBRL(quote.stops_cents)} + km a mais)</T> : null}
              {quote.round_trip_cents ? <T v="small">Inclui a volta para a coleta ({formatBRL(quote.round_trip_cents)})</T> : null}
              {quote && quote.prior_fee_cents ? <T v="small">Mais {formatBRL(quote.prior_fee_cents)} da taxa de um cancelamento anterior, que vai para quem estava indo.</T> : null}
              <T v="h2">{formatBRL(quote.price_cents)}</T>
            </View>
          </View>
        ) : null}
        <Button label={off ? "Encomendas desligadas agora" : paused ? "Encomendas pausadas agora" : quote ? (when && !extras ? `Agendar · cerca de ${formatBRL(quote.price_cents + (quote.prior_fee_cents ?? 0))}` : `Pedir encomenda · ${formatBRL(quote.price_cents + (quote.prior_fee_cents ?? 0))}`) : quoteError ? "Confira os endereços" : from && to ? "Calculando o preço…" : from ? "Escolha para onde vai" : "Escolha de onde e para onde"}
          onPress={() => void send()} disabled={!quote || paused || off} busy={busy} />
      </SafeAreaView>}
    </SafeAreaView>
  );
}

export default function Tela() {
  return <RequireLogin next="/encomenda/nova"><NovaEncomenda /></RequireLogin>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 14, paddingBottom: 24 },
  warn: { flexDirection: "row", gap: 8, alignItems: "center", backgroundColor: theme.warnSoft, borderRadius: radius.md, padding: 12 },
  segment: { flexDirection: "row", gap: 8 },
  segBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 48, paddingHorizontal: 8, borderRadius: radius.md, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
  segOn: { backgroundColor: theme.inverse, borderColor: theme.inverse },
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 10, borderWidth: 1, borderColor: theme.line },
  option: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 52, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: theme.soft },
  optionOn: { backgroundColor: theme.tint, borderWidth: 1.5, borderColor: theme.accent },
  radio: { width: 20, height: 20, borderRadius: radius.pill, borderWidth: 2, borderColor: theme.control },
  radioOn: { borderColor: theme.accent, borderWidth: 6 },
  link: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40 },
  cats: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  cat: { width: "23%", flexGrow: 1, alignItems: "center", justifyContent: "center", gap: 4, minHeight: 64, borderRadius: radius.md, paddingVertical: 8, backgroundColor: theme.soft },
  rules: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48 },
  check: { width: 24, height: 24, borderRadius: radius.xs, borderWidth: 2, borderColor: theme.control, alignItems: "center", justifyContent: "center" },
  checkOn: { backgroundColor: theme.accent, borderColor: theme.accent },
  bottom: { padding: 16, gap: 8, backgroundColor: theme.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
  total: { flexDirection: "row", alignItems: "center" },
});
