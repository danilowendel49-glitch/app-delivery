// Chat do pedido: quantas mensagens novas chegaram (para o botão "Conversar").
import { unreadCount, type ChatChannel, type ChatMessage, type ChatRole, realtimeTopic } from "@app/shared";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { supabase } from "./supabase";

export const chatSeenKey = (orderId: string, channel: ChatChannel) => `chat-visto-${orderId}-${channel}`;

/** Mensagens novas da outra ponta, somando as conversas que a pessoa participa. Atualiza ao vivo. */
export function useChatUnread(orderId: string | null, me: ChatRole) {
  const [count, setCount] = useState(0);
  const load = useCallback(async () => {
    if (!orderId) return;
    const { data } = await supabase.from("order_messages").select("channel, sender_role, created_at").eq("order_id", orderId).limit(300);
    const list = (data ?? []) as Pick<ChatMessage, "channel" | "sender_role" | "created_at">[];
    let total = 0;
    for (const ch of new Set(list.map((m) => m.channel))) {
      const seen = await AsyncStorage.getItem(chatSeenKey(orderId, ch)).catch(() => null);
      total += unreadCount(list.filter((m) => m.channel === ch), me, seen);
    }
    setCount(total);
  }, [orderId, me]);

  useFocusEffect(useCallback(() => {
    if (!orderId) return;
    void load();
    const ch = supabase.channel(realtimeTopic(`chat-novas-${orderId}-${me}`))
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "order_messages", filter: `order_id=eq.${orderId}` }, () => { void load(); })
      .subscribe();
    return () => { void supabase.removeChannel(ch); };
  }, [orderId, me, load]));
  return count;
}
