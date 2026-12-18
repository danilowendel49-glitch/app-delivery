import type { Metadata } from "next";
import { Devices } from "./devices";

export const metadata: Metadata = { title: "Ver tudo junto · demonstração" };

/** Cliente e entregador em "celulares" lado a lado e um painel ao lado, tudo ao vivo na mesma tela. */
export default function Page() {
  return <Devices />;
}
