/** Percentuais guardados em pontos-base (8% = 800). Nunca float no banco. */

/** "8", "8,5", "8.25%" -> 800, 850, 825. Vazio devolve null. Inválido ou fora de 0 a max devolve undefined. */
export function parsePercentBp(input: string, maxBp = 10000): number | null | undefined {
  const clean = input.replace(/[%\s]/g, "").replace(",", ".");
  if (clean === "") return null;
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(clean)) return undefined;
  const [int, dec = ""] = clean.split(".");
  const bp = Number(int) * 100 + Number(dec.padEnd(2, "0"));
  return bp > maxBp ? undefined : bp;
}

/** 800 -> "8", 850 -> "8,5", 825 -> "8,25" (para caixas de digitação). */
export function bpToInput(bp: number): string {
  const dec = String(bp % 100).padStart(2, "0").replace(/0+$/, "");
  return `${Math.floor(bp / 100)}${dec ? `,${dec}` : ""}`;
}

/** 800 -> "8%". */
export const formatBp = (bp: number) => `${bpToInput(bp)}%`;
