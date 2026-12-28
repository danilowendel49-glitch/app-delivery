// Avaliação do pedido entregue e, junto dela, a gorjeta por Pix direto na chave do entregador.
// O dinheiro da gorjeta não passa pelo app: o cliente copia o código e paga no banco dele.
import { TIP_MAX_CENTS, TIP_MIN_CENTS, TIP_SUGGESTIONS, formatBRL, parseBRL, tipAmountOk, tipPixCode, type TipInfo } from "@app/shared";
import * as Clipboard from "expo-clipboard";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { supabase } from "../lib/supabase";
import { theme, radius } from "../theme";
import { Button, Icon, T } from "./ui";

type Review = { store_rating: number | null; partner_rating: number | null; comment: string | null };

export function OrderReview({ orderId, storeName, delivery }: { orderId: string; storeName: string; delivery: boolean }) {
  const [review, setReview] = useState<Review | null | undefined>(undefined);
  const [tip, setTip] = useState<TipInfo | null>(null);
  const [store, setStore] = useState(0);
  const [partner, setPartner] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    supabase.from("reviews").select("store_rating, partner_rating, comment").eq("order_id", orderId).maybeSingle()
      .then(({ data }) => setReview((data as Review | null) ?? null));
    if (delivery) supabase.rpc("order_tip_info", { order_id: orderId }).then(({ data }) => setTip((data as TipInfo | null) ?? null));
  }, [orderId, delivery]);
  useEffect(load, [load]);

  const send = async () => {
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.rpc("review_order", {
      order_id: orderId, store_rating: store, partner_rating: delivery && partner ? partner : undefined, comment: comment.trim() || undefined,
    });
    setBusy(false);
    if (e) return setError(e.message);
    load();
  };

  if (review === undefined) return null;
  return (
    <>
      <View style={s.box}>
        {review ? (
          <>
            <T v="title">Sua avaliação</T>
            <Stars label={storeName} value={review.store_rating ?? 0} />
            {review.partner_rating ? <Stars label="Entregador" value={review.partner_rating} /> : null}
            {review.comment ? <T v="muted">“{review.comment}”</T> : null}
            <T v="small">Obrigado por avaliar.</T>
          </>
        ) : (
          <>
            <T v="title">Avalie seu pedido</T>
            <Stars label={storeName} value={store} onChange={setStore} />
            {delivery ? <Stars label="Entregador" value={partner} onChange={setPartner} /> : null}
            <TextInput value={comment} onChangeText={setComment} maxLength={500} multiline accessibilityLabel="Comentário"
              placeholder="Quer contar como foi? (opcional)" placeholderTextColor={theme.muted} style={s.input} />
            {error ? <T v="accent">{error}</T> : null}
            <Button label="Enviar avaliação" busy={busy} disabled={!store} onPress={() => void send()} />
          </>
        )}
      </View>
      {tip && (tip.available || tip.tipped_cents) ? <Tip tip={tip} onDone={load} onDeclare={(c) => supabase.rpc("order_tip_declare", { order_id: orderId, amount_cents: c })} /> : null}
    </>
  );
}

function Stars({ label, value, onChange }: { label: string; value: number; onChange?: (n: number) => void }) {
  return (
    <View style={s.starsRow} accessibilityRole={onChange ? "radiogroup" : undefined} accessibilityLabel={onChange ? `Nota para ${label}` : `${label}: ${value} de 5 estrelas`}>
      <T v="body" style={{ flex: 1 }} lines={1}>{label}</T>
      <View style={{ flexDirection: "row" }}>
        {[1, 2, 3, 4, 5].map((n) => onChange ? (
          <Pressable key={n} onPress={() => onChange(n)} accessibilityRole="radio" accessibilityState={{ selected: value === n }}
            accessibilityLabel={`${n} ${n === 1 ? "estrela" : "estrelas"} para ${label}`} style={s.star}>
            <Icon name={n <= value ? "star" : "star-outline"} size={26} color={n <= value ? theme.warn : theme.muted} />
          </Pressable>
        ) : (
          <Icon key={n} name={n <= value ? "star" : "star-outline"} size={18} color={n <= value ? theme.warn : theme.muted} />
        ))}
      </View>
    </View>
  );
}

/** Gorjeta por Pix direto. Serve ao pedido e à corrida de mototáxi (quem chama diz como gravar o aviso). */
export function Tip({ tip, onDone, onDeclare, who = "o entregador" }: {
  tip: TipInfo; onDone: () => void; onDeclare: (cents: number) => PromiseLike<{ error: { message: string } | null }>; who?: string;
}) {
  const [cents, setCents] = useState(0);
  const [other, setOther] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = tip.partner_name ?? who;

  if (tip.tipped_cents) {
    return (
      <View style={s.box}>
        <T v="title">Gorjeta</T>
        <T v="body">Você avisou que enviou {formatBRL(tip.tipped_cents)} para {name}. Obrigado pelo carinho!</T>
      </View>
    );
  }

  const pick = (c: number) => { setOther(null); setCents(c); setCopied(false); setError(null); };
  const typeOther = (v: string) => {
    setOther(v);
    setCopied(false);
    let c = 0;
    try { c = parseBRL(v); } catch { c = 0; }
    setCents(c);
  };
  const valid = tipAmountOk(cents);
  const code = valid && tip.pix_key ? tipPixCode({ key: tip.pix_key, amountCents: cents, name, city: tip.city ?? "" }) : null;

  const copy = async () => {
    if (!code) return;
    await Clipboard.setStringAsync(code);
    setCopied(true);
  };
  const done = async () => {
    setBusy(true);
    setError(null);
    const { error: e } = await onDeclare(cents);
    setBusy(false);
    if (e) return setError(e.message);
    onDone();
  };

  return (
    <View style={s.box}>
      <T v="title">Quer dar uma gorjeta para {name}?</T>
      <T v="muted">É opcional. Você paga por Pix e o valor cai inteiro, direto na conta de {name}.</T>
      <View style={s.chips}>
        {TIP_SUGGESTIONS.map((c) => (
          <Pressable key={c} onPress={() => pick(c)} accessibilityRole="radio" accessibilityState={{ selected: other === null && cents === c }}
            accessibilityLabel={`Gorjeta de ${formatBRL(c)}`} style={[s.chip, other === null && cents === c && s.chipOn]}>
            <T v="body">{formatBRL(c)}</T>
          </Pressable>
        ))}
        <Pressable onPress={() => typeOther("")} accessibilityRole="radio" accessibilityState={{ selected: other !== null }}
          accessibilityLabel="Outro valor de gorjeta" style={[s.chip, other !== null && s.chipOn]}>
          <T v="body">Outro valor</T>
        </Pressable>
      </View>
      {other !== null ? (
        <>
          <TextInput value={other} onChangeText={typeOther} keyboardType="decimal-pad" maxLength={8} accessibilityLabel="Valor da gorjeta em reais"
            placeholder="Ex.: 7,50" placeholderTextColor={theme.muted} style={[s.input, { minHeight: 48 }]} />
          {other.trim() && !valid ? <T v="accent">A gorjeta vai de {formatBRL(TIP_MIN_CENTS)} a {formatBRL(TIP_MAX_CENTS)}.</T> : null}
        </>
      ) : null}
      {code ? (
        <>
          <T v="small">1. Copie o código. 2. Abra o app do seu banco e escolha Pix copia e cola. 3. Confira o nome e o valor de {formatBRL(cents)} antes de pagar.</T>
          <Button label={copied ? "Código copiado" : `Copiar código Pix de ${formatBRL(cents)}`} onPress={() => void copy()} />
          {error ? <T v="accent">{error}</T> : null}
          {copied ? <Button secondary label="Já enviei a gorjeta" busy={busy} onPress={() => void done()} /> : null}
        </>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  box: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 16, gap: 10 },
  starsRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  star: { width: 40, height: 48, alignItems: "center", justifyContent: "center" },
  input: { borderRadius: radius.md, borderWidth: 1, borderColor: theme.border, padding: 12, minHeight: 72, color: theme.text, textAlignVertical: "top" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderRadius: radius.md, borderWidth: 1, borderColor: theme.border, paddingHorizontal: 14, minHeight: 48, justifyContent: "center" },
  chipOn: { borderColor: theme.accent, borderWidth: 2 },
});
