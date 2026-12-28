import { formatBRL } from "@app/shared";
import { router, usePathname, type Href } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { useCart } from "../lib/cart";
import { useCity } from "../lib/city";
import { useSession } from "../lib/session";
import { WIDE_PAGE } from "../lib/wide";
import { theme, font, fonts, radius } from "../theme";
import { NoticesBell } from "./notices-bell";
import { Icon, T } from "./ui";

const LINKS: { href: Href; path: string; label: string }[] = [
  { href: "/", path: "/", label: "Início" },
  { href: "/promocoes", path: "/promocoes", label: "Promoções" },
  { href: "/fidelidade", path: "/fidelidade", label: "Fidelidade" },
  { href: "/pedidos", path: "/pedidos", label: "Pedidos" },
];

/**
 * Menu do site no computador (no lugar do menu de baixo do celular), como nos sites de delivery grandes:
 * marca, cidade, links, busca, avisos, conta e sacola sempre à vista.
 */
export function WebTopBar() {
  const path = usePathname();
  const { city } = useCity();
  const { session } = useSession();
  const { cart, count, subtotalCents } = useCart();
  const go = (href: Href) => (path === href ? undefined : router.navigate(href));

  return (
    <View style={s.bar} accessibilityRole="header">
      <View style={s.inner}>
        <Pressable onPress={() => go("/")} accessibilityRole="link" accessibilityLabel={`${theme.title}, início`}>
          <T v="h2" style={s.brand}>{theme.title}</T>
        </Pressable>
        <Pressable onPress={() => router.push("/cidade")} style={s.city} accessibilityRole="button" accessibilityLabel={`Cidade: ${city?.name ?? ""}. Trocar`}>
          <Icon name="location" size={15} color={theme.accent} />
          <T v="title" style={{ fontSize: font.sm }} lines={1}>{city ? `${city.name}, ${city.state}` : "Escolher cidade"}</T>
          <Icon name="chevron-down" size={13} color={theme.muted} />
        </Pressable>
        <View style={s.links} accessibilityRole="menubar">
          {LINKS.map((l) => {
            const on = path === l.path;
            return (
              <Pressable key={l.path} onPress={() => go(l.href)} style={s.link} accessibilityRole="link" accessibilityState={{ selected: on }}>
                <T v="title" style={{ fontSize: font.md, color: on ? theme.accentText : theme.text }}>{l.label}</T>
                {on ? <View style={s.linkLine} /> : null}
              </Pressable>
            );
          })}
        </View>
        <Pressable onPress={() => router.push("/buscar")} style={s.search} accessibilityRole="search" accessibilityLabel="Buscar lojas e produtos">
          <Icon name="search" size={16} color={theme.accent} />
          <T v="muted" style={{ flex: 1 }} lines={1}>Buscar pizza, lanche, açaí…</T>
        </Pressable>
        <NoticesBell style={s.iconBtn} color={theme.text} />
        <Pressable onPress={() => router.push(session ? "/perfil" : "/entrar")} style={s.account} accessibilityRole="button" accessibilityLabel={session ? "Perfil" : "Entrar"}>
          <Icon name={session ? "person" : "person-outline"} size={17} />
          <T v="title" style={{ fontSize: font.md }}>{session ? "Perfil" : "Entrar"}</T>
        </Pressable>
        <Pressable onPress={() => router.push("/sacola")} style={[s.bag, count > 0 && s.bagFull]} accessibilityRole="button"
          accessibilityLabel={count > 0 ? `Sacola, ${count} ${count === 1 ? "item" : "itens"}, ${formatBRL(subtotalCents)}` : "Sacola vazia"}>
          <Icon name="bag-handle" size={17} color={count > 0 ? theme.onColor : theme.text} />
          <T v="title" style={{ fontSize: font.md, color: count > 0 ? theme.onColor : theme.text }}>
            {count > 0 && cart ? formatBRL(subtotalCents) : "Sacola"}
          </T>
          {count > 0 ? <View style={s.bagCount}><T v="title" style={{ fontSize: font.xs, color: theme.accentText }}>{count}</T></View> : null}
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  bar: { width: "100%", backgroundColor: theme.surface, borderBottomWidth: 1, borderBottomColor: theme.line, alignItems: "center", zIndex: 10 },
  inner: { width: "100%", maxWidth: WIDE_PAGE, height: 68, paddingHorizontal: 24, flexDirection: "row", alignItems: "center", gap: 16 },
  brand: { color: theme.accent, fontFamily: fonts.heavy, fontSize: font.xl, letterSpacing: -0.4 },
  city: { flexDirection: "row", alignItems: "center", gap: 5, height: 36, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: theme.soft, maxWidth: 220 },
  links: { flexDirection: "row", alignItems: "center", gap: 4 },
  link: { height: 68, paddingHorizontal: 10, justifyContent: "center" },
  linkLine: { position: "absolute", left: 10, right: 10, bottom: 0, height: 3, borderRadius: radius.pill, backgroundColor: theme.accent },
  search: { flex: 1, minWidth: 140, flexDirection: "row", alignItems: "center", gap: 8, height: 40, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: theme.soft },
  iconBtn: { width: 40, height: 40, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: theme.soft },
  account: { flexDirection: "row", alignItems: "center", gap: 6, height: 40, paddingHorizontal: 12, borderRadius: radius.pill },
  bag: { flexDirection: "row", alignItems: "center", gap: 6, height: 40, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, borderColor: theme.border },
  bagFull: { backgroundColor: theme.accent, borderColor: theme.accent },
  bagCount: { minWidth: 20, height: 20, borderRadius: radius.pill, paddingHorizontal: 5, backgroundColor: theme.onColor, alignItems: "center", justifyContent: "center" },
});
