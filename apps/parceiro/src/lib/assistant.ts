// Conversa do entregador com a assistente virtual (inteligência artificial).
// O app só lê a conversa; quem grava e responde é a função do servidor "assistente".
import { supabase } from "./supabase";

export type AssistantMessage = { id: string; role: "user" | "assistant"; body: string; created_at: string };
export type AssistantReply = { chat_id: string; reply: string; handed_off: boolean; remaining_today: number; simulated: boolean };
export type PartnerAi = { enabled: boolean; city_id?: string; city?: string };

/** A cidade ligou a assistente do entregador? (e qual é a cidade dele) */
export async function loadPartnerAi(): Promise<PartnerAi> {
  const { data } = await supabase.rpc("partner_ai_info");
  return (data as PartnerAi | null) ?? { enabled: false };
}

/** Conversa recente (últimas 12 horas), para continuar de onde parou. */
export async function loadRecentChat(profileId: string, cityId: string) {
  const since = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString();
  const { data: chat } = await supabase.from("assistant_chats").select("id, status")
    .eq("profile_id", profileId).eq("city_id", cityId).eq("audience", "parceiro").gte("updated_at", since)
    .order("updated_at", { ascending: false }).limit(1).maybeSingle();
  if (!chat) return null;
  const { data } = await supabase.from("assistant_messages").select("id, role, body, created_at").eq("chat_id", chat.id).order("id").limit(200);
  const messages = (data ?? []).map((m) => ({ id: String(m.id), role: m.role as "user" | "assistant", body: m.body, created_at: m.created_at }));
  return { id: chat.id, handedOff: chat.status === "encaminhada", messages };
}

export async function askAssistant(cityId: string, chatId: string | null, message: string): Promise<AssistantReply> {
  const { data, error } = await supabase.functions.invoke("assistente", { body: { city_id: cityId, chat_id: chatId, message, audience: "parceiro" } });
  if (error) {
    const body = await (error as { context?: Response }).context?.json?.().catch(() => null);
    throw new Error(body?.error ?? "Não deu para conversar agora. Tente de novo em instantes.");
  }
  return data as AssistantReply;
}
