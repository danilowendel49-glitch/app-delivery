import { BRAND_NAME } from "@app/shared";
import Link from "next/link";

const AREAS = [
  { href: "/loja", title: "Painel da loja", text: "Pedidos, cardápio e repasses da loja." },
  { href: "/cidade", title: "Painel da cidade", text: "Operação do franqueado: pedidos, lojas, entregadores." },
  { href: "/rede", title: "Painel da rede", text: "Todas as cidades, franquias e royalties." },
] as const;

export default function Home() {
  return (
    <main className="page">
      <h1 className="brand">{BRAND_NAME}</h1>
      <p className="muted">Escolha a área. O login por telefone entra na etapa 2.</p>
      <div className="cards">
        {AREAS.map((a) => (
          <Link key={a.href} href={a.href} className="card">
            <h2>{a.title}</h2>
            <p>{a.text}</p>
          </Link>
        ))}
      </div>
    </main>
  );
}
