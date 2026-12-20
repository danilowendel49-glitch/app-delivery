// Escala: o entregador escolhe os turnos que quer e confirma até 2 horas antes de começar.
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Chip, ErrorText, Header, Loading, T } from "../../components/ui";
import { friendly } from "../../lib/errors";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

type Shift = {
  id: string; starts_at: string; ends_at: string; capacity: number; note: string | null; taken: number;
  mine: "reservado" | "confirmado" | "liberado" | "cancelado" | null; confirm_from: string; confirm_until: string;
};
const TZ = "America/Sao_Paulo";
const hour = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const dayLabel = (iso: string) => {
  const text = new Date(iso).toLocaleDateString("pt-BR", { timeZone: TZ, weekday: "long", day: "2-digit", month: "2-digit" });
  return text.charAt(0).toUpperCase() + text.slice(1);
};

export default function Escala() {
  const [shifts, setShifts] = useState<Shift[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [now, setNow] = useState(0);

  const load = useCallback(() => {
    void supabase.rpc("partner_shifts").then(({ data, error: err }) => {
      setNow(Date.now());
      if (err) setError(friendly(err)); else setShifts((data ?? []) as unknown as Shift[]);
    });
  }, []);
  useFocusEffect(load);

  const act = async (fn: "partner_shift_take" | "partner_shift_confirm" | "partner_shift_cancel", id: string) => {
    setBusy(id);
    const { error: err } = await supabase.rpc(fn, { slot_id: id });
    setBusy(null);
    setError(err ? friendly(err) : null);
    load();
  };

  if (!shifts) return error ? <SafeAreaView style={s.screen}><ErrorText>{error}</ErrorText></SafeAreaView> : <Loading />;
  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        <Header title="Escala" subtitle="Escolha seus turnos e confirme até 2 horas antes" />
        {error ? <ErrorText>{error}</ErrorText> : null}
        {shifts.length === 0 ? <Card><T v="muted">A cidade ainda não abriu turnos para os próximos dias. Sem turno, você recebe pedidos normalmente quando fica online.</T></Card> : null}
        {shifts.map((sh, n) => {
          const day = dayLabel(sh.starts_at);
          const showDay = n === 0 || dayLabel(shifts[n - 1]!.starts_at) !== day;
          const mine = sh.mine === "reservado" || sh.mine === "confirmado";
          const left = sh.capacity - sh.taken;
          const started = new Date(sh.starts_at).getTime() <= now;
          const canConfirm = sh.mine === "reservado" && now >= new Date(sh.confirm_from).getTime() && now <= new Date(sh.confirm_until).getTime();
          return (
            <View key={sh.id} style={{ gap: 8 }}>
              {showDay ? <T v="h2" style={{ marginTop: 6 }}>{day}</T> : null}
              <Card style={{ gap: 8 }}>
                <View style={s.between}>
                  <T v="title">{hour(sh.starts_at)} às {hour(sh.ends_at)}</T>
                  {sh.mine === "confirmado" ? <Chip label="Confirmado" tone="green" icon="checkmark-circle-outline" />
                    : sh.mine === "reservado" ? <Chip label="Falta confirmar" tone="gold" icon="time-outline" />
                    : sh.mine === "liberado" ? <Chip label="Vaga liberada" tone="neutral" />
                    : <Chip label={left > 0 ? `${left} ${left === 1 ? "vaga" : "vagas"}` : "Completo"} tone="neutral" />}
                </View>
                {sh.note ? <T v="small">{sh.note}</T> : null}
                {sh.mine === "reservado" ? (
                  <T v="small">{canConfirm ? `Confirme até as ${hour(sh.confirm_until)}. Sem confirmação, a vaga abre para outro.` : `A confirmação abre 24 horas antes e vai até as ${hour(sh.confirm_until)} do dia do turno.`}</T>
                ) : null}
                {sh.mine === "confirmado" ? <T v="small">{started ? "Seu turno está valendo: fique online para receber pedidos." : "Você está confirmado. Neste horário só quem está na escala recebe pedidos."}</T> : null}
                {sh.mine === "liberado" ? <T v="small">Você não confirmou a tempo e a vaga abriu para outro. Se ainda houver vaga, dá para pegar de novo.</T> : null}
                {canConfirm ? <Button label="Confirmar presença" kind="green" busy={busy === sh.id} onPress={() => void act("partner_shift_confirm", sh.id)} /> : null}
                {!mine && left > 0 ? <Button label="Quero este turno" busy={busy === sh.id} onPress={() => void act("partner_shift_take", sh.id)} /> : null}
                {mine && !started ? <Button label="Desistir do turno" kind="secondary" busy={busy === sh.id} onPress={() => void act("partner_shift_cancel", sh.id)} /> : null}
              </Card>
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background, paddingHorizontal: 16 },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
});
