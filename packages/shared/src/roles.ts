/** Papéis (docs/02-especificacao.md, seção 2). */
export const ROLES = [
  "rede_admin",
  "cidade_admin",
  "cidade_operador",
  "loja_dono",
  "loja_funcionario",
  "parceiro",
  "cliente",
] as const;
export type Role = (typeof ROLES)[number];
