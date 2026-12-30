// "Não sei o que pedir": a pessoa diz quanto quer gastar e o app sorteia um prato de uma loja aberta.
// As fotos passam rápido, como uma roleta, e param em uma sugestão. Não gostou, sorteia outra.
import { formatBRL, pickSurprise, SURPRISE_BUDGETS, type SurpriseBudget } from "@app/shared";
import { Image } from "../components/photo";
import { router } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { PopIn, Pulse, useReduceMotion } from "../components/game-fx";
import { Button, Icon, Loading, T } from "../components/ui";
import { useCity } from "../lib/city";
import { fetchStores } from "../lib/stores";
import { supabase } from "../lib/supabase";
import { theme, font, radius } from "../theme";

type Dish = { id: string; name: string; description: string | null; price_cents: number; photo_url: string | null; store_id: string; storeName: string; prep: number | null };

export default function Sugestao() {
  const { city, status: cityStatus } = useCity();
  const cityId = city?.id;
  const [dishes, setDishes] = useState<Dish[] | null>(null);
  const [budget, setBudget] = useState<SurpriseBudget>("35");
  const [pick, setPick] = useState<Dish | null>(null);
  const [flash, setFlash] = useState<Dish | null>(null);
  const [spinning, setSpinning] = useState(false);
  const [ended, setEnded] = useState(false);
  const skipped = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const reduce = useReduceMotion();

  useEffect(() => {
    if (cityStatus === "loading") return; // sem a cidade o banco não mostra loja e a tela dizia "nenhuma aberta"
    let on = true;
    void (async () => {
      const stores = (await fetchStores()).filter((st) => st.open);
      const open = new Map(stores.map((st) => [st.id, st]));
      if (open.size === 0) { if (on) setDishes([]); return; }
      const { data } = await supabase.from("products")
        .select("id, name, description, price_cents, photo_url, store_id, sold_out_until, stock")
        .eq("active", true).in("store_id", [...open.keys()]).not("photo_url", "is", null).gt("price_cents", 0).limit(400);
      if (!on) return;
      const now = Date.now();
      setDishes((data ?? [])
        .filter((p) => (!p.sold_out_until || new Date(p.sold_out_until).getTime() < now) && (p.stock == null || p.stock > 0))
        .map((p) => ({ id: p.id, name: p.name, description: p.description, price_cents: p.price_cents, photo_url: p.photo_url, store_id: p.store_id,
          storeName: (open.get(p.store_id)?.name ?? "").replace(/\s*\(teste\)$/, ""), prep: open.get(p.store_id)?.prep_minutes ?? null })));
    })();
    return () => { on = false; if (timer.current) clearInterval(timer.current); };
  }, [cityStatus, cityId]);

  const maxCents = SURPRISE_BUDGETS.find((b) => b.key === budget)?.maxCents ?? null;

  const spin = useCallback((list: Dish[], max: number | null) => {
    if (timer.current) clearInterval(timer.current);
    const chosen = pickSurprise(list, max, skipped.current);
    if (!chosen) { setPick(null); setEnded(true); setSpinning(false); return; }
    setEnded(false);
    skipped.current.add(chosen.id);
    if (reduce) { setPick(chosen); return; }
    // Passa algumas fotos rápido antes de parar na sorteada
    const pool = list.filter((d) => max == null || d.price_cents <= max);
    let ticks = 0;
    setSpinning(true);
    setPick(null);
    timer.current = setInterval(() => {
      ticks += 1;
      setFlash(pool[Math.floor(Math.random() * pool.length)] ?? chosen);
      if (ticks >= 9) {
        if (timer.current) clearInterval(timer.current);
        setSpinning(false);
        setPick(chosen);
      }
    }, 110);
  }, [reduce]);

  if (!dishes) return <Loading />;

  const choose = (key: SurpriseBudget) => {
    setBudget(key);
    skipped.current = new Set();
    if (pick || ended) spin(dishes, SURPRISE_BUDGETS.find((b) => b.key === key)?.maxCents ?? null);
  };
  const shown = spinning ? flash : pick;

  return (
    <SafeAreaView style={s.screen}>
      <View style={s.top}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} style={s.close} accessibilityRole="button" accessibilityLabel="Fechar" hitSlop={10}>
          <Icon name="close" />
        </Pressable>
        <T v="h2">Não sei o que pedir</T>
        <View style={{ width: 40 }} />
      </View>

      <View style={s.body}>
        <View style={{ gap: 8 }}>
          <T v="muted" style={{ fontSize: font.md }}>Quanto você quer gastar?</T>
          <View style={s.chips} accessibilityRole="radiogroup">
            {SURPRISE_BUDGETS.map((b) => (
              <Pressable key={b.key} onPress={() => choose(b.key)} style={[s.chip, budget === b.key && s.chipOn]} accessibilityRole="radio" accessibilityState={{ selected: budget === b.key }}>
                <T v="title" lines={1} style={{ fontSize: font.sm, color: budget === b.key ? theme.onColor : theme.text }}>{b.label}</T>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={s.stage}>
          {dishes.length === 0 ? (
            <Empty icon="moon-outline" title="Nenhuma loja aberta agora" text="Quando as lojas abrirem, a gente sorteia uma sugestão para você." />
          ) : ended ? (
            <Empty icon="sad-outline" title="Acabaram as sugestões nesse valor" text="Escolha um valor maior ou veja todas as lojas." />
          ) : shown ? (
            spinning ? <DishCard dish={shown} blurred /> : <PopIn key={shown.id} style={{ flex: 1 }}><DishCard dish={shown} /></PopIn>
          ) : (
            <View style={s.start}>
              <Pulse scale={1.08}><View style={s.dice}><Icon name="dice" size={54} color={theme.onColor} /></View></Pulse>
              <T v="h2" style={{ textAlign: "center" }}>Deixa que a gente escolhe</T>
              <T v="muted" style={{ textAlign: "center", fontSize: font.md }}>Sorteamos um prato de uma loja que está aberta agora. Não gostou, é só pedir outro.</T>
            </View>
          )}
        </View>
      </View>

      <View style={s.foot}>
        {pick && !spinning ? (
          <>
            <Button label="Quero esse" onPress={() => router.push({ pathname: "/produto/[id]", params: { id: pick.id } })} />
            <Button label="Sortear outro" secondary onPress={() => spin(dishes, maxCents)} />
          </>
        ) : dishes.length > 0 && !ended ? (
          <Button label={spinning ? "Sorteando…" : "Sortear"} disabled={spinning} onPress={() => spin(dishes, maxCents)} />
        ) : (
          <Button label="Ver todas as lojas" secondary onPress={() => router.replace("/")} />
        )}
      </View>
    </SafeAreaView>
  );
}

function DishCard({ dish, blurred }: { dish: Dish; blurred?: boolean }) {
  return (
    <View style={[s.card, blurred && { opacity: 0.75 }]}>
      <Image source={dish.photo_url} style={s.photo} contentFit="cover" />
      {blurred ? null : (
        <View style={s.info}>
          <T v="small" lines={1}>{dish.storeName}{dish.prep ? ` · pronto em uns ${dish.prep} min` : ""}</T>
          <T v="h2" lines={2} style={{ fontSize: font.xl }}>{dish.name}</T>
          {dish.description ? <T v="muted" lines={2}>{dish.description}</T> : null}
          <T v="price" style={{ fontSize: font.xl, color: theme.accentText, marginTop: 2 }}>{formatBRL(dish.price_cents)}</T>
        </View>
      )}
    </View>
  );
}

function Empty({ icon, title, text }: { icon: React.ComponentProps<typeof Icon>["name"]; title: string; text: string }) {
  return (
    <View style={s.start}>
      <Icon name={icon} size={44} color={theme.muted} />
      <T v="h2" style={{ textAlign: "center" }}>{title}</T>
      <T v="muted" style={{ textAlign: "center", fontSize: font.md }}>{text}</T>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 12, paddingVertical: 8 },
  close: { width: 40, height: 40, borderRadius: radius.pill, backgroundColor: theme.soft, alignItems: "center", justifyContent: "center" },
  body: { flex: 1, paddingHorizontal: 16, gap: 16 },
  chips: { flexDirection: "row", gap: 6 },
  chip: { flex: 1, paddingHorizontal: 4, minHeight: 44, borderRadius: radius.lg, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border, alignItems: "center", justifyContent: "center" },
  chipOn: { backgroundColor: theme.accent, borderColor: theme.accent },
  stage: { flex: 1 },
  start: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, paddingHorizontal: 24 },
  dice: { width: 112, height: 112, borderRadius: radius.xl, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center", transform: [{ rotate: "-8deg" }] },
  card: { flex: 1, backgroundColor: theme.surface, borderRadius: radius.xl, overflow: "hidden", borderWidth: 1, borderColor: theme.line },
  photo: { flex: 1, width: "100%", minHeight: 180, backgroundColor: theme.soft },
  info: { padding: 16, gap: 4 },
  foot: { padding: 16, gap: 10 },
});
