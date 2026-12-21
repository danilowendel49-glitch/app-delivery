// Lançar pedido pelo celular da loja (cliente ligou, chamou no WhatsApp ou pediu no balcão).
// Mesma função do painel (launch_order): o pedido entra direto em preparo e, se for entrega,
// vai para os entregadores do app (ou para o motoboy da loja, se ela usa motoboy próprio).
import { formatBRL, normalizePhoneBR, parseBRL } from "@app/shared";
import { Redirect, router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Chip, ErrorText, Icon, Loading, T } from "../components/ui";
import { friendly } from "../lib/errors";
import { printStoreOrder } from "../lib/receipt";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";

type Hood = { id: string; name: string; delivery_fee_cents: number };
const PAYS = [
  { id: "dinheiro_entrega", label: "Dinheiro" },
  { id: "cartao_entrega", label: "Maquininha" },
  { id: "pix_loja", label: "Pix já pago à loja" },
] as const;

/** "12,50" → 1250; vazio ou inválido → null */
const cents = (v: string) => { try { return v.trim() ? parseBRL(v) : null; } catch { return null; } };

export default function StoreLaunch() {
  const { store } = useStore();
  const [hoods, setHoods] = useState<Hood[]>([]);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [type, setType] = useState<"entrega" | "retirada">("entrega");
  const [hood, setHood] = useState<string | null>(null);
  const [street, setStreet] = useState("");
  const [number, setNumber] = useState("");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [value, setValue] = useState("");
  const [pay, setPay] = useState<(typeof PAYS)[number]["id"]>("dinheiro_entrega");
  const [change, setChange] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cityId = store?.city_id ?? null;
  useEffect(() => {
    if (!cityId) return;
    let active = true;
    supabase.rpc("city_neighborhoods", { city: cityId }).then(({ data }) => { if (active) setHoods((data as unknown as Hood[]) ?? []); });
    return () => { active = false; };
  }, [cityId]);

  if (store === null) return <Redirect href="/" />;
  if (!store) return <Loading />;
  if (!store.canOrders) {
    return (
      <SafeAreaView style={s.screen}><View style={s.content}><T v="h2">Tela não liberada</T>
        <T v="muted">Peça ao dono da loja para liberar os Pedidos para você em Equipe.</T>
        <Button label="Voltar" kind="secondary" onPress={() => router.back()} /></View></SafeAreaView>
    );
  }

  const chosen = hoods.find((h) => h.id === hood);
  const subtotal = cents(value);
  const fee = type === "entrega" ? chosen?.delivery_fee_cents ?? 0 : 0;
  const total = (subtotal ?? 0) + fee;
  const changeFor = pay === "dinheiro_entrega" ? cents(change) : null;
  const phoneOk = normalizePhoneBR(phone) !== null;
  const ready = phoneOk && (subtotal ?? 0) > 0 && notes.trim().length > 0 && (type === "retirada" || (!!hood && street.trim().length > 0));

  const submit = async () => {
    setBusy(true);
    setError(null);
    const { data, error: e } = await supabase.rpc("launch_order", {
      store: store.id, phone, full_name: name, type,
      neighborhood: type === "entrega" ? hood ?? undefined : undefined,
      street: type === "entrega" ? street : undefined, number: number || undefined, reference: reference || undefined,
      subtotal_cents: subtotal ?? 0, payment_method: pay, change_for_cents: changeFor ?? undefined,
      notes, confirmed: true,
    });
    setBusy(false);
    if (e) { setError(friendly(e)); return; }
    const r = data as unknown as { order_id: string; number: number };
    // Igual ao aceite: sai na impressora deste celular se a loja ligou "imprimir sozinho"
    void printStoreOrder(r.order_id, store.name, { onlyAuto: true }).catch(() => {});
    router.replace({ pathname: "/pedido-loja/[id]", params: { id: r.order_id } });
  };

  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <View style={s.top}>
          <Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={() => (router.canGoBack() ? router.back() : router.replace("/loja"))} style={s.back}>
            <Icon name="chevron-back" />
          </Pressable>
          <View style={{ flex: 1 }}>
            <T v="h1">Lançar pedido</T>
            <T v="muted">Cliente ligou, chamou no WhatsApp ou pediu no balcão</T>
          </View>
        </View>

        <Card style={{ gap: 10 }}>
          <Field label="Telefone do cliente" value={phone} onChange={setPhone} placeholder="(62) 99999-0000" keyboard="phone-pad" />
          {phone && !phoneOk ? <T v="small" style={{ color: theme.danger }}>Use DDD + número</T> : null}
          <Field label="Nome do cliente" value={name} onChange={setName} placeholder="Como ele se chama" />
        </Card>

        <View style={s.row}>
          {(["entrega", "retirada"] as const).map((t) => (
            <Pressable key={t} accessibilityRole="button" accessibilityState={{ selected: type === t }} onPress={() => setType(t)}>
              <Chip label={t === "entrega" ? "Entrega" : "Retirada no balcão"} tone={type === t ? "accent" : "neutral"} />
            </Pressable>
          ))}
        </View>

        {type === "entrega" ? (
          <Card style={{ gap: 10 }}>
            <T v="small">Bairro (a taxa vem sozinha)</T>
            <View style={s.row}>
              {hoods.map((h) => (
                <Pressable key={h.id} accessibilityRole="button" accessibilityState={{ selected: hood === h.id }} onPress={() => setHood(h.id)}>
                  <Chip label={`${h.name} · ${formatBRL(h.delivery_fee_cents)}`} tone={hood === h.id ? "accent" : "neutral"} />
                </Pressable>
              ))}
            </View>
            <Field label="Rua" value={street} onChange={setStreet} />
            <View style={s.row2}>
              <View style={{ flex: 1 }}><Field label="Número" value={number} onChange={setNumber} keyboard="numbers-and-punctuation" /></View>
              <View style={{ flex: 2 }}><Field label="Referência" value={reference} onChange={setReference} placeholder="Ex.: portão azul" /></View>
            </View>
          </Card>
        ) : null}

        <Card style={{ gap: 10 }}>
          <Field label="O que o cliente pediu (vai na comanda)" value={notes} onChange={setNotes} placeholder="Ex.: 2 X-Tudo, 1 Coca 2 L, sem cebola" multiline />
          <Field label="Valor do pedido, sem a entrega (R$)" value={value} onChange={setValue} placeholder="0,00" keyboard="decimal-pad" />
          <T v="small">Pagamento</T>
          <View style={s.row}>
            {PAYS.map((p) => (
              <Pressable key={p.id} accessibilityRole="button" accessibilityState={{ selected: pay === p.id }} onPress={() => setPay(p.id)}>
                <Chip label={p.label} tone={pay === p.id ? "accent" : "neutral"} />
              </Pressable>
            ))}
          </View>
          {pay === "dinheiro_entrega" ? <Field label="Troco para (opcional, R$)" value={change} onChange={setChange} placeholder="Sem troco" keyboard="decimal-pad" /> : null}
          <View style={s.total}>
            <T v="title" style={{ flex: 1 }}>Total{type === "entrega" ? ` (entrega ${formatBRL(fee)})` : ""}</T>
            <T v="h2">{formatBRL(total)}</T>
          </View>
        </Card>

        <T v="small">O pedido entra direto em preparo{type === "entrega" ? " e é oferecido aos entregadores quando ficar pronto" : ""}.</T>
        <ErrorText>{error}</ErrorText>
        <Button label={`Lançar pedido · ${formatBRL(total)}`} busy={busy} disabled={!ready} onPress={submit} />
      </ScrollView>
    </SafeAreaView>
  );
}

function Field({ label, value, onChange, placeholder, keyboard, multiline }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string;
  keyboard?: "phone-pad" | "decimal-pad" | "numbers-and-punctuation"; multiline?: boolean;
}) {
  return (
    <View style={{ gap: 6 }}>
      <T v="small">{label}</T>
      <TextInput style={[s.input, multiline && { minHeight: 80, textAlignVertical: "top", paddingTop: 12 }]} value={value} onChangeText={onChange}
        placeholder={placeholder} placeholderTextColor={theme.muted} keyboardType={keyboard} multiline={multiline} accessibilityLabel={label} />
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  top: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 8 },
  back: { width: 44, height: 44, borderRadius: 22, backgroundColor: theme.surface, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  row2: { flexDirection: "row", gap: 10 },
  input: { backgroundColor: theme.surface2, color: theme.text, borderRadius: 12, paddingHorizontal: 12, minHeight: 48, fontFamily: "PlusJakartaSans_400Regular", fontSize: 15 },
  total: { flexDirection: "row", alignItems: "center", borderTopWidth: 1, borderTopColor: theme.line, paddingTop: 10 },
});
