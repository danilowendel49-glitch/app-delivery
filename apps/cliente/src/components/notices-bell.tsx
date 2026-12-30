// Sininho do início: leva à central de avisos e mostra quantos não foram lidos.
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { theme, fonts, radius } from "../theme";
import { Icon } from "./ui";

export function NoticesBell({ style, color = theme.onColor }: { style?: StyleProp<ViewStyle>; color?: string }) {
  const { session } = useSession();
  const [unread, setUnread] = useState(0);
  useFocusEffect(useCallback(() => {
    if (!session) { setUnread(0); return; }
    let active = true;
    supabase.rpc("my_notices_unread").then(({ data }) => { if (active && typeof data === "number") setUnread(data); });
    return () => { active = false; };
  }, [session]));
  if (!session) return null;
  return (
    <Pressable onPress={() => router.push("/avisos")} style={style} accessibilityRole="button"
      accessibilityLabel={unread ? `Avisos, ${unread} não ${unread === 1 ? "lido" : "lidos"}` : "Avisos"}>
      <Icon name={unread ? "notifications" : "notifications-outline"} size={17} color={color} />
      {unread ? <View style={s.badge}><Text style={s.badgeText} allowFontScaling={false} numberOfLines={1}>{unread > 9 ? "9+" : unread}</Text></View> : null}
    </Pressable>
  );
}

const s = StyleSheet.create({
  badge: {
    // Selo um pouco maior e com a letra presa ao tamanho dele: "9+" não sai do círculo
    position: "absolute", top: -4, right: -6, minWidth: 22, height: 20, borderRadius: radius.pill, paddingHorizontal: 5,
    backgroundColor: theme.accent, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: theme.onColor,
  },
  badgeText: { color: theme.onColor, fontFamily: fonts.bold, fontSize: 11, lineHeight: 14, includeFontPadding: false, textAlignVertical: "center" },
});
