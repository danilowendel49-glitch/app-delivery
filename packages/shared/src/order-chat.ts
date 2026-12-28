// Chat do pedido: três conversas separadas, sem telefone. Mesmas regras de public.send_order_message.
import type { OrderStatus } from "./order-status";

export type ChatChannel = "loja_cliente" | "entregador_cliente" | "loja_entregador";
export type ChatRole = "loja" | "cliente" | "entregador";
export type ChatMessage = { id: number; channel: ChatChannel; sender_role: ChatRole; body: string; created_at: string };

export const CHAT_OPEN_STATUSES: readonly OrderStatus[] = ["enviado_loja", "aceito", "em_preparo", "pronto", "coletado"];
/** Dá para mandar mensagem só com o pedido em andamento; depois fica só a leitura. */
export const isChatOpen = (status: OrderStatus) => CHAT_OPEN_STATUSES.includes(status);

/** Conversas que cada um vê, com o nome da outra ponta. As do entregador só existem quando o pedido tem entregador. */
export function chatChannelsFor(me: ChatRole, hasPartner: boolean): { channel: ChatChannel; with: string }[] {
  const all: { channel: ChatChannel; roles: [ChatRole, ChatRole]; needsPartner: boolean }[] = [
    { channel: "loja_cliente", roles: ["loja", "cliente"], needsPartner: false },
    { channel: "entregador_cliente", roles: ["entregador", "cliente"], needsPartner: true },
    { channel: "loja_entregador", roles: ["loja", "entregador"], needsPartner: true },
  ];
  const NAMES: Record<ChatRole, string> = { loja: "Loja", cliente: "Cliente", entregador: "Entregador" };
  return all.filter((c) => c.roles.includes(me) && (!c.needsPartner || hasPartner))
    .map((c) => ({ channel: c.channel, with: NAMES[c.roles.find((r) => r !== me)!] }));
}

/** Mensagens da outra ponta que chegaram depois da última vez que a pessoa abriu a conversa. */
export function unreadCount(messages: Pick<ChatMessage, "sender_role" | "created_at">[], me: ChatRole, lastSeenAt: string | null): number {
  return messages.filter((m) => m.sender_role !== me && (!lastSeenAt || m.created_at > lastSeenAt)).length;
}

/** Respostas rápidas para quem está com pressa (loja na cozinha, entregador na moto). */
export const CHAT_QUICK_REPLIES: Record<ChatRole, string[]> = {
  loja: ["Seu pedido já está sendo preparado.", "Seu pedido está pronto e já vai sair.", "Pode deixar, vamos anotar."],
  entregador: ["Estou a caminho.", "Cheguei, estou na frente.", "Não achei o endereço, pode me ajudar?"],
  cliente: ["Ok, obrigado!", "Estou esperando no portão.", "Pode deixar na portaria."],
};

/**
 * Respostas prontas da loja conforme a conversa e a etapa do pedido.
 * Antes eram sempre as mesmas três, e o pedido recém-chegado oferecia "Seu pedido está pronto".
 */
export function storeQuickReplies(channel: ChatChannel, status: OrderStatus, type: "entrega" | "retirada" = "entrega"): string[] {
  if (channel === "loja_entregador") {
    return status === "pronto"
      ? ["O pedido já está pronto no balcão.", "Pode entrar pela frente.", "Confira a bebida, vai separada."]
      : ["Falta pouco, uns 5 minutos.", "Pode vir, já está quase pronto.", "Confira a bebida, vai separada."];
  }
  if (channel !== "loja_cliente") return [];
  switch (status) {
    case "enviado_loja": return ["Recebemos seu pedido, já vamos confirmar.", "Um item está em falta. Podemos trocar?"];
    case "aceito":
    case "em_preparo": return ["Seu pedido já está sendo preparado.", "Vai atrasar uns 10 minutos, desculpe.", "Um item está em falta. Podemos trocar?", "Pode deixar, vamos anotar."];
    case "pronto": return type === "retirada"
      ? ["Seu pedido está pronto, pode vir buscar.", "Pode deixar, vamos anotar."]
      : ["Seu pedido está pronto e esperando o entregador.", "Pode deixar, vamos anotar."];
    case "coletado": return ["Seu pedido já saiu para entrega.", "Qualquer coisa, é só chamar aqui."];
    default: return [];
  }
}
