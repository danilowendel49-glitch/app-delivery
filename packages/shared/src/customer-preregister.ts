import { BRAND_NAME } from "./locale";
import { formatPhoneBR, normalizePhoneBR } from "./phone";

/**
 * Mensagem que a central manda ao cliente depois do pré-cadastro.
 * Sem senha: o cliente entra com o próprio celular e recebe um código. No primeiro acesso ele lê e aceita os termos.
 */
export function preregisterMessage(o: { name: string; phone: string; appUrl: string; cityName?: string }): string {
  const name = o.name.trim().replace(/\s+/g, " ") || "tudo bem";
  const e164 = normalizePhoneBR(o.phone);
  const phone = e164 ? formatPhoneBR(e164) : o.phone.trim();
  return [
    `Olá, ${name}! Seu cadastro no ${BRAND_NAME}${o.cityName ? ` de ${o.cityName}` : ""} está pronto.`,
    "",
    `1. Abra o app: ${o.appUrl}`,
    `2. Entre com o seu celular ${phone}. Chega um código por SMS, não precisa de senha.`,
    "3. Na primeira vez, leia e aceite os termos de uso. Seu nome e endereço já vão estar lá.",
    "",
    "Qualquer dúvida, é só responder esta mensagem.",
  ].join("\n");
}

/** Link do WhatsApp para a central mandar a mensagem ao número que ela mesma digitou. Null se o número não for válido. */
export function preregisterWhatsappLink(phone: string, message: string): string | null {
  const e164 = normalizePhoneBR(phone);
  if (!e164) return null;
  return `https://wa.me/${e164.slice(1)}?text=${encodeURIComponent(message)}`;
}
