// Carteira do cliente: saldo de cashback, indique e ganhe, meus cupons e preferências de aviso.
import { BRAND_NAME, formatBRL } from "@app/shared";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { EmailConsent } from "../components/email-consent";
import { Button, Field, Icon, Loading, LoginPrompt, T, ScreenHeader } from "../components/ui";
import { useSession } from "../lib/session";
import { COPIED_TEXT, shareText } from "../lib/share";
import { supabase } from "../lib/supabase";
import { theme, font, radius, decor } from "../theme";
import { LoyaltyProgress } from "../components/loyalty-progress";

type Entry = { kind: string; amount_cents: number; at: string; order_number: number | null };
type WalletCoupon = { code: string; title: string | null; type: string; value: number; min_order_cents: number | null; valid_to: string | null; store_name: string | null; personal: boolean };
type Wallet = {
  balance_cents: number; entries: Entry[]; coupons: WalletCoupon[]; marketing_consent: boolean; birth_date: string | null;
  referral: { code: string; reward_cents: number; friend_cents: number; friends: number; friends_ordered: number; can_use_code: boolean };
};

const KIND: Record<string, string> = {
  cashback: "Cashback do pedido", cashback_usado: "Usado no pedido", cashback_devolvido: "Devolvido (pedido cancelado)",
  indicacao: "Amigo fez o 1º pedido", indicacao_boas_vindas: "Boas-vindas da indicação",
};
const couponText = (c: WalletCoupon) =>
  c.type === "valor" ? `${formatBRL(c.value)} de desconto` : c.type === "percentual" ? `${(c.value / 100).toLocaleString("pt-BR")}% de desconto` : "Entrega grátis";
const ddmm = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
const toBr = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");

/** Carteira: abre como tela própria ou dentro da aba Fidelidade (tab). */
export default function Carteira({ tab = false }: { tab?: boolean }) {
  const { session } = useSession();
  const [w, setW] = useState<Wallet | null>(null);
  const [code, setCode] = useState("");
  const [birth, setBirth] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [copied, setCopied] = useState(false);
  const load = useCallback(() => {
    if (!session) return;
    void supabase.rpc("my_wallet").then(({ data }) => setW(data as unknown as Wallet));
  }, [session]);
  useFocusEffect(load);

  if (!session) {
    return (
      <SafeAreaView style={s.screen}>
        {tab ? null : <Header />}
        <View style={{ padding: 16 }}>
          <LoginPrompt icon="wallet-outline" title="Seu saldo e seus cupons" text="Entre com seu celular para ver o saldo, os cupons e os seus prêmios." next={tab ? "/fidelidade" : "/carteira"} />
        </View>
      </SafeAreaView>
    );
  }
  if (!w) return <Loading />;

  const useCode = async () => {
    setBusy(true); setError(null); setMsg(null);
    const { data, error: err } = await supabase.rpc("apply_referral", { code: code.trim() });
    setBusy(false);
    if (err) { setError(err.message); return; }
    const r = data as unknown as { bonus_cents: number; friend: string };
    setMsg(`Pronto! Você ganha ${formatBRL(r.bonus_cents)} de saldo assim que seu primeiro pedido for entregue, por indicação de ${r.friend}.`);
    setCode("");
    load();
  };
  const share = async () => setCopied((await shareText(
    `Peça no ${BRAND_NAME} com o meu código ${w.referral.code} e ganhe ${formatBRL(w.referral.friend_cents)} de saldo depois do primeiro pedido!`,
  )) === "copiado");
  const setConsent = async (v: boolean) => {
    setW({ ...w, marketing_consent: v });
    await supabase.from("profiles").update({ marketing_consent: v }).eq("id", session.user.id);
  };
  const birthText = birth ?? toBr(w.birth_date);
  const saveBirth = async () => {
    const m = birthText.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    const iso = m ? `${m[3]}-${m[2]}-${m[1]}` : null;
    if (!iso || Number.isNaN(Date.parse(iso)) || Number(m![3]) < 1900) { setError("Data inválida. Use dia/mês/ano, por exemplo 25/03/1990."); return; }
    setError(null);
    const { error: err } = await supabase.from("profiles").update({ birth_date: iso }).eq("id", session.user.id);
    if (err) setError("Não deu para salvar agora. Tente de novo.");
    else { setMsg("Aniversário salvo. Vem surpresa no dia!"); setBirth(null); load(); }
  };

  return (
    <SafeAreaView style={s.screen} edges={tab ? ["top"] : undefined}>
      {tab ? <View style={{ paddingHorizontal: 16, paddingTop: 12 }}><T v="h1">Fidelidade</T></View> : <Header />}
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <View style={s.balance}>
          <View style={[s.bubble, { width: 160, height: 160, right: -40, top: -50 }]} />
          <View style={[s.bubble, { width: 90, height: 90, right: 60, bottom: -40 }]} />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View style={s.balanceIcon}><Icon name="wallet" size={18} color={theme.successDeep} /></View>
            <T v="title" style={{ color: decor.lime, fontSize: font.sm }}>Saldo para usar nos pedidos</T>
          </View>
          <CountUp cents={w.balance_cents} />
          <T v="small" style={{ color: theme.onColor, opacity: 0.85 }}>Lojas com cashback devolvem parte do que você gasta. Na hora de pagar, é só marcar &quot;Usar meu saldo&quot;.</T>
        </View>

        {msg ? <T v="title" style={{ color: theme.success }}>{msg}</T> : null}
        {error ? <T v="accent">{error}</T> : null}

        <LoyaltyProgress />

        <View style={s.card}>
          <View style={s.row}>
            <Icon name="gift-outline" color={theme.accent} />
            <T v="h2" style={{ flex: 1 }}>Indique e ganhe</T>
          </View>
          <T v="muted">Quando o primeiro pedido do seu amigo for entregue, ele ganha {formatBRL(w.referral.friend_cents)} de saldo e você ganha {formatBRL(w.referral.reward_cents)}.</T>
          <View style={s.codeBox}>
            <View style={{ flex: 1 }}>
              <T v="small">Seu código</T>
              <T v="h2" style={{ letterSpacing: 1 }}>{w.referral.code}</T>
            </View>
            <Button label="Compartilhar" onPress={() => void share()} style={{ minHeight: 44 }} />
          </View>
          {copied ? <T v="small" style={{ color: theme.success }}>{COPIED_TEXT}</T> : null}
          {w.referral.friends > 0 ? (
            <T v="small">{w.referral.friends} {w.referral.friends === 1 ? "amigo entrou" : "amigos entraram"} com seu código · {w.referral.friends_ordered} já {w.referral.friends_ordered === 1 ? "pediu" : "pediram"}</T>
          ) : null}
          {w.referral.can_use_code ? (
            <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-end" }}>
              <Field label="Ganhou um código de um amigo?" value={code} onChange={(v) => setCode(v.toUpperCase())} placeholder="Ex.: MARIA123" style={{ flex: 1 }} />
              <Button secondary label="Usar" onPress={useCode} busy={busy} disabled={code.trim().length < 3} style={{ minHeight: 46 }} />
            </View>
          ) : null}
        </View>

        <View style={s.card}>
          <T v="h2">Meus cupons</T>
          {w.coupons.length === 0 ? <T v="muted">Nenhum cupom agora. Fique de olho nos avisos!</T> : null}
          {w.coupons.map((c) => (
            <View key={c.code} style={s.coupon}>
              <Icon name="pricetag" color={theme.accent} />
              <View style={{ flex: 1 }}>
                <T v="title">{c.title ?? couponText(c)}</T>
                <T v="small">{[c.title && c.title !== couponText(c) ? couponText(c) : null, c.min_order_cents ? `pedido a partir de ${formatBRL(c.min_order_cents)}` : null,
                  c.store_name ? `só na ${c.store_name}` : null, c.valid_to ? `até ${ddmm(c.valid_to)}` : null].filter(Boolean).join(" · ")}</T>
              </View>
              <View style={s.codeTag}><T v="title" style={{ fontSize: font.sm }}>{c.code}</T></View>
            </View>
          ))}
          {w.coupons.length ? <T v="small">Digite o código no campo &quot;Cupom&quot; na hora de pagar.</T> : null}
        </View>

        {w.entries.length ? (
          <View style={s.card}>
            <T v="h2">Movimentos</T>
            {w.entries.map((e, i) => (
              <View key={i} style={s.entry}>
                <View style={{ flex: 1 }}>
                  <T>{KIND[e.kind] ?? e.kind}{e.order_number ? ` · #${e.order_number}` : ""}</T>
                  <T v="small">{ddmm(e.at)}</T>
                </View>
                <T v="title" style={{ color: e.amount_cents > 0 ? theme.success : theme.text }}>
                  {e.amount_cents > 0 ? "+ " : "− "}{formatBRL(Math.abs(e.amount_cents))}
                </T>
              </View>
            ))}
          </View>
        ) : null}

        <View style={s.card}>
          <T v="h2">Avisos e novidades</T>
          <Pressable style={s.row} onPress={() => setConsent(!w.marketing_consent)} accessibilityRole="switch"
            accessibilityState={{ checked: w.marketing_consent }} accessibilityLabel="Receber promoções">
            <View style={{ flex: 1 }}>
              <T v="title">Receber promoções e cupons</T>
              <T v="small">Por notificação e WhatsApp. Você pode desligar quando quiser.</T>
            </View>
            <View style={[s.sw, w.marketing_consent && s.swOn]}><View style={[s.knob, w.marketing_consent && { left: 21 }]} /></View>
          </Pressable>
          {session ? <EmailConsent profileId={session.user.id} /> : null}
          <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-end" }}>
            <Field label="Seu aniversário (tem presente no dia)" value={birthText} keyboard="numeric" maxLength={10} placeholder="dd/mm/aaaa"
              onChange={(v) => {
                const d = v.replace(/\D/g, "").slice(0, 8);
                setBirth(d.length > 4 ? `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}` : d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d);
              }} style={{ flex: 1 }} />
            <Button secondary label="Salvar" onPress={saveBirth} disabled={birth === null} style={{ minHeight: 46 }} />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Header() {
  return (
    <ScreenHeader title="Carteira" />
  );
}

/** Saldo que "conta" de zero até o valor quando a tela abre. */
function CountUp({ cents }: { cents: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    let frame = 0;
    const start = Date.now();
    const tick = () => {
      const t = Math.min(1, (Date.now() - start) / 900);
      setShown(Math.round(cents * (1 - Math.pow(1 - t, 3))));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [cents]);
  return <T v="h1" style={{ color: theme.onColor, fontSize: font.x4, marginTop: 4, fontVariant: ["tabular-nums"] }}>{formatBRL(shown)}</T>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  balance: { backgroundColor: theme.successDeep, borderRadius: radius.xl, padding: 20, gap: 4, overflow: "hidden" },
  bubble: { position: "absolute", borderRadius: radius.pill, backgroundColor: "rgba(255,255,255,0.08)" },
  balanceIcon: { width: 32, height: 32, borderRadius: radius.sm, backgroundColor: decor.lime, alignItems: "center", justifyContent: "center" },
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 16, gap: 10, borderWidth: 1, borderColor: theme.line },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  codeBox: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: theme.tint, borderRadius: radius.md, padding: 12, borderWidth: 1, borderColor: theme.tintLine, borderStyle: "dashed" },
  coupon: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 },
  codeTag: { borderWidth: 1, borderColor: theme.border, borderStyle: "dashed", borderRadius: radius.sm, paddingHorizontal: 8, paddingVertical: 4 },
  entry: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 2 },
  sw: { width: 44, height: 26, borderRadius: radius.pill, backgroundColor: theme.control },
  swOn: { backgroundColor: theme.accent },
  knob: { position: "absolute", top: 3, left: 3, width: 20, height: 20, borderRadius: radius.pill, backgroundColor: theme.onColor },
});
