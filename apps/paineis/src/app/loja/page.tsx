import Link from "next/link";

export default function Page() {
  return (
    <main className="page">
      <Link href="/" className="muted">← Voltar</Link>
      <h1 className="brand">Painel da loja</h1>
      <p className="muted">Cardápio (etapa 3) e pedidos com impressão (etapa 6).</p>
    </main>
  );
}
