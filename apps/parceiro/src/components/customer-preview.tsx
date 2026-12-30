// "Como o cliente vê": pedaços do app do cliente desenhados aqui dentro, no tema claro dele,
// para a loja conferir o produto e a loja antes (e depois) de salvar. Só mostra; não vende nada.
import { Ionicons } from "@expo/vector-icons";
import { formatBRL, saleUnitSuffix, startingPriceCents, type MenuOptionGroup } from "@app/shared";
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from "react-native";
import { Image } from "./photo";

/** Cores do app do cliente (packages/ui e protótipos): fundo claro, destaque laranja. */
export const client = {
  bg: "#F6F6F8", surface: "#FFFFFF", text: "#1B1B1F", muted: "#6B6B76", line: "#ECECF0", soft: "#F1F1F4",
  accent: "#E8461A", success: "#15803D", successSoft: "#DCFCE7", star: "#F5A524",
};

export type PreviewProduct = {
  name: string; description?: string | null; price_cents: number | null; original_price_cents?: number | null; photo_url?: string | null;
  unit?: string | null; soldOut?: boolean; groups?: MenuOptionGroup[];
};

function CT({ style, children, lines, bold }: { style?: StyleProp<TextStyle>; children: React.ReactNode; lines?: number; bold?: boolean }) {
  return <Text numberOfLines={lines} style={[{ fontFamily: bold ? "PlusJakartaSans_700Bold" : "PlusJakartaSans_400Regular", color: client.text, fontSize: 14 }, style]}>{children}</Text>;
}

/** Preço como o cliente vê: "a partir de" quando há escolha obrigatória que soma. */
export function previewPrice(p: PreviewProduct) {
  const base = p.price_cents ?? 0;
  const from = startingPriceCents({ priceCents: base, groups: p.groups ?? [] });
  const discount = p.original_price_cents && p.original_price_cents > from ? Math.round((1 - from / p.original_price_cents) * 100) : 0;
  return { from, discount, text: from !== base ? `a partir de ${formatBRL(from)}` : `${formatBRL(from)}${saleUnitSuffix(p.unit)}` };
}

/** Linha do produto na lista da loja (igual à do app do cliente). */
export function PreviewProductRow({ p, last }: { p: PreviewProduct; last?: boolean }) {
  const price = previewPrice(p);
  return (
    <View style={[s.row, last && { borderBottomWidth: 0 }, p.soldOut && { opacity: 0.5 }]}>
      <View style={{ flex: 1, gap: 4 }}>
        <CT bold style={{ fontSize: 15 }} lines={2}>{p.name.trim() || "Nome do produto"}</CT>
        {p.description?.trim() ? <CT lines={2} style={{ fontSize: 12, color: client.muted, lineHeight: 17 }}>{p.description.trim()}</CT> : null}
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center", marginTop: 4, flexWrap: "wrap" }}>
          <CT bold style={{ fontSize: 15, color: price.discount > 0 ? client.success : client.text }}>{p.price_cents == null ? "R$ 0,00" : price.text}</CT>
          {p.original_price_cents && p.original_price_cents > price.from
            ? <CT style={{ fontSize: 12, color: client.muted, textDecorationLine: "line-through" }}>{formatBRL(p.original_price_cents)}</CT> : null}
          {price.discount > 0 ? <View style={s.badge}><CT bold style={{ fontSize: 12, color: client.success }}>-{price.discount}%</CT></View> : null}
        </View>
        {p.soldOut ? <CT bold style={{ fontSize: 12 }}>Esgotado hoje</CT> : null}
      </View>
      {p.photo_url
        ? <Image source={{ uri: p.photo_url }} style={s.photo} accessibilityIgnoresInvertColors />
        : <View style={[s.photo, s.noPhoto]}><Ionicons name="restaurant-outline" size={26} color="#B9B9C2" /></View>}
    </View>
  );
}

/** Página do produto como o cliente abre: foto grande, nome, preço e as escolhas. */
export function PreviewProductPage({ p }: { p: PreviewProduct }) {
  const price = previewPrice(p);
  return (
    <View style={{ backgroundColor: client.surface }}>
      {p.photo_url
        ? <Image source={{ uri: p.photo_url }} style={s.hero} accessibilityIgnoresInvertColors />
        : <View style={[s.hero, s.noPhoto]}><Ionicons name="image-outline" size={40} color="#B9B9C2" /><CT style={{ color: client.muted, fontSize: 12 }}>Sem foto: o cliente vê este espaço vazio</CT></View>}
      <View style={{ padding: 16, gap: 6 }}>
        <CT bold style={{ fontSize: 20 }}>{p.name.trim() || "Nome do produto"}</CT>
        {p.description?.trim() ? <CT style={{ color: client.muted, lineHeight: 20 }}>{p.description.trim()}</CT> : null}
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
          <CT bold style={{ fontSize: 18, color: price.discount > 0 ? client.success : client.text }}>{price.text}</CT>
          {p.original_price_cents && p.original_price_cents > price.from
            ? <CT style={{ color: client.muted, textDecorationLine: "line-through" }}>{formatBRL(p.original_price_cents)}</CT> : null}
        </View>
      </View>
      {(p.groups ?? []).map((g) => (
        <View key={g.id}>
          <View style={s.groupHead}>
            <View style={{ flex: 1 }}>
              <CT bold>{g.name}</CT>
              <CT style={{ fontSize: 12, color: client.muted }}>{g.max <= 1 ? "Escolha 1" : `Escolha até ${g.max}`}</CT>
            </View>
            {g.required || g.min > 0 ? <View style={s.required}><CT bold style={{ fontSize: 11, color: "#fff" }}>OBRIGATÓRIO</CT></View> : null}
          </View>
          {g.options.filter((o) => o.active !== false).map((o) => (
            <View key={o.id} style={s.option}>
              <CT style={{ flex: 1 }}>{o.name}</CT>
              {o.priceCents > 0 ? <CT style={{ color: client.muted }}>+ {formatBRL(o.priceCents)}</CT> : null}
              <View style={[s.radio, g.max > 1 && { borderRadius: 6 }]} />
            </View>
          ))}
        </View>
      ))}
      <View style={s.addBar}><CT bold style={{ color: "#fff", fontSize: 15 }}>Adicionar · {formatBRL(price.from)}</CT></View>
    </View>
  );
}

/** Topo da loja como o cliente vê: capa, logo, nome e o pedido mínimo. */
export function PreviewStoreHead({ name, logo, cover, minOrder, prep, open }: {
  name: string; logo: string | null; cover: string | null; minOrder: number; prep: number; open: boolean;
}) {
  return (
    <View style={{ backgroundColor: client.surface }}>
      {cover ? <Image source={{ uri: cover }} style={s.cover} accessibilityIgnoresInvertColors />
        : <View style={[s.cover, s.noPhoto]}><CT style={{ color: client.muted, fontSize: 12 }}>Sem foto de capa</CT></View>}
      <View style={s.head}>
        <View style={s.logoWrap}>
          {logo ? <Image source={{ uri: logo }} style={s.logo} accessibilityIgnoresInvertColors />
            : <View style={[s.logo, s.noPhoto]}><CT bold style={{ fontSize: 22, color: client.muted }}>{name.trim().slice(0, 1).toUpperCase()}</CT></View>}
        </View>
        <CT bold style={{ fontSize: 20 }}>{name}</CT>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <View style={s.pill}><Ionicons name="ellipse" size={9} color={open ? client.success : "#B91C1C"} /><CT style={{ fontSize: 12 }}>{open ? "Aberta" : "Fechada"}</CT></View>
          <View style={s.pill}><Ionicons name="time-outline" size={14} color={client.muted} /><CT style={{ fontSize: 12 }}>{prep}-{prep + 15} min</CT></View>
          {minOrder > 0 ? <View style={s.pill}><Ionicons name="bag-outline" size={14} color={client.muted} /><CT style={{ fontSize: 12 }}>Mínimo {formatBRL(minOrder)}</CT></View> : null}
        </View>
      </View>
    </View>
  );
}

/** Moldura: deixa claro que é uma prévia, com a "cara" do app do cliente. */
export function PreviewFrame({ children, label = "Assim o cliente vê no app" }: { children: React.ReactNode; label?: string }) {
  return (
    <View style={s.frame} accessibilityLabel={label}>
      <View style={s.frameBar}><Ionicons name="eye-outline" size={14} color={client.muted} /><CT bold style={{ fontSize: 12, color: client.muted }}>{label}</CT></View>
      {children}
    </View>
  );
}

const s = StyleSheet.create({
  frame: { backgroundColor: client.bg, borderRadius: 18, overflow: "hidden", borderWidth: 1, borderColor: "#3A3C44" },
  frameBar: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: client.soft },
  row: { flexDirection: "row", gap: 14, backgroundColor: client.surface, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: client.line },
  photo: { width: 96, height: 96, borderRadius: 14 },
  noPhoto: { backgroundColor: client.soft, alignItems: "center", justifyContent: "center", gap: 6 },
  badge: { backgroundColor: client.successSoft, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 },
  hero: { width: "100%", aspectRatio: 4 / 3 },
  groupHead: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: client.soft, paddingHorizontal: 16, paddingVertical: 10 },
  required: { backgroundColor: client.text, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  option: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, minHeight: 48, borderBottomWidth: 1, borderBottomColor: client.line },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: "#C9C9D1" },
  addBar: { margin: 16, backgroundColor: client.accent, borderRadius: 14, minHeight: 50, alignItems: "center", justifyContent: "center", opacity: 0.9 },
  cover: { width: "100%", height: 150 },
  head: { backgroundColor: client.surface, marginTop: -18, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, paddingTop: 40, gap: 10 },
  logoWrap: { position: "absolute", top: -32, left: 16, padding: 3, borderRadius: 20, backgroundColor: client.surface },
  logo: { width: 60, height: 60, borderRadius: 16 },
  pill: { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: client.bg, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
});
