/**
 * Bloqueio do código de login e do segundo fator: 3 erros seguidos travam por 15 minutos.
 * A contagem fica no banco (funções login_status e login_failed); aqui ficam só a leitura e os avisos.
 */
export type LoginGuard = { locked: boolean; secondsLeft: number; attemptsLeft: number };

const OPEN: LoginGuard = { locked: false, secondsLeft: 0, attemptsLeft: 3 };

/** Lê a resposta do banco. Se vier algo estranho (ou o banco falhar), não trava a tela de login. */
export function parseLoginGuard(raw: unknown): LoginGuard {
  if (!raw || typeof raw !== "object") return OPEN;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : fallback);
  return { locked: r.locked === true, secondsLeft: num(r.seconds_left, 0), attemptsLeft: num(r.attempts_left, 3) };
}

/** "em 15 minutos", "em 1 minuto". Arredonda para cima para a pessoa não tentar antes da hora. */
export function waitText(seconds: number): string {
  const min = Math.max(1, Math.ceil(seconds / 60));
  return min === 1 ? "em 1 minuto" : `em ${min} minutos`;
}

export function loginBlockedMessage(g: LoginGuard): string {
  return `Muitas tentativas erradas. Tente de novo ${waitText(g.secondsLeft)} ou fale com a central.`;
}

/** Aviso depois de um código errado, com as tentativas que restam. */
export function wrongCodeMessage(g: LoginGuard): string {
  if (g.locked) return loginBlockedMessage(g);
  if (g.attemptsLeft === 1) return "Código errado ou vencido. Você ainda tem 1 tentativa.";
  return `Código errado ou vencido. Você ainda tem ${g.attemptsLeft} tentativas.`;
}

/** O Supabase devolve a recusa do segundo fator em inglês ou com a nossa mensagem do banco. */
export function secondFactorErrorMessage(message: string | undefined): string {
  if (message && /muitas tentativas/i.test(message)) return "Muitas tentativas erradas. Espere 15 minutos e tente de novo.";
  return "Código errado. Confira no aplicativo autenticador e tente de novo.";
}
