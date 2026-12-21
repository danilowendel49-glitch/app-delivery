// Resumo do dia da loja no celular: vendas, pedidos, tempos, mais vendidos e avaliações.
import { formatBRL } from "@app/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Chip, ErrorText, Header, Loading, T } from "../../components/ui";
import { friendly } from "../../lib/errors";
import { useStore } from "../../lib/store";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

type Today = {
  day: string; delivered: number; sold_cents: number; in_progress: number; scheduled: number; cancelled: number; refused: number;
  yesterday_delivered: number; yesterday_sold_cents: number; accept_min: number | null; prep_min: number | null;
  top_products: { name: string; qty: number; cents: number }[];
  ratings_today: number; rating_avg_today: number | null; low_unanswered: number;
};

const dayLong = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "numeric", month: "long" });

/** "+12% que ontem até esta hora" / "igual a ontem" / "ontem não teve vendas até esta hora" */
function vsYesterday(now: number, before: number) {
  if (before === 0) return now === 0 ? "Ontem também não tinha vendas até esta hora" : "Ontem não tinha vendas até esta hora";
  const pct = Math.round(((now - before) / before) * 100);
  return pct === 0 ? "Igual a ontem até esta hora" : `${pct > 0 ? "+" : ""}${pct}% que ontem até esta hora`;
}

export default function StoreToday() {
  const { store } = useStore();
  const storeId = store?.id ?? null;
  const canNumbers = store?.screens.includes("numeros") ?? false;
  const canReviews = store?.screens.includes("avaliacoes") ?? false;
  const [d, setD] = useState<Today | null>(null);
  const [lowOpen, setLowOpen] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!storeId) return;
    const [t, r] = await Promise.all([
      canNumbers ? supabase.rpc("store_today", { store: storeId }) : Promise.resolve({ data: null, error: null }),
      canReviews
        ? supabase.from("reviews").select("id", { count: "exact", head: true }).eq("store_id", storeId).lte("store_rating", 2).is("store_reply", null)
        : Promise.resolve({ count: null, error: null }),
    ]);
    if (t.error) setError(friendly(t.error)); else setError(null);
    if (t.data) setD(t.data as unknown as Today);
    setLowOpen("count" in r ? (r.count ?? 0) : null);
  }, [storeId, canNumbers, canReviews]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  if (!store) return <Loading />;
  if (!canNumbers && !canReviews) {
    return (
      <SafeAreaView style={s.screen} edges={["top"]}>
        <View style={s.content}><Header title="Hoje" /><Card><T v="title">Tela não liberada</T><T v="muted">Peça ao dono da loja para liberar o Dashboard ou as Avaliações para você em Equipe.</T></Card></View>
      </SafeAreaView>
    );
  }
  if (canNumbers && !d && !error) return <Loading />;

  const ticket = d && d.delivered ? Math.round(d.sold_cents / d.delivered) : 0;
  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={theme.accent} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
        <Header title="Hoje" subtitle={dayLong.format(new Date())} />
        <ErrorText>{error}</ErrorText>

        {canReviews && lowOpen ? (
          <Card style={[{ gap: 10 }, s.alert]}>
            <Chip label={lowOpen === 1 ? "1 nota baixa sem resposta" : `${lowOpen} notas baixas sem resposta`} tone="danger" icon="star-half-outline" />
            <T v="muted">Responder rápido mostra ao cliente que a loja se importa. Tem respostas prontas para usar.</T>
            <Button label="Responder agora" onPress={() => router.push("/loja-avaliacoes?filtro=baixas")} />
          </Card>
        ) : null}

        {d ? (
          <>
            <Card style={s.hero}>
              <T v="small" style={{ color: "#fff" }}>Vendido hoje (produtos dos pedidos entregues)</T>
              <T v="big" style={{ color: "#fff" }}>{formatBRL(d.sold_cents)}</T>
              <T v="small" style={{ color: "#fff" }}>{vsYesterday(d.sold_cents, d.yesterday_sold_cents)}</T>
            </Card>
            <View style={s.grid}>
              <Kpi label="Entregues" value={String(d.delivered)} note={`Ontem até agora: ${d.yesterday_delivered}`} />
              <Kpi label="Ticket médio" value={d.delivered ? formatBRL(ticket) : "—"} />
              <Kpi label="Em andamento" value={String(d.in_progress)} note={d.scheduled ? `+ ${d.scheduled} agendado${d.scheduled > 1 ? "s" : ""}` : undefined} />
              <Kpi label="Cancelados" value={String(d.cancelled)} note={d.refused ? `${d.refused} recusado${d.refused > 1 ? "s" : ""} pela loja` : undefined} warn={d.cancelled > 0} />
              <Kpi label="Para aceitar" value={d.accept_min == null ? "—" : `${d.accept_min} min`} note="média de hoje" warn={(d.accept_min ?? 0) >= 3} />
              <Kpi label="Preparo" value={d.prep_min == null ? "—" : `${d.prep_min} min`} note="do aceite até pronto" />
            </View>
            <Card style={{ gap: 10 }}>
              <T v="title">Mais vendidos hoje</T>
              {d.top_products.length === 0 ? <T v="muted">Nenhum pedido entregue ainda hoje.</T> : d.top_products.map((p, i) => (
                <View key={p.name} style={s.rank}>
                  <T v="muted" style={{ width: 18 }}>{i + 1}</T>
                  <T v="body" lines={1} style={{ flex: 1 }}>{p.name}</T>
                  <T v="title">{p.qty} un.</T>
                  <T v="small" style={{ width: 84, textAlign: "right" }}>{formatBRL(p.cents)}</T>
                </View>
              ))}
            </Card>
            <Card style={{ gap: 4 }}>
              <T v="title">Avaliações de hoje</T>
              <T v="muted">{d.ratings_today === 0 ? "Nenhuma avaliação ainda hoje." : `${d.ratings_today} avaliação${d.ratings_today > 1 ? "ões" : ""}, média ${String(d.rating_avg_today).replace(".", ",")} ★`}</T>
            </Card>
          </>
        ) : null}

        {canReviews ? <Button label="Ver todas as avaliações" kind="secondary" onPress={() => router.push("/loja-avaliacoes")} /> : null}
        {canNumbers ? <T v="small">Os números da semana e do mês, com gráficos, ficam no Dashboard do painel da loja, no computador.</T> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Kpi({ label, value, note, warn }: { label: string; value: string; note?: string; warn?: boolean }) {
  return (
    <Card style={s.kpi}>
      <T v="small">{label}</T>
      <T v="h2" style={warn ? { color: theme.gold } : undefined}>{value}</T>
      {note ? <T v="small">{note}</T> : null}
    </Card>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 14, paddingBottom: 32 },
  hero: { backgroundColor: theme.accent, gap: 4 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  kpi: { flexBasis: "47%", flexGrow: 1, gap: 2, padding: 14 },
  rank: { flexDirection: "row", alignItems: "center", gap: 10 },
  alert: { borderWidth: 1, borderColor: theme.danger },
});
