/**
 * Contas da demonstração (só existem no banco de demonstração, carregado por supabase/demo/*.sql).
 * Os botões de "entrar com um toque" só aparecem quando a demonstração está ligada
 * (NEXT_PUBLIC_DEMO=1 nos painéis, EXPO_PUBLIC_DEMO=1 nos apps).
 */
export const DEMO_PASSWORD = "demo1234";

export type DemoApp = "cliente" | "parceiro" | "paineis";

export interface DemoAccount {
  email: string;
  label: string;
  hint: string;
  app: DemoApp;
  /** Para onde ir depois de entrar (painéis). */
  home?: string;
}

export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  { email: "cliente@demo.app.br", label: "Cliente", hint: "Karoline, de Orizona", app: "cliente" },
  { email: "entregador@demo.app.br", label: "Entregador", hint: "Gabriel, de moto", app: "parceiro" },
  { email: "entregador2@demo.app.br", label: "Outro entregador", hint: "Para testar o despacho; também é mototaxista", app: "parceiro" },
  { email: "mototaxista@demo.app.br", label: "Mototaxista", hint: "Rafael, só mototáxi (a cidade aprova)", app: "parceiro" },
  // A mesma conta da loja entra no app empresarial e cai na área da loja (pedidos, cardápio, promoções)
  { email: "loja@demo.app.br", label: "Loja", hint: "Burger, Açaí, Container e Rústica, no celular", app: "parceiro" },
  { email: "loja@demo.app.br", label: "Loja", hint: "Burger, Açaí, Container e Rústica", app: "paineis", home: "/loja" },
  { email: "cidade@demo.app.br", label: "Franqueado da cidade", hint: "Orizona", app: "paineis", home: "/cidade" },
  { email: "operador@demo.app.br", label: "Operador da central", hint: "Orizona", app: "paineis", home: "/cidade" },
  { email: "rede@demo.app.br", label: "Dono da rede", hint: "Todas as cidades", app: "paineis", home: "/rede" },
];

export function demoAccountsFor(app: DemoApp): DemoAccount[] {
  return DEMO_ACCOUNTS.filter((a) => a.app === app);
}
