import { OrdersPage } from "@/components/loja/orders-page";

// A área da loja só aparece depois do login (a página espera a sessão), então não entra
// na checagem de navegação instantânea do Next.js.
export const instant = false;

export default function Page() {
  return <OrdersPage />;
}
