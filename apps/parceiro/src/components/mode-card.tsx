// Modo de trabalho no app empresarial: "Entregas e encomendas" (com bag) ou "Passageiros" (mototáxi, sem bag).
// Quem tem os dois cadastros aprovados escolhe antes de ficar online. Quem só é mototaxista fica sempre em passageiros.
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { friendly } from "../lib/errors";
import { supabase } from "../lib/supabase";
import { theme, font, radius } from "../theme";
import { Button, Card, ErrorText, Icon, T } from "./ui";

export type Modes = {
  partner: boolean; work_mode?: "entregas" | "moto"; moto_only?: boolean; delivery_status?: string | null;
  moto_status?: string | null; moto_note?: string | null; moto_city_on?: boolean; can_switch?: boolean;
};

export function usePartnerModes(version: unknown) {
  const [modes, setModes] = useState<Modes | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    void supabase.rpc("partner_modes").then(({ data }) => { if (alive) setModes((data ?? null) as Modes | null); });
    return () => { alive = false; };
  }, [version, tick]);
  return { modes, reload: () => setTick((t) => t + 1) };
}

const MOTO_TEXT: Record<string, string> = {
  em_analise: "Seu cadastro de mototaxista está em análise pela cidade.",
  recusado: "Seu cadastro de mototaxista foi recusado.",
  suspenso: "Seu cadastro de mototaxista está suspenso. Fale com a cidade.",
};

export function ModeCard({ modes, online, onChanged }: { modes: Modes | null; online: boolean; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!modes?.partner) return null;

  const set = async (mode: "entregas" | "moto") => {
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.rpc("partner_set_mode", { mode });
    setBusy(false);
    if (err) setError(friendly(err)); else onChanged();
  };

  // Cadastro de mototaxista pendente (os dois tipos de parceiro)
  if (modes.moto_status && modes.moto_status !== "aprovado") {
    return (
      <Card style={{ gap: 8 }}>
        <T v="title">{MOTO_TEXT[modes.moto_status] ?? modes.moto_status}</T>
        {modes.moto_note ? <T v="muted">Motivo: {modes.moto_note}</T> : null}
        {modes.moto_status === "recusado" ? <Button label="Corrigir e reenviar" onPress={() => router.push("/cadastro-moto")} /> : null}
        {modes.moto_status === "em_analise" ? (
          <>
            <T v="muted">A central confere a CNH, o curso e os documentos da moto. Você não precisa fazer nada agora.</T>
            <T v="small">Quando aprovar, o botão de ficar online aparece aqui e você recebe um aviso. Enquanto isso, confira seus dados no Perfil.</T>
          </>
        ) : null}
      </Card>
    );
  }
  if (modes.moto_only) {
    return (
      <Card style={{ gap: 6 }}>
        <View style={s.row}><Icon name="person-outline" color={theme.accent} /><T v="title">Modo passageiros (mototáxi)</T></View>
        <T v="muted">{modes.moto_city_on ? "Fique online para receber corridas. Sempre com o capacete do passageiro." : "O mototáxi ainda não começou na sua cidade. Avisamos quando ligar."}</T>
      </Card>
    );
  }
  if (!modes.moto_status) {
    if (!modes.moto_city_on) return null;
    return (
      <Card style={{ gap: 8 }} onPress={() => router.push("/cadastro-moto")}>
        <T v="title">Também quer levar passageiros?</T>
        <T v="muted">O mototáxi chegou na sua cidade. Faça o cadastro de mototaxista e escolha o modo antes de ficar online.</T>
      </Card>
    );
  }
  // Os dois cadastros aprovados: escolhe o modo (só offline e sem nada em andamento)
  return (
    <Card style={{ gap: 10 }}>
      <T v="title">Como você vai trabalhar agora?</T>
      <View style={[s.row, { alignItems: "stretch" }]}>
        <Option label="Entregas e encomendas" hint="com bag" icon="cube-outline" on={modes.work_mode === "entregas"} disabled={busy || online} onPress={() => set("entregas")} />
        <Option label="Passageiros" hint="sem bag, mototáxi" icon="person-outline" on={modes.work_mode === "moto"} disabled={busy || online || !modes.moto_city_on} onPress={() => set("moto")} />
      </View>
      {online ? <T v="small">Fique offline para trocar de modo.</T> : !modes.moto_city_on ? <T v="small">O mototáxi ainda não começou na sua cidade.</T> : null}
      <ErrorText>{error}</ErrorText>
    </Card>
  );
}

function Option({ label, hint, icon, on, disabled, onPress }: {
  label: string; hint: string; icon: "cube-outline" | "person-outline"; on: boolean; disabled: boolean; onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: on, disabled }} accessibilityLabel={`${label}, ${hint}`}
      onPress={disabled || on ? undefined : onPress} style={[s.option, on && s.on, disabled && !on && { opacity: 0.5 }]}>
      <Icon name={icon} color={on ? theme.onColor : theme.text} />
      <T v="title" style={{ fontSize: font.md, color: on ? theme.onColor : theme.text }}>{label}</T>
      <T v="small" style={on ? { color: theme.onColor } : undefined}>{hint}</T>
    </Pressable>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", gap: 10, alignItems: "center" },
  option: { flex: 1, gap: 4, borderWidth: 1, borderColor: theme.border, borderRadius: radius.md, padding: 12, minHeight: 88 },
  on: { backgroundColor: theme.accent, borderColor: theme.accent },
});
