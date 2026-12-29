/**
 * Gorjeta por Pix direto ao entregador (o dinheiro não passa pelo app).
 * Aqui ficam: os tipos de chave aceitos, a limpeza da chave e o código "Pix copia e cola" com o valor.
 */
import { isValidCPF, onlyDigits } from "./cpf";
import { formatPhoneBR, normalizePhoneBR } from "./phone";

export const TIP_KEY_TYPES = [
  ["aleatoria", "Chave aleatória"],
  ["celular", "Celular"],
  ["email", "E-mail"],
  ["cpf", "CPF"],
] as const;
export type TipKeyType = (typeof TIP_KEY_TYPES)[number][0];

export const TIP_MIN_CENTS = 100;
export const TIP_MAX_CENTS = 20000;
export const TIP_SUGGESTIONS = [200, 500, 1000] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

/** Deixa a chave no formato que o banco aceita. Devolve null quando não vale para o tipo escolhido. */
export function normalizeTipKey(type: TipKeyType, raw: string): string | null {
  const v = raw.trim();
  if (type === "aleatoria") {
    const k = v.toLowerCase();
    return UUID.test(k) ? k : null;
  }
  if (type === "celular") return normalizePhoneBR(v);
  if (type === "email") {
    const k = v.toLowerCase();
    return EMAIL.test(k) && k.length <= 77 ? k : null;
  }
  return isValidCPF(v) ? onlyDigits(v) : null;
}

/** De que tipo é uma chave já salva. */
export function tipKeyType(key: string): TipKeyType {
  if (key.startsWith("+55")) return "celular";
  if (key.includes("@")) return "email";
  if (/^\d{11}$/.test(key)) return "cpf";
  return "aleatoria";
}

/** Como mostrar a chave salva para o próprio entregador. */
export function tipKeyLabel(key: string): string {
  const type = TIP_KEY_TYPES.find(([k]) => k === tipKeyType(key));
  // Celular guardado como +5562900000008 aparece como (62) 90000-0008, do jeito que a pessoa lê
  const shown = type?.[0] === "celular" ? formatPhoneBR(key) : key;
  return `${type ? type[1] : "Chave"}: ${shown}`;
}

/** Valor da gorjeta dentro do limite (R$ 1,00 a R$ 200,00)? */
export const tipAmountOk = (cents: number) => Number.isInteger(cents) && cents >= TIP_MIN_CENTS && cents <= TIP_MAX_CENTS;

/** CRC16 CCITT-FALSE, o que o Pix usa no fim do código. */
export function crc16(text: string): string {
  let crc = 0xffff;
  for (let i = 0; i < text.length; i++) {
    crc ^= text.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

const field = (id: string, value: string) => `${id}${String(value.length).padStart(2, "0")}${value}`;

/** Só letras sem acento, números e espaço, em maiúsculas, como o padrão do Pix pede. */
const plain = (text: string, max: number, fallback: string) => {
  const t = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9 ]/g, " ").replace(/\s+/g, " ").trim().toUpperCase().slice(0, max).trim();
  return t || fallback;
};

/** Código "Pix copia e cola" para o cliente pagar a gorjeta na chave do entregador, já com o valor. */
export function tipPixCode(p: { key: string; amountCents: number; name: string; city: string }): string {
  if (!tipAmountOk(p.amountCents)) throw new Error("Valor de gorjeta fora do limite");
  const amount = `${Math.floor(p.amountCents / 100)}.${String(p.amountCents % 100).padStart(2, "0")}`;
  const body =
    field("00", "01") +
    field("26", field("00", "br.gov.bcb.pix") + field("01", p.key)) +
    field("52", "0000") +
    field("53", "986") +
    field("54", amount) +
    field("58", "BR") +
    field("59", plain(p.name, 25, "ENTREGADOR")) +
    field("60", plain(p.city, 15, "BRASIL")) +
    field("62", field("05", "***")) +
    "6304";
  return body + crc16(body);
}

export type TipInfo = { available: boolean; partner_name?: string; pix_key?: string; city?: string; tipped_cents: number | null };
