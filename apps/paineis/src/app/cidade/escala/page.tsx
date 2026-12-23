import { redirect } from "next/navigation";

// A escala de entregadores foi tirada por enquanto (risco trabalhista, decisão do Danilo em 20/12).
// O código da tela continua em components/cidade/shifts-page.tsx para voltar no futuro;
// quem abrir o endereço antigo vai para os horários de pico, que entraram no lugar.
export default function Page() {
  redirect("/cidade/pico");
}
