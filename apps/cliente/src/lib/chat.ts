// Chat do pedido: chave de "última vez que vi" e quantas mensagens novas chegaram.
import { unreadCount, type ChatChannel, type ChatMessage, realtimeTopic } from "@app/shared";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";

export const chatSeenKey = (orderId: string, channel: ChatChannel) => `chat-visto-${orderId}-${channel}`;

export function useChatUnread(orderId: string | null, version: number) {
  const [count, setCount] = useState(0);
  const load = useCallback(async () => {
    if (!orderId) return;
    const { data } = await supabase.from("order_messages").select("channel, sender_role, created_at").eq("order_id", orderId).limit(300);
    const list = (data ?? []) as Pick<ChatMessage, "channel" | "sender_role" | "created_at">[];
    let total = 0;
    for (const ch of new Set(list.map((m) => m.channel))) {
      const seen = await AsyncStorage.getItem(chatSeenKey(orderId, ch)).catch(() => null);
      total += unreadCount(list.filter((m) => m.channel === ch), "cliente", seen);
    }
    setCount(total);
  }, [orderId]);
  useEffect(() => {
    if (!orderId) return;
    let active = true;
    Promise.resolve().then(() => { if (active) void load(); });
    const ch = supabase.channel(realtimeTopic(`conversa-novas-${orderId}`))
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "order_messages", filter: `order_id=eq.${orderId}` }, () => { void load(); })
      .subscribe();
    return () => { active = false; void supabase.removeChannel(ch); };
  }, [orderId, load, version]);
  return count;
}
