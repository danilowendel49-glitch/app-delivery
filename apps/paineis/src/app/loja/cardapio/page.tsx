import { MenuPage } from "@/components/loja/menu-page";

// Mesma razão da página de pedidos: só aparece depois do login.
export const instant = false;

export default function Page() {
  return <MenuPage />;
}
