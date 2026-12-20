/** Confere o formato do e-mail (o mesmo critério do banco). Não confirma que a caixa existe. */
export function isValidEmail(value: string): boolean {
  const v = value.trim();
  return v.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);
}
