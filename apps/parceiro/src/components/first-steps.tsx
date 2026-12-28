// Primeiros passos da loja nova, no celular. Some sozinho quando tudo está feito.
// Cada passo leva direto para a tela do celular onde ele se resolve.
import { firstStepsList, type FirstSteps } from "@app/shared";
import { router, useFocusEffect, type Href } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { supabase } from "../lib/supabase";
import { theme, font, radius } from "../theme";
import { Icon, Progress, T } from "./ui";

const WHERE: Record<string, Href> = {
  logo: "/loja-dados", cover: "/loja-dados", hours: "/loja-dados", pix_key: "/loja-dados",
  products: "/loja-produto", photos: "/loja/cardapio", printed: "/loja-impressora",
};

export function FirstStepsCard({ storeId, compact = false }: { storeId: string; compact?: boolean }) {
  const [steps, setSteps] = useState<FirstSteps | null>(null);
  const [open, setOpen] = useState(!compact);
  useFocusEffect(useCallback(() => {
    let active = true;
    supabase.rpc("store_first_steps", { store: storeId }).then(({ data }) => { if (active && data) setSteps(data as unknown as FirstSteps); });
    return () => { active = false; };
  }, [storeId]));
  if (!steps) return null;
  const list = firstStepsList(steps);
  const done = list.filter((x) => x.done).length;
  if (done === list.length) return null;
  const next = list.find((x) => !x.done);

  return (
    <View style={s.card} accessibilityLabel="Primeiros passos da loja">
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Icon name="rocket-outline" size={20} color={theme.accentSoft} />
          <T v="title" style={{ flex: 1, fontSize: font.base }}>Deixe a loja pronta: {done} de {list.length}</T>
          <Icon name={open ? "chevron-up" : "chevron-down"} color={theme.muted} />
        </View>
        <Progress percent={(done / list.length) * 100} />
        {!open && next ? <T v="small">Próximo: {next.label}</T> : null}
      </Pressable>
      {open ? list.map((x) => {
        const href = WHERE[x.key];
        return (
          <Pressable key={x.key} accessibilityRole={href && !x.done ? "button" : undefined} disabled={x.done || !href}
            onPress={() => href && router.push(href)} style={s.step}>
            <Icon name={x.done ? "checkmark-circle" : "ellipse-outline"} size={22} color={x.done ? theme.greenSoft : theme.muted} />
            <T v="body" style={[{ flex: 1, fontSize: font.base }, x.done && { color: theme.muted, textDecorationLine: "line-through" }]}>{x.label}</T>
            {!x.done && href ? <Icon name="chevron-forward" size={18} color={theme.accentSoft} /> : null}
          </Pressable>
        );
      }) : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 6, borderWidth: 1, borderColor: theme.border },
  step: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48 },
});
