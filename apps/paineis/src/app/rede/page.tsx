import Link from "next/link";

export default function Page() {
  return (
    <main className="page">
      <Link href="/" className="muted">← Voltar</Link>
      <h1 className="brand">Painel da rede</h1>
      <p className="muted">Cidades, venda de franquias e royalties (fase 3).</p>
    </main>
  );
}
