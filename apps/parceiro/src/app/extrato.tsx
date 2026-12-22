// Extrato do entregador: semana a semana, cada lançamento da carteira e se o Pix da semana já saiu.
import {
  adjustmentName, adjustmentRemainingText, formatBRL, payoutStatusText, statementGroups, statementLineTitle, type OpenAdjustment, type PartnerStatement,
} from "@app/shared";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Card, Chip, ErrorText, Icon, Loading, T } from "../components/ui";
import { friendly } from "../lib/errors";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";
import { HScroll } from "../components/hscroll";

const dm = (iso: string) => {
  const [, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}`;
};
const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const STATUS_CHIP: Record<string, { label: string; tone: "green" | "gold" | "neutral" }> = {
  aberta: { label: "Em andamento", tone: "neutral" },
  aguardando_conferencia: { label: "Em conferência", tone: "gold" },
  pago: { label: "Pix enviado", tone: "green" },
  recebido: { label: "Recebido", tone: "green" },
  cobranca_enviada: { label: "Cobrança enviada", tone: "gold" },
};

export default function Extrato() {
  const [week, setWeek] = useState<string | null>(null);
  const [st, setSt] = useState<PartnerStatement | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Vales, bonificações e descontos que ainda têm parcelas pela frente
  const [open, setOpen] = useState<OpenAdjustment[]>([]);
  useEffect(() => {
    void supabase.rpc("partner_open_adjustments").then(({ data }) => setOpen((data ?? []) as unknown as OpenAdjustment[]));
  }, []);

  useEffect(() => {
    let active = true;
    void supabase.rpc("partner_statement", week ? { week } : {}).then(({ data, error: e }) => {
      if (!active) return;
      setError(e ? friendly(e) : null);
      if (!e) setSt(data as unknown as PartnerStatement);
    });
    return () => { active = false; };
  }, [week]);

  if (!st) return error ? <SafeAreaView style={s.screen}><ErrorText>{error}</ErrorText></SafeAreaView> : <Loading />;
  const g = statementGroups(st.lines);
  const chip = STATUS_CHIP[st.payout_status] ?? STATUS_CHIP.aguardando_conferencia!;

  return (
    <SafeAreaView style={s.screen}>
      <View style={s.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={() => (router.canGoBack() ? router.back() : router.replace("/carteira"))} style={s.back}>
          <Icon name="chevron-back" />
        </Pressable>
        <T v="h2" style={{ flex: 1 }}>Extrato</T>
      </View>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        <HScroll contentContainerStyle={{ gap: 8 }}>
          {(st.weeks.length ? st.weeks : [{ week: st.week, total_cents: 0, status: "aberta" }]).map((w) => {
            const on = w.week === st.week;
            return (
              <Pressable key={w.week} onPress={() => setWeek(w.week)} accessibilityRole="tab" accessibilityState={{ selected: on }}
                accessibilityLabel={`Semana de ${dm(w.week)}`} style={[s.week, on && { backgroundColor: theme.text }]}>
                <T v="small" style={{ color: on ? theme.background : theme.muted }}>Semana de</T>
                <T v="title" style={{ fontSize: 14, color: on ? theme.background : theme.text }}>{dm(w.week)}</T>
              </Pressable>
            );
          })}
        </HScroll>

        <Card style={{ gap: 6 }}>
          <View style={s.between}>
            <T v="muted">{dm(st.week)} a {dm(st.week_end)} · Pix em {dm(st.payout_date)}</T>
            <Chip label={chip.label} tone={chip.tone} />
          </View>
          <T v="big" style={{ color: st.total_cents < 0 ? theme.danger : theme.text }}>{formatBRL(Math.abs(st.total_cents))}</T>
          <T v="small">{st.total_cents < 0 ? "Valor que você repassa à central. " : ""}{payoutStatusText(st.payout_status, st.total_cents)}
            {st.paid_at ? ` Em ${when(st.paid_at)}.` : ""}</T>
        </Card>

        <Card style={{ gap: 0, paddingVertical: 4 }}>
          <Sum label="Entregas" cents={g.deliveries} />
          <Sum label="Bônus e metas" cents={g.bonus} />
          <Sum label="Dinheiro dos clientes (a devolver)" cents={g.cash} />
          <Sum label="Vales, bonificações e descontos" cents={g.adjustments} last />
        </Card>

        {open.length ? (
          <Card style={{ gap: 0 }}>
            <T v="title" style={{ marginBottom: 6 }}>Vales e ajustes em andamento</T>
            {open.map((a) => (
              <View key={a.id} style={s.item}>
                <View style={{ flex: 1 }}>
                  <T v="body" lines={2}>{adjustmentName(a)}</T>
                  <T v="small">{adjustmentRemainingText(a, formatBRL)} · próxima na semana de {dm(a.next_week)}</T>
                </View>
                <T v="small">{a.installments > 1 ? `${a.installments - a.remaining_installments} de ${a.installments} já entraram` : ""}</T>
              </View>
            ))}
          </Card>
        ) : null}

        <Card style={{ gap: 0 }}>
          <T v="title" style={{ marginBottom: 6 }}>Lançamentos</T>
          {st.lines.length === 0 ? <T v="muted">Nada nesta semana ainda.</T> : null}
          {st.lines.map((l) => (
            <View key={l.id} style={s.item}>
              <View style={{ flex: 1 }}>
                <T v="body" lines={2}>{statementLineTitle(l)}</T>
                <T v="small">{when(l.at)}{l.note ? ` · ${l.note}` : ""}</T>
              </View>
              <T v="title" style={{ color: l.amount_cents < 0 ? theme.danger : theme.greenSoft }}>
                {l.amount_cents < 0 ? "− " : "+ "}{formatBRL(Math.abs(l.amount_cents))}
              </T>
            </View>
          ))}
        </Card>
        <T v="small">Viu algo errado? Registre em Perfil &gt; Ocorrências e a central confere.</T>
      </ScrollView>
    </SafeAreaView>
  );
}

function Sum({ label, cents, last }: { label: string; cents: number; last?: boolean }) {
  return (
    <View style={[s.sum, !last && s.line]}>
      <T v="muted" style={{ flex: 1 }}>{label}</T>
      <T v="title" style={{ fontSize: 14 }}>{cents < 0 ? "− " : ""}{formatBRL(Math.abs(cents))}</T>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background, paddingHorizontal: 16, gap: 10 },
  top: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 8 },
  back: { width: 40, height: 40, borderRadius: 20, backgroundColor: theme.surface, alignItems: "center", justifyContent: "center" },
  week: { backgroundColor: theme.surface, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 8, minHeight: 48, justifyContent: "center" },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  sum: { flexDirection: "row", alignItems: "center", paddingVertical: 12 },
  line: { borderBottomWidth: 1, borderBottomColor: theme.surface2 },
  item: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: theme.surface2 },
});
