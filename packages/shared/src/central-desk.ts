/**
 * Regras pequenas da mesa de operação da Central da cidade (melhorias 5 a 10 do levantamento de 27/12).
 * Nada aqui muda pedido, dinheiro ou despacho: é só o que a tela mostra, toca e filtra.
 */

/**
 * Nome curto de uma pessoa na fila: "João Silva Souza" vira "João S.".
 * Nome que termina em número (cadastro de teste, "Entregador Sim Orizona 14") guarda o número: "Entregador S. 14".
 * Sem ele todos os de teste ficam iguais na tela.
 */
export function personShortName(full: string | null | undefined, fallback = "Entregador"): string {
  const parts = (full ?? "").replace(/\s*\(teste\)\s*/gi, " ").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return fallback;
  const second = parts[1];
  if (!second) return parts[0]!;
  // "Entregador 12" continua inteiro: inicial de número não ajuda a separar duas pessoas
  if (!/^\p{L}/u.test(second)) return `${parts[0]} ${second}`;
  const last = parts[parts.length - 1]!;
  const number = parts.length > 2 && /^\d+$/.test(last) ? ` ${last}` : "";
  return `${parts[0]} ${second[0]!.toUpperCase()}.${number}`;
}

/** Quem está cuidando: a fila inteira, só o que eu assumi, ou o que precisa de atenção e ninguém assumiu. */
export type DeskOwner = "todos" | "meus" | "ninguem";

export type DeskOwnerEntry = {
  level: "late" | "risk" | "ok";
  /** Encomenda e corrida não têm "Estou cuidando": contam como de ninguém quando pedem atenção. */
  ride?: boolean;
  claimedAt?: string | null;
  claimedByMe?: boolean | null;
};

export function deskOwnerMatch(owner: DeskOwner, e: DeskOwnerEntry): boolean {
  if (owner === "todos") return true;
  if (owner === "meus") return !e.ride && Boolean(e.claimedAt) && Boolean(e.claimedByMe);
  return e.level !== "ok" && (Boolean(e.ride) || !e.claimedAt);
}

export const DESK_OWNER_LABEL: Record<DeskOwner, string> = { todos: "Todos", meus: "Meus", ninguem: "Ninguém assumiu" };

/** Os três sons da Central, do mais grave para o menos grave. */
export type DeskTone = "emergencia" | "novo" | "atraso";

export const DESK_TONE_TEXT: Record<DeskTone, { name: string; when: string }> = {
  emergencia: { name: "Sirene", when: "emergência acionada numa corrida de mototáxi" },
  novo: { name: "Dois bipes agudos", when: "pedido novo esperando a loja aceitar" },
  atraso: { name: "Dois toques graves", when: "atraso que ninguém assumiu, ou lembrete que venceu" },
};

/** Quais sons tocam agora. Tocam em sequência, o mais grave primeiro. */
export function deskTones(s: { emergencies: number; waitingStore: number; lateUnowned: number; remindersDue: number }): DeskTone[] {
  const out: DeskTone[] = [];
  if (s.emergencies > 0) out.push("emergencia");
  if (s.waitingStore > 0) out.push("novo");
  if (s.lateUnowned > 0 || s.remindersDue > 0) out.push("atraso");
  return out;
}

/** Uma nota do som: frequência (Hz), quando começa e quanto dura (s), e a onda do oscilador. */
export type DeskNote = { hz: number; at: number; dur: number; wave?: "sine" | "square" | "triangle" };

/** As notas de cada som. "novo" é o mesmo aviso que a Central e a loja já tocavam. */
export const DESK_TONE_NOTES: Record<DeskTone, DeskNote[]> = {
  novo: [{ hz: 880, at: 0, dur: 0.2 }, { hz: 880, at: 0.25, dur: 0.2 }],
  atraso: [{ hz: 392, at: 0, dur: 0.42, wave: "triangle" }, { hz: 311, at: 0.5, dur: 0.55, wave: "triangle" }],
  emergencia: [
    { hz: 988, at: 0, dur: 0.16, wave: "square" }, { hz: 740, at: 0.18, dur: 0.16, wave: "square" },
    { hz: 988, at: 0.36, dur: 0.16, wave: "square" }, { hz: 740, at: 0.54, dur: 0.16, wave: "square" },
    { hz: 988, at: 0.72, dur: 0.16, wave: "square" }, { hz: 740, at: 0.9, dur: 0.16, wave: "square" },
  ],
};

/** Quanto tempo o som leva, com uma folga antes do próximo. */
export function deskToneLength(tone: DeskTone): number {
  return Math.max(...DESK_TONE_NOTES[tone].map((n) => n.at + n.dur)) + 0.35;
}

/** Notas de uma rodada com vários sons, um depois do outro. */
export function deskRound(tones: DeskTone[]): DeskNote[] {
  let offset = 0;
  const out: DeskNote[] = [];
  for (const t of tones) {
    for (const n of DESK_TONE_NOTES[t]) out.push({ ...n, at: Math.round((n.at + offset) * 1000) / 1000 });
    offset += deskToneLength(t);
  }
  return out;
}

/** Andar na fila com as setas: sem nada escolhido, a seta para baixo vai para o primeiro e a para cima para o último. */
export function deskStep(current: number, count: number, dir: 1 | -1): number {
  if (count <= 0) return -1;
  if (current < 0 || current >= count) return dir === 1 ? 0 : count - 1;
  return Math.min(count - 1, Math.max(0, current + dir));
}
