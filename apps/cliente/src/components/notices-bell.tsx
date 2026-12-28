// Sininho do início: leva à central de avisos e mostra quantos não foram lidos.
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { theme, font, fonts, radius } from "../theme";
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
      {unread ? <View style={s.badge}><Text style={s.badgeText}>{unread > 9 ? "9+" : unread}</Text></View> : null}
    </Pressable>
  );
}

const s = StyleSheet.create({
  badge: {
    position: "absolute", top: -3, right: -3, minWidth: 18, height: 18, borderRadius: radius.pill, paddingHorizontal: 4,
    backgroundColor: theme.accent, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: theme.onColor,
  },
  badgeText: { color: theme.onColor, fontFamily: fonts.bold, fontSize: font.xs },
});
