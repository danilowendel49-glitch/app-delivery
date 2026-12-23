/**
 * Telas do painel da cidade que o franqueado libera por pessoa (subgerente).
 * Central e Pedidos são de toda a equipe. A lista é a mesma de app.city_screens() no banco.
 */
export const CITY_SCREENS = [
  { key: "mapa", label: "Mapa", path: "/cidade/mapa" },
  { key: "saude", label: "Saúde", path: "/cidade/saude" },
  { key: "dashboard", label: "Dashboard", path: "/cidade/dashboard" },
  { key: "relatorios", label: "Relatórios", path: "/cidade/relatorios" },
  { key: "pessoas", label: "Lojas e entregadores", path: "/cidade/pessoas" },
  { key: "lojas", label: "Gerenciar lojas", path: "/cidade/lojas" },
  { key: "avisos", label: "Avisos às lojas", path: "/cidade/avisos" },
  { key: "clientes", label: "Clientes", path: "/cidade/clientes" },
  { key: "avaliacoes", label: "Avaliações", path: "/cidade/avaliacoes" },
  { key: "suporte", label: "Suporte", path: "/cidade/suporte" },
  { key: "caixa", label: "Caixa", path: "/cidade/caixa" },
  { key: "repasses", label: "Repasses", path: "/cidade/repasses" },
  { key: "notas", label: "Notas", path: "/cidade/notas" },
  { key: "marketing", label: "Cupons e avisos", path: "/cidade/marketing" },
  { key: "premios", label: "Roleta e sorteios", path: "/cidade/premios" },
  { key: "fidelidade", label: "Extrato da fidelidade", path: "/cidade/fidelidade" },
  { key: "pico", label: "Horários de pico", path: "/cidade/pico" },
  { key: "taxas", label: "Taxas e regras", path: "/cidade/taxas" },
  { key: "pagamentos", label: "Pagamentos", path: "/cidade/pagamentos" },
] as const;
export type CityScreen = (typeof CITY_SCREENS)[number]["key"];

/** Lista vazia = todas as telas (operador de sempre). Com lista, só as telas dela. */
export function cityScreenAllowed(permissions: readonly string[] | null | undefined, screen: string): boolean {
  return !permissions || permissions.length === 0 || permissions.includes(screen);
}

/** A tela do endereço está liberada? Central, Pedidos e endereços fora da lista ficam sempre abertos. */
export function cityPathAllowed(permissions: readonly string[] | null | undefined, path: string): boolean {
  const screen = CITY_SCREENS.find((s) => path === s.path || path.startsWith(`${s.path}/`));
  return !screen || cityScreenAllowed(permissions, screen.key);
}

/** "Todas as telas" ou "Central, Pedidos, Mapa e Caixa". */
export function cityScreensText(permissions: readonly string[] | null | undefined): string {
  if (!permissions || permissions.length === 0) return "Todas as telas";
  const names = ["Central", "Pedidos", ...CITY_SCREENS.filter((s) => permissions.includes(s.key)).map((s) => s.label)];
  return names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;
}

/** Validade padrão do cupom: hoje + N dias, no formato do campo de data e hora (fim do dia). */
export function couponDefaultValidTo(days: number | null | undefined, now = new Date(), timeZone = "America/Sao_Paulo"): string | null {
  if (!days || days < 1) return null;
  const day = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now.getTime() + days * 86_400_000));
  // Goiás não tem horário de verão: UTC-3
  return new Date(`${day}T23:59:00-03:00`).toISOString();
}
