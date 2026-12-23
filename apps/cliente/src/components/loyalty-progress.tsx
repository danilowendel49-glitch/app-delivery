// Cartela de selos, missões da semana e nível do mês, na aba Fidelidade. Só aparece o que a cidade ligou.
// Nada aqui depende de sorte: o cliente vê quanto falta e o que ganha.
import { formatBRL, wheelPrizeText } from "@app/shared";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";
import { Gradient, PopIn, Pulse } from "./game-fx";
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

  const reachedIndex = levels ? levels.list.findIndex((l) => l === current) : -1;
  const nextIndex = levels && next ? levels.list.indexOf(next) : -1;

  return (
    <View style={s.card}>
      <View style={s.head}>
        <Gradient from="#7C3AED" to="#E8461A" />
        <View style={{ flex: 1 }}>
          <Text style={s.headTitle}>Seus desafios</Text>
          <Text style={s.headSub}>Peça, junte e ganhe prêmios.</Text>
        </View>
        <View style={s.headIcon}><Icon name="game-controller" size={22} color="#7C3AED" /></View>
      </View>

      <View style={s.body}>
        {levels && levels.list.length > 0 ? (
          <View style={s.tile} accessible accessibilityLabel={`Seu nível: ${current?.name ?? "nenhum ainda"}`}>
            <View style={s.row}>
              <Medal index={reachedIndex} />
              <View style={{ flex: 1 }}>
                <Text style={s.kicker}>NÍVEL DO MÊS</Text>
                <Text style={s.tileTitle}>{current ? current.name : "Comece a subir"}</Text>
                <T v="small">Você pediu {formatBRL(levels.month_spend_cents)} este mês.</T>
              </View>
            </View>
            {next ? (
              <>
                <View style={s.row}>
                  <View style={{ flex: 1 }}><Bar value={levels.month_spend_cents} max={next.min_spend_cents} /></View>
                  <Medal index={nextIndex} small dim />
                </View>
                <T v="body">
                  Faltam <Text style={s.strong}>{formatBRL(next.min_spend_cents - levels.month_spend_cents)}</Text> para o {next.name} e ganhar{" "}
                  <Text style={s.strong}>{prizeLower(next.reward_kind, next.reward_value)}</Text>.
                </T>
              </>
            ) : <T v="body">Você chegou no nível mais alto do mês! No dia 1º, todo mundo recomeça.</T>}
          </View>
        ) : null}

        {d.missions.map((m) => {
          const done = m.completed || m.done >= m.target;
          return (
            <View key={m.id} style={[s.tile, done && s.tileDone]}>
              <View style={s.row}>
                <View style={[s.iconTile, { backgroundColor: done ? "#16A34A" : "#2563EB" }]}>
                  <Icon name={done ? "checkmark-done" : "flag"} size={20} color="#FFFFFF" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.kicker}>{done ? "MISSÃO CUMPRIDA" : `MISSÃO DA SEMANA · ATÉ ${(d.week_ends ? weekday(d.week_ends) : "domingo").toUpperCase()}`}</Text>
                  <Text style={s.tileTitle}>{m.title}</Text>
                </View>
                <View style={[s.count, done && { backgroundColor: "#16A34A" }]}><Text style={s.countText}>{Math.min(m.done, m.target)}/{m.target}</Text></View>
              </View>
              <Steps value={m.done} max={m.target} done={done} />
              <View style={s.reward}>
                <Icon name="gift" size={14} color="#E8461A" />
                <Text style={s.rewardText}>
                  {done ? "Prêmio nos seus cupons: " : "Prêmio: "}{prizeLower(m.reward_kind, m.reward_value)}
                  {!done && m.min_order_cents ? ` · pedidos a partir de ${formatBRL(m.min_order_cents)}` : ""}
                </Text>
              </View>
            </View>
          );
        })}

        {d.stamps ? (
          <View style={s.cartela}>
            <View style={s.row}>
              <View style={[s.iconTile, { backgroundColor: "#E8461A" }]}><Icon name="ribbon" size={20} color="#FFFFFF" /></View>
              <View style={{ flex: 1 }}>
                <Text style={s.kicker}>CARTELA DE SELOS</Text>
                <Text style={s.tileTitle}>
                  {d.stamps.have >= d.stamps.needed ? "Cartela cheia!" : `Faltam ${d.stamps.needed - d.stamps.have} ${d.stamps.needed - d.stamps.have === 1 ? "selo" : "selos"}`}
                </Text>
              </View>
            </View>
            <View style={s.stamps} accessible accessibilityLabel={`${d.stamps.have} de ${d.stamps.needed} selos`}>
              {Array.from({ length: d.stamps.needed }, (_, i) => {
                const on = i < d.stamps!.have;
                const last = i === d.stamps!.needed - 1;
                if (on) {
                  return (
                    <PopIn key={i} delay={i * 90}>
                      <View style={[s.stamp, s.stampOn, { transform: [{ rotate: `${((i * 37) % 21) - 10}deg` }] }]}>
                        <Icon name="star" size={16} color="#FFFFFF" />
                      </View>
                    </PopIn>
                  );
                }
                return last ? (
                  <Pulse key={i}><View style={[s.stamp, s.stampGift]}><Icon name="gift" size={16} color="#B45309" /></View></Pulse>
                ) : <View key={i} style={s.stamp}><Text style={s.stampNum}>{i + 1}</Text></View>;
              })}
            </View>
            <T v="small">
              Cada pedido entregue{d.stamps.min_order_cents ? ` a partir de ${formatBRL(d.stamps.min_order_cents)}` : ""} vale 1 selo.
              Completou, ganhou <Text style={s.strong}>{prizeLower(d.stamps.reward_kind, d.stamps.reward_value)}</Text>.
            </T>
          </View>
        ) : null}

        {d.rewards.length > 0 ? (
          <View style={{ gap: 6 }}>
            <Text style={s.kicker}>VOCÊ JÁ GANHOU</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {d.rewards.slice(0, 4).map((r, i) => (
                <View key={`${r.at}-${i}`} style={s.chip}>
                  <Icon name="trophy" size={13} color="#B45309" />
                  <Text style={s.chipText}>{r.coupon_title ?? r.title}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const MEDALS = ["#CD7F32", "#9CA3AF", "#F5B301", "#38BDF8"];
const medalColor = (i: number) => (i < 0 ? "#C4C4CC" : MEDALS[Math.min(i, MEDALS.length - 1)]!);

function Medal({ index, small, dim }: { index: number; small?: boolean; dim?: boolean }) {
  const size = small ? 30 : 52;
  const c = medalColor(index);
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c, opacity: dim ? 0.45 : 1,
      alignItems: "center", justifyContent: "center", borderWidth: small ? 2 : 3, borderColor: "#FFFFFF",
      shadowColor: c, shadowOpacity: dim ? 0 : 0.5, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: dim ? 0 : 4 }}>
      <Icon name={index >= 2 ? "trophy" : "medal"} size={small ? 15 : 26} color="#FFFFFF" />
    </View>
  );
}

/** "Entrega grátis" vira "entrega grátis"; "R$ 10,00 de desconto" fica como está. */
function prizeLower(kind: Kind, value: number): string {
  const t = wheelPrizeText(kind, value);
  return t.startsWith("R$") ? t : t.charAt(0).toLowerCase() + t.slice(1);
}

/** Barra que enche devagar quando a tela abre. */
function Bar({ value, max, color = "#E8461A" }: { value: number; max: number; color?: string }) {
  const pct = Math.max(0, Math.min(100, max > 0 ? (value / max) * 100 : 0));
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const a = Animated.timing(v, { toValue: pct, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    a.start();
    return () => a.stop();
  }, [pct, v]);
  return (
    <View style={s.bar} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(pct) }}>
      <Animated.View style={[s.fill, { backgroundColor: color, width: v.interpolate({ inputRange: [0, 100], outputRange: ["0%", "100%"] }) }]}>
        <View style={s.fillShine} />
      </Animated.View>
    </View>
  );
}

/** Passos da missão: um quadradinho por pedido (até 10); acima disso, barra. */
function Steps({ value, max, done }: { value: number; max: number; done: boolean }) {
  if (max > 10) return <Bar value={value} max={max} color={done ? "#16A34A" : "#2563EB"} />;
  return (
    <View style={{ flexDirection: "row", gap: 6 }} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max, now: Math.min(value, max) }}>
      {Array.from({ length: max }, (_, i) => (
        <View key={i} style={[s.step, i < value && { backgroundColor: done ? "#16A34A" : "#2563EB" }]} />
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: theme.surface, borderRadius: 22, overflow: "hidden", borderWidth: 1, borderColor: theme.line },
  head: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16, overflow: "hidden" },
  headTitle: { fontFamily: "PlusJakartaSans_800ExtraBold", fontSize: 22, color: "#FFFFFF", letterSpacing: -0.4 },
  headSub: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 13, color: "#F3E8FF" },
  headIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center", transform: [{ rotate: "-8deg" }] },
  body: { padding: 14, gap: 12 },
  tile: { backgroundColor: theme.soft, borderRadius: 16, padding: 12, gap: 10 },
  tileDone: { backgroundColor: theme.successSoft },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  kicker: { fontFamily: "PlusJakartaSans_800ExtraBold", fontSize: 10, color: theme.muted, letterSpacing: 1 },
  tileTitle: { fontFamily: "PlusJakartaSans_800ExtraBold", fontSize: 17, color: theme.text },
  strong: { fontFamily: "PlusJakartaSans_700Bold", color: theme.text },
  iconTile: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  count: { backgroundColor: "#2563EB", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  countText: { fontFamily: "PlusJakartaSans_800ExtraBold", fontSize: 13, color: "#FFFFFF" },
  step: { flex: 1, height: 12, borderRadius: 6, backgroundColor: theme.dark ? theme.control : "#DCE3F0" },
  reward: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", backgroundColor: theme.surface, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  rewardText: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 12, color: theme.text },
  bar: { height: 14, borderRadius: 7, backgroundColor: theme.dark ? theme.control : "#E4E4EA", overflow: "hidden" },
  fill: { height: 14, borderRadius: 7, overflow: "hidden" },
  fillShine: { position: "absolute", left: 0, right: 0, top: 2, height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.35)" },
  cartela: { backgroundColor: theme.dark ? theme.tint : "#FFF7ED", borderRadius: 16, padding: 12, gap: 10, borderWidth: 2, borderStyle: "dashed", borderColor: "#FDBA74" },
  stamps: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  stamp: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderStyle: "dashed", borderColor: "#FDBA74", backgroundColor: theme.surface, alignItems: "center", justifyContent: "center" },
  stampOn: { backgroundColor: "#E8461A", borderColor: "#C2310B", borderStyle: "solid" },
  stampGift: { backgroundColor: "#FFE58A", borderColor: "#F5A623", borderStyle: "solid" },
  stampNum: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 12, color: "#FDBA74" },
  chip: { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: theme.warnSoft, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  chipText: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 12, color: theme.dark ? "#FDE68A" : "#5B4A2A" },
});
