/** Mensagem do banco (já em português) sem o prefixo técnico. */
export function friendly(err: { message?: string } | null | undefined, fallback = "Não deu certo. Tente de novo."): string {
  const m = err?.message?.trim();
  if (!m || /fetch|network|JWT|permission denied/i.test(m)) return fallback;
  return m;
}
