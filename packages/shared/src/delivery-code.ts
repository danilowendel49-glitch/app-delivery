// A confirmação de entrega devolve "false" quando o código está errado (a tentativa fica contada no
// banco). Aqui isso vira o mesmo aviso de erro que as telas já sabem mostrar.
export const WRONG_DELIVERY_CODE = "Código de entrega errado. Peça o código ao cliente. Depois de 5 tentativas erradas, só a central confirma a entrega.";

export function deliveryCodeResult<E extends { message: string }>(
  res: { data: unknown; error: E | null },
): { error: E | { message: string } | null } {
  if (res.error) return { error: res.error };
  return { error: res.data === false ? { message: WRONG_DELIVERY_CODE } : null };
}
