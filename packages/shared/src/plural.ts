/**
 * Número com a palavra no singular ou no plural, para não aparecer "1 pedidos" nem "pedido(s)".
 * Ex.: plural(1, "pedido", "pedidos") → "1 pedido"; plural(0, "loja ativa", "lojas ativas") → "0 lojas ativas".
 */
export function plural(n: number, one: string, many: string): string {
  return `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}`;
}
