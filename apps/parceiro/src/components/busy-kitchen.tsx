import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { friendly } from "../lib/errors";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import { theme, font, fonts, radius } from "../theme";
import { ErrorText, Icon, T } from "./ui";

const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

/** Cozinha cheia: soma minutos ao prazo que o cliente vê, sem fechar a loja. Volta sozinho depois de 2 horas. */
export function BusyKitchen() {
  const { store, refresh } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!store || !store.canOrders) return null;
  const extra = store.busy_extra_minutes ?? 0;

  const set = async (minutes: number) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.rpc("store_set_busy", { store: store.id, extra_minutes: minutes });
    setBusy(false);
    if (e) setError(friendly(e)); else refresh();
  };

  return (
    <View style={[s.box, extra > 0 && s.boxOn]}>
      <View style={s.row}>
        <Icon name="flame-outline" size={18} color={extra > 0 ? theme.gold : theme.muted} />
        <View style={{ flex: 1 }}>
          <T v="title" style={{ fontSize: font.md }}>{extra > 0 ? `Cozinha cheia: +${extra} min` : "Cozinha cheia?"}</T>
          <T v="small">{extra > 0
            ? `Cliente vê ${store.prep_minutes} min${store.busy_until ? ` até ${hm.format(new Date(store.busy_until))}` : ""}. Depois volta sozinho.`
            : "Some minutos ao prazo sem fechar a loja."}</T>
        </View>
      </View>
      <View style={s.row}>
        {[10, 20, 30].map((m) => (
          <Pressable key={m} onPress={() => void set(m)} style={[s.chip, extra === m && s.chipOn]} accessibilityRole="button"
            accessibilityState={{ selected: extra === m }} accessibilityLabel={`Somar ${m} minutos ao prazo`}>
            <T v="small" style={{ color: extra === m ? theme.onColor : theme.text, fontFamily: fonts.bold }}>+{m} min</T>
          </Pressable>
        ))}
        {extra > 0 ? (
          <Pressable onPress={() => void set(0)} style={s.chip} accessibilityRole="button" accessibilityLabel="Voltar ao prazo normal">
            <T v="small" style={{ fontFamily: fonts.bold }}>Normal</T>
          </Pressable>
        ) : null}
      </View>
      {error ? <ErrorText>{error}</ErrorText> : null}
    </View>
  );
}

const s = StyleSheet.create({
  box: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 10, borderWidth: 1, borderColor: theme.surface2 },
  boxOn: { borderColor: theme.gold },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  chip: { minHeight: 44, paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: theme.surface2, alignItems: "center", justifyContent: "center" },
  chipOn: { backgroundColor: theme.accent },
});
