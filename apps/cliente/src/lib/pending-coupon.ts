// Cupom que veio de uma notificação: a sacola/pagamento já preenche na próxima vez que abrir.
let pending: string | null = null;

export function setPendingCoupon(code: string) {
  pending = code;
}

/** Pega o cupom guardado (uma vez só). */
export function takePendingCoupon(): string | null {
  const c = pending;
  pending = null;
  return c;
}
