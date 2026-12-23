// Cartela de selos, missões da semana e nível do mês, na aba Fidelidade. Só aparece o que a cidade ligou.
// Nada aqui depende de sorte: o cliente vê quanto falta e o que ganha.
import { formatBRL, wheelPrizeText } from "@app/shared";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";
import { Icon, T } from "./ui";

type Kind = "valor" | "percentual" | "frete_gratis";
type Loyalty = {
  stamps: { needed: number; have: number; min_order_cents: number; reward_kind: Kind; reward_value: number } | null;
  week_ends?: string;
  missions: { id: string; title: string; target: number; done: number; min_order_cents: number; reward_kind: Kind; reward_value: number; completed: boolean }[];
  levels: { month_spend_cents: number; list: { id: string; name: string; min_spend_cents: number; reward_kind: Kind; reward_value: number; reached: boolean }[] } | null;
  rewards: { title: string; at: string; coupon_code: string | null; coupon_title: string | null; valid_to: string | null }[];
};

const weekday = (iso: string) =>
  new Date(new Date(iso).getTime() - 1000).toLocaleDateString("pt-BR", { weekday: "long", timeZone: "America/Sao_Paulo" });

export function LoyaltyProgress() {
  const [d, setD] = useState<Loyalty | null>(null);
  useFocusEffect(useCallback(() => {
    let active = true;
    void supabase.rpc("my_loyalty").then(({ data }) => { if (active) setD((data as unknown as Loyalty) ?? null); });
    return () => { active = false; };
  }, []));
  if (!d || (!d.stamps && d.missions.length === 0 && !d.levels)) return null;

  const levels = d.levels;
  const current = levels ? [...levels.list].reverse().find((l) => l.reached) : undefined;
  const next = levels?.list.find((l) => !l.reached);

  return (
    <View style={s.card}>
      <T v="h2">Seus desafios</T>

      {levels && levels.list.length > 0 ? (
        <View style={s.block} accessible accessibilityLabel={`Seu nível: ${current?.name ?? "nenhum ainda"}`}>
          <View style={s.row}>
            <View style={s.badge}><Icon name="trophy" size={18} color="#fff" /></View>
            <View style={{ flex: 1 }}>
              <T v="title">{current ? `Nível ${current.name}` : "Comece a subir de nível"}</T>
              <T v="small">Você pediu {formatBRL(levels.month_spend_cents)} este mês.</T>
            </View>
          </View>
          {next ? (
            <>
              <Bar value={levels.month_spend_cents} max={next.min_spend_cents} />
              <T v="small">
                Faltam {formatBRL(next.min_spend_cents - levels.month_spend_cents)} para o nível {next.name} e ganhar {prizeLower(next.reward_kind, next.reward_value)}.
              </T>
            </>
          ) : <T v="small">Você chegou no nível mais alto do mês. No dia 1º, todo mundo recomeça.</T>}
        </View>
      ) : null}

      {d.missions.map((m) => (
        <View key={m.id} style={s.block}>
          <View style={s.row}>
            <Icon name={(m.completed || m.done >= m.target) ? "checkmark-circle" : "flag-outline"} size={22} color={(m.completed || m.done >= m.target) ? theme.success : theme.accent} />
            <View style={{ flex: 1 }}>
              <T v="title">{m.title}</T>
              <T v="small">
                {(m.completed || m.done >= m.target) ? "Missão cumprida! O prêmio está nos seus cupons."
                  : `${m.done} de ${m.target} pedidos${m.min_order_cents ? ` a partir de ${formatBRL(m.min_order_cents)}` : ""} até ${d.week_ends ? weekday(d.week_ends) : "domingo"}. Prêmio: ${prizeLower(m.reward_kind, m.reward_value)}.`}
              </T>
            </View>
          </View>
          <Bar value={m.done} max={m.target} done={m.completed || m.done >= m.target} />
        </View>
      ))}

      {d.stamps ? (
        <View style={s.block}>
          <T v="title">Cartela de selos</T>
          <View style={s.stamps} accessible accessibilityLabel={`${d.stamps.have} de ${d.stamps.needed} selos`}>
            {Array.from({ length: d.stamps.needed }, (_, i) => (
              <View key={i} style={[s.stamp, i < d.stamps!.have && s.stampOn]}>
                {i < d.stamps!.have ? <Icon name="checkmark" size={16} color="#fff" /> : i === d.stamps!.needed - 1 ? <Icon name="gift-outline" size={16} color={theme.accent} /> : null}
              </View>
            ))}
          </View>
          <T v="small">
            Cada pedido entregue{d.stamps.min_order_cents ? ` a partir de ${formatBRL(d.stamps.min_order_cents)}` : ""} vale 1 selo.
            Com {d.stamps.needed} selos você ganha {prizeLower(d.stamps.reward_kind, d.stamps.reward_value)}.
          </T>
        </View>
      ) : null}

      {d.rewards.length > 0 ? (
        <View style={{ gap: 4 }}>
          <T v="small">Prêmios que você ganhou</T>
          {d.rewards.slice(0, 3).map((r, i) => (
            <T key={`${r.at}-${i}`} v="body">• {r.coupon_title ?? r.title}{r.coupon_code ? ` (cupom ${r.coupon_code})` : ""}</T>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** "Entrega grátis" vira "entrega grátis"; "R$ 10,00 de desconto" fica como está. */
function prizeLower(kind: Kind, value: number): string {
  const t = wheelPrizeText(kind, value);
  return t.startsWith("R$") ? t : t.charAt(0).toLowerCase() + t.slice(1);
}

function Bar({ value, max, done }: { value: number; max: number; done?: boolean }) {
  const pct = Math.max(0, Math.min(100, max > 0 ? (value / max) * 100 : 0));
  return (
    <View style={s.bar} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(pct) }}>
      <View style={[s.fill, { width: `${pct}%` }, done && { backgroundColor: theme.success }]} />
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: theme.surface, borderRadius: 20, padding: 16, gap: 14, borderWidth: 1, borderColor: theme.line },
  block: { gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  badge: { width: 34, height: 34, borderRadius: 17, backgroundColor: "#B45309", alignItems: "center", justifyContent: "center" },
  bar: { height: 10, borderRadius: 5, backgroundColor: theme.soft, overflow: "hidden" },
  fill: { height: 10, borderRadius: 5, backgroundColor: theme.accent },
  stamps: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  stamp: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderStyle: "dashed", borderColor: theme.tintIcon, alignItems: "center", justifyContent: "center" },
  stampOn: { backgroundColor: theme.accent, borderColor: theme.accent, borderStyle: "solid" },
});
