// Aviso no início quando a central abriu um caso: leva à tela de defesa. Some quando não há nada em aberto.
import { caseStatusText, type PartnerCase } from "@app/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { supabase } from "../lib/supabase";
import { theme, radius } from "../theme";
import { Icon, T } from "./ui";

export function CaseBanner() {
  const [open, setOpen] = useState<PartnerCase[]>([]);
  useFocusEffect(useCallback(() => {
    let active = true;
    void supabase.rpc("partner_my_cases").then(({ data }) => {
      if (!active) return;
      const list = (data ?? []) as unknown as PartnerCase[];
      // Em aberto, ou suspensão/desligamento em vigor
      setOpen(list.filter((c) => !c.decision || c.decision === "desligamento"
        || (c.decision === "suspensao" && c.suspend_until && new Date(c.suspend_until).getTime() > Date.now())));
    });
    return () => { active = false; };
  }, []));
  const c = open[0];
  if (!c) return null;
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push("/defesa")} style={s.box}>
      <Icon name="document-text-outline" size={22} color={theme.gold} />
      <View style={{ flex: 1, gap: 2 }}>
        <T v="title">{c.decision ? "Decisão do seu caso" : open.length > 1 ? `${open.length} casos sobre você` : "A central abriu um caso sobre você"}</T>
        <T v="small">{c.reason_label} · {caseStatusText(c)}</T>
      </View>
      <Icon name="chevron-forward" color={theme.muted} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  box: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, borderWidth: 1.5, borderColor: theme.gold },
});
