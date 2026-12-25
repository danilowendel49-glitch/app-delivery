/**
 * Dinheiro é sempre um número inteiro de centavos. Nunca use float para valores.
 * Ex.: R$ 34,90 => 3490
 */
export type Cents = number;

export function assertCents(value: number): Cents {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`Valor em centavos inválido: ${value}`);
  }
  return value;
}

/** Converte reais digitados ("34,90", "34.90", "1.234,50") em centavos. */
export function parseBRL(input: string): Cents {
  const clean = input.replace(/[R$\s]/g, "");
  const match = /^(-)?(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{1,2}))?$/.exec(clean) ??
    /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(clean);
  if (!match) throw new Error(`Valor em reais inválido: ${input}`);
  const [, sign, intPart = "0", decPart = ""] = match;
  const reais = Number(intPart.replace(/\./g, ""));
  const centavos = Number(decPart.padEnd(2, "0"));
  const total = reais * 100 + centavos;
  return assertCents(sign ? -total : total);
}

/** Igual a parseBRL, mas devolve null em vez de dar erro: use enquanto a pessoa ainda está digitando ("80,"). */
export function parseBRLOrNull(input: string): Cents | null {
  try { return parseBRL(input); } catch { return null; }
}

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** Formata centavos para exibição: 3490 => "R$ 34,90". */
export function formatBRL(cents: Cents): string {
  assertCents(cents);
  // "cents || 0" tira o zero negativo (-0), que aparecia como "-R$ 0,00"
  return brl.format((cents || 0) / 100).replace(/[\u00a0\u202f]/g, " ");
}

/** Aplica um percentual em pontos-base (800 = 8%) arredondando para o centavo mais próximo. */
export function percentOf(cents: Cents, basisPoints: number): Cents {
  assertCents(cents);
  assertCents(basisPoints);
  return Math.round((cents * basisPoints) / 10_000);
}
