/**
 * Telas do painel da loja que o dono libera para cada funcionário.
 * As chaves são as de app.store_screens() no banco. Suporte é de toda a equipe; Equipe é só do dono.
 */
export const STORE_SCREENS = [
  ["pedidos", "Pedidos", "Aceitar, preparar, lançar pedido e abrir ou fechar a loja"],
  ["cardapio", "Cardápio", "Produtos, preços, categorias e pausa de item"],
  ["numeros", "Dashboard", "Vendas e números da loja"],
  ["cupons", "Cupons", "Ver, criar e desligar cupons da loja"],
  ["avaliacoes", "Avaliações", "Responder avaliações"],
  ["repasses", "Repasses", "Ver os repasses e o extrato"],
  ["dados", "Horários e loja", "Dados da loja e horário de funcionamento"],
] as const;
export type StoreScreen = (typeof STORE_SCREENS)[number][0];

export const DEFAULT_STAFF_SCREENS: StoreScreen[] = ["pedidos", "cardapio"];

type StoreRole = { role: string; store_id: string | null; permissions?: string[] | null };

/** Telas que a pessoa pode usar nesta loja. O dono usa todas. */
export function storeScreensFor(roles: StoreRole[], storeId: string): StoreScreen[] {
  const mine = roles.filter((r) => r.store_id === storeId);
  if (mine.some((r) => r.role === "loja_dono")) return STORE_SCREENS.map(([k]) => k);
  const allowed = new Set(mine.filter((r) => r.role === "loja_funcionario").flatMap((r) => r.permissions ?? []));
  return STORE_SCREENS.map(([k]) => k).filter((k) => allowed.has(k));
}

export const isStoreOwner = (roles: StoreRole[], storeId: string) => roles.some((r) => r.store_id === storeId && r.role === "loja_dono");

/** Resumo para a lista da equipe: "Pedidos, Cardápio" ou "Nenhuma tela". */
export function storeScreensText(screens: readonly string[]): string {
  const names = STORE_SCREENS.filter(([k]) => screens.includes(k)).map(([, label]) => label);
  return names.length === STORE_SCREENS.length ? "Todas as telas" : names.length ? names.join(", ") : "Nenhuma tela";
}
