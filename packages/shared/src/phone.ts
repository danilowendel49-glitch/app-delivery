/**
 * Telefone brasileiro para o login por código.
 * Aceita "(62) 99999-1234", "62999991234", "+55 62 99999-1234" e devolve "+5562999991234".
 * Devolve null quando não parece um celular/fixo brasileiro com DDD.
 */
export function normalizePhoneBR(input: string): string | null {
  let digits = input.replace(/\D/g, "");
  if (digits.startsWith("55") && digits.length >= 12) digits = digits.slice(2);
  if (digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length !== 10 && digits.length !== 11) return null;
  const ddd = Number(digits.slice(0, 2));
  if (ddd < 11 || ddd > 99) return null;
  if (digits.length === 11 && digits[2] !== "9") return null;
  return `+55${digits}`;
}

/** Mostra o telefone no formato "(62) 99999-1234". */
export function formatPhoneBR(e164: string): string {
  const d = e164.replace(/\D/g, "").replace(/^55/, "");
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return e164;
}

/** Esconde parte do telefone (o entregador só vê assim). Ex.: "(62) 9****-1234" */
export function maskPhoneBR(e164: string): string {
  const f = formatPhoneBR(e164);
  return f.replace(/(\(\d{2}\) \d)\d{3,4}/, (_m, start: string) => `${start}****`);
}

/** Link do WhatsApp (wa.me) com mensagem pronta. Devolve null se o telefone não for válido. */
export function whatsappLink(phone: string | null | undefined, text?: string): string | null {
  const e164 = phone ? normalizePhoneBR(phone) : null;
  if (!e164) return null;
  const base = `https://wa.me/${e164.slice(1)}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

/** Formata enquanto a pessoa digita: "6299" → "(62) 99", "62999991234" → "(62) 99999-1234". */
export function typePhoneBR(input: string): string {
  let d = input.replace(/\D/g, "");
  if (d.startsWith("55") && d.length > 11) d = d.slice(2);
  d = d.slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : "";
  const ddd = `(${d.slice(0, 2)}) `;
  const rest = d.slice(2);
  if (rest.length <= 4) return ddd + rest;
  const cut = d.length === 11 ? 5 : 4;
  return `${ddd}${rest.slice(0, cut)}-${rest.slice(cut)}`;
}
