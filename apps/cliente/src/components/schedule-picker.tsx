// "Quando": agora ou agendado (de 30 min até 7 dias), como o "Reservar" do Uber.
// Mesmo desenho do "Quando" da sacola (checkout.tsx): botão Agora/Agendar, dias rolando e horários em 4 colunas.
import { rideScheduleDays, rideScheduleLabel } from "@app/shared";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { theme, radius } from "../theme";
import { HScroll } from "./hscroll";
import { Icon, T } from "./ui";

export function SchedulePicker({ value, onChange, noun }: { value: string | null; onChange: (iso: string | null) => void; noun: string }) {
  const [scheduling, setScheduling] = useState(value != null);
  // A lista é montada quando a pessoa toca em Agendar (o "agora" muda enquanto ela preenche)
  const [days, setDays] = useState<ReturnType<typeof rideScheduleDays>>([]);
  const [dayKey, setDayKey] = useState<string | null>(null);
  const day = days.find((d) => d.key === dayKey) ?? days[0];

  function pick(v: boolean) {
    setScheduling(v);
    if (v) setDays(rideScheduleDays(new Date()));
    else onChange(null);
  }

  return (
    <View style={s.card}>
      <View style={s.head}><Icon name="time-outline" size={18} color={theme.accentText} /><T v="title">Quando</T></View>
      <View style={s.segment}>
        {([false, true] as const).map((v) => (
          <Pressable key={String(v)} onPress={() => pick(v)} style={[s.segBtn, scheduling === v && s.segOn]} accessibilityRole="radio"
            accessibilityState={{ selected: scheduling === v }}>
            <T v="title" style={scheduling === v ? { color: theme.onColor } : undefined}>{v ? "Agendar" : "Agora"}</T>
          </Pressable>
        ))}
      </View>
      {scheduling && day ? (
        <>
          <HScroll contentContainerStyle={{ gap: 8 }}>
            {days.map((d) => (
              <Pressable key={d.key} onPress={() => { setDayKey(d.key); onChange(null); }} style={[s.chip, day.key === d.key && s.chipOn]}
                accessibilityRole="radio" accessibilityState={{ selected: day.key === d.key }}>
                <T v="body" style={day.key === d.key ? { color: theme.onColor } : undefined}>{d.label}</T>
              </Pressable>
            ))}
          </HScroll>
          <View style={s.slots}>
            {Array.from({ length: Math.ceil(day.slots.length / 4) }, (_, r) => day.slots.slice(r * 4, r * 4 + 4)).map((row) => (
              <View key={row[0]!.iso} style={s.slotRow}>
                {[0, 1, 2, 3].map((k) => {
                  const x = row[k];
                  if (!x) return <View key={k} style={s.slot} />;
                  return (
                    <Pressable key={x.iso} onPress={() => onChange(x.iso)} style={[s.chip, s.slot, value === x.iso && s.chipOn]}
                      accessibilityRole="radio" accessibilityState={{ selected: value === x.iso }} accessibilityLabel={`${day.label} às ${x.label}`}>
                      <T v="body" style={value === x.iso ? { color: theme.onColor } : undefined}>{x.label}</T>
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>
          <T v="small">{value
            ? `${rideScheduleLabel(value)}. Chamamos ${noun} 15 minutos antes, com o preço da tabela nesse momento.`
            : "Escolha o dia e a hora. Dá para agendar de 30 minutos até 7 dias antes."}</T>
        </>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 10, borderWidth: 1, borderColor: theme.line },
  head: { flexDirection: "row", alignItems: "center", gap: 6 },
  segment: { flexDirection: "row", backgroundColor: theme.soft, borderRadius: radius.pill, padding: 4, gap: 4 },
  segBtn: { flex: 1, alignItems: "center", paddingVertical: 11, borderRadius: radius.pill },
  segOn: { backgroundColor: theme.accent },
  chip: { minHeight: 44, minWidth: 64, paddingHorizontal: 14, alignItems: "center", justifyContent: "center", borderRadius: radius.pill, backgroundColor: theme.soft },
  chipOn: { backgroundColor: theme.accent },
  slots: { gap: 8 },
  slotRow: { flexDirection: "row", gap: 8 },
  slot: { flex: 1, minWidth: 0, paddingHorizontal: 0 },
});
