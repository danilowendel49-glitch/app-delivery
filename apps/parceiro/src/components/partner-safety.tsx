// Segurança do entregador: aviso do limite de dinheiro na mão e botão SOS.
import { formatBRL } from "@app/shared";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { friendly } from "../lib/errors";
import { supabase } from "../lib/supabase";
import { theme, font, radius } from "../theme";
import { Button, ErrorText, Icon, T } from "./ui";

type Cash = { cash_cents: number; limit_cents: number; blocked: boolean; near: boolean; left_cents?: number | null };

/** Aparece quando o dinheiro recebido chega perto do limite da cidade ou passa dele. */
export function CashBanner() {
  const [cash, setCash] = useState<Cash | null>(null);
  useFocusEffect(useCallback(() => {
    let active = true;
    const load = () => supabase.rpc("partner_cash_status").then(({ data }) => { if (active && data) setCash(data as unknown as Cash); });
    void load();
    // Confere de novo a cada minuto: o valor sobe a cada entrega em dinheiro
    const t = setInterval(() => void load(), 60_000);
    return () => { active = false; clearInterval(t); };
  }, []));
  if (!cash || (!cash.blocked && !cash.near)) return null;
  return (
    <View style={[s.box, { borderColor: cash.blocked ? theme.danger : theme.gold }]} accessibilityRole="alert">
      <Icon name="cash-outline" size={20} color={cash.blocked ? theme.danger : theme.gold} />
      <View style={{ flex: 1, gap: 2 }}>
        <T v="title" style={{ fontSize: font.md }}>
          {cash.blocked ? "Limite de dinheiro na mão atingido" : "Você está perto do limite de dinheiro na mão"}
        </T>
        <T v="small">
          Você está com {formatBRL(cash.cash_cents)} recebidos em dinheiro. O limite é {formatBRL(cash.limit_cents)}.{" "}
          {cash.blocked
            ? "Pedidos pagos em dinheiro param de chegar até você acertar com a central. Pix, cartão e maquininha continuam."
            : `Faltam ${formatBRL(cash.left_cents ?? Math.max(0, cash.limit_cents - cash.cash_cents))}. Acerte com a central para não parar de receber pedidos em dinheiro.`}
        </T>
      </View>
    </View>
  );
}

/** SOS: dois toques. Avisa a central com a última localização e pede que passem as entregas adiante. */
export function SosButton() {
  const [step, setStep] = useState<"idle" | "confirm" | "sent">("idle");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.rpc("partner_occurrence", { kind: "sos" });
    setBusy(false);
    if (e) return setError(friendly(e));
    setStep("sent");
  };

  if (step === "sent") {
    return (
      <View style={[s.box, { borderColor: theme.danger }]} accessibilityRole="alert">
        <Icon name="alert-circle" size={20} color={theme.danger} />
        <View style={{ flex: 1, gap: 8 }}>
          <T v="title" style={{ fontSize: font.md }}>A central foi avisada com a sua localização</T>
          <T v="small">Se há risco de vida, ligue agora para o SAMU ou a Polícia.</T>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button label="Ligar 192" kind="secondary" style={{ flex: 1 }} onPress={() => void Linking.openURL("tel:192")} />
            <Button label="Ligar 190" kind="secondary" style={{ flex: 1 }} onPress={() => void Linking.openURL("tel:190")} />
          </View>
        </View>
      </View>
    );
  }
  if (step === "confirm") {
    return (
      <View style={[s.box, { borderColor: theme.danger, flexDirection: "column" }]}>
        <T v="title" style={{ fontSize: font.md }}>Pedir socorro à central?</T>
        <T v="small">A central recebe um alerta com a sua última localização e passa suas entregas para outro entregador.</T>
        <ErrorText>{error}</ErrorText>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button label="Voltar" kind="secondary" style={{ flex: 1 }} disabled={busy} onPress={() => setStep("idle")} />
          <Button label="Pedir socorro" style={{ flex: 1, backgroundColor: theme.danger }} busy={busy} onPress={() => void send()} />
        </View>
      </View>
    );
  }
  return <Button label="SOS: preciso de ajuda agora" kind="secondary" style={{ borderColor: theme.danger, borderWidth: 1 }} onPress={() => setStep("confirm")} />;
}

const s = StyleSheet.create({
  box: { flexDirection: "row", gap: 10, alignItems: "flex-start", backgroundColor: theme.surface, borderRadius: radius.lg, borderWidth: 1, padding: 14 },
});
