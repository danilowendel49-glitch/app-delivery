import {
  CARD_KINDS, PAYMENT_METHOD_LABEL, formatBRL, isValidCPF, isValidEmail, maskCPF, parseBRL, scheduleDays, scheduleText,
  type PaymentMethod, type StoreHourRow,
} from "@app/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { RequireLogin } from "../components/require-login";
import { Button, EmptyState, Field, Icon, T, ScreenHeader } from "../components/ui";
import { takePendingCoupon } from "../lib/pending-coupon";
import { ADDRESS_SELECT, addressLine, getChosenAddress, type Address } from "../lib/address";
import { useCart } from "../lib/cart";
import { useCity } from "../lib/city";
import { fetchQuote, newClientKey, placeOrder, type Quote } from "../lib/orders";
import { track } from "../lib/analytics";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { theme, font, fonts, radius } from "../theme";
import { HScroll } from "../components/hscroll";
import { CardOnDeliveryAlert } from "../components/card-on-delivery";
import { AddressMapPreview, ConfirmPlace, useMyPosition } from "../components/address-confirm";

type Pay = "pix_online" | "cartao_online" | "na_entrega";
const PAY_OPTIONS: { id: Pay; name: string; info: string; icon: "qr-code-outline" | "card-outline" | "cash-outline" }[] = [
  { id: "pix_online", name: "Pix pelo app", info: "Aprovação na hora, sem sair do app", icon: "qr-code-outline" },
  { id: "cartao_online", name: "Cartão pelo app", info: "Crédito, na página segura de pagamento", icon: "card-outline" },
  { id: "na_entrega", name: "Pagar na entrega", info: "Dinheiro ou maquininha com o entregador", icon: "cash-outline" },
];

/** Título de cada bloco do pagamento, com ícone. */
function Section({ icon, title }: { icon: "location-outline" | "time-outline" | "wallet-outline" | "chatbubble-ellipses-outline" | "receipt-outline"; title: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <View style={s.secIcon}><Icon name={icon} size={16} color={theme.accent} /></View>
      <T v="title" style={{ fontSize: font.base }}>{title}</T>
    </View>
  );
}

/** Pagamento (protótipo 1-app-cliente/Checkout): endereço, forma de pagamento, cupom e resumo calculado no servidor. */
function CheckoutScreen() {
  const { cart, clear } = useCart();
  const { city } = useCity();
  const { session } = useSession();
  const [typeChoice, setType] = useState<"entrega" | "retirada">("entrega");
  const [address, setAddress] = useState<Address | null>(null);
  // antes de enviar um pedido de entrega, o cliente confirma no mapa que é aquele o lugar
  const { me, ask: askMe } = useMyPosition();
  const [confirming, setConfirming] = useState(false);
  const [payChoice, setPay] = useState<Pay>("pix_online");
  const [onDeliveryChoice, setOnDelivery] = useState<"dinheiro_entrega" | "cartao_entrega">("dinheiro_entrega");
  // Formas da maquininha que a cidade cadastrou (vazio: o cliente não escolhe)
  const [cardKinds, setCardKinds] = useState<string[]>([]);
  const [cardKind, setCardKind] = useState<string | null>(null);
  const [changeFor, setChangeFor] = useState("");
  // Cupom que veio de uma notificação já chega preenchido
  const [fromNotice] = useState(takePendingCoupon);
  const [couponText, setCouponText] = useState(fromNotice ?? "");
  const [coupon, setCoupon] = useState<string | null>(fromNotice);
  const [notes, setNotes] = useState("");
  const [notesOpen, setNotesOpen] = useState(false);
  const [useCashback, setUseCashback] = useState(true);
  const [profile, setProfile] = useState<{ full_name: string | null; cpf: string | null; email: string | null } | null>(null);
  const [name, setName] = useState("");
  const [cpf, setCpf] = useState("");
  const [email, setEmail] = useState("");
  const [emailPromo, setEmailPromo] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [clientKey] = useState(newClientKey);
  const [storeInfo, setStoreInfo] = useState<{
    prep_minutes: number; store_hours: StoreHourRow[]; payment_methods: PaymentMethod[]; accepts_delivery: boolean; accepts_pickup: boolean; accepts_scheduled: boolean; require_cpf: boolean;
  } | null>(null);
  const [surcharge, setSurcharge] = useState(0);
  // A loja escolhe o que aceita: tipo de pedido e formas de pagamento (enquanto carrega, mostra tudo)
  const types = (["entrega", "retirada"] as const).filter((t) => !storeInfo || (t === "entrega" ? storeInfo.accepts_delivery : storeInfo.accepts_pickup));
  const type = types.includes(typeChoice) ? typeChoice : types[0] ?? "entrega";
  const accepted = storeInfo?.payment_methods ?? null;
  // Cada loja escolhe se aceita pedido agendado; sem agendamento, o pedido é sempre para agora
  const canSchedule = storeInfo?.accepts_scheduled !== false;
  const [schedulingChoice, setScheduling] = useState(false);
  const scheduling = schedulingChoice && canSchedule;
  const deliveryMethods = (["dinheiro_entrega", "cartao_entrega"] as const).filter((m) => !accepted || accepted.includes(m));
  const payOptions = PAY_OPTIONS.filter((o) => !accepted || (o.id === "na_entrega" ? deliveryMethods.length > 0 : accepted.includes(o.id)));
  const pay = payOptions.some((o) => o.id === payChoice) ? payChoice : payOptions[0]?.id ?? "pix_online";
  const onDelivery = deliveryMethods.includes(onDeliveryChoice) ? onDeliveryChoice : deliveryMethods[0] ?? "dinheiro_entrega";
  const [dayKey, setDayKey] = useState<string | null>(null);
  const [scheduledFor, setScheduledFor] = useState<string | null>(null);

  // Volta da tela de endereços: recarrega o escolhido
  useFocusEffect(
    useCallback(() => {
      if (!city) return;
      let active = true;
      getChosenAddress(city.id).then(async (id) => {
        let q = supabase.from("addresses").select(ADDRESS_SELECT).eq("city_id", city.id);
        q = id ? q.eq("id", id) : q.order("created_at", { ascending: false });
        const { data } = await q.limit(1);
        if (active) setAddress((data?.[0] as Address | undefined) ?? null);
      });
      return () => {
        active = false;
      };
    }, [city]),
  );

  useEffect(() => {
    if (!session) return;
    supabase.from("profiles").select("full_name, cpf, email").eq("id", session.user.id).single()
      .then(({ data }) => setProfile(data ?? { full_name: null, cpf: null, email: null }));
  }, [session]);

  // Cupons só do cliente (roleta, indicação, aniversário): aparecem no pagamento para usar com um toque
  const [myCoupons, setMyCoupons] = useState<{ code: string; title: string; min_order_cents: number | null; valid_to: string | null }[]>([]);
  useEffect(() => {
    if (!session) return;
    void supabase.rpc("my_wallet").then(({ data }) => {
      const list = ((data as unknown as { coupons?: { code: string; title: string; min_order_cents: number | null; valid_to: string | null; personal: boolean }[] } | null)?.coupons ?? [])
        .filter((c) => c.personal);
      setMyCoupons(list);
    });
  }, [session]);

  // Horário da loja, para montar os dias e horas do pedido agendado
  const storeId = cart?.storeId;
  useEffect(() => {
    if (!storeId) return;
    supabase.from("stores").select("prep_minutes, payment_methods, accepts_delivery, accepts_pickup, accepts_scheduled, require_cpf, store_hours(weekday, opens_at, closes_at)").eq("id", storeId).maybeSingle()
      .then(({ data }) => setStoreInfo(data ?? null));
    supabase.rpc("card_kinds_for_store", { store: storeId }).then(({ data }) => setCardKinds(Array.isArray(data) ? data : []));
  }, [storeId]);
  // Bandeira 2: avisa quando a taxa de entrega está com acréscimo de horário
  const cityId = city?.id;
  useEffect(() => {
    if (!cityId) return;
    supabase.rpc("delivery_surcharge_now", { city: cityId }).then(({ data }) => setSurcharge(typeof data === "number" ? data : 0));
  }, [cityId]);
  const days = useMemo(
    () => (storeInfo && scheduling ? scheduleDays(storeInfo.store_hours, storeInfo.prep_minutes, type) : []),
    [storeInfo, scheduling, type],
  );
  const day = days.find((d) => d.key === dayKey) ?? days[0];
  // Trocar entrega por retirada muda a antecedência: o horário escolhido pode deixar de existir
  const when = scheduling ? (days.some((d) => d.slots.some((x) => x.iso === scheduledFor)) ? scheduledFor : null) : null;

  // Resumo sempre vem do servidor (preço, taxa e cupom de verdade)
  const addressId = address?.id ?? null;
  useEffect(() => {
    if (!cart) return;
    let active = true;
    fetchQuote(cart, type, type === "entrega" ? addressId : null, coupon, useCashback, when).then(
      (q) => { if (active) { setQuote(q); setQuoteError(null); } },
      (e: Error) => { if (active) setQuoteError(e.message); },
    );
    return () => {
      active = false;
    };
  }, [cart, type, addressId, coupon, useCashback, when]);

  // Mudou alguma escolha: a mensagem da tentativa anterior já não vale
  const answers = [type, addressId, pay, onDelivery, cardKind, changeFor, name, cpf, email, when, scheduling].join("|");
  const [answered, setAnswered] = useState(answers);
  if (answered !== answers) { setAnswered(answers); setError(null); }

  if (!cart) {
    return (
      <SafeAreaView style={s.screen}>
        <Header />
        <EmptyState icon="bag-handle-outline" title="Sua sacola está vazia" text="Escolha uma loja e adicione o que der vontade."
          action="Ver lojas" onAction={() => router.replace("/")} />
      </SafeAreaView>
    );
  }

  const method: PaymentMethod = pay === "na_entrega" ? onDelivery : pay;
  const online = pay !== "na_entrega";
  const needName = online && !profile?.full_name;
  const needCpf = (online || Boolean(storeInfo?.require_cpf)) && !profile?.cpf;
  const needEmail = online && !profile?.email;
  const total = quote?.total_cents ?? 0;
  const missingTime = scheduling && !when;
  const problems = missingTime ? [] : [...(quote?.errors ?? []), ...(quoteError ? [quoteError] : [])];
  const buttonLabel = `${pay === "pix_online" ? "Pagar com Pix" : pay === "cartao_online" ? "Pagar" : when ? "Agendar pedido" : "Fazer pedido"} · ${formatBRL(total)}`;

  const askPlace = () => {
    setError(null);
    if (type === "entrega" && !address) { setError("Escolha o endereço de entrega"); return; }
    if (type === "entrega") setConfirming(true);
    else void submit();
  };

  const submit = async () => {
    setConfirming(false);
    setError(null);
    if (type === "entrega" && !address) { setError("Escolha o endereço de entrega"); return; }
    if (missingTime) { setError("Escolha o dia e a hora do pedido"); return; }
    if (needName && name.trim().length < 3) { setError("Informe seu nome completo"); return; }
    if (needCpf && !isValidCPF(cpf)) { setError("CPF inválido"); return; }
    if (needEmail && !isValidEmail(email)) { setError("E-mail inválido"); return; }
    let changeForCents: number | null = null;
    if (method === "dinheiro_entrega" && changeFor.trim()) {
      try { changeForCents = parseBRL(changeFor); } catch { changeForCents = -1; }
      if (changeForCents < total) { setError("O troco precisa ser para um valor maior que o total"); return; }
    }
    if (method === "cartao_entrega" && cardKinds.length > 0 && !(cardKind && cardKinds.includes(cardKind))) {
      setError("Escolha crédito, débito ou Pix na maquininha"); return;
    }
    setBusy(true);
    try {
      if (needEmail && session) {
        const { error: emailError } = await supabase.from("profiles").update({ email: email.trim().toLowerCase(), ...(emailPromo ? { marketing_email_consent: true } : {}) }).eq("id", session.user.id);
        if (emailError) throw new Error("Não conseguimos salvar seu e-mail. Tente de novo.");
      }
      const r = await placeOrder({
        cart, type, address: type === "entrega" ? address!.id : null, method, coupon, changeForCents, notes, clientKey,
        fullName: needName ? name.trim() : undefined, cpf: needCpf ? cpf : undefined,
        useCashback: useCashback && (quote?.cashback_usable_cents ?? 0) > 0, scheduledFor: when,
        cardKind: method === "cartao_entrega" ? cardKind : null,
      });
      track("purchase", { value: total / 100, currency: "BRL", transaction_id: r.order_id });
      clear();
      router.dismissAll();
      router.push({ pathname: "/pedido/[id]", params: { id: r.order_id } });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={s.screen}>
      <Header storeName={cart.storeName} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 230 }} keyboardShouldPersistTaps="handled">
        <View style={s.segment}>
          {types.map((t) => (
            <Pressable key={t} onPress={() => setType(t)} style={[s.segBtn, type === t && s.segOn]} accessibilityRole="radio"
              accessibilityState={{ selected: type === t }}>
              <T v="title" style={type === t ? { color: theme.onColor } : undefined}>{t === "entrega" ? "Entrega" : "Retirar na loja"}</T>
            </Pressable>
          ))}
        </View>

        {type === "entrega" ? (
          <View style={s.card}>
            <Section icon="location-outline" title="Entregar em" />
            <Pressable style={s.row} onPress={() => router.push("/enderecos")} accessibilityRole="button">
              <Icon name="location" color={theme.accent} />
              <View style={{ flex: 1 }}>
                {address ? (
                  <>
                    <T v="title">{addressLine(address)}</T>
                    <T v="small">{[address.complement, address.reference].filter(Boolean).join(" · ") || city?.name}</T>
                  </>
                ) : <T v="title">Escolher endereço</T>}
              </View>
              <T v="accent">{address ? "Trocar" : "Adicionar"}</T>
            </Pressable>
            {address ? <AddressMapPreview address={address} me={me} scheduled={Boolean(when)} /> : null}
            <T v="small">Só aparecem endereços de {city?.name}.</T>
          </View>
        ) : (
          <View style={s.card}>
            <T v="title">Você busca no balcão</T>
            <T v="small">A loja avisa quando estiver pronto. Sem taxa de entrega.</T>
          </View>
        )}

        <View style={s.card}>
          <Section icon="time-outline" title="Quando" />
          {!canSchedule ? <T v="small">Para agora. Esta loja não aceita pedido agendado.</T> : null}
          {canSchedule ? <View style={s.segment}>
            {([false, true] as const).map((v) => (
              <Pressable key={String(v)} onPress={() => setScheduling(v)} style={[s.segBtn, scheduling === v && s.segOn]} accessibilityRole="radio"
                accessibilityState={{ selected: scheduling === v }}>
                <T v="title" style={scheduling === v ? { color: theme.onColor } : undefined}>{v ? "Agendar" : "Agora"}</T>
              </Pressable>
            ))}
          </View> : null}
          {scheduling && (days.length === 0 ? (
            <T v="small">{storeInfo ? "Esta loja não tem horário para agendar nos próximos dias." : "Carregando horários…"}</T>
          ) : (
            <>
              <HScroll contentContainerStyle={{ gap: 8 }}>
                {days.map((d) => (
                  <Pressable key={d.key} onPress={() => { setDayKey(d.key); setScheduledFor(null); }} style={[s.chip, day?.key === d.key && s.chipOn]}
                    accessibilityRole="radio" accessibilityState={{ selected: day?.key === d.key }}>
                    <T v="body" style={day?.key === d.key ? { color: theme.onColor } : undefined}>{d.label}</T>
                  </Pressable>
                ))}
              </HScroll>
              {/* Horários em 4 colunas iguais, ocupando a largura toda (antes sobrava um vão à direita) */}
              <View style={s.slots}>
                {Array.from({ length: Math.ceil((day?.slots.length ?? 0) / 4) }, (_, r) => day!.slots.slice(r * 4, r * 4 + 4)).map((row) => (
                  <View key={row[0].iso} style={s.slotRow}>
                    {[0, 1, 2, 3].map((k) => {
                      const x = row[k];
                      if (!x) return <View key={k} style={s.slot} />;
                      return (
                        <Pressable key={x.iso} onPress={() => setScheduledFor(x.iso)} style={[s.chip, s.slot, when === x.iso && s.chipOn]}
                          accessibilityRole="radio" accessibilityState={{ selected: when === x.iso }} accessibilityLabel={`${day!.label} às ${x.label}`}>
                          <T v="body" style={when === x.iso ? { color: theme.onColor } : undefined}>{x.label}</T>
                        </Pressable>
                      );
                    })}
                  </View>
                ))}
              </View>
              <T v="small">{when
                ? `${type === "entrega" ? "Entrega" : "Retirada"} ${scheduleText(when)}. A loja recebe o pedido perto da hora.`
                : "Escolha o dia e a hora. Dá para agendar com até 7 dias de antecedência."}</T>
            </>
          ))}
        </View>

        <View style={s.card}>
          <Section icon="wallet-outline" title="Como pagar" />
          {payOptions.map((o) => (
            <Pressable key={o.id} onPress={() => setPay(o.id)} style={[s.payOpt, pay === o.id && s.payOn]} accessibilityRole="radio"
              accessibilityState={{ selected: pay === o.id }} accessibilityLabel={o.name}>
              <View style={[s.payIcon, pay === o.id && { backgroundColor: theme.accent }]}><Icon name={o.icon} size={20} color={pay === o.id ? theme.onColor : theme.text} /></View>
              <View style={{ flex: 1 }}>
                <T v="title">{o.id === "na_entrega" && type === "retirada" ? "Pagar na retirada" : o.name}</T>
                <T v="small">{o.id === "na_entrega" && type === "retirada" ? "Dinheiro ou maquininha no balcão da loja" : o.info}</T>
              </View>
              <View style={[s.radio, pay === o.id && s.radioOn]} />
            </Pressable>
          ))}
          {pay === "na_entrega" && (
            <View style={{ gap: 8 }}>
              <View style={s.segment}>
                {deliveryMethods.map((m) => (
                  <Pressable key={m} onPress={() => setOnDelivery(m)} style={[s.segBtn, onDelivery === m && s.segOn]}>
                    <T v="body" style={onDelivery === m ? { color: theme.onColor } : undefined}>{m === "dinheiro_entrega" ? "Dinheiro" : "Maquininha"}</T>
                  </Pressable>
                ))}
              </View>
              {onDelivery === "dinheiro_entrega" && (
                <Field label="Troco para quanto? (deixe vazio se não precisar)" value={changeFor} onChange={setChangeFor}
                  placeholder="Ex.: 50,00" keyboard="numeric" />
              )}
              {onDelivery === "cartao_entrega" && cardKinds.length > 0 && (
                <View style={{ gap: 6 }}>
                  <T v="small">Como vai pagar na maquininha?</T>
                  <View style={s.segment} accessibilityRole="radiogroup">
                    {CARD_KINDS.filter(([k]) => cardKinds.includes(k)).map(([k, label]) => (
                      <Pressable key={k} onPress={() => setCardKind(k)} style={[s.segBtn, cardKind === k && s.segOn]} accessibilityRole="radio"
                        accessibilityState={{ selected: cardKind === k }} accessibilityLabel={label}>
                        <T v="body" style={cardKind === k ? { color: theme.onColor } : undefined}>{k === "pix" ? "Pix" : label}</T>
                      </Pressable>
                    ))}
                  </View>
                </View>
              )}
              {onDelivery === "cartao_entrega" && type === "entrega" && total > 0 ? <CardOnDeliveryAlert totalCents={total} /> : null}
            </View>
          )}
          {(needName || needCpf || needEmail) && (
            <View style={{ gap: 8 }}>
              <T v="small">{online
                ? "Para pagar online, precisamos do seu nome, CPF e e-mail (só na primeira vez)."
                : "Esta loja pede o CPF para fechar o pedido (só na primeira vez)."}</T>
              {needName && <Field label="Nome completo" value={name} onChange={setName} />}
              {needCpf && <Field label="CPF" value={cpf} onChange={(v) => setCpf(maskCPF(v))} keyboard="numeric" placeholder="000.000.000-00" />}
              {needEmail && <Field label="E-mail" value={email} onChange={setEmail} keyboard="email-address" placeholder="voce@exemplo.com" />}
              {needEmail && (
                <Pressable onPress={() => setEmailPromo(!emailPromo)} accessibilityRole="checkbox" accessibilityState={{ checked: emailPromo }}
                  accessibilityLabel="Quero receber promoções por e-mail" style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48 }}>
                  <Icon name={emailPromo ? "checkbox" : "square-outline"} size={24} color={emailPromo ? theme.accent : theme.muted} />
                  <T v="body" style={{ flex: 1 }}>Quero receber promoções por e-mail (opcional)</T>
                </Pressable>
              )}
            </View>
          )}
        </View>

        <View style={s.card}>
          {coupon && quote?.coupon?.code ? (
            <View style={s.row}>
              <Icon name="pricetag" color={theme.success} />
              <View style={{ flex: 1 }}>
                <T v="title">Cupom {quote.coupon.code} aplicado</T>
                <T v="small">Você economiza {formatBRL(quote.discount_cents)}</T>
              </View>
              <Pressable onPress={() => { setCoupon(null); setCouponText(""); }}><T v="accent">Trocar</T></Pressable>
            </View>
          ) : (
            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-end" }}>
                <Field label="Cupom" value={couponText} onChange={(v) => setCouponText(v.toUpperCase())} placeholder="Digite o código" style={{ flex: 1 }} />
                <Button secondary label="Aplicar" onPress={() => setCoupon(couponText.trim() || null)} style={{ minHeight: 46 }} />
              </View>
              {coupon && quote?.coupon_error ? <T v="accent">{quote.coupon_error}</T> : null}
              {myCoupons.length > 0 ? (
                <View style={{ gap: 6, marginTop: 4 }}>
                  <T v="small">Seus cupons</T>
                  {myCoupons.slice(0, 4).map((c) => (
                    <Pressable key={c.code} style={s.myCoupon} onPress={() => { setCouponText(c.code); setCoupon(c.code); }}
                      accessibilityRole="button" accessibilityLabel={`Usar o cupom ${c.title}`}>
                      <Icon name="gift-outline" color={theme.accent} size={20} />
                      <View style={{ flex: 1 }}>
                        <T v="title" style={{ fontSize: font.md }}>{c.title}</T>
                        <T v="small">
                          {c.min_order_cents ? `Pedido a partir de ${formatBRL(c.min_order_cents)}` : "Qualquer pedido"}
                          {c.valid_to ? ` · até ${new Date(c.valid_to).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" })}` : ""}
                        </T>
                      </View>
                      <T v="accent">Usar</T>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>
          )}
        </View>

        {quote && quote.cashback_balance_cents > 0 ? (
          <Pressable style={[s.card, s.row]} onPress={() => setUseCashback(!useCashback)} accessibilityRole="switch"
            accessibilityState={{ checked: useCashback }} accessibilityLabel="Usar meu saldo">
            <Icon name="wallet-outline" color={theme.success} />
            <View style={{ flex: 1 }}>
              <T v="title">Usar meu saldo de {formatBRL(quote.cashback_balance_cents)}</T>
              <T v="small">{quote.cashback_usable_cents > 0
                ? quote.cashback_usable_cents < quote.cashback_balance_cents
                  ? `Neste pedido dá para usar até ${formatBRL(quote.cashback_usable_cents)}. O resto fica para a próxima.`
                  : "Desconta direto do total."
                : quote.discount_cents > 0 ? "Com este cupom não dá para usar o saldo. Ele fica guardado." : "Neste pedido não dá para usar o saldo. Ele fica guardado."}</T>
            </View>
            <View style={[s.sw, useCashback && quote.cashback_usable_cents > 0 && s.swOn]}>
              <View style={[s.knob, useCashback && quote.cashback_usable_cents > 0 && { left: 21 }]} />
            </View>
          </Pressable>
        ) : null}

        {notesOpen || notes ? (
          <View style={s.card}>
            <Section icon="chatbubble-ellipses-outline" title="Observação para a loja" />
            <TextInput value={notes} onChangeText={setNotes} placeholder={type === "entrega" ? "Ex.: tocar a campainha" : "Ex.: chego em 20 minutos"} placeholderTextColor={theme.muted}
              maxLength={280} multiline autoFocus={notesOpen && !notes} style={s.notes} accessibilityLabel="Observação para a loja" />
          </View>
        ) : (
          <Pressable onPress={() => setNotesOpen(true)} accessibilityRole="button" style={[s.card, s.row, { minHeight: 56 }]}>
            <Icon name="chatbubble-ellipses-outline" color={theme.accent} />
            <T v="title" style={{ flex: 1 }}>Adicionar observação para a loja</T>
            <Icon name="chevron-forward" size={18} color={theme.muted} />
          </Pressable>
        )}

        <View style={s.card}>
          <Section icon="receipt-outline" title="Resumo" />
          <Line label="Produtos" value={formatBRL(quote?.subtotal_cents ?? 0)} />
          {type === "entrega" && (
            <Line label={`Entrega${quote?.neighborhood ? ` (${quote.neighborhood})` : ""}`}
              value={quote?.free_by_store ? "Grátis" : formatBRL(quote?.delivery_fee_cents ?? 0)} />
          )}
          {type === "entrega" && surcharge > 0 && !quote?.free_by_store ? (
            <T v="small">A entrega inclui {formatBRL(surcharge)} de acréscimo deste horário.</T>
          ) : null}
          {quote && quote.discount_cents > 0 && <Line label="Cupom" value={`− ${formatBRL(quote.discount_cents)}`} green />}
          {quote && quote.cashback_used_cents > 0 && <Line label="Saldo da carteira" value={`− ${formatBRL(quote.cashback_used_cents)}`} green />}
          <View style={[s.lineRow, s.totalRow]}><T v="h2">Total</T><T v="h2" style={{ fontSize: font.x2 }}>{formatBRL(total)}</T></View>
        </View>
      </ScrollView>

      <SafeAreaView edges={["bottom"]} style={s.footer}>
        {problems.map((p) => <T key={p} v="accent">{p}</T>)}
        {!scheduling && canSchedule && problems.includes("A loja está fechada agora") ? (
          <Pressable onPress={() => setScheduling(true)} accessibilityRole="button"><T v="accent">Agendar para quando a loja abrir</T></Pressable>
        ) : null}
        {error ? <T v="accent">{error}</T> : null}
        {quote && quote.cashback_earn_cents > 0 ? (
          <T v="small" style={{ textAlign: "center", color: theme.success }}>+ {formatBRL(quote.cashback_earn_cents)} de cashback neste pedido</T>
        ) : null}
        {quote ? (
          <View style={s.lineRow} accessibilityLabel={`Total ${formatBRL(total)}`}>
            <T v="small" lines={2} style={{ flex: 1, paddingRight: 8 }}>
              {type === "entrega"
                ? `Produtos ${formatBRL(quote.subtotal_cents)} + entrega ${quote.free_by_store ? "grátis" : formatBRL(quote.delivery_fee_cents)}`
                : `Produtos ${formatBRL(quote.subtotal_cents)} · retirada na loja`}
              {quote.discount_cents + quote.cashback_used_cents > 0 ? ` − ${formatBRL(quote.discount_cents + quote.cashback_used_cents)} ${quote.discount_cents > 0 ? "de desconto" : "do seu saldo"}` : ""}
            </T>
            <T v="title">Total {formatBRL(total)}</T>
          </View>
        ) : null}
        <Button label={buttonLabel} onPress={askPlace} busy={busy} disabled={!quote || missingTime || problems.length > 0} />
        {pay === "pix_online" ? null : <T v="small" style={{ textAlign: "center" }}>{type === "retirada" ? PAYMENT_METHOD_LABEL[method].replace("na entrega", "na retirada") : PAYMENT_METHOD_LABEL[method]}</T>}
      </SafeAreaView>
      {address && type === "entrega" ? (
        <ConfirmPlace address={address} visible={confirming} scheduled={Boolean(when)} me={me} onAskMe={() => void askMe()}
          onConfirm={() => void submit()} onClose={() => setConfirming(false)} />
      ) : null}
    </SafeAreaView>
  );
}

function Line({ label, value, green }: { label: string; value: string; green?: boolean }) {
  return (
    <View style={s.lineRow}>
      <T v="muted">{label}</T>
      <T v="body" style={green ? { color: theme.success } : undefined}>{value}</T>
    </View>
  );
}

function Header({ storeName }: { storeName?: string }) {
  return (
    <ScreenHeader title="Pagamento" subtitle={storeName} fallback="/sacola" />
  );
}

const s = StyleSheet.create({
  myCoupon: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: radius.md, borderWidth: 1, borderColor: theme.tintLine, backgroundColor: theme.tint, padding: 10, minHeight: 52 },
  screen: { flex: 1, backgroundColor: theme.background },
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 16, gap: 12, borderWidth: 1, borderColor: theme.line },
  secIcon: { width: 30, height: 30, borderRadius: radius.sm, backgroundColor: theme.tint, alignItems: "center", justifyContent: "center" },
  payOpt: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: radius.lg, borderWidth: 1.5, borderColor: theme.line },
  payOn: { borderColor: theme.accent, backgroundColor: theme.tint },
  payIcon: { width: 42, height: 42, borderRadius: radius.md, backgroundColor: theme.soft, alignItems: "center", justifyContent: "center" },
  totalRow: { paddingTop: 12, marginTop: 2, borderTopWidth: 1, borderTopColor: theme.line },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 4 },
  radio: { width: 20, height: 20, borderRadius: radius.pill, borderWidth: 2, borderColor: theme.control },
  radioOn: { borderWidth: 7, borderColor: theme.accent },
  segment: { flexDirection: "row", backgroundColor: theme.soft, borderRadius: radius.pill, padding: 4, gap: 4 },
  segBtn: { flex: 1, alignItems: "center", paddingVertical: 11, borderRadius: radius.pill },
  segOn: { backgroundColor: theme.accent },
  chip: { minHeight: 44, minWidth: 64, paddingHorizontal: 14, alignItems: "center", justifyContent: "center", borderRadius: radius.pill, backgroundColor: theme.soft },
  chipOn: { backgroundColor: theme.accent },
  slots: { gap: 8 },
  slotRow: { flexDirection: "row", gap: 8 },
  slot: { flex: 1, minWidth: 0, paddingHorizontal: 0 },
  notes: { backgroundColor: theme.soft, borderRadius: radius.md, padding: 12, minHeight: 64, fontFamily: fonts.regular, fontSize: font.md, color: theme.text, textAlignVertical: "top" },
  sw: { width: 44, height: 26, borderRadius: radius.pill, backgroundColor: theme.control },
  swOn: { backgroundColor: theme.accent },
  knob: { position: "absolute", top: 3, left: 3, width: 20, height: 20, borderRadius: radius.pill, backgroundColor: theme.onColor },
  lineRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  footer: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: theme.surface, padding: 16, gap: 6, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
    shadowColor: theme.shadow, shadowOpacity: 0.08, shadowRadius: 16, shadowOffset: { width: 0, height: -4 }, elevation: 8 },
});

export default function Checkout() {
  return <RequireLogin next="/checkout"><CheckoutScreen /></RequireLogin>;
}
